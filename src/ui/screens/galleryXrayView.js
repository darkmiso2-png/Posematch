import { BONE_CONNECTIONS, JOINT_VISIBILITY_THRESHOLD } from "../../core/constants.js";
import { resolveXrayTierColor } from "../../core/galleryV2Logic.js";
import { getBreakdownReasonText, shouldShowShotBreakdown } from "../../core/shotBreakdownLogic.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const XRAY_W = 300;
const XRAY_H = 400;
const DEFAULT_XRAY_ASPECT = XRAY_W / XRAY_H;
const XRAY_KEYPOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

/**
 * Вычисляет размеры `viewBox` X-Ray SVG, соответствующие реальному аспекту фото (`object-fit: cover`).
 * @param {number} [photoAspect]
 * @returns {{ vw: number, vh: number }}
 */
export function resolveXrayViewBoxSize(photoAspect = DEFAULT_XRAY_ASPECT) {
  const aspect =
    Number.isFinite(photoAspect) && photoAspect > 0.1 && photoAspect < 10
      ? photoAspect
      : DEFAULT_XRAY_ASPECT;
  if (aspect >= DEFAULT_XRAY_ASPECT) {
    return { vw: +(XRAY_H * aspect).toFixed(1), vh: XRAY_H };
  }
  return { vw: XRAY_W, vh: +(XRAY_W / aspect).toFixed(1) };
}

/** @param {string} tag @param {Record<string, string>} attrs */
function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/** @param {import("../../core/galleryV2Logic.js").AccuracyTier | string} t */
const resolveColorArg = (t) =>
  t === "lock" || t === "hint" || t === "neutral"
    ? resolveXrayTierColor(t)
    : typeof t === "string" && t.trim()
      ? t
      : resolveXrayTierColor("neutral");

/** @param {Element} el @param {boolean} focused @param {boolean} isRing */
function applyHaloStyle(el, focused, isRing) {
  el.classList.toggle("is-focused", focused);
  el.setAttribute("r", isRing ? (focused ? "10.5" : "8.5") : focused ? "17" : "12.5");
  const opAttr = isRing ? "stroke-opacity" : "fill-opacity";
  el.setAttribute(opAttr, isRing ? (focused ? "0.95" : "0.72") : focused ? "0.32" : "0.2");
  el.setAttribute("stroke-width", isRing ? (focused ? "1.8" : "1.2") : focused ? "2.6" : "1.8");
}

/**
 * Строит SVG-скелет (`preserveAspectRatio="xMidYMid slice"`) с `viewBox`, подогнанным под
 * `photoAspect` (дефолт `0.75` -> `0 0 300 400`), и ореолами `--coat-c2` на 1–2 отстающих суставах.
 * @param {readonly import("../../core/types.js").JointPoint[] | null} landmarks
 * @param {import("../../core/galleryV2Logic.js").AccuracyTier | string} tierColor
 * @param {readonly import("../../core/runtimeTypes.js").ShotBreakdownReason[] | null} [breakdownReasons]
 * @param {number} [focusedIdx]
 * @param {number} [photoAspect]
 * @returns {SVGSVGElement}
 */
