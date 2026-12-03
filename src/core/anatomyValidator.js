import { EDITABLE_JOINTS, TOTAL_LANDMARKS } from "./constants.js";
import { cloneLandmarks, isJointActive } from "./poseMath.js";

const DEFAULT_MAX_GAP_MS = 600;
const DEFAULT_RECOVERY_STREAK = 3;
const DEFAULT_MIN_ANGLE_DEG = 12;
const DEFAULT_MAX_BONE_JUMP = 2.4;
const MIN_SCALE = 0.02;

/** @type {readonly (readonly [number, number, number])[]} */
const LIMB_CHAINS = [
  [11, 13, 15],
  [12, 14, 16],
  [23, 25, 27],
  [24, 26, 28]
];
/** @type {readonly (readonly [number, number, number])[]} */
const TORSO_TRIPLETS = [
  [12, 11, 23],
  [11, 12, 24]
];
/** @type {readonly (readonly [number, number])[]} */
const LR_PAIRS = [
  [11, 12],
  [13, 14],
  [15, 16],
  [23, 24],
  [25, 26],
  [27, 28]
];
const TELEPORT_JOINTS = [13, 14, 15, 16, 25, 26, 27, 28];

/** @type {readonly (readonly [number, number, number, number])[]} */
const BONE_PROPS = [
  [11, 12, 0.05, 1.65],
  [23, 24, 0.04, 1.45],
  [11, 23, 0.35, 1.85],
  [12, 24, 0.35, 1.85],
  [11, 13, 0.06, 1.35],
  [12, 14, 0.06, 1.35],
  [13, 15, 0.05, 1.3],
  [14, 16, 0.05, 1.3],
  [23, 25, 0.08, 1.6],
  [24, 26, 0.08, 1.6],
  [25, 27, 0.08, 1.55],
  [26, 28, 0.08, 1.55]
];

const isFinitePt = (/** @type {import("./types.js").JointPoint | null | undefined} */ pt) =>
  Boolean(
    pt &&
    Number.isFinite(pt.x) &&
    Number.isFinite(pt.y) &&
    (pt.visibility === undefined || Number.isFinite(pt.visibility))
  );
const vis = (/** @type {import("./types.js").JointPoint} */ pt) =>
  pt.visibility === undefined ? 1 : pt.visibility;
const isOut = (/** @type {import("./types.js").JointPoint} */ pt) =>
  pt.x < -0.1 || pt.x > 1.1 || pt.y < -0.1 || pt.y > 1.1;
const dist = (
  /** @type {import("./types.js").JointPoint} */ a,
  /** @type {import("./types.js").JointPoint} */ b,
  /** @type {number} */ ar
) => Math.hypot((b.x - a.x) * ar, b.y - a.y);
const bothActive = (
  /** @type {import("./types.js").JointPoint[]} */ p,
  /** @type {import("./types.js").JointPoint[]} */ c,
  /** @type {number} */ i,
  /** @type {number} */ j
) => isJointActive(p[i]) && isJointActive(p[j]) && isJointActive(c[i]) && isJointActive(c[j]);

/**
 * @param {import("./types.js").JointPoint} a
 * @param {import("./types.js").JointPoint} b
 * @param {import("./types.js").JointPoint} c
 * @param {number} ar
 */
function angleDeg(a, b, c, ar) {
  const bax = (a.x - b.x) * ar;
  const bay = a.y - b.y;
  const bcx = (c.x - b.x) * ar;
  const bcy = c.y - b.y;
  const mag = Math.hypot(bax, bay) * Math.hypot(bcx, bcy);
  if (mag <= 1e-6) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, (bax * bcx + bay * bcy) / mag))) * 180) / Math.PI;
}

/**
 * Подавляет «призрачные» звенья конечностей (клонирует массив только при маскировании).
 * @param {import("./types.js").JointPoint[]} lms
 */
