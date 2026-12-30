import {
  computeHudRingOffset,
  computeShutterRingProgress,
  computeThresholdTickCoords,
  resolveHudMatchVisual
} from "../../core/cameraHudLogic.js";
import { resolveHudStatusLabel } from "../../core/cameraRoleLogic.js";
import { AUTO_SHUTTER_HOLD_MS } from "../../core/constants.js";
import { t } from "../../core/i18n.js";
import { markI18n } from "../i18nDom.js";
import { createUiIcon } from "../uiIcons.js";

export { mountCameraHeader } from "./cameraHeaderHud.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * @template {keyof SVGElementTagNameMap} K
 * @param {K} tag
 * @param {Record<string, string>} [attrs]
 * @returns {SVGElementTagNameMap[K]}
 */
function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string} className
 * @param {string} [id]
 * @param {string} [text]
 * @returns {HTMLElementTagNameMap[K]}
 */
function makeEl(tag, className, id = "", text = "") {
  const node = document.createElement(tag);
  if (id) node.id = id;
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Монтирует полноэкранный видоискатель, виньетки, оверлей отсчёта и вспышку.
 * @param {HTMLElement} root
 */
export function mountCameraViewport(root) {
  const noticeEl = makeEl("div", "app-notice cam-floating-notice", "cam-notice");
  noticeEl.setAttribute("role", "status");
  noticeEl.setAttribute("aria-live", "polite");
  noticeEl.hidden = true;

  const viewportBox = makeEl("div", "viewport-box");
  const video = makeEl("video", "is-mirrored", "webcam");
  video.autoplay = true;
  video.playsInline = true;
  video.muted = true;
  const overlayCanvas = makeEl("canvas", "is-mirrored", "overlay-canvas");
  const vigTop = makeEl("div", "cam-vignette-top");
  vigTop.setAttribute("aria-hidden", "true");
  const vigBottom = makeEl("div", "cam-vignette-bottom");
  vigBottom.setAttribute("aria-hidden", "true");

  const flashEl = makeEl("div", "shutter-flash", "shutter-flash");
  viewportBox.append(video, overlayCanvas, vigTop, vigBottom, flashEl);
  root.replaceChildren(noticeEl, viewportBox);

  return {
    noticeEl,
    viewportBox,
    video,
    overlayCanvas,
    flashEl
  };
}

/**
 * Монтирует нижнюю панель Камеры: морфинг-док + строка затвора [Передняя/Задняя, Затвор, Галерея].
 * @param {HTMLElement} dockEl
 */
export function mountShutterRow(dockEl) {
  const bottom = document.createElement("div");
  bottom.className = "cam-bottom";

  const shutterRow = document.createElement("div");
  shutterRow.className = "shutter-row";

  const btnSwitchCam = document.createElement("button");
  btnSwitchCam.type = "button";
  btnSwitchCam.id = "btn-switch-camera";
  btnSwitchCam.className = "cam-switch clear-glass cam-dimmable";
  btnSwitchCam.hidden = true;
  btnSwitchCam.appendChild(createUiIcon("switchCam", 21, 1.9));

  const btnShutter = document.createElement("button");
  btnShutter.type = "button";
  btnShutter.id = "btn-manual-shutter";
  btnShutter.className = "shutter";
  markI18n(btnShutter, "cam.takeShot", "aria");

  const svg = svgEl("svg", { viewBox: "0 0 72 72", "aria-hidden": "true" });
  const defs = svgEl("defs");
  const grad = svgEl("linearGradient", {
    id: "opalGrad",
    x1: "0%",
    y1: "0%",
    x2: "100%",
    y2: "100%"
  });
  for (const [offset, stopColor] of [
    ["0%", "var(--coat-c1, #C7D2FE)"],
    ["35%", "var(--coat-c2, #F9A8D4)"],
    ["68%", "var(--coat-c3, #FDE68A)"],
    ["100%", "var(--coat-c4, #99F6E4)"]
  ]) {
    const s = svgEl("stop", { offset });
    s.style.stopColor = stopColor;
    grad.appendChild(s);
  }
  defs.appendChild(grad);
  const track = svgEl("circle", { class: "track", cx: "36", cy: "36", r: "33" });
  const ringProgress = svgEl("circle", {
    id: "shutter-ring-progress",
    class: "prog",
    cx: "36",
    cy: "36",
    r: "33"
  });
  svg.append(defs, track, ringProgress);
  const core = document.createElement("span");
  core.className = "shutter-core";
  btnShutter.append(svg, core);

  const btnGallery = document.createElement("button");
  btnGallery.type = "button";
  btnGallery.id = "cam-btn-gallery";
  btnGallery.className = "thumb-btn cam-dimmable";
  btnGallery.setAttribute("aria-label", t("cam.openGallery", "RU"));
  btnGallery.appendChild(createUiIcon("gallery", 18, 1.9));

  shutterRow.append(btnSwitchCam, btnShutter, btnGallery);
  bottom.append(dockEl, shutterRow);
  return { bottom, btnSwitchCam, btnShutter, ringProgress, btnGallery };
}

/** @type {WeakMap<HTMLElement, Record<string, string | number | boolean>>} */
const hudRenderCache = new WeakMap();

/**
 * Обновляет #hud-pill, парящую подсказку и кольцо автозатвора по 4 состояниям трекинга.
 * Мемоизирует неизменившиеся поля (вкл. 8 атрибутов риски порога) для нулевого DOM-шума на 120 Гц.
 * @param {{
 *   hudPill: HTMLElement,
 *   fgCircle: SVGCircleElement,
 *   tickGroup: SVGGElement,
 *   tickBg: SVGLineElement,
 *   tickFg: SVGLineElement,
 *   hudScore: HTMLElement,
 *   hudStatusLabel?: HTMLElement,
 *   hudHint: HTMLElement,
 *   ringProgress: SVGCircleElement,
 *   btnShutter: HTMLButtonElement
 * }} els
 * @param {{
 *   trackingState: import("../../core/types.js").CameraTrackingState,
 *   score: number,
 *   hint: string,
 *   holdMs: number,
 *   threshold: number,
 *   captureMode: import("../../core/types.js").CaptureMode,
 *   shootingRole?: import("../../core/types.js").ShootingRole,
 *   hasCameraError: boolean,
 *   ringRadius: number,
 *   lang?: unknown,
 *   skipShutterRing?: boolean
 * }} p
 */
export function updateShutterAndHeaderHud(els, p) {
  let cache = hudRenderCache.get(els.hudPill);
  if (!cache) {
    cache = {};
    hudRenderCache.set(els.hudPill, cache);
  }
  const visual = resolveHudMatchVisual({
    trackingState: p.trackingState,
    score: p.score,
    threshold: p.threshold,
    hint: p.hint,
    hasCameraError: p.hasCameraError
  });
  const isLocked = visual.tier === "lock";
  const isAmberHint = visual.tier === "hint";
  const safeScore = Math.max(0, Math.min(100, Math.round(Number(p.score) || 0)));
  const pillHidden = p.trackingState === "free" || p.hasCameraError;
  const pillVisible = visual.showPill && !pillHidden;
  const tickHidden = p.captureMode === "manual" || p.shootingRole === "friend";
  const statusText = visual.showPill ? resolveHudStatusLabel(visual.tier, p.lang) : "";
  const hintText = visual.showHint ? visual.resolvedHint : "";

  const pillKey = `${+pillHidden}|${+visual.showPill}|${+isLocked}|${+isAmberHint}`;
  if (cache.pillKey !== pillKey) {
    cache.pillKey = pillKey;
    els.hudPill.hidden = pillHidden;
    els.hudPill.classList.toggle("is-hidden", !visual.showPill);
    els.hudPill.tabIndex = pillVisible ? 0 : -1;
    els.hudPill.setAttribute("aria-hidden", String(!pillVisible));
    els.hudPill.classList.toggle("is-lock", visual.showPill && isLocked);
    els.hudPill.classList.toggle("is-hint", visual.showPill && isAmberHint);
  }

  const scoreKey = `${safeScore}|${visual.tier}|${+visual.showPill}`;
  if (cache.scoreKey !== scoreKey) {
    cache.scoreKey = scoreKey;
    els.fgCircle.style.stroke = isLocked ? "#34D399" : isAmberHint ? "#F59E0B" : "#CBD5E1";
    els.fgCircle.style.strokeDashoffset = computeHudRingOffset(safeScore).toFixed(2);
    els.hudScore.textContent = visual.showPill ? `${safeScore}%` : "";
    els.hudScore.style.color = isLocked ? "#34D399" : isAmberHint ? "#FCD34D" : "#F8FAFC";
  }

  if (cache.tickHidden !== tickHidden) {
    cache.tickHidden = tickHidden;
    els.tickGroup.classList.toggle("is-hidden", tickHidden);
  }
  if (cache.threshold !== p.threshold) {
    cache.threshold = p.threshold;
    const coords = computeThresholdTickCoords(p.threshold);
    for (const line of [els.tickBg, els.tickFg]) {
      line.setAttribute("x1", coords.x1);
      line.setAttribute("y1", coords.y1);
      line.setAttribute("x2", coords.x2);
      line.setAttribute("y2", coords.y2);
    }
  }

  if (els.hudStatusLabel && cache.statusText !== statusText) {
    cache.statusText = statusText;
    els.hudStatusLabel.textContent = statusText;
  }

  const hintKey = `${+visual.showHint}|${+isLocked}|${+isAmberHint}|${hintText}`;
  if (cache.hintKey !== hintKey) {
    cache.hintKey = hintKey;
    els.hudHint.textContent = hintText;
    els.hudHint.classList.toggle("is-hidden", !visual.showHint);
    els.hudHint.classList.toggle("is-lock", visual.showHint && isLocked);
    els.hudHint.classList.toggle("is-hint", visual.showHint && isAmberHint);
  }

  if (!p.skipShutterRing) {
    const ring = computeShutterRingProgress(p.holdMs, AUTO_SHUTTER_HOLD_MS, p.ringRadius);
    const dashOffset = `${ring.dashOffset.toFixed(2)}`;
    const holding = ring.progress > 0.02;
    const locking = isLocked && holding;
    const ringKey = `${dashOffset}|${+holding}|${+locking}`;
    if (cache.ringKey !== ringKey) {
      cache.ringKey = ringKey;
      els.ringProgress.style.strokeDashoffset = dashOffset;
      els.btnShutter.classList.toggle("is-holding", holding);
      els.btnShutter.classList.toggle("is-locking", locking);
    }
  }
}
