import { createAnatomyValidator } from "./anatomyValidator.js";
import { EDITABLE_JOINTS, TOTAL_LANDMARKS } from "./constants.js";
import { clamp, isJointActive } from "./poseMath.js";

/** @type {readonly import("./engineTypes.js").SweepAngleDeg[]} */
export const SWEEP_FALLBACK_ANGLES = [90, 270, 180];

/** @param {number} angleDeg @returns {import("./engineTypes.js").SweepAngleDeg} */
function normalizeSweepAngle(angleDeg) {
  const norm = (((Math.round(angleDeg / 90) * 90) % 360) + 360) % 360;
  return norm === 90 || norm === 180 || norm === 270 ? norm : 0;
}

/** @param {number | undefined} val @param {number} fallback @param {number} min @param {number} max */
const finiteClamp = (val, fallback, min, max) =>
  Number.isFinite(val) ? clamp(/** @type {number} */ (val), min, max) : fallback;

/**
 * Обратный поворот пары координат (x, y) из кадра, повёрнутого по часовой стрелке на 0/90/180/270°.
 * @param {number} x
 * @param {number} y
 * @param {import("./engineTypes.js").SweepAngleDeg} angle
 * @param {boolean} normalized - true для [0..1], false для worldLandmarks относительно центра таза
 */
function rotateCoordsInverse(x, y, angle, normalized) {
  const shift = normalized ? 1 : 0;
  if (angle === 90) return { x: y, y: shift - x };
  if (angle === 180) return { x: shift - x, y: shift - y };
  if (angle === 270) return { x: shift - y, y: x };
  return { x, y };
}

/**
 * Возвращает нормализованные landmarks [0..1] с повёрнутого холста в систему координат оригинала.
 * @param {import("./types.js").JointPoint[]} landmarks
 * @param {import("./engineTypes.js").SweepAngleDeg | number} angleDeg
 * @returns {import("./types.js").JointPoint[]}
 */
export function unrotateLandmarks(landmarks, angleDeg) {
  if (!Array.isArray(landmarks)) return [];
  const angle = normalizeSweepAngle(angleDeg);
  return landmarks.map((pt) => {
    const sx = Number.isFinite(pt?.x) ? /** @type {number} */ (pt.x) : 0.5;
    const sy = Number.isFinite(pt?.y) ? /** @type {number} */ (pt.y) : 0.5;
    const { x, y } = rotateCoordsInverse(sx, sy, angle, true);
    return {
      x: clamp(x, 0, 1),
      y: clamp(y, 0, 1),
      z: Number.isFinite(pt?.z) ? /** @type {number} */ (pt.z) : 0,
      visibility: finiteClamp(pt?.visibility, 1, 0, 1)
    };
  });
}

/**
 * Возвращает 3D worldLandmarks из повёрнутой системы координат в исходную (вокруг таза).
 * @param {import("./types.js").JointPoint[] | null | undefined} worldLandmarks
 * @param {import("./engineTypes.js").SweepAngleDeg | number} angleDeg
 * @returns {import("./types.js").JointPoint[] | null}
 */
export function unrotateWorldLandmarks(worldLandmarks, angleDeg) {
  if (!Array.isArray(worldLandmarks) || worldLandmarks.length === 0) return null;
  const angle = normalizeSweepAngle(angleDeg);
  return worldLandmarks.map((pt) => {
    const sx = Number.isFinite(pt?.x) ? /** @type {number} */ (pt.x) : 0;
    const sy = Number.isFinite(pt?.y) ? /** @type {number} */ (pt.y) : 0;
    const { x, y } = rotateCoordsInverse(sx, sy, angle, false);
    return {
      x,
      y,
      z: Number.isFinite(pt?.z) ? /** @type {number} */ (pt.z) : 0,
      visibility: finiteClamp(pt?.visibility, 1, 0, 1)
    };
  });
}

/**
 * Проверяет анатомическую валидность статичного скелета в системе координат оригинала.
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @param {number} [aspect]
 * @returns {boolean}
 */
export function isPoseValidForStaticImage(landmarks, aspect = 1) {
  if (!Array.isArray(landmarks) || landmarks.length < TOTAL_LANDMARKS) return false;
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  return createAnatomyValidator().validate(landmarks, 0, safeAspect).valid;
}

/** @param {import("./types.js").JointPoint[]} landmarks */
function computeJointVisibilityStats(landmarks) {
  let activeJoints = 0;
  let visSum = 0;
  for (const idx of EDITABLE_JOINTS) {
    const pt = landmarks[idx];
    visSum += finiteClamp(pt?.visibility, 1, 0, 1);
    if (isJointActive(pt)) activeJoints += 1;
  }
  return { activeJoints, meanVisibility: visSum / EDITABLE_JOINTS.length };
}

/**
 * Оценивает кандидата Orientation Sweep (обратный поворот + проверка анатомическим валидатором).
 * @param {import("./engineTypes.js").SweepCandidateInput | null | undefined} candidate
 * @param {number} [aspect]
 * @returns {import("./engineTypes.js").ScoredSweepCandidate | null}
 */
export function scoreSweepCandidate(candidate, aspect = 1) {
  if (
    !candidate ||
    !Array.isArray(candidate.landmarks) ||
    candidate.landmarks.length < TOTAL_LANDMARKS
  ) {
    return null;
  }
  const angleDeg = normalizeSweepAngle(candidate.angleDeg);
  const shadowBoosted = Boolean(candidate.shadowBoosted);
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const unrotated = unrotateLandmarks(candidate.landmarks, angleDeg);
  const validation = createAnatomyValidator().validate(unrotated, 0, safeAspect);
  const finalLandmarks =
    validation.valid && validation.landmarks ? validation.landmarks : unrotated;
  const { activeJoints, meanVisibility } = computeJointVisibilityStats(finalLandmarks);
  const score =
    (validation.valid ? 1000 : 0) +
    (activeJoints / EDITABLE_JOINTS.length) * 40 +
    meanVisibility * 60 -
    (angleDeg === 0 ? 0 : 0.5) -
    (shadowBoosted ? 0.25 : 0);

  return {
    angleDeg,
    shadowBoosted,
    landmarks: finalLandmarks,
    worldLandmarks: unrotateWorldLandmarks(candidate.worldLandmarks, angleDeg),
    anatomyValid: validation.valid,
    activeJoints,
    meanVisibility,
    score
  };
}

/**
 * Выбирает лучшего кандидата среди нескольких ориентаций (приоритет валидному скелету и visibility).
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
  const highlightGuard = finiteClamp(options.highlightGuard, 0.78, 0.5, 0.98);
  const guardSpan = Math.max(0.02, 1 - highlightGuard);

  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    const lifted = Math.pow(t, gamma) + shadowLift * Math.pow(1 - t, 2);
    let out = lifted;
    if (t > highlightGuard) {
      const fade = clamp((t - highlightGuard) / guardSpan, 0, 1);
      const smooth = fade * fade * (3 - 2 * fade);
      out = lifted * (1 - smooth) + t * smooth;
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