function suppressGhostLimbs(lms) {
  /** @type {Set<number>} */
  const toMask = new Set();
  for (const [p, m, d] of LIMB_CHAINS) {
    const pOn = isJointActive(lms[p]);
    const mOn = isJointActive(lms[m]);
    const dOn = isJointActive(lms[d]);
    if (!pOn || !mOn || (vis(lms[m]) < 0.45 && isOut(lms[m]))) {
      if (!pOn && mOn) toMask.add(m);
      if (pOn && mOn) toMask.add(m);
      if (dOn) toMask.add(d);
    } else if (dOn && vis(lms[d]) < 0.5 && (vis(lms[m]) < 0.55 || isOut(lms[d]))) {
      toMask.add(d);
    }
  }
  if (toMask.size === 0) return { landmarks: lms, masked: /** @type {number[]} */ ([]) };
  const masked = Array.from(toMask);
  const copy = cloneLandmarks(lms);
  for (const idx of masked) copy[idx] = { ...copy[idx], visibility: 0 };
  return { landmarks: copy, masked };
}

/**
 * Базовый масштаб торса (или ширины плеч для частичного кадра без бёдер).
 * @param {import("./types.js").JointPoint[]} lms
 * @param {number} ar
 */
function computeBaseScale(lms, ar) {
  const lSh = isJointActive(lms[11]) ? lms[11] : null;
  const rSh = isJointActive(lms[12]) ? lms[12] : null;
  const lHip = isJointActive(lms[23]) ? lms[23] : null;
  const rHip = isJointActive(lms[24]) ? lms[24] : null;
  const shW = lSh && rSh ? dist(lSh, rSh, ar) : 0;
  if (lSh && rSh && (lHip || rHip)) {
    const midSh = { x: (lSh.x + rSh.x) * 0.5, y: (lSh.y + rSh.y) * 0.5 };
    const hip = /** @type {import("./types.js").JointPoint} */ (lHip || rHip);
    const midHip = lHip && rHip ? { x: (lHip.x + rHip.x) * 0.5, y: (lHip.y + rHip.y) * 0.5 } : hip;
    return Math.max(dist(midSh, midHip, ar), shW * 0.8);
  }
  if (lSh && lHip) return dist(lSh, lHip, ar);
  if (rSh && rHip) return dist(rSh, rHip, ar);
  return lSh && rSh ? shW * 1.35 : 0;
}

/**
 * Проверяет статические пропорции и углы только для видимых связок.
 * @param {import("./types.js").JointPoint[]} lms
 * @param {number} baseScale
 * @param {number} ar
 * @param {number} minAngleDeg
 * @returns {import("./types.js").AnatomyRejectionReason[]}
 */
function validateStaticAnatomy(lms, baseScale, ar, minAngleDeg) {
  /** @type {Set<import("./types.js").AnatomyRejectionReason>} */
  const reasons = new Set();
  for (const [a, b, minR, maxR] of BONE_PROPS) {
    if (!isJointActive(lms[a]) || !isJointActive(lms[b])) continue;
    const ratio = dist(lms[a], lms[b], ar) / baseScale;
    if (ratio < minR || ratio > maxR) {
      reasons.add("implausible_proportion");
      break;
    }
  }
  /** @param {readonly (readonly [number, number, number])[]} list @param {number} minLen @param {number} minDeg */
  const checkTriplets = (list, minLen, minDeg) => {
    for (const [a, b, c] of list) {
      if (!isJointActive(lms[a]) || !isJointActive(lms[b]) || !isJointActive(lms[c])) continue;
      if (dist(lms[a], lms[b], ar) < minLen || dist(lms[c], lms[b], ar) < minLen) continue;
      if (angleDeg(lms[a], lms[b], lms[c], ar) < minDeg) reasons.add("anomalous_angle");
    }
  };
  checkTriplets(LIMB_CHAINS, 0.15 * baseScale, minAngleDeg);
  checkTriplets(TORSO_TRIPLETS, 0.2 * baseScale, 20);
  if (
    isJointActive(lms[11]) &&
    isJointActive(lms[12]) &&
    isJointActive(lms[23]) &&
    isJointActive(lms[24])
  ) {
    const shDx = (lms[12].x - lms[11].x) * ar;
    const shDy = lms[12].y - lms[11].y;
    const hpDx = (lms[24].x - lms[23].x) * ar;
    const hpDy = lms[24].y - lms[23].y;
    const denom = Math.hypot(shDx, shDy) * Math.hypot(hpDx, hpDy);
    if (
      Math.hypot(shDx, shDy) >= 0.18 * baseScale &&
      Math.hypot(hpDx, hpDy) >= 0.18 * baseScale &&
      (shDx * hpDx + shDy * hpDy) / denom < -0.707
    ) {
      reasons.add("anomalous_angle");
    }
  }
  return Array.from(reasons);
}

