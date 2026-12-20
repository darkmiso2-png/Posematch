import { BONE_CONNECTIONS, JOINT_VISIBILITY_THRESHOLD } from "../../core/constants.js";
import { resolveXrayTierColor } from "../../core/galleryV2Logic.js";
import {
  getBreakdownReasonText,
  MAX_BREAKDOWN_REASONS,
  resolveBreakdownJointAnchor,
  shouldShowShotBreakdown
} from "../../core/shotBreakdownLogic.js";
import { syncGalleryXrayWhisper } from "./galleryMetaMentorView.js";

export { syncGalleryXrayWhisper };

const SVG_NS = "http://www.w3.org/2000/svg";
const XRAY_W = 300;
const XRAY_H = 400;
const DEFAULT_XRAY_ASPECT = XRAY_W / XRAY_H;
const XRAY_KEYPOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

/**
 * Вычисляет размеры `viewBox` X-Ray SVG под реальный аспект фото (`object-fit: cover`).
 * @param {number} [photoAspect]
 * @returns {{ vw: number, vh: number }}
 */
export function resolveXrayViewBoxSize(photoAspect = DEFAULT_XRAY_ASPECT) {
  const aspect =
    Number.isFinite(photoAspect) && photoAspect > 0.1 && photoAspect < 10
      ? photoAspect
      : DEFAULT_XRAY_ASPECT;
  return aspect >= DEFAULT_XRAY_ASPECT
    ? { vw: +(XRAY_H * aspect).toFixed(1), vh: XRAY_H }
    : { vw: XRAY_W, vh: +(XRAY_W / aspect).toFixed(1) };
}

/** @param {string} tag @param {Record<string, string>} attrs */
function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/** @param {string} cx @param {string} cy @param {string} jIdx @param {Record<string, string>} extra */
const mkCircle = (cx, cy, jIdx, extra) =>
  svgEl("circle", { cx, cy, "data-joint-idx": jIdx, ...extra });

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
  el.setAttribute("r", isRing ? (focused ? "11.5" : "8.5") : focused ? "18" : "12.5");
  el.setAttribute(
    isRing ? "stroke-opacity" : "fill-opacity",
    isRing ? (focused ? "0.95" : "0.72") : focused ? "0.32" : "0.2"
  );
  el.setAttribute("stroke-width", isRing ? (focused ? "2" : "1.3") : focused ? "2.6" : "1.8");
}

/**
 * @param {string} cx @param {string} cy @param {number} idx
 * @param {{ reasonIdx: number, text: string }} lagMeta @param {boolean} isFocused
 * @param {((jointIndex: number) => void) | null} onSelectJoint
 */
function buildLagJointHit(cx, cy, idx, lagMeta, isFocused, onSelectJoint) {
  const jStr = String(idx);
  const g = svgEl("g", {
    class: `gal-xray-joint-hit${isFocused ? " is-focused" : ""}`,
    "data-joint-idx": jStr,
    "data-reason-idx": String(lagMeta.reasonIdx),
    role: "button",
    tabindex: "0",
    "aria-label": lagMeta.text || "Точка разбора позы"
  });
  const halo = mkCircle(cx, cy, jStr, {
    fill: "var(--coat-c2)",
    stroke: "var(--coat-c2)",
    class: "gal-xray-halo"
  });
  const ring = mkCircle(cx, cy, jStr, {
    fill: "none",
    stroke: "var(--coat-c2)",
    class: "gal-xray-halo-ring"
  });
  applyHaloStyle(halo, isFocused, false);
  applyHaloStyle(ring, isFocused, true);
  g.append(
    halo,
    ring,
    mkCircle(cx, cy, jStr, {
      r: "5.2",
      fill: "#FFFFFF",
      stroke: "var(--coat-c2)",
      "stroke-width": "2",
      class: "gal-xray-joint"
    }),
    mkCircle(cx, cy, jStr, {
      r: "28",
      fill: "transparent",
      stroke: "none",
      class: "gal-xray-joint-touch"
    })
  );
  if (onSelectJoint) {
    g.addEventListener("pointerdown", (e) => e.stopPropagation());
    g.addEventListener("click", (e) => {
      e.stopPropagation();
      onSelectJoint(idx);
    });
    g.addEventListener("keydown", (e) => {
      const ke = /** @type {KeyboardEvent} */ (e);
      if (ke.key !== "Enter" && ke.key !== " ") return;
      ke.preventDefault();
      ke.stopPropagation();
      onSelectJoint(idx);
    });
  }
  return g;
}

