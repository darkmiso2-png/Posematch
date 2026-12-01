import {
  computeHudRingOffset,
  computeShutterRingProgress,
  computeThresholdTickCoords
} from "../../core/cameraHudLogic.js";
import { AUTO_SHUTTER_HOLD_MS } from "../../core/constants.js";
import { isAlmostMatch } from "../../core/poseHints.js";
import { createUiIcon } from "../uiIcons.js";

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

  const countdownEl = makeEl("div", "countdown-overlay", "countdown-overlay");
  const countdownNum = makeEl("span", "countdown-num", "countdown-num", "3");
  const countdownSub = makeEl("span", "countdown-sub", "", "Приготовь позу...");
  const btnCancelRecord = makeEl("button", "btn", "btn-cancel-record", "Отмена");
  btnCancelRecord.type = "button";
  countdownEl.append(countdownNum, countdownSub, btnCancelRecord);

  const flashEl = makeEl("div", "shutter-flash", "shutter-flash");
  viewportBox.append(video, overlayCanvas, vigTop, vigBottom, countdownEl, flashEl);
  root.replaceChildren(noticeEl, viewportBox);

  return {
    noticeEl,
    viewportBox,
    video,
    overlayCanvas,
    countdownEl,
    countdownNum,
    btnCancelRecord,
    flashEl
  };
}

/**
 * Монтирует компактную однострочную шапку `⊞ · ◯ % · [⏱|⚡|⚙]` и парящую подсказку.
 */
