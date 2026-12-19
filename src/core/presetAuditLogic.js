import { createAnatomyValidator } from "./anatomyValidator.js";
import { EDITABLE_JOINTS, TOTAL_LANDMARKS } from "./constants.js";
import { OVERLAY_JOINT_VISIBILITY_THRESHOLD } from "./overlayGeometryLogic.js";
import { STOCK_PHOTO_CALIBRATIONS, decodeStockPhotoLandmarks } from "./stockPhotoCatalog.js";
import { computeVisibilityMask } from "./visibilityMasking.js";

const VIS_THR = OVERLAY_JOINT_VISIBILITY_THRESHOLD;
const ASPECT_TOL = 0.002;
const COORD_EPS = 1e-4;
export const PRESET_LIVE_DRIFT_THRESHOLD = 0.035;

const CLOSEUP_FORBIDDEN = [25, 26, 27, 28];
const WAIST_FORBIDDEN = [27, 28];
const FRONT_LR_MIN_SPAN = 0.04;
const TORSO_SIGN_MIN_SPAN = 0.05;

/**
 * @typedef {{ id: string, framing?: import("./types.js").PoseFraming | string, photoUrl?: string, aspect: number, landmarks: import("./types.js").JointPoint[], autoLandmarks?: import("./types.js").JointPoint[] }} AuditableStockPose
 * @typedef {{ ok: boolean, poseId: string, violations: string[] }} SinglePoseAuditResult
 * @typedef {{ ok: boolean, checkedCount: number, violations: string[] }} CatalogAuditResult
 * @typedef {{ ok: boolean, photoUrl: string, maxDrift: number, meanDrift: number, worstJoint: number | null, lrInverted: boolean, reasons: string[] }} LivePoseDriftResult
 */

/** @param {import("./types.js").JointPoint | null | undefined} pt */
const visOf = (pt) => (pt && typeof pt.visibility === "number" ? pt.visibility : 0);

/**
 * Audits a single stock pose: 33 finite landmarks, no 0 < vis < 0.5, framing <-> visibility,
 * AI-34 static anatomy, anatomical L/R shoulder/hip convention, and exact photo aspect.
 * @param {AuditableStockPose} pose
 * @param {Readonly<Record<string, { w: number, h: number, data: string }>>} [calibrations]
 * @returns {SinglePoseAuditResult}
 */
