import { EDITABLE_JOINTS, LR_SWAP_PAIRS, TOTAL_LANDMARKS } from "./constants.js";
import {
  isPoseValidForStaticImage,
  scoreSweepCandidate,
  selectBestSweepCandidate
} from "./orientationSweepLogic.js";
import { clamp, cloneLandmarks, isJointActive } from "./poseMath.js";

const FLIP_TTA_OUTLIER_DIST = 0.25;
const WORLD_OUTLIER_DIST = 0.35;
const EDITABLE_LR = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

/**
 * @typedef {import("./types.js").JointPoint} JointPoint
 * @typedef {{ force?: boolean, aspect?: number }} FlipTtaDecisionOptions
 * @typedef {{ landmarks: JointPoint[] | null, source: "merged" | "orig" | "flipped" | "none", outlierJoints: number[], anatomyValid: boolean }} FlipTtaMergeResult
 */

/** @param {number | undefined} v @param {number} fb */
const num = (v, fb) => (Number.isFinite(v) ? /** @type {number} */ (v) : fb);
/** @param {JointPoint[] | null | undefined} arr */
const isFullPose = (arr) => Array.isArray(arr) && arr.length >= TOTAL_LANDMARKS;
/** @param {JointPoint[]} arr */
const swapLr = (arr) => {
  for (const [a, b] of LR_SWAP_PAIRS) {
    if (a < arr.length && b < arr.length) [arr[a], arr[b]] = [arr[b], arr[a]];
  }
  return arr;
};
/** @param {JointPoint | undefined} pt @param {boolean} norm */
const cleanPt = (pt, norm) => {
  const fb = norm ? 0.5 : 0;
  return {
    x: norm ? clamp(num(pt?.x, fb), 0, 1) : num(pt?.x, fb),
    y: norm ? clamp(num(pt?.y, fb), 0, 1) : num(pt?.y, fb),
    z: num(pt?.z, 0),
    visibility: clamp(num(pt?.visibility, 1), 0, 1)
  };
};
/** @param {JointPoint[] | null} landmarks @param {"merged" | "orig" | "flipped" | "none"} source @param {boolean} anatomyValid @param {number[]} [outlierJoints] @returns {FlipTtaMergeResult} */
const mkRes = (landmarks, source, anatomyValid, outlierJoints = []) => ({
  landmarks,
  source,
  outlierJoints,
  anatomyValid
});

/** @param {JointPoint[] | null | undefined} landmarks @returns {JointPoint[]} */
export function unflipLandmarks(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length === 0) return [];
  return swapLr(
    landmarks.map((pt) => {
      const p = cleanPt(pt, true);
      return { ...p, x: clamp(1 - p.x, 0, 1) };
    })
  );
}

/** @param {JointPoint[] | null | undefined} worldLandmarks @returns {JointPoint[] | null} */
export function unflipWorldLandmarks(worldLandmarks) {
  if (!Array.isArray(worldLandmarks) || worldLandmarks.length === 0) return null;
  return swapLr(
    worldLandmarks.map((pt) => {
      const p = cleanPt(pt, false);
      return { ...p, x: p.x === 0 ? 0 : -p.x };
    })
  );
}

/** @param {JointPoint[] | null | undefined} landmarks @param {FlipTtaDecisionOptions} [options] @returns {boolean} */
export function shouldRunFlipTta(landmarks, options = {}) {
  if (options?.force || !isFullPose(landmarks)) return true;
  const lms = /** @type {JointPoint[]} */ (landmarks);
  const ar = num(options?.aspect, 1) > 0 ? num(options?.aspect, 1) : 1;
  if (!isPoseValidForStaticImage(lms, ar)) return true;
  let [visSum, minVis, lowCount] = [0, 1, 0];
  for (const idx of EDITABLE_JOINTS) {
    const v = clamp(num(lms[idx]?.visibility, 1), 0, 1);
    visSum += v;
    if (v < 0.72) lowCount += 1;
    if (isJointActive(lms[idx]) && v < minVis) minVis = v;
  }
  if (visSum / EDITABLE_JOINTS.length < 0.85 || minVis < 0.65 || lowCount >= 2) return true;
  if (isJointActive(lms[11]) && isJointActive(lms[12]) && Math.abs(lms[11].x - lms[12].x) < 0.14)
    return true;
  for (let i = 0; i < EDITABLE_LR.length; i += 2) {
    const lv = clamp(num(lms[EDITABLE_LR[i]]?.visibility, 1), 0, 1);
    const rv = clamp(num(lms[EDITABLE_LR[i + 1]]?.visibility, 1), 0, 1);
    if (Math.abs(lv - rv) >= 0.25) return true;
  }
  return false;
}