export function buildXraySkeletonSvg(
  landmarks,
  tierColor,
  breakdownReasons = null,
  focusedIdx = -1,
  photoAspect = DEFAULT_XRAY_ASPECT
) {
  const { vw, vh } = resolveXrayViewBoxSize(photoAspect);
  const svg = /** @type {SVGSVGElement} */ (
    svgEl("svg", {
      viewBox: `0 0 ${vw} ${vh}`,
      preserveAspectRatio: "xMidYMid slice",
      "aria-hidden": "true"
    })
  );
  if (!landmarks || landmarks.length < 29) return svg;

  const color = resolveColorArg(tierColor);
  /** @param {number} i */
  const isVis = (i) =>
    Boolean(landmarks[i]) && (landmarks[i].visibility ?? 1) >= JOINT_VISIBILITY_THRESHOLD;
  /** @param {number} i @returns {[string, string]} */
  const pt = (i) => [
    ((landmarks[i]?.x ?? 0.5) * vw).toFixed(1),
    ((landmarks[i]?.y ?? 0.5) * vh).toFixed(1)
  ];

  /** @type {Set<number>} */
  const lagJoints = new Set();
  for (const r of breakdownReasons || []) {
    if (typeof r.jointIndex === "number" && Number.isInteger(r.jointIndex))
      lagJoints.add(r.jointIndex);
  }
  const focReason = breakdownReasons && focusedIdx >= 0 ? breakdownReasons[focusedIdx] : null;
  const focusedJoint = typeof focReason?.jointIndex === "number" ? focReason.jointIndex : -1;

  const mkCircle = (
    /** @type {string} */ cx,
    /** @type {string} */ cy,
    /** @type {string} */ jIdx,
    /** @type {Record<string, string>} */ extra
  ) => svgEl("circle", { cx, cy, "data-joint-idx": jIdx, ...extra });

  for (const { a, b } of BONE_CONNECTIONS) {
    if (!isVis(a) || !isVis(b)) continue;
    const [x1, y1] = pt(a);
    const [x2, y2] = pt(b);
    svg.appendChild(
      svgEl("line", {
        x1,
        y1,
        x2,
        y2,
        stroke: color,
        "stroke-width": "3.4",
        "stroke-linecap": "round",
        "stroke-opacity": "0.92"
      })
    );
  }

  const joints = [...XRAY_KEYPOINTS, ...[...lagJoints].filter((i) => !XRAY_KEYPOINTS.includes(i))];
  for (const idx of joints) {
    if (!isVis(idx)) continue;
    const [cx, cy] = pt(idx);
    const isLag = lagJoints.has(idx);
    const isFocused = isLag && idx === focusedJoint;
    const jStr = String(idx);
    if (isLag) {
      const halo = mkCircle(cx, cy, jStr, {
        fill: "var(--coat-c2)",
        stroke: "var(--coat-c2)",
        class: "gal-xray-halo"
      });
      applyHaloStyle(halo, isFocused, false);
      const ring = mkCircle(cx, cy, jStr, {
        fill: "none",
        stroke: "var(--coat-c2)",
        class: "gal-xray-halo-ring"
      });
      applyHaloStyle(ring, isFocused, true);
      svg.append(halo, ring);
    }
    svg.appendChild(
      mkCircle(cx, cy, jStr, {
        r: isLag ? "5.2" : "4.2",
        fill: "#FFFFFF",
        stroke: isLag ? "var(--coat-c2)" : color,
        "stroke-width": "2",
        class: "gal-xray-joint"
      })
    );
  }
  return svg;
}

/**
 * Синхронизирует карточку разбора `#gal-xray-card` («Что подправить для 100%»).
 * @param {{ xrayCard: HTMLElement, xrayCardPozy: HTMLElement, xrayCardTitle: HTMLElement, xrayReasons: HTMLElement }} dom
 * @param {{ shot: import("../../core/types.js").CapturedShot | null, visible: boolean, focusedIdx: number, mascot?: { el: HTMLElement } | null, lang?: import("../../core/types.js").UiLang }} params
 * @returns {boolean}
 */
export function syncGalleryBreakdownCard(dom, params) {
  const { shot, visible, focusedIdx, mascot = null, lang = "RU" } = params;
  const canShow = Boolean(visible && shouldShowShotBreakdown(shot));
  dom.xrayCard.hidden = !canShow;
  if (!canShow || !shot?.breakdown) {
    dom.xrayReasons.replaceChildren();
    return false;
  }
  if (mascot?.el && dom.xrayCardPozy.children[0] !== mascot.el) {
    dom.xrayCardPozy.replaceChildren(mascot.el);
  }
  dom.xrayCardTitle.textContent = "Что подправить для 100%";

  const frag = document.createDocumentFragment();
  shot.breakdown.reasons.slice(0, 2).forEach((reason, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    const isFocused = idx === focusedIdx;
    btn.className = `gal-xray-reason-btn${isFocused ? " is-focused" : ""}`;
    btn.dataset.reasonIdx = String(idx);
    btn.setAttribute("data-reason-idx", String(idx));
    if (typeof reason.jointIndex === "number" && Number.isInteger(reason.jointIndex)) {
      btn.dataset.jointIdx = String(reason.jointIndex);
      btn.setAttribute("data-joint-idx", String(reason.jointIndex));
    }
    btn.setAttribute("aria-pressed", String(isFocused));

    const dot = document.createElement("span");
    dot.className = "gal-xray-reason-dot";
    dot.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.className = "gal-xray-reason-text";
    text.textContent = getBreakdownReasonText(reason.reasonId, lang);
    btn.append(dot, text);
    frag.appendChild(btn);
  });
  dom.xrayReasons.replaceChildren(frag);
  return true;
}

/**
 * Обновляет фокус причины и ореол на SVG строго in-place (0 перемонтажа `<img>` и скан-линии).
 * @param {HTMLElement} stageEl
 * @param {{ xrayReasons: HTMLElement }} dom
 * @param {number} focusedIdx
 */
