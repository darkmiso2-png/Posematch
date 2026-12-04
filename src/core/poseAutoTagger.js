import { EDITABLE_JOINTS, FRAMING_LABELS } from "./constants.js";
import {
  OVERLAY_SCALE_MAX,
  OVERLAY_SCALE_MIN,
  normalizeOverlayTransform
} from "./overlayTransformLogic.js";
import { clamp, cloneLandmarks, midpoint } from "./poseMath.js";
import { isLandmarkVisibleInFrame } from "./visibilityMasking.js";

export const TARGET_PORTRAIT_ASPECT = 9 / 16;
const opt = (
  /** @type {unknown} */ v,
  /** @type {number} */ fb,
  /** @type {number} */ lo,
  /** @type {number} */ hi
) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : fb);
const avgY = (
  /** @type {import("./types.js").JointPoint[]} */ l,
  /** @type {ReadonlySet<number>} */ v,
  /** @type {number[]} */ ids
) => {
  const ys = ids.filter((i) => v.has(i)).map((i) => l[i].y);
  return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : null;
};
const distIso = (
  /** @type {{x:number,y:number}} */ a,
  /** @type {{x:number,y:number}} */ b,
  /** @type {number} */ asp
) => Math.hypot((b.x - a.x) * asp, b.y - a.y);

