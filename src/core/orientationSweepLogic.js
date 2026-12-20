import { createAnatomyValidator } from "./anatomyValidator.js";
import { EDITABLE_JOINTS, TOTAL_LANDMARKS } from "./constants.js";
import { clamp, isJointActive, midpoint } from "./poseMath.js";

/** @type {readonly import("./engineTypes.js").SweepAngleDeg[]} */
export const SWEEP_FALLBACK_ANGLES = [90, 270, 180];
const CLUMP_AREA_THR = 0.2;
const MICRO_AREA_THR = 0.12;
const MICRO_MAX_SPAN = 0.35;
const MIN_TORSO_LEN = 0.13;
const MIN_ARM_SEG = 0.055;
const MIN_ARM_MEAN = 0.065;
const FORESHORTENED_MIN_ANGLE_DEG = 1;
const ARM_SEG_PAIRS = [11, 13, 13, 15, 12, 14, 14, 16];

/**
 * @typedef {{ activeJoints: number, bboxW: number, bboxH: number, bboxArea: number, effectiveArea: number, maxSpan: number, torsoLength: number, meanArmLength: number, hasCollapsedTorso: boolean, hasCollapsedArms: boolean, hasCollapsedSegments: boolean, isMicroClump: boolean, isClumped: boolean }} PoseBboxMetrics
 */

/** @param {number} angleDeg @returns {import("./engineTypes.js").SweepAngleDeg} */
const normalizeSweepAngle = (angleDeg) => {
  const norm = (((Math.round(angleDeg / 90) * 90) % 360) + 360) % 360;
  return norm === 90 || norm === 180 || norm === 270 ? norm : 0;
};

/** @param {number | undefined} val @param {number} fb @param {number} min @param {number} max */
const finiteClamp = (val, fb, min, max) =>
  Number.isFinite(val) ? clamp(/** @type {number} */ (val), min, max) : fb;

/** @param {number} x @param {number} y @param {import("./engineTypes.js").SweepAngleDeg} angle @param {boolean} norm */
function rotateCoordsInverse(x, y, angle, norm) {
  const s = norm ? 1 : 0;
  if (angle === 90) return { x: y, y: s - x };
  if (angle === 180) return { x: s - x, y: s - y };
  if (angle === 270) return { x: s - y, y: x };
  return { x, y };
}

/** @param {import("./types.js").JointPoint[]} points @param {import("./engineTypes.js").SweepAngleDeg | number} angleDeg @param {boolean} normalized */
function unrotatePoints(points, angleDeg, normalized) {
  const angle = normalizeSweepAngle(angleDeg);
  const fb = normalized ? 0.5 : 0;
  return points.map((pt) => {
    const sx = Number.isFinite(pt?.x) ? /** @type {number} */ (pt.x) : fb;
    const sy = Number.isFinite(pt?.y) ? /** @type {number} */ (pt.y) : fb;
    const { x, y } = rotateCoordsInverse(sx, sy, angle, normalized);
    return {
      x: normalized ? clamp(x, 0, 1) : x,
      y: normalized ? clamp(y, 0, 1) : y,
      z: Number.isFinite(pt?.z) ? /** @type {number} */ (pt.z) : 0,
      visibility: finiteClamp(pt?.visibility, 1, 0, 1)
    };
  });
}

/**
 * Возвращает нормализованные landmarks [0..1] с повёрнутого холста в систему координат оригинала.
 * @param {import("./types.js").JointPoint[]} landmarks
 * @param {import("./engineTypes.js").SweepAngleDeg | number} angleDeg
 * @returns {import("./types.js").JointPoint[]}
 */
export function unrotateLandmarks(landmarks, angleDeg) {
  return Array.isArray(landmarks) ? unrotatePoints(landmarks, angleDeg, true) : [];
}