export function updateGalleryXrayFocus(stageEl, dom, focusedIdx) {
  let focusedJoint = -1;
  dom.xrayReasons.querySelectorAll(".gal-xray-reason-btn").forEach((node) => {
    const btn = /** @type {HTMLElement} */ (node);
    const isFocused =
      Number(btn.dataset?.reasonIdx ?? btn.getAttribute("data-reason-idx")) === focusedIdx;
    btn.classList.toggle("is-focused", isFocused);
    btn.setAttribute("aria-pressed", String(isFocused));
    if (isFocused) {
      const raw = btn.dataset?.jointIdx ?? btn.getAttribute("data-joint-idx");
      const parsed = raw !== null && raw !== undefined && raw !== "" ? Number(raw) : -1;
      if (Number.isInteger(parsed) && parsed >= 0) focusedJoint = parsed;
    }
  });
  const sync = (/** @type {string} */ sel, /** @type {boolean} */ isRing) => {
    stageEl.querySelectorAll(sel).forEach((el) => {
      const match = focusedJoint >= 0 && Number(el.getAttribute("data-joint-idx")) === focusedJoint;
      applyHaloStyle(el, match, isRing);
    });
  };
  sync(".gal-xray-halo", false);
  sync(".gal-xray-halo-ring", true);
}

/**
 * Скрывает карточку разбора и снимает ореолы на скелете in-place (по кнопке `×`),
 * сохраняя текущий `photoAspect` без отката к `300×400`.
 * @param {HTMLElement} stageEl
 * @param {{ xrayCard: HTMLElement, xrayCardPozy: HTMLElement, xrayCardTitle: HTMLElement, xrayReasons: HTMLElement }} dom
 * @param {import("../../core/galleryV2Logic.js").GalleryShotView | null} view
 * @param {number} [photoAspect]
 */
export function clearGalleryXrayBreakdownInPlace(stageEl, dom, view, photoAspect) {
  syncGalleryBreakdownCard(dom, { shot: null, visible: false, focusedIdx: -1, mascot: null });
  if (!view) return;
  stageEl.querySelectorAll(".gal-xray-skeleton").forEach((node) => {
    const el = /** @type {HTMLElement} */ (node);
    const elAspect = Number(el.dataset?.photoAspect);
    const resolvedAspect =
      Number.isFinite(photoAspect) && /** @type {number} */ (photoAspect) > 0
        ? photoAspect
        : Number.isFinite(elAspect) && elAspect > 0
          ? elAspect
          : DEFAULT_XRAY_ASPECT;
    el.dataset.photoAspect = String(resolvedAspect);
    el.dataset.breakdownCleared = "1";
    el.replaceChildren(
      buildXraySkeletonSvg(view.xrayLandmarks, view.tier, null, -1, resolvedAspect)
    );
  });
}

/**
 * Создаёт контейнер `.gal-xray-skeleton` с актуальным `photoAspect` для full-stage и `50/50 Split`.
 * @param {import("../../core/galleryV2Logic.js").GalleryShotView} view
 * @param {boolean} xrayActive
 * @param {readonly import("../../core/runtimeTypes.js").ShotBreakdownReason[] | null} reasons
 * @param {number} focusedReasonIdx
 * @param {number} photoAspect
 * @returns {HTMLDivElement}
 */
export function buildXraySkeletonHost(view, xrayActive, reasons, focusedReasonIdx, photoAspect) {
  const skel = document.createElement("div");
  skel.className = "gal-xray-skeleton";
  skel.dataset.photoAspect = String(photoAspect);
  skel.dataset.breakdownCleared = "0";
  skel.setAttribute("aria-hidden", String(!xrayActive));
  skel.appendChild(
    buildXraySkeletonSvg(view.xrayLandmarks, view.tier, reasons, focusedReasonIdx, photoAspect)
  );
  return skel;
}

/**
 * Перестраивает `<svg>` внутри `.gal-xray-skeleton` после загрузки `<img>` с сохранением фокуса/сброса.
 * @param {HTMLElement} skel
 * @param {{ view: import("../../core/galleryV2Logic.js").GalleryShotView, reasons: readonly import("../../core/runtimeTypes.js").ShotBreakdownReason[] | null, focusedReasonIdx: number }} snap
 * @param {number} loadedAspect
 */
export function refreshXraySkeletonAspect(skel, snap, loadedAspect) {
  const prevAspect = Number(skel.dataset.photoAspect);
  if (Number.isFinite(prevAspect) && Math.abs(prevAspect - loadedAspect) < 0.0005) return;
  skel.dataset.photoAspect = String(loadedAspect);
  const activeReasons = skel.dataset.breakdownCleared === "1" ? null : snap.reasons;
  let focusIdx = snap.focusedReasonIdx;
  if (activeReasons && activeReasons.length > 0) {
    const jointAttr = skel
      .querySelector(".gal-xray-halo.is-focused")
      ?.getAttribute("data-joint-idx");
    if (jointAttr !== null && jointAttr !== undefined) {
      const matched = activeReasons.findIndex((r) => r.jointIndex === Number(jointAttr));
      if (matched >= 0) focusIdx = matched;
    }
  }
  skel.replaceChildren(
    buildXraySkeletonSvg(
      snap.view.xrayLandmarks,
      snap.view.tier,
      activeReasons,
      focusIdx,
      loadedAspect
    )
  );
}