/**
 * Строит SVG-скелет (`preserveAspectRatio="xMidYMid slice"`) с кликабельными `--coat-c2` суставами (1–3 причины).
 * @param {readonly import("../../core/types.js").JointPoint[] | null} landmarks
 * @param {import("../../core/galleryV2Logic.js").AccuracyTier | string} tierColor
 * @param {readonly import("../../core/runtimeTypes.js").ShotBreakdownReason[] | null} [breakdownReasons]
 * @param {number} [focusedIdx]
 * @param {number} [photoAspect]
 * @param {((jointIndex: number) => void) | null} [onSelectJoint]
 * @returns {SVGSVGElement}
 */
export function buildXraySkeletonSvg(
  landmarks,
  tierColor,
  breakdownReasons = null,
  focusedIdx = -1,
  photoAspect = DEFAULT_XRAY_ASPECT,
  onSelectJoint = null
) {
  const { vw, vh } = resolveXrayViewBoxSize(photoAspect);
  const reasons = Array.isArray(breakdownReasons)
    ? breakdownReasons.slice(0, MAX_BREAKDOWN_REASONS)
    : [];
  /** @type {Map<number, { reasonIdx: number, text: string }>} */
  const lagByJoint = new Map();
  reasons.forEach((reason, rIdx) => {
    const jIdx = resolveBreakdownJointAnchor(reason);
    if (jIdx !== null && !lagByJoint.has(jIdx)) {
      lagByJoint.set(jIdx, { reasonIdx: rIdx, text: getBreakdownReasonText(reason.reasonId) });
    }
  });

  const svg = /** @type {SVGSVGElement} */ (
    svgEl("svg", {
      viewBox: `0 0 ${vw} ${vh}`,
      preserveAspectRatio: "xMidYMid slice",
      ...(lagByJoint.size > 0 && onSelectJoint
        ? { role: "group", "aria-label": "Интерактивные точки разбора позы" }
        : { "aria-hidden": "true" })
    })
  );
  if (!landmarks || landmarks.length < 29) return svg;

  const color = resolveColorArg(tierColor);
  const isVis = (/** @type {number} */ i) =>
    Boolean(landmarks[i]) && (landmarks[i].visibility ?? 1) >= JOINT_VISIBILITY_THRESHOLD;
  /** @param {number} i @returns {[string, string]} */
  const pt = (i) => [
    ((landmarks[i]?.x ?? 0.5) * vw).toFixed(1),
    ((landmarks[i]?.y ?? 0.5) * vh).toFixed(1)
  ];
  const focReason = focusedIdx >= 0 && focusedIdx < reasons.length ? reasons[focusedIdx] : null;
  const focusedJoint = resolveBreakdownJointAnchor(focReason) ?? -1;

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

  const joints = [
    ...XRAY_KEYPOINTS,
    ...[...lagByJoint.keys()].filter((i) => !XRAY_KEYPOINTS.includes(i))
  ];
  for (const idx of joints) {
    if (!isVis(idx)) continue;
    const [cx, cy] = pt(idx);
    const lagMeta = lagByJoint.get(idx);
    svg.appendChild(
      lagMeta
        ? buildLagJointHit(cx, cy, idx, lagMeta, idx === focusedJoint, onSelectJoint)
        : mkCircle(cx, cy, String(idx), {
            r: "4.2",
            fill: "#FFFFFF",
            stroke: color,
            "stroke-width": "2",
            class: "gal-xray-joint"
          })
    );
  }
  return svg;
}

/**
 * Обновляет фокус сустава и полосу-шёпот строго in-place (0 перемонтажа `<img>` и скан-линии).
 * @param {HTMLElement} stageEl
 * @param {{ xrayWhisper: HTMLElement, xrayWhisperPozy: HTMLElement, xrayWhisperText: HTMLElement, xrayWhisperStep: HTMLElement, xrayWhisperStepCount: HTMLElement }} dom
 * @param {import("../../core/types.js").CapturedShot | null} shot
 * @param {number} focusedIdx
 * @param {{ el: HTMLElement } | null} [mascot]
 * @param {import("../../core/types.js").UiLang} [lang]
 */