/**
 * Возвращает 3D worldLandmarks из повёрнутой системы координат в исходную (вокруг таза).
 * @param {import("./types.js").JointPoint[] | null | undefined} worldLandmarks
 * @param {import("./engineTypes.js").SweepAngleDeg | number} angleDeg
 * @returns {import("./types.js").JointPoint[] | null}
 */
export function unrotateWorldLandmarks(worldLandmarks, angleDeg) {
  return Array.isArray(worldLandmarks) && worldLandmarks.length > 0
    ? unrotatePoints(worldLandmarks, angleDeg, false)
    : null;
}

/** @param {{ x: number, y: number }} a @param {{ x: number, y: number }} b @param {number} ar */
const isoDist = (a, b, ar) =>
  Math.hypot((b.x - a.x) * (ar >= 1 ? ar : 1), (b.y - a.y) * (ar >= 1 ? 1 : 1 / ar));

/** @param {import("./types.js").JointPoint[]} lms @param {number} ar */
function measureTorso(lms, ar) {
  const [lSh, rSh, lHip, rHip] = [11, 12, 23, 24].map((i) =>
    isJointActive(lms[i]) ? lms[i] : null
  );
  if (lSh && rSh && (lHip || rHip)) {
    const hip = /** @type {import("./types.js").JointPoint} */ (lHip || rHip);
    return {
      hasTorso: true,
      len: isoDist(midpoint(lSh, rSh), lHip && rHip ? midpoint(lHip, rHip) : hip, ar)
    };
  }
  if (lSh && lHip) return { hasTorso: true, len: isoDist(lSh, lHip, ar) };
  if (rSh && rHip) return { hasTorso: true, len: isoDist(rSh, rHip, ar) };
  return { hasTorso: false, len: 0 };
}

/**
 * Вычисляет aspect-aware метрики bbox и схлопывания торса/рук для анти-комка (BUG-69).
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @param {number} [aspect]
 * @returns {PoseBboxMetrics}
 */