/** @param {import("./types.js").JointPoint[]} lms */
function anchorCenter(lms) {
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const idx of [11, 12, 23, 24]) {
    if (!isJointActive(lms[idx])) continue;
    sx += lms[idx].x;
    sy += lms[idx].y;
    n += 1;
  }
  if (n === 0 && isJointActive(lms[0])) return { x: lms[0].x, y: lms[0].y };
  return n > 0 ? { x: sx / n, y: sy / n } : { x: 0.5, y: 0.5 };
}

/**
 * Межкадровые проверки: скачок длин костей, L/R переброс и телепортация суставов.
 * @param {import("./types.js").JointPoint[]} prev
 * @param {import("./types.js").JointPoint[]} curr
 * @param {number} prevScale
 * @param {number} currScale
 * @param {number} dtMs
 * @param {number} ar
 * @param {number} maxJump
 * @returns {import("./types.js").AnatomyRejectionReason[]}
 */
function checkTemporal(prev, curr, prevScale, currScale, dtMs, ar, maxJump) {
  /** @type {Set<import("./types.js").AnatomyRejectionReason>} */
  const reasons = new Set();
  const refScale = Math.max(MIN_SCALE, (prevScale + currScale) * 0.5);
  for (const [a, b] of BONE_PROPS) {
    if (!bothActive(prev, curr, a, b)) continue;
    const pN = dist(prev[a], prev[b], ar) / prevScale;
    const cN = dist(curr[a], curr[b], ar) / currScale;
    if (pN > 0.12 && cN > 1e-4 && Math.max(cN / pN, pN / cN) > maxJump) {
      reasons.add("bone_length_jump");
      break;
    }
  }
  for (const [l, r] of LR_PAIRS) {
    if (!bothActive(prev, curr, l, r) || dist(prev[l], prev[r], ar) <= 0.25 * refScale) continue;
    const dLL = dist(prev[l], curr[l], ar);
    const dRR = dist(prev[r], curr[r], ar);
    const dCross = dist(prev[l], curr[r], ar) + dist(prev[r], curr[l], ar);
    if (dLL > 0.22 * refScale && dRR > 0.22 * refScale && dCross < (dLL + dRR) * 0.55) {
      reasons.add("lr_swap");
      break;
    }
  }
  const pc = anchorCenter(prev);
  const cc = anchorCenter(curr);
  const maxRel = refScale * (1.35 + Math.max(0, dtMs - 33) * 0.008);
  for (const i of TELEPORT_JOINTS) {
    if (!isJointActive(prev[i]) || !isJointActive(curr[i])) continue;
    const dx = (curr[i].x - prev[i].x - (cc.x - pc.x)) * ar;
    const dy = curr[i].y - prev[i].y - (cc.y - pc.y);
    if (Math.hypot(dx, dy) > maxRel) {
      reasons.add("joint_teleport");
      break;
    }
  }
  return Array.from(reasons);
}

/** @param {import("./types.js").AnatomyRejectionReason[]} reasons @param {number[]} [masked] @returns {import("./types.js").AnatomyValidationResult} */
const rejected = (reasons, masked = []) => ({
  valid: false,
  landmarks: null,
  reasons,
  ghostJointsMasked: masked,
  recovered: false
});