export function auditSingleStockPose(pose, calibrations = STOCK_PHOTO_CALIBRATIONS) {
  /** @type {string[]} */
  const violations = [];
  const id = pose?.id || "<unknown>";
  const lms = pose?.landmarks;
  if (!Array.isArray(lms) || lms.length !== TOTAL_LANDMARKS) {
    return { ok: false, poseId: id, violations: [`${id}: expected ${TOTAL_LANDMARKS} landmarks`] };
  }

  for (let i = 0; i < lms.length; i += 1) {
    const pt = lms[i];
    const v = visOf(pt);
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y) || !Number.isFinite(v)) {
      violations.push(`${id}: non-finite landmark[${i}]`);
    } else if (v < 0 || v > 1) {
      violations.push(`${id}: landmark[${i}] visibility out of [0,1]: ${v}`);
    } else if (v > 0 && v < VIS_THR) {
      violations.push(`${id}: landmark[${i}] sub-threshold visibility ${v}`);
    }
  }

  const framing = pose.framing || "full";
  const forbidden =
    framing === "closeup" ? CLOSEUP_FORBIDDEN : framing === "waist" ? WAIST_FORBIDDEN : [];
  for (const j of forbidden) {
    if (visOf(lms[j]) > 0) {
      violations.push(
        `${id}: framing "${framing}" forbids visible joint ${j} (vis=${visOf(lms[j])})`
      );
    }
  }

  const validF =
    framing === "full" || framing === "waist" || framing === "closeup" ? framing : null;
  const mask = computeVisibilityMask(lms, { framing: validF, visibilityThreshold: VIS_THR });
  if (!mask.isValid) violations.push(`${id}: invalid visibility mask (${mask.activeSegmentCount})`);

  const entry = pose.photoUrl ? calibrations[pose.photoUrl] : null;
  if (!pose.photoUrl || !entry) {
    violations.push(`${id}: unknown photoUrl "${pose.photoUrl || ""}"`);
  } else if (
    !Number.isFinite(pose.aspect) ||
    Math.abs(pose.aspect - entry.w / entry.h) > ASPECT_TOL
  ) {
    violations.push(`${id}: aspect ${pose.aspect} mismatches ${entry.w}/${entry.h}`);
  }

  const ar = Number.isFinite(pose.aspect) && pose.aspect > 0 ? pose.aspect : 1;
  const anatomy = createAnatomyValidator({ minJointAngleDeg: 1 }).validate(lms, 0, ar);
  if (!anatomy.valid) violations.push(`${id}: AI-34 rejected (${anatomy.reasons.join(", ")})`);

  const [nose, lSh, rSh, lHip, rHip] = [lms[0], lms[11], lms[12], lms[23], lms[24]];
  const hasSh = visOf(lSh) >= VIS_THR && visOf(rSh) >= VIS_THR;
  if (hasSh && visOf(nose) >= VIS_THR && lSh.x - rSh.x <= -FRONT_LR_MIN_SPAN) {
    violations.push(
      `${id}: L/R shoulder inversion (11.x=${lSh.x.toFixed(3)} < 12.x=${rSh.x.toFixed(3)})`
    );
  }
  if (hasSh && visOf(lHip) >= VIS_THR && visOf(rHip) >= VIS_THR) {
    const [shDx, hipDx] = [lSh.x - rSh.x, lHip.x - rHip.x];
    if (
      Math.abs(shDx) >= TORSO_SIGN_MIN_SPAN &&
      Math.abs(hipDx) >= TORSO_SIGN_MIN_SPAN &&
      shDx * hipDx < 0
    ) {
      violations.push(`${id}: L/R twist between shoulders and hips`);
    }
  }
  return { ok: violations.length === 0, poseId: id, violations };
}

/**
 * Audits all stock poses collectively (individual invariants + shared photoUrl/framing parity).
 * @param {readonly AuditableStockPose[]} poses
 * @param {Readonly<Record<string, { w: number, h: number, data: string }>>} [calibrations]
 * @returns {CatalogAuditResult}
 */
export function auditStockPoseCatalog(poses, calibrations = STOCK_PHOTO_CALIBRATIONS) {
  /** @type {string[]} */
  const violations = [];
  /** @type {Set<string>} */
  const seenIds = new Set();
  /** @type {Map<string, AuditableStockPose>} */
  const byPhotoFraming = new Map();

  for (const pose of poses) {
    if (seenIds.has(pose.id)) violations.push(`duplicate stock pose id: "${pose.id}"`);
    seenIds.add(pose.id);
    violations.push(...auditSingleStockPose(pose, calibrations).violations);

    const key = `${pose.photoUrl || ""}::${pose.framing || "full"}`;
    const first = byPhotoFraming.get(key);
    if (!first) {
      byPhotoFraming.set(key, pose);
      continue;
    }
    if (first.landmarks?.length !== TOTAL_LANDMARKS || pose.landmarks?.length !== TOTAL_LANDMARKS)
      continue;
    for (const idx of EDITABLE_JOINTS) {
      const [a, b] = [first.landmarks[idx], pose.landmarks[idx]];
      const diff = Math.max(
        Math.abs(a.x - b.x),
        Math.abs(a.y - b.y),
        Math.abs(visOf(a) - visOf(b))
      );
      if (diff > COORD_EPS) {
        violations.push(
          `shared photo/framing mismatch (${key}): "${first.id}" vs "${pose.id}" joint ${idx}`
        );
        break;
      }
    }
  }
  return { ok: violations.length === 0, checkedCount: poses.length, violations };
}