export function computePoseBboxMetrics(landmarks, aspect = 1) {
  const ar = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const hasPose = Array.isArray(landmarks) && landmarks.length >= TOTAL_LANDMARKS;
  const lms = hasPose ? /** @type {import("./types.js").JointPoint[]} */ (landmarks) : [];
  let [minX, maxX, minY, maxY, activeJoints] = [Infinity, -Infinity, Infinity, -Infinity, 0];
  for (const idx of EDITABLE_JOINTS) {
    const pt = lms[idx];
    if (!isJointActive(pt) || !Number.isFinite(pt?.x) || !Number.isFinite(pt?.y)) continue;
    const [x, y] = [clamp(pt.x, 0, 1), clamp(pt.y, 0, 1)];
    activeJoints += 1;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const [bboxW, bboxH] = activeJoints > 0 ? [maxX - minX, maxY - minY] : [0, 0];
  const bboxArea = bboxW * bboxH;
  const maxSpan = Math.max(bboxW, bboxH);
  const effectiveArea =
    Math.min(1, bboxW * Math.max(1, ar)) * Math.min(1, bboxH * Math.max(1, 1 / ar));
  const torso = hasPose ? measureTorso(lms, ar) : { hasTorso: false, len: 0 };
  let [activeArms, collapsedArms, armSum] = [0, 0, 0];
  for (let i = 0; hasPose && i < ARM_SEG_PAIRS.length; i += 2) {
    const [a, b] = [lms[ARM_SEG_PAIRS[i]], lms[ARM_SEG_PAIRS[i + 1]]];
    if (!isJointActive(a) || !isJointActive(b)) continue;
    const len = isoDist(a, b, ar);
    activeArms += 1;
    armSum += len;
    if (len < MIN_ARM_SEG) collapsedArms += 1;
  }
  const meanArmLength = activeArms > 0 ? armSum / activeArms : 0;
  const hasCollapsedTorso = torso.hasTorso && torso.len < MIN_TORSO_LEN;
  const hasCollapsedArms =
    activeArms >= 2 &&
    (meanArmLength < MIN_ARM_MEAN || collapsedArms >= 2 || collapsedArms / activeArms >= 0.5);
  const hasCollapsedSegments = hasCollapsedTorso || hasCollapsedArms;
  const isMicroClump = bboxArea < MICRO_AREA_THR && maxSpan < MICRO_MAX_SPAN;
  const isClumped = isMicroClump || (bboxArea < CLUMP_AREA_THR && hasCollapsedSegments);
  return {
    activeJoints,
    bboxW,
    bboxH,
    bboxArea,
    effectiveArea,
    maxSpan,
    torsoLength: torso.len,
    meanArmLength,
    hasCollapsedTorso,
    hasCollapsedArms,
    hasCollapsedSegments,
    isMicroClump,
    isClumped
  };
}

/**
 * Определяет, скомкала ли нейросеть точки в тесный комок (анти-комок BUG-69).
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @param {number} [aspect]
 * @returns {boolean}
 */
export function isClumpedPose(landmarks, aspect = 1) {
  return computePoseBboxMetrics(landmarks, aspect).isClumped;
}

/** @param {PoseBboxMetrics} m */
function computeBboxQuality(m) {
  const areaScore =
    m.bboxArea < CLUMP_AREA_THR
      ? 0.15 + 0.65 * clamp(m.bboxArea / CLUMP_AREA_THR, 0, 1)
      : 0.8 + 0.2 * clamp((m.bboxArea - CLUMP_AREA_THR) / 0.3, 0, 1);
  const pen =
    (m.hasCollapsedTorso ? 0.45 : 1) *
    (m.hasCollapsedArms ? 0.65 : 1) *
    (m.isMicroClump ? 0.35 : 1);
  return clamp(areaScore * pen, 0.05, 1);
}

/** Проверяет анатомию и анти-комок на статике (`minJointAngleDeg` можно ослабить только для 2D-ракурса на финальном фолбэке). @param {import("./types.js").JointPoint[] | null | undefined} landmarks @param {number} [aspect] @param {number} [minJointAngleDeg] */
export function isPoseValidForStaticImage(landmarks, aspect = 1, minJointAngleDeg) {
  if (!Array.isArray(landmarks) || landmarks.length < TOTAL_LANDMARKS) return false;
  const ar = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const res = createAnatomyValidator(
    minJointAngleDeg !== undefined ? { minJointAngleDeg } : undefined
  ).validate(landmarks, 0, ar);
  return Boolean(res.valid && res.landmarks && !isClumpedPose(res.landmarks, ar));
}

/** @param {import("./types.js").JointPoint[] | null | undefined} landmarks @param {number} [aspect] */
export const isForeshortenedStaticPose = (landmarks, aspect = 1) =>
  isPoseValidForStaticImage(landmarks, aspect, FORESHORTENED_MIN_ANGLE_DEG);

/**
 * Оценивает кандидата Orientation Sweep по формуле visibility × bboxQuality × AI-34 (BUG-69).
 * @param {import("./engineTypes.js").SweepCandidateInput | null | undefined} candidate
 * @param {number} [aspect]
 * @returns {import("./engineTypes.js").ScoredSweepCandidate | null}
 */
export function scoreSweepCandidate(candidate, aspect = 1) {
  if (!candidate?.landmarks || candidate.landmarks.length < TOTAL_LANDMARKS) return null;
  const angleDeg = normalizeSweepAngle(candidate.angleDeg);
  const shadowBoosted = Boolean(candidate.shadowBoosted);
  const ar = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const unrotated = unrotateLandmarks(candidate.landmarks, angleDeg);
  const validation = createAnatomyValidator().validate(unrotated, 0, ar);
  const landmarks = validation.valid && validation.landmarks ? validation.landmarks : unrotated;
  const metrics = computePoseBboxMetrics(landmarks, ar);
  const anatomyValid = validation.valid && !metrics.isClumped;
  let [activeJoints, visSum] = [0, 0];
  for (const idx of EDITABLE_JOINTS) {
    visSum += finiteClamp(landmarks[idx]?.visibility, 1, 0, 1);
    if (isJointActive(landmarks[idx])) activeJoints += 1;
  }
  const meanVisibility = visSum / EDITABLE_JOINTS.length;
  const visScore = meanVisibility * (0.4 + 0.6 * (activeJoints / EDITABLE_JOINTS.length));
  const ai34 = validation.valid
    ? Math.max(0.7, 1 - validation.ghostJointsMasked.length * 0.04)
    : 0.25;
  const score =
    (anatomyValid ? 1000 : 0) +
    visScore * computeBboxQuality(metrics) * ai34 * 100 -
    (angleDeg === 0 ? 0 : 0.5) -
    (shadowBoosted ? 0.25 : 0);
  return {
    angleDeg,
    shadowBoosted,
    landmarks,
    worldLandmarks: unrotateWorldLandmarks(candidate.worldLandmarks, angleDeg),
    anatomyValid,
    activeJoints,
    meanVisibility,
    score
  };
}

/**
 * Выбирает лучшего кандидата среди нескольких ориентаций (приоритет валидному скелету).
 * @param {readonly (import("./engineTypes.js").SweepCandidateInput | import("./engineTypes.js").ScoredSweepCandidate | null | undefined)[]} candidates
 * @param {number} [aspect]
 * @returns {import("./engineTypes.js").ScoredSweepCandidate | null}
 */
export function selectBestSweepCandidate(candidates, aspect = 1) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  /** @type {import("./engineTypes.js").ScoredSweepCandidate | null} */
  let best = null;
  for (const item of candidates) {
    if (!item) continue;
    const scored =
      "score" in item && typeof item.score === "number" && "anatomyValid" in item
        ? /** @type {import("./engineTypes.js").ScoredSweepCandidate} */ (item)
        : scoreSweepCandidate(item, aspect);
    if (scored && (!best || scored.score > best.score)) best = scored;
  }
  return best;
}

