import { unrotateLandmarks, unrotateWorldLandmarks } from "./orientationSweepLogic.js";
import { clamp } from "./poseMath.js";

export const DEFAULT_PREROTATE_HYSTERESIS_DEG = 10;

/** @type {readonly import("./engineTypes.js").SweepAngleDeg[]} */
const QUADRANTS = [0, 90, 180, 270];

/**
 * Нормализует произвольный угол к дискретному значению 0 | 90 | 180 | 270.
 * @param {number} angleDeg
 * @returns {import("./engineTypes.js").SweepAngleDeg}
 */
export function normalizePreRotateAngle(angleDeg) {
  if (typeof angleDeg !== "number" || !Number.isFinite(angleDeg)) return 0;
  const norm = (((Math.round(angleDeg / 90) * 90) % 360) + 360) % 360;
  return norm === 90 || norm === 180 || norm === 270 ? norm : 0;
}

/**
 * Минимальная абсолютная угловая дистанция между двумя углами в градусах [0..180].
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
export function angularDistanceDeg(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.abs(((((a - b + 180) % 360) + 360) % 360) - 180);
}

/**
 * Выбирает дискретный угол пре-ротации (0° | 90° | 180° | 270°) по углу наклона устройства
 * с гистерезисом на границах ±45° / ±135° и безопасным fallback на 0° при отсутствии данных.
 * @param {number | null | undefined} rollDeg
 * @param {import("./engineTypes.js").SweepAngleDeg | number} [currentAngle]
 * @param {import("./engineTypes.js").VideoPreRotateOptions} [options]
 * @returns {import("./engineTypes.js").SweepAngleDeg}
 */
export function selectPreRotateAngle(rollDeg, currentAngle = 0, options = {}) {
  if (typeof rollDeg !== "number" || !Number.isFinite(rollDeg)) return 0;
  const cur = normalizePreRotateAngle(currentAngle);
  const hysteresis =
    typeof options.hysteresisDeg === "number" && Number.isFinite(options.hysteresisDeg)
      ? clamp(options.hysteresisDeg, 0, 30)
      : DEFAULT_PREROTATE_HYSTERESIS_DEG;

  const effectiveRoll = options.invertRoll ? -rollDeg : rollDeg;
  if (angularDistanceDeg(effectiveRoll, cur) <= 45 + hysteresis) {
    return cur;
  }

  /** @type {import("./engineTypes.js").SweepAngleDeg} */
  let best = 0;
  let bestDist = Infinity;
  for (const q of QUADRANTS) {
    const d = angularDistanceDeg(effectiveRoll, q);
    if (d < bestDist) {
      bestDist = d;
      best = q;
    }
  }
  return best;
}

/**
 * Создаёт хранитель состояния дискретного угла пре-ротации с гистерезисом.
 * @param {import("./engineTypes.js").VideoPreRotateOptions} [options]
 */
export function createPreRotateAngleState(options = {}) {
  /** @type {import("./engineTypes.js").SweepAngleDeg} */
  let currentAngle = 0;

  /**
   * @param {number | null | undefined} rollDeg
   * @param {import("./engineTypes.js").VideoPreRotateOptions} [overrideOpts]
   * @returns {import("./engineTypes.js").SweepAngleDeg}
   */
  function update(rollDeg, overrideOpts = {}) {
    currentAngle = selectPreRotateAngle(rollDeg, currentAngle, { ...options, ...overrideOpts });
    return currentAngle;
  }

  return {
    update,
    /** @returns {import("./engineTypes.js").SweepAngleDeg} */
    getAngle: () => currentAngle,
    reset: () => {
      currentAngle = 0;
    }
  };
}

/**
 * Пересчитывает массив поз и связанных 3D worldLandmarks из повёрнутого VIDEO-кадра
 * обратно в нормализованную систему координат [0..1] исходного видеопотока.
 * На быстром пути (angle === 0°) не создаёт копий и возвращает исходные ссылки без аллокаций.
 * @param {import("./types.js").JointPoint[][] | null | undefined} poses
 * @param {import("./engineTypes.js").SweepAngleDeg | number} angleDeg
 * @param {((pose: import("./types.js").JointPoint[] | null) => import("./types.js").JointPoint[] | null) | null} [resolveWorldLandmarks]
 * @returns {import("./engineTypes.js").UnrotatedVideoPosesResult}
 */
export function unrotateVideoPoses(poses, angleDeg, resolveWorldLandmarks) {
  /** @type {(pose: import("./types.js").JointPoint[] | null) => import("./types.js").JointPoint[] | null} */
  const safeResolver =
    typeof resolveWorldLandmarks === "function" ? resolveWorldLandmarks : () => null;

  if (!Array.isArray(poses) || poses.length === 0) {
    return { poses: [], worldLandmarksList: [], resolveWorldLandmarks: safeResolver };
  }

  const angle = normalizePreRotateAngle(angleDeg);
  if (angle === 0) {
    return {
      poses,
      worldLandmarksList: poses.map((pose) => safeResolver(pose)),
      resolveWorldLandmarks: safeResolver
    };
  }

  /** @type {Map<import("./types.js").JointPoint[], import("./types.js").JointPoint[] | null>} */
  const worldMap = new Map();
  /** @type {import("./types.js").JointPoint[][]} */
  const unrotatedPoses = [];
  /** @type {(import("./types.js").JointPoint[] | null)[]} */
  const worldLandmarksList = [];

  for (const rawPose of poses) {
    if (!Array.isArray(rawPose)) continue;
    const unrotatedPose = unrotateLandmarks(rawPose, angle);
    const unrotatedWorld = unrotateWorldLandmarks(safeResolver(rawPose), angle);
    unrotatedPoses.push(unrotatedPose);
    worldLandmarksList.push(unrotatedWorld);
    worldMap.set(unrotatedPose, unrotatedWorld);
  }

  return {
    poses: unrotatedPoses,
    worldLandmarksList,
    resolveWorldLandmarks: (pose) => (pose ? worldMap.get(pose) || null : null)
  };
}
