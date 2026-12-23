/** DOM-free helpers for stock pose audit: faceData, L/R convention, and live dimensions. */
import { sanitizeFaceReferencePose } from "./waveBSanitizerHelpers.js";

const FRONT_LR_MIN_SPAN = 0.04;
const TORSO_SIGN_MIN_SPAN = 0.05;

/** @param {import("./types.js").JointPoint | null | undefined} pt */
const visOf = (pt) => (pt && typeof pt.visibility === "number" ? pt.visibility : 0);

/**
 * Validates that a face-mode stock pose carries a real auto-detected `FaceReferencePose`.
 * Checks `autoDetected === false` before `sanitizeFaceReferencePose` (`undefined` -> `true`).
 * @param {string} poseId
 * @param {unknown} rawFaceData
 * @returns {string[]}
 */
export function validateStockFaceData(poseId, rawFaceData) {
  if (!rawFaceData || typeof rawFaceData !== "object" || Array.isArray(rawFaceData)) {
    return [`${poseId}: face pose requires valid faceData`];
  }
  const rawObj = /** @type {Record<string, unknown>} */ (rawFaceData);
  if (rawObj.autoDetected === false) {
    return [`${poseId}: face pose requires autoDetected faceData`];
  }
  const clean = sanitizeFaceReferencePose(rawFaceData);
  return !clean || clean.autoDetected === false ? [`${poseId}: invalid faceData snapshot`] : [];
}

/**
 * Checks anatomical L/R shoulder/hip convention (skips frontal `11.x < 12.x` only on `isBackView`).
 * @param {string} poseId
 * @param {readonly import("./types.js").JointPoint[]} lms
 * @param {number} visThr
 * @param {boolean} isBackView
 * @returns {string[]}
 */
export function checkStockLrConvention(poseId, lms, visThr, isBackView) {
  /** @type {string[]} */
  const violations = [];
  const [nose, lSh, rSh, lHip, rHip] = [lms[0], lms[11], lms[12], lms[23], lms[24]];
  const hasSh = visOf(lSh) >= visThr && visOf(rSh) >= visThr;
  if (!isBackView && hasSh && visOf(nose) >= visThr && lSh.x - rSh.x <= -FRONT_LR_MIN_SPAN) {
    violations.push(
      `${poseId}: L/R shoulder inversion (11.x=${lSh.x.toFixed(3)} < 12.x=${rSh.x.toFixed(3)})`
    );
  }
  if (hasSh && visOf(lHip) >= visThr && visOf(rHip) >= visThr) {
    const [shDx, hipDx] = [lSh.x - rSh.x, lHip.x - rHip.x];
    if (
      Math.abs(shDx) >= TORSO_SIGN_MIN_SPAN &&
      Math.abs(hipDx) >= TORSO_SIGN_MIN_SPAN &&
      shDx * hipDx < 0
    ) {
      violations.push(`${poseId}: L/R twist between shoulders and hips`);
    }
  }
  return violations;
}

/**
 * Checks optional live dimensions against calibrated catalog `w x h`.
 * @param {{ readonly w: number, readonly h: number }} catalogEntry
 * @param {{ liveW?: number, liveH?: number }} [options]
 * @returns {string[]}
 */
export function checkLiveDimensions(catalogEntry, options = {}) {
  if (
    (typeof options.liveW === "number" && options.liveW !== catalogEntry.w) ||
    (typeof options.liveH === "number" && options.liveH !== catalogEntry.h)
  ) {
    return [
      `dimension mismatch: live ${options.liveW}x${options.liveH} vs ${catalogEntry.w}x${catalogEntry.h}`
    ];
  }
  return [];
}