/**
 * Строит 256-элементную LUT-таблицу мягкого Shadow Boost с защитой светов от пересвета.
 * @param {import("./engineTypes.js").ShadowBoostOptions} [options]
 * @returns {Uint8Array}
 */
export function buildShadowBoostLut(options = {}) {
  const gamma = finiteClamp(options.gamma, 0.72, 0.35, 1.5);
  const shadowLift = finiteClamp(options.shadowLift, 0.08, 0, 0.35);
  const guard = finiteClamp(options.highlightGuard, 0.78, 0.5, 0.98);
  const span = Math.max(0.02, 1 - guard);
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    const lifted = Math.pow(t, gamma) + shadowLift * Math.pow(1 - t, 2);
    let out = lifted;
    if (t > guard) {
      const f = clamp((t - guard) / span, 0, 1);
      const s = f * f * (3 - 2 * f);
      out = lifted * (1 - s) + t * s;
    }
    lut[i] = Math.round(clamp(out, 0, 1) * 255);
  }
  return lut;
}

/**
 * Применяет LUT Shadow Boost к RGB-каналам буфера RGBA (альфа-канал не изменяется, защита от NaN).
 * @param {Uint8ClampedArray | Uint8Array | number[]} rgba
 * @param {import("./engineTypes.js").ShadowBoostOptions} [options]
 * @returns {Uint8ClampedArray | Uint8Array | number[]}
 */
export function applyShadowBoostToRgba(rgba, options = {}) {
  if (!rgba || typeof rgba.length !== "number" || rgba.length < 4) return rgba;
  const lut = buildShadowBoostLut(options);
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const raw = rgba[i + c];
      rgba[i + c] = lut[Number.isFinite(raw) ? Math.round(clamp(raw, 0, 255)) : 0];
    }
  }
  return rgba;
}