/** @param {number | undefined} val @param {number} fallback @param {number} min @param {number} [max] */
const numOpt = (val, fallback, min, max = Infinity) =>
  typeof val === "number" && Number.isFinite(val) ? Math.max(min, Math.min(max, val)) : fallback;

/**
 * Создаёт чистый DOM-free анатомический валидатор скелета MediaPipe (O(1) память).
 * @param {import("./types.js").AnatomyValidatorOptions} [options]
 */
export function createAnatomyValidator(options = {}) {
  const maxGapMs = numOpt(options.maxTemporalGapMs, DEFAULT_MAX_GAP_MS, 0);
  const streakTarget = Math.round(numOpt(options.recoveryStreak, DEFAULT_RECOVERY_STREAK, 1));
  const minAngleDeg = numOpt(options.minJointAngleDeg, DEFAULT_MIN_ANGLE_DEG, 1, 89);
  const maxJump = numOpt(options.maxBoneJumpRatio, DEFAULT_MAX_BONE_JUMP, 1.2);

  /** @type {{ lms: import("./types.js").JointPoint[], scale: number, at: number } | null} */
  let prev = null;
  /** @type {{ lms: import("./types.js").JointPoint[], scale: number, at: number } | null} */
  let pending = null;
  let streak = 0;

  function reset() {
    prev = null;
    pending = null;
    streak = 0;
  }

  /**
   * Валидирует скелет MediaPipe и возвращает подробный результат фильтрации.
   * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
   * @param {number} [now]
   * @param {number} [aspect]
   * @returns {import("./types.js").AnatomyValidationResult}
   */
  function validate(landmarks, now = 0, aspect = 1) {
    if (!Array.isArray(landmarks) || landmarks.length < TOTAL_LANDMARKS)
      return rejected(["invalid_input"]);
    for (const idx of EDITABLE_JOINTS) {
      if (!isFinitePt(landmarks[idx])) return rejected(["non_finite_coords"]);
    }
    const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
    const { landmarks: cleaned, masked } = suppressGhostLimbs(landmarks);
    const baseScale = computeBaseScale(cleaned, safeAspect);
    if (!Number.isFinite(baseScale) || baseScale < MIN_SCALE)
      return rejected(["degenerate_scale"], masked);
    const staticReasons = validateStaticAnatomy(cleaned, baseScale, safeAspect, minAngleDeg);
    if (staticReasons.length > 0) return rejected(staticReasons, masked);

    const hasTime = Number.isFinite(now);
    const accept = (recovered = false) => {
      prev = { lms: cloneLandmarks(cleaned), scale: baseScale, at: hasTime ? now : 0 };
      pending = null;
      streak = 0;
      return { valid: true, landmarks: cleaned, reasons: [], ghostJointsMasked: masked, recovered };
    };
    if (!prev || !hasTime || now < prev.at || now - prev.at > maxGapMs) return accept(false);

    const temporalReasons = checkTemporal(
      prev.lms,
      cleaned,
      prev.scale,
      baseScale,
      now - prev.at,
      safeAspect,
      maxJump
    );
    if (temporalReasons.length === 0) return accept(false);

    const samePending =
      pending !== null &&
      now >= pending.at &&
      now - pending.at <= maxGapMs &&
      checkTemporal(
        pending.lms,
        cleaned,
        pending.scale,
        baseScale,
        now - pending.at,
        safeAspect,
        maxJump
      ).length === 0;
    streak = samePending ? streak + 1 : 1;
    pending = { lms: cloneLandmarks(cleaned), scale: baseScale, at: now };
    return streak >= streakTarget ? accept(true) : rejected(temporalReasons, masked);
  }

  /** @param {import("./types.js").JointPoint[] | null | undefined} lms @param {number} [now] @param {number} [aspect] */
  const filter = (lms, now = 0, aspect = 1) => validate(lms, now, aspect).landmarks;

  return { validate, filter, reset };
}