export function mountCameraHeader() {
  const header = document.createElement("div");
  header.className = "cam-top";

  const barRow = document.createElement("div");
  barRow.className = "cam-bar-row";

  const leftSlot = document.createElement("div");
  leftSlot.className = "cam-left-slot cam-dimmable";
  const btnHub = document.createElement("button");
  btnHub.type = "button";
  btnHub.id = "cam-btn-hub";
  btnHub.className = "cam-catalog-btn clear-glass";
  btnHub.setAttribute("aria-label", "Позы");
  btnHub.title = "Позы";
  btnHub.appendChild(createUiIcon("gridCatalog", 18, 1.9));
  leftSlot.appendChild(btnHub);

  const hudPill = document.createElement("div");
  hudPill.id = "hud-pill";
  hudPill.className = "hud-pill clear-glass is-hidden";
  hudPill.setAttribute("aria-live", "polite");

  const ringWrap = document.createElement("div");
  ringWrap.className = "hud-ring";
  const ringSvg = svgEl("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
  const bgCircle = svgEl("circle", { class: "bg", cx: "12", cy: "12", r: "9.5" });
  const fgCircle = svgEl("circle", {
    id: "hud-ring-fg",
    class: "fg",
    cx: "12",
    cy: "12",
    r: "9.5",
    transform: "rotate(-90 12 12)"
  });
  const tickGroup = svgEl("g", { id: "hud-tick", class: "hud-tick" });
  const tickBg = svgEl("line", {
    stroke: "#0E1014",
    "stroke-width": "3.2",
    "stroke-linecap": "round"
  });
  const tickFg = svgEl("line", {
    stroke: "#FFFFFF",
    "stroke-width": "1.6",
    "stroke-linecap": "round"
  });
  tickGroup.append(tickBg, tickFg);
  ringSvg.append(bgCircle, fgCircle, tickGroup);
  ringWrap.appendChild(ringSvg);

  const hudScore = document.createElement("span");
  hudScore.id = "hud-score";
  hudScore.className = "hud-pct tabnum";
  hudPill.append(ringWrap, hudScore);

  const rightCapsule = document.createElement("div");
  rightCapsule.className = "cam-right-capsule clear-glass cam-dimmable";
  rightCapsule.setAttribute("role", "toolbar");
  rightCapsule.setAttribute("aria-label", "Параметры камеры");

  const btnTimer = document.createElement("button");
  btnTimer.type = "button";
  btnTimer.id = "btn-cam-timer";
  btnTimer.className = "cap-btn tabnum";
  btnTimer.title = "Таймер";
  const timerIc = document.createElement("span");
  timerIc.className = "cap-ic";
  timerIc.appendChild(createUiIcon("timer", 15, 1.9));
  const timerLbl = document.createElement("span");
  timerLbl.className = "cap-lbl";
  btnTimer.append(timerIc, timerLbl);

  const btnFlash = document.createElement("button");
  btnFlash.type = "button";
  btnFlash.id = "btn-cam-flash";
  btnFlash.className = "cap-btn";
  btnFlash.title = "Вспышка";
  const flashIc = document.createElement("span");
  flashIc.className = "cap-ic";
  flashIc.appendChild(createUiIcon("flashOff", 15, 1.9));
  const flashLbl = document.createElement("span");
  flashLbl.className = "cap-lbl";
  btnFlash.append(flashIc, flashLbl);

  const btnSettings = document.createElement("button");
  btnSettings.type = "button";
  btnSettings.id = "btn-cam-settings";
  btnSettings.className = "cap-btn is-steady";
  btnSettings.setAttribute("aria-label", "Настройки");
  btnSettings.title = "Настройки";
  const setIc = document.createElement("span");
  setIc.className = "cap-ic";
  setIc.appendChild(createUiIcon("settings", 15, 1.9));
  btnSettings.appendChild(setIc);

  rightCapsule.append(btnTimer, btnFlash, btnSettings);
  barRow.append(leftSlot, hudPill, rightCapsule);

  const hintStack = document.createElement("div");
  hintStack.className = "cam-hint-stack";
  const hudHint = document.createElement("div");
  hudHint.id = "hud-hint";
  hudHint.className = "cam-hint is-hidden";
  hudHint.setAttribute("aria-live", "polite");
  const parkMuted = document.createElement("div");
  parkMuted.id = "cam-park-muted";
  parkMuted.className = "cam-park-muted";
  parkMuted.textContent = "Парктроник выключен";
  hintStack.append(hudHint, parkMuted);

  header.append(barRow, hintStack);
  return {
    header,
    btnHub,
    hudPill,
    fgCircle,
    tickGroup,
    tickBg,
    tickFg,
    hudScore,
    btnTimer,
    timerLbl,
    btnFlash,
    flashIc,
    flashLbl,
    btnSettings,
    hudHint,
    parkMuted
  };
}

/**
 * Монтирует нижнюю панель Камеры: морфинг-док + строка затвора [Передняя/Задняя · Затвор · Галерея].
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
  btnShutter.setAttribute("aria-label", "Сделать снимок");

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
    ["0%", "#C7D2FE"],
    ["50%", "#FDE68A"],
    ["100%", "#99F6E4"]
  ]) {
    grad.appendChild(svgEl("stop", { offset, "stop-color": stopColor }));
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
  btnGallery.setAttribute("aria-label", "Открыть галерею");
  btnGallery.appendChild(createUiIcon("gallery", 18, 1.9));

  shutterRow.append(btnSwitchCam, btnShutter, btnGallery);
  bottom.append(dockEl, shutterRow);
  return { bottom, btnSwitchCam, btnShutter, ringProgress, btnGallery };
}

/**
 * Обновляет #hud-pill, парящую подсказку и кольцо автозатвора по 4 состояниям трекинга.
 * @param {{
 *   hudPill: HTMLElement,
 *   fgCircle: SVGCircleElement,
 *   tickGroup: SVGGElement,
 *   tickBg: SVGLineElement,
 *   tickFg: SVGLineElement,
 *   hudScore: HTMLElement,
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
 *   hasCameraError: boolean,
 *   ringRadius: number
 * }} p
 */
export function updateShutterAndHeaderHud(els, p) {
  const showPill =
    !p.hasCameraError && (p.trackingState === "in_frame" || p.trackingState === "locked");
  const isLocked = p.trackingState === "locked";
  const isAmberHint =
    p.trackingState === "in_frame" && (isAlmostMatch(p.score, p.threshold) || Boolean(p.hint));

  els.hudPill.hidden = p.trackingState === "free" || p.hasCameraError;
  els.hudPill.classList.toggle("is-hidden", !showPill);
  els.hudPill.classList.toggle("is-lock", showPill && isLocked);
  els.hudPill.classList.toggle("is-hint", showPill && !isLocked && isAmberHint);

  const ringColor = isLocked ? "#34D399" : isAmberHint ? "#F59E0B" : "#CBD5E1";
  els.fgCircle.style.stroke = ringColor;
  els.fgCircle.style.strokeDashoffset = computeHudRingOffset(p.score).toFixed(2);
  els.tickGroup.classList.toggle("is-hidden", p.captureMode === "manual");
  const coords = computeThresholdTickCoords(p.threshold);
  for (const line of [els.tickBg, els.tickFg]) {
    line.setAttribute("x1", coords.x1);
    line.setAttribute("y1", coords.y1);
    line.setAttribute("x2", coords.x2);
    line.setAttribute("y2", coords.y2);
  }

  els.hudScore.textContent = showPill ? `${p.score}%` : "";
  els.hudScore.style.color = isLocked ? "#34D399" : isAmberHint ? "#FCD34D" : "#F8FAFC";

  const showHint = !p.hasCameraError && p.trackingState !== "free" && Boolean(p.hint);
  els.hudHint.textContent = showHint ? p.hint : "";
  els.hudHint.classList.toggle("is-hidden", !showHint);
  els.hudHint.classList.toggle("is-lock", showHint && isLocked);
  els.hudHint.classList.toggle("is-hint", showHint && !isLocked && isAmberHint);

  const ring = computeShutterRingProgress(p.holdMs, AUTO_SHUTTER_HOLD_MS, p.ringRadius);
  els.ringProgress.style.strokeDashoffset = `${ring.dashOffset.toFixed(2)}`;
  els.btnShutter.classList.toggle("is-holding", ring.progress > 0.02);
  els.btnShutter.classList.toggle("is-locking", isLocked && ring.progress > 0.02);
}