export function updateGalleryXrayFocus(stageEl, dom, shot, focusedIdx, mascot = null, lang = "RU") {
  const reasons = shouldShowShotBreakdown(shot)
    ? (shot?.breakdown?.reasons || []).slice(0, MAX_BREAKDOWN_REASONS)
    : [];
  const safeIdx =
    reasons.length > 0 && focusedIdx >= 0 && focusedIdx < reasons.length ? focusedIdx : 0;
  syncGalleryXrayWhisper(dom, {
    shot,
    visible: reasons.length > 0,
    focusedIdx: safeIdx,
    mascot,
    lang
  });
  const focusedJoint =
    reasons.length > 0 ? (resolveBreakdownJointAnchor(reasons[safeIdx]) ?? -1) : -1;

  stageEl.querySelectorAll(".gal-xray-joint-hit").forEach((el) => {
    el.classList.toggle(
      "is-focused",
      focusedJoint >= 0 && Number(el.getAttribute("data-joint-idx")) === focusedJoint
    );
  });
  for (const [sel, isRing] of /** @type {const} */ ([
    [".gal-xray-halo", false],
    [".gal-xray-halo-ring", true]
  ])) {
    stageEl.querySelectorAll(sel).forEach((el) => {
      applyHaloStyle(
        el,
        focusedJoint >= 0 && Number(el.getAttribute("data-joint-idx")) === focusedJoint,
        isRing
      );
    });
  }
}

/**
 * Создаёт контейнер `.gal-xray-skeleton` с актуальным `photoAspect` для full-stage и `50/50 Split`.
 * @param {import("../../core/galleryV2Logic.js").GalleryShotView} view
 * @param {boolean} xrayActive
 * @param {readonly import("../../core/runtimeTypes.js").ShotBreakdownReason[] | null} reasons
 * @param {number} focusedReasonIdx
 * @param {number} photoAspect
 * @param {((jointIndex: number) => void) | null} [onSelectJoint]
 * @returns {HTMLDivElement}
 */
export function buildXraySkeletonHost(
  view,
  xrayActive,
  reasons,
  focusedReasonIdx,
  photoAspect,
  onSelectJoint = null
) {
  const skel = document.createElement("div");
  skel.className = "gal-xray-skeleton";
  skel.dataset.photoAspect = String(photoAspect);
  skel.setAttribute("aria-hidden", String(!xrayActive));
  skel.appendChild(
    buildXraySkeletonSvg(
      view.xrayLandmarks,
      view.tier,
      reasons,
      focusedReasonIdx,
      photoAspect,
      onSelectJoint
    )
  );
  return skel;
}

/**
 * Перестраивает `<svg>` внутри `.gal-xray-skeleton` после загрузки `<img>` с сохранением фокуса и кликов.
 * @param {HTMLElement} skel
 * @param {{ view: import("../../core/galleryV2Logic.js").GalleryShotView, reasons: readonly import("../../core/runtimeTypes.js").ShotBreakdownReason[] | null, focusedReasonIdx: number, onSelectJoint?: ((jointIndex: number) => void) | null }} snap
 * @param {number} loadedAspect
 */
export function refreshXraySkeletonAspect(skel, snap, loadedAspect) {
  const prevAspect = Number(skel.dataset.photoAspect);
  if (Number.isFinite(prevAspect) && Math.abs(prevAspect - loadedAspect) < 0.0005) return;
  skel.dataset.photoAspect = String(loadedAspect);
  let focusIdx = snap.focusedReasonIdx;
  if (snap.reasons && snap.reasons.length > 0) {
    const jointAttr = skel
      .querySelector(".gal-xray-halo.is-focused")
      ?.getAttribute("data-joint-idx");
    if (jointAttr !== null && jointAttr !== undefined) {
      const matched = snap.reasons.findIndex(
        (r) => resolveBreakdownJointAnchor(r) === Number(jointAttr)
      );
      if (matched >= 0) focusIdx = matched;
    }
  }
  skel.replaceChildren(
    buildXraySkeletonSvg(
      snap.view.xrayLandmarks,
      snap.view.tier,
      snap.reasons,
      focusIdx,
      loadedAspect,
      snap.onSelectJoint ?? null
    )
  );
}