/** @param {import("./types.js").JointPoint[] | null | undefined} lms */
function scanJoints(lms) {
  /** @type {Set<number>} */
  const vis = new Set();
  let minX = 1,
    maxX = 0,
    minY = 1,
    maxY = 0;
  for (const idx of Array.isArray(lms) ? EDITABLE_JOINTS : []) {
    const pt = lms?.[idx];
    if (!pt || !isLandmarkVisibleInFrame(pt)) continue;
    vis.add(idx);
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  return { vis, minX, maxX, minY, maxY };
}

/** @param {import("./types.js").JointPoint[]} lms @param {ReadonlySet<number>} vis @param {number} vSpan @returns {import("./types.js").PoseFraming} */
function detectFraming(lms, vis, vSpan) {
  const has = (/** @type {number[]} */ ids) => ids.some((i) => vis.has(i));
  const [hasHips, hasKnees, hasAnkles] = [has([23, 24]), has([25, 26]), has([27, 28])];
  const shW = vis.has(11) && vis.has(12) ? Math.abs(lms[12].x - lms[11].x) : 0;
  if (!hasHips && !hasKnees && !hasAnkles) {
    return !has([13, 14, 15, 16]) || shW >= 0.44 || vSpan < 0.35 ? "closeup" : "waist";
  }
  const hipY = avgY(lms, vis, [23, 24]) ?? 0.6;
  if (!hasKnees && !hasAnkles) {
    const minHip = Math.min(...[23, 24].filter((i) => vis.has(i)).map((i) => lms[i].y));
    return minHip >= 0.88 && shW >= 0.44 ? "closeup" : "waist";
  }
  const shY = avgY(lms, vis, [11, 12]) ?? 0.28;
  const maxKnee = Math.max(hipY, ...[25, 26].filter((i) => vis.has(i)).map((i) => lms[i].y));
  if (!hasAnkles) {
    return has([11, 12]) && hasHips && maxKnee - shY >= 0.52 && shW < 0.36 ? "full" : "waist";
  }
  if (shW >= 0.42 && hipY >= 0.78) return "closeup";
  const ankleY = avgY(lms, vis, [27, 28]) ?? 0.9;
  const torsoH = Math.max(0.08, hipY - shY);
  return shY >= 0.32 && hipY >= 0.65 && ankleY >= 0.94 && ankleY - hipY < torsoH * 0.95
    ? "waist"
    : "full";
}

/** @param {import("./types.js").JointPoint[]} lms @param {ReadonlySet<number>} vis @param {number} asp @returns {import("./engineTypes.js").PoseStanceTag} */
function detectStance(lms, vis, asp) {
  const shY = avgY(lms, vis, [11, 12]);
  const hipY = avgY(lms, vis, [23, 24]);
  const kneeY = avgY(lms, vis, [25, 26]);
  if (shY === null || hipY === null || kneeY === null) return "unknown";
  let minKnee = 180;
  for (const [h, k, a] of [
    [23, 25, 27],
    [24, 26, 28]
  ]) {
    if (!vis.has(h) || !vis.has(k) || !vis.has(a)) continue;
    const [ax, ay] = [(lms[h].x - lms[k].x) * asp, lms[h].y - lms[k].y];
    const [cx, cy] = [(lms[a].x - lms[k].x) * asp, lms[a].y - lms[k].y];
    const den = Math.hypot(ax, ay) * Math.hypot(cx, cy);
    if (den > 1e-6) {
      const ang = (Math.acos(clamp((ax * cx + ay * cy) / den, -1, 1)) * 180) / Math.PI;
      if (ang < minKnee) minKnee = ang;
    }
  }
  return minKnee < 128 || kneeY - hipY < Math.max(0.06, hipY - shY) * 0.56 ? "sitting" : "standing";
}

/** @param {import("./types.js").JointPoint[]} lms @param {ReadonlySet<number>} vis @param {number} asp @param {import("./types.js").JointPoint[] | null | undefined} wLms @returns {import("./engineTypes.js").PoseViewAngleTag} */
function detectViewAngle(lms, vis, asp, wLms) {
  if (!vis.has(11) || !vis.has(12)) return "unknown";
  const [s11, s12] = [lms[11], lms[12]];
  const shSpan = distIso(s11, s12, asp);
  const shMid = midpoint(s11, s12);
  const torso =
    vis.has(23) && vis.has(24)
      ? distIso(shMid, midpoint(lms[23], lms[24]), asp)
      : vis.has(0)
        ? distIso(shMid, lms[0], asp) * 2.2
        : 0;
  const zDiff = Math.abs((s11.z ?? 0) - (s12.z ?? 0));
  if (
    (torso > 1e-4 && shSpan / torso < 0.36) ||
    (zDiff > Math.abs(s11.x - s12.x) * asp * 1.4 && shSpan < 0.16)
  ) {
    return "profile";
  }
  const wBack =
    Array.isArray(wLms) && wLms[0] && wLms[11] && wLms[12]
      ? (wLms[0].z ?? 0) - ((wLms[11].z ?? 0) + (wLms[12].z ?? 0)) * 0.5 > 0.03
      : false;
  return s11.x - s12.x < -0.04 && ((lms[0]?.visibility ?? 1) < 0.45 || wBack) ? "back" : "front";
}

/**
 * Автотегирование плана, стойки и ракурса по 33 точкам MediaPipe (`AI-03`).
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @param {import("./engineTypes.js").PoseAutoTagOptions} [options]
 * @returns {import("./engineTypes.js").PoseAutoTagResult}
 */
export function autoTagPose(landmarks, options = {}) {
  const w = options.width ?? 0;
  const h = options.height ?? 0;
  const aspect =
    w > 0 && h > 0 && Number.isFinite(w * h)
      ? w / h
      : opt(options.aspect, TARGET_PORTRAIT_ASPECT, 0.05, 20);
  const { vis, minY, maxY } = scanJoints(landmarks);
  const isValid = Array.isArray(landmarks) && vis.size >= 2;
  const verticalSpan = isValid ? Math.max(0, maxY - minY) : 0;
  const framing = isValid ? detectFraming(landmarks, vis, verticalSpan) : "full";
  /** @type {import("./engineTypes.js").PoseFramingTag} */
  const framingTag = framing === "closeup" ? "portrait" : framing;
  const stance = isValid ? detectStance(landmarks, vis, aspect) : "unknown";
  const viewAngle = isValid
    ? detectViewAngle(landmarks, vis, aspect, options.worldLandmarks)
    : "unknown";
  /** @type {string[]} */
  const tags = isValid ? [framingTag] : [];
  if (stance !== "unknown") tags.push(stance);
  if (viewAngle !== "unknown") tags.push(viewAngle);
  return {
    framing,
    framingTag,
    framingLabel: FRAMING_LABELS[framing],
    stance,
    viewAngle,
    tags,
    activeJointCount: vis.size,
    verticalSpan,
    isValid
  };
}

/**
 * Изотропный адаптер кадрирования (`16:9`, `1:1` -> `9:16`, `AI-37`) без растяжения скелета.
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @param {number} refAspect
 * @param {number} [targetAspect]
 * @param {import("./engineTypes.js").AspectFramingOptions} [options]
 * @returns {import("./engineTypes.js").AspectFramingAdaptation}
 */
export function adaptLandmarksToAspect(
  landmarks,
  refAspect,
  targetAspect = TARGET_PORTRAIT_ASPECT,
  options = {}
) {
  const safeTgt =
    Number.isFinite(targetAspect) && targetAspect > 0 ? targetAspect : TARGET_PORTRAIT_ASPECT;
  const safeRef = Number.isFinite(refAspect) && refAspect > 0 ? refAspect : safeTgt;
  const cloned = Array.isArray(landmarks) ? cloneLandmarks(landmarks) : [];
  const { vis, minX, maxX, minY, maxY } = scanJoints(cloned);
  const applied =
    cloned.length > 0 &&
    vis.size >= 2 &&
    Math.abs(safeRef / safeTgt - 1) > opt(options.aspectTolerance, 0.15, 0, 1);
  let anchorX = 0.5,
    anchorY = 0.5,
    fitScale = 1;
  let effectiveAspect = safeRef,
    photoPosition = "50% 50%",
    out = cloned;
  /** @type {number[]} */
  let clippedJoints = [];
  if (applied) {
    const boxCx = (minX + maxX) * 0.5;
    anchorX =
      vis.has(11) && vis.has(12) ? ((cloned[11].x + cloned[12].x) * 0.5 + boxCx) * 0.5 : boxCx;
    anchorY = (minY + maxY) * 0.5;
    const span = 1 - 2 * opt(options.safePadding, 0.06, 0, 0.25);
    const minS = opt(options.minScale, OVERLAY_SCALE_MIN, 0.3, 1);
    const maxS = Math.max(minS, opt(options.maxScale, OVERLAY_SCALE_MAX, minS, 2));
    const wIso = Math.max(0, maxX - minX) * safeRef;
    const hIso = Math.max(0, maxY - minY);
    const wS = wIso > 1e-4 ? (span * safeTgt) / wIso : 1;
    const hS = hIso > 1e-4 ? span / hIso : 1;
    fitScale = clamp(Math.min(1, wS, hS), minS, maxS);
    const tgtY = clamp(anchorY, 0.25, 0.75);
    const ratio = safeRef / safeTgt;
    out = cloned.map((p) => ({
      ...p,
      x: 0.5 + ((Number.isFinite(p.x) ? p.x : anchorX) - anchorX) * ratio * fitScale,
      y: tgtY + ((Number.isFinite(p.y) ? p.y : anchorY) - anchorY) * fitScale
    }));
    effectiveAspect = safeTgt;
    photoPosition = `${Math.round(clamp(anchorX, 0, 1) * 100)}% ${Math.round(clamp(anchorY, 0, 1) * 100)}%`;
    clippedJoints = [...vis].filter((idx) => !isLandmarkVisibleInFrame(out[idx]));
  }
  return {
    applied,
    refAspect: safeRef,
    targetAspect: safeTgt,
    effectiveAspect,
    fitScale,
    anchorX,
    anchorY,
    photoPosition,
    recommendedTransform: normalizeOverlayTransform({ scale: fitScale, offsetX: 0, offsetY: 0 }),
    clippedJoints,
    landmarks: out
  };
}