/** @param {JointPoint} a @param {JointPoint} b @param {boolean} norm @param {boolean} forceOut */
function mergeJointPair(a, b, norm, forceOut) {
  const [pa, pb] = [cleanPt(a, norm), cleanPt(b, norm)];
  const aOn = isJointActive(a);
  if (aOn !== isJointActive(b)) return { point: aOn ? pa : pb, isOutlier: false };
  const thr = norm ? FLIP_TTA_OUTLIER_DIST : WORLD_OUTLIER_DIST;
  const isOutlier = forceOut || Math.hypot(pb.x - pa.x, pb.y - pa.y) > thr;
  const sumW = pa.visibility + pb.visibility;
  if (isOutlier || sumW <= 1e-6) {
    return { point: pa.visibility >= pb.visibility ? pa : pb, isOutlier };
  }
  const [wa, wb] = [pa.visibility / sumW, pb.visibility / sumW];
  const [mx, my] = [pa.x * wa + pb.x * wb, pa.y * wa + pb.y * wb];
  return {
    point: {
      x: norm ? clamp(mx, 0, 1) : mx,
      y: norm ? clamp(my, 0, 1) : my,
      z: pa.z * wa + pb.z * wb,
      visibility: clamp((pa.visibility + pb.visibility) * 0.5, 0, 1)
    },
    isOutlier: false
  };
}

/** @param {JointPoint[] | null | undefined} origPose @param {JointPoint[] | null | undefined} unflippedPose @param {number} [aspect] @returns {FlipTtaMergeResult} */
export function mergeFlipTtaLandmarks(origPose, unflippedPose, aspect = 1) {
  const ar = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const [hasOrig, hasFlip] = [isFullPose(origPose), isFullPose(unflippedPose)];
  if (!hasOrig && !hasFlip) return mkRes(null, "none", false);
  const orig = /** @type {JointPoint[]} */ (origPose);
  const flip = /** @type {JointPoint[]} */ (unflippedPose);
  if (!hasFlip) return mkRes(cloneLandmarks(orig), "orig", isPoseValidForStaticImage(orig, ar));
  if (!hasOrig) return mkRes(cloneLandmarks(flip), "flipped", isPoseValidForStaticImage(flip, ar));
  /** @param {JointPoint[]} lms */
  const score0 = (lms) =>
    scoreSweepCandidate({ angleDeg: 0, shadowBoosted: false, landmarks: lms }, ar);
  const [origSc, flipSc] = [score0(orig), score0(flip)];
  if (origSc?.anatomyValid !== flipSc?.anatomyValid) {
    const win = /** @type {NonNullable<typeof origSc>} */ (origSc?.anatomyValid ? origSc : flipSc);
    return mkRes(cloneLandmarks(win.landmarks), origSc?.anatomyValid ? "orig" : "flipped", true);
  }
  /** @type {JointPoint[]} */
  const merged = [];
  /** @type {number[]} */
  const outliers = [];
  for (let i = 0; i < TOTAL_LANDMARKS; i += 1) {
    const r = mergeJointPair(orig[i], flip[i], true, false);
    merged.push(r.point);
    if (r.isOutlier) outliers.push(i);
  }
  const mSc = score0(merged);
  if (mSc?.anatomyValid) return mkRes(mSc.landmarks, "merged", true, outliers);
  const best = selectBestSweepCandidate([origSc, flipSc], ar);
  const pickFlip = Boolean(best && best === flipSc);
  const fb = pickFlip ? flipSc : origSc;
  return mkRes(
    cloneLandmarks(fb ? fb.landmarks : orig),
    pickFlip ? "flipped" : "orig",
    Boolean(fb?.anatomyValid),
    outliers
  );
}

/** @param {JointPoint[] | null | undefined} origWorld @param {JointPoint[] | null | undefined} unflippedWorld @param {readonly number[]} [outlierJoints] @returns {JointPoint[] | null} */
export function mergeFlipTtaWorldLandmarks(origWorld, unflippedWorld, outlierJoints = []) {
  const aList = Array.isArray(origWorld) && origWorld.length > 0 ? origWorld : null;
  const bList = Array.isArray(unflippedWorld) && unflippedWorld.length > 0 ? unflippedWorld : null;
  if (!aList && !bList) return null;
  if (!bList) return cloneLandmarks(/** @type {JointPoint[]} */ (aList));
  if (!aList) return cloneLandmarks(bList);
  const outliers = new Set(outlierJoints);
  const len = Math.min(aList.length, bList.length);
  return Array.from(
    { length: len },
    (_, i) => mergeJointPair(aList[i], bList[i], false, outliers.has(i)).point
  );
}
