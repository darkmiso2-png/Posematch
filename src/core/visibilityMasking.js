import { BONE_CONNECTIONS, EDITABLE_JOINTS, JOINT_VISIBILITY_THRESHOLD } from "./constants.js";

const DEFAULT_BOUNDS_MARGIN = 0;
const MAX_BOUNDS_MARGIN = 0.25;
const DEFAULT_MIN_ACTIVE_SEGMENTS = 2;

/** @type {Readonly<Record<import("./types.js").PoseFraming, ReadonlySet<number>>>} */
const FRAMING_EXCLUDED_JOINTS = {
  full: new Set(),
  waist: new Set([25, 26, 27, 28]),
  closeup: new Set([13, 14, 15, 16, 23, 24, 25, 26, 27, 28])
};

const LEG_SEGMENTS = ["left_thigh", "right_thigh", "left_shin", "right_shin"];
const TORSO_SEGMENTS = ["left_torso", "right_torso", "hip_line", "torso_spine"];
const ARM_SEGMENTS = ["left_upper_arm", "right_upper_arm", "left_forearm", "right_forearm"];

/**
 * Видим ли сустав: конечные координаты в кадре и `visibility` не ниже порога.
 * @param {import("./types.js").JointPoint | null | undefined} pt
 * @param {number} [visibilityThreshold]
 * @param {number} [boundsMargin]
 * @returns {boolean}
 */
export function isLandmarkVisibleInFrame(
  pt,
  visibilityThreshold = JOINT_VISIBILITY_THRESHOLD,
  boundsMargin = DEFAULT_BOUNDS_MARGIN
) {
  if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
  const vis = pt.visibility === undefined ? 1 : pt.visibility;
  if (!Number.isFinite(vis) || vis < visibilityThreshold) return false;
  return (
    pt.x >= -boundsMargin &&
    pt.x <= 1 + boundsMargin &&
    pt.y >= -boundsMargin &&
    pt.y <= 1 + boundsMargin
  );
}

/**
 * @param {unknown} v
 * @param {number} fallback
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
const finiteOr = (v, fallback, min, max) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;

/**
 * Классификация видимой зоны и эффективной крупности плана.
 * @param {ReadonlySet<string>} segs
 * @param {boolean} isValid
 * @param {import("./types.js").PoseFraming | null} framing
 * @returns {{ detectedZone: import("./engineTypes.js").VisibilityZone, effectiveFraming: import("./types.js").PoseFraming }}
 */
function classifyZone(segs, isValid, framing) {
  const hasLegs = LEG_SEGMENTS.some((id) => segs.has(id));
  const hasTorso = TORSO_SEGMENTS.some((id) => segs.has(id));
  const hasArms = ARM_SEGMENTS.some((id) => segs.has(id));
  const hasUpper = segs.has("shoulder_line") || segs.has("head_neck");

  /** @type {import("./engineTypes.js").VisibilityZone} */
  let detectedZone = "partial";
  if (!isValid) detectedZone = "none";
  else if (hasLegs && hasTorso && hasUpper) detectedZone = "full";
  else if (
    !hasLegs &&
    hasUpper &&
    ((hasTorso && hasArms) || (framing === "waist" && (hasTorso || hasArms)))
  ) {
    detectedZone = "waist";
  } else if (!hasLegs && !hasTorso && !hasArms && hasUpper) detectedZone = "closeup";

  /** @type {import("./types.js").PoseFraming} */
  let effectiveFraming = "closeup";
  if (framing === "closeup" || detectedZone === "closeup") effectiveFraming = "closeup";
  else if (framing === "waist" || (!hasLegs && (hasTorso || hasArms))) effectiveFraming = "waist";
  else if (hasLegs) effectiveFraming = "full";
  return { detectedZone, effectiveFraming };
}

/**
 * Автоматически вычисляет маску видимости по эталонным точкам: какие суставы и сегменты
 * участвуют в оценке (полный рост, по пояс, портрет, произвольная частичная видимость).
 * @param {import("./types.js").JointPoint[] | null | undefined} refLandmarks
 * @param {import("./engineTypes.js").VisibilityMaskOptions} [options]
 * @returns {import("./engineTypes.js").VisibilityMask}
 */
export function computeVisibilityMask(refLandmarks, options = {}) {
  const visThreshold = finiteOr(options.visibilityThreshold, JOINT_VISIBILITY_THRESHOLD, 0, 1);
  const margin = finiteOr(options.boundsMargin, DEFAULT_BOUNDS_MARGIN, 0, MAX_BOUNDS_MARGIN);
  const minSegments = Math.round(
    finiteOr(options.minActiveSegments, DEFAULT_MIN_ACTIVE_SEGMENTS, 1, 99)
  );
  const framing =
    options.framing === "full" || options.framing === "waist" || options.framing === "closeup"
      ? options.framing
      : null;
  const excluded = FRAMING_EXCLUDED_JOINTS[framing || "full"];

  /** @type {Set<number>} */
  const joints = new Set();
  if (Array.isArray(refLandmarks)) {
    for (const idx of EDITABLE_JOINTS) {
      if (!excluded.has(idx) && isLandmarkVisibleInFrame(refLandmarks[idx], visThreshold, margin)) {
        joints.add(idx);
      }
    }
  }

  /** @type {Set<string>} */
  const segments = new Set();
  /** @type {Record<import("./types.js").SegmentGroup, boolean>} */
  const groups = { shoulders: false, elbows: false, torso: false, head: false, hips: false };
  for (const b of BONE_CONNECTIONS) {
    if (joints.has(b.a) && joints.has(b.b)) {
      segments.add(b.id);
      groups[b.group] = true;
    }
  }
  if (joints.has(0) && joints.has(11) && joints.has(12)) {
    segments.add("head_neck");
    groups.head = true;
  }
  if (joints.has(11) && joints.has(12) && joints.has(23) && joints.has(24)) {
    segments.add("torso_spine");
    groups.torso = true;
  }

  const isValid = segments.size >= minSegments;
  /** @type {Record<string, number>} */
  const weights = {};
  if (isValid) {
    for (const id of segments) weights[id] = 1 / segments.size;
  }
  const { detectedZone, effectiveFraming } = classifyZone(segments, isValid, framing);

  return {
    activeJoints: joints,
    activeSegments: segments,
    segmentWeights: Object.freeze(weights),
    activeGroups: Object.freeze(groups),
    detectedZone,
    effectiveFraming,
    activeJointCount: joints.size,
    activeSegmentCount: segments.size,
    isValid
  };
}
