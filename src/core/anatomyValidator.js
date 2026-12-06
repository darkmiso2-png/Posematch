import {
  MIN_SCALE,
  checkTemporal,
  computeBaseScale,
  hasPlausiblePoseCoverage,
  isFinitePt,
  suppressGhostLimbs,
  validateStaticAnatomy
} from "./anatomyChecks.js";
import { EDITABLE_JOINTS, TOTAL_LANDMARKS } from "./constants.js";
import { cloneLandmarks } from "./poseMath.js";

const DEFAULT_MAX_GAP_MS = 600;
const DEFAULT_RECOVERY_STREAK = 3;
const DEFAULT_MIN_ANGLE_DEG = 12;
const DEFAULT_MAX_BONE_JUMP = 2.4;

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
    if (!Number.isFinite(baseScale) || baseScale < MIN_SCALE || !hasPlausiblePoseCoverage(cleaned))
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