/**
 * Compares live MediaPipe Heavy+FlipTTA landmarks against calibrated catalog entry.
 * Fails on coordinate drift > threshold, L/R shoulder inversion, or dimension mismatch.
 * @param {string} photoUrl
 * @param {import("./types.js").JointPoint[] | null | undefined} liveLandmarks
 * @param {{ w: number, h: number, data: string }} [catalogEntry]
 * @param {{ maxDriftThreshold?: number, liveW?: number, liveH?: number }} [options]
 * @returns {LivePoseDriftResult}
 */
export function compareLivePoseToCatalog(
  photoUrl,
  liveLandmarks,
  catalogEntry = STOCK_PHOTO_CALIBRATIONS[photoUrl],
  options = {}
) {
  const fail = (/** @type {string} */ msg) => ({
    ok: false,
    photoUrl,
    maxDrift: 1,
    meanDrift: 1,
    worstJoint: null,
    lrInverted: false,
    reasons: [msg]
  });
  if (!catalogEntry) return fail("missing catalog entry");
  if (!Array.isArray(liveLandmarks) || liveLandmarks.length < TOTAL_LANDMARKS) {
    return fail("live pose not detected");
  }

  const maxThr = options.maxDriftThreshold ?? PRESET_LIVE_DRIFT_THRESHOLD;
  /** @type {string[]} */
  const reasons = [];
  if (
    (typeof options.liveW === "number" && options.liveW !== catalogEntry.w) ||
    (typeof options.liveH === "number" && options.liveH !== catalogEntry.h)
  ) {
    reasons.push(
      `dimension mismatch: live ${options.liveW}x${options.liveH} vs ${catalogEntry.w}x${catalogEntry.h}`
    );
  }

  const catLms = decodeStockPhotoLandmarks(photoUrl, "full");
  let [maxDrift, sumDrift, compared] = [0, 0, 0];
  /** @type {number | null} */
  let worstJoint = null;
  for (const idx of EDITABLE_JOINTS) {
    const [c, l] = [catLms[idx], liveLandmarks[idx]];
    if (visOf(c) < VIS_THR) continue;
    if (!l || !Number.isFinite(l.x) || !Number.isFinite(l.y)) {
      reasons.push(`live missing finite joint ${idx}`);
      continue;
    }
    const d = Math.hypot(l.x - c.x, l.y - c.y);
    sumDrift += d;
    compared += 1;
    if (d > maxDrift) [maxDrift, worstJoint] = [d, idx];
  }
  if (compared < 3) reasons.push(`too few compared active joints (${compared})`);
  if (maxDrift > maxThr)
    reasons.push(`joint ${worstJoint} drift ${maxDrift.toFixed(4)} > ${maxThr}`);

  let lrInverted = false;
  const [c11, c12, l11, l12] = [catLms[11], catLms[12], liveLandmarks[11], liveLandmarks[12]];
  if (
    visOf(c11) >= VIS_THR &&
    visOf(c12) >= VIS_THR &&
    visOf(l11) >= VIS_THR &&
    visOf(l12) >= VIS_THR
  ) {
    const [cDx, lDx] = [c11.x - c12.x, l11.x - l12.x];
    if (Math.abs(cDx) >= FRONT_LR_MIN_SPAN && Math.abs(lDx) >= FRONT_LR_MIN_SPAN && cDx * lDx < 0) {
      lrInverted = true;
      reasons.push(
        `L/R shoulder inversion (catalog dx=${cDx.toFixed(3)}, live dx=${lDx.toFixed(3)})`
      );
    }
  }
  const meanDrift = compared > 0 ? sumDrift / compared : 1;
  return {
    ok: reasons.length === 0,
    photoUrl,
    maxDrift,
    meanDrift,
    worstJoint,
    lrInverted,
    reasons
  };
}
