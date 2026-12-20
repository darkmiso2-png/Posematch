/**
 * DOM-free санитайзеры новых опциональных полей Волны B (`[AI-40]` и `[2.7]`).
 * Используются в `poseSanitizer.js`, `poseTransferLogic.js`, `myPacksLogic.js` и `storeHelpers.js`.
 */

import { clamp } from "./poseMath.js";

/** @type {import("./faceTypes.js").FaceGuideStyle} */
export const DEFAULT_FACE_GUIDE_STYLE = "oval";

export const TARGET_PITCH_MIN_DEG = -45;
export const TARGET_PITCH_MAX_DEG = 45;

/**
 * @param {unknown} v
 * @param {number} min
 * @param {number} max
 * @returns {number | null}
 */
function finiteClamped(v, min, max) {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return clamp(v, min, max);
}

/**
 * Нормализует стиль портретной направляющей (`"oval"` | `"axes"`, по умолчанию `"oval"`).
 * @param {unknown} raw
 * @returns {import("./faceTypes.js").FaceGuideStyle}
 */
export function sanitizeFaceGuideStyle(raw) {
  return raw === "axes" ? "axes" : DEFAULT_FACE_GUIDE_STYLE;
}

/**
 * Валидирует и санитизирует компактный снэпшот лица `FaceReferencePose` (~220B JSON).
 * Отбрасывает `NaN`, `Infinity`, массивы и некорректные объекты без мутации входа.
 * @param {unknown} raw
 * @returns {import("./faceTypes.js").FaceReferencePose | null}
 */
export function sanitizeFaceReferencePose(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = /** @type {Record<string, unknown>} */ (raw);
  const yawDeg = finiteClamped(obj.yawDeg, -90, 90);
  const pitchDeg = finiteClamped(obj.pitchDeg, -60, 60);
  const rollDeg = finiteClamped(obj.rollDeg, -60, 60);
  const centerX = finiteClamped(obj.centerX, 0, 1);
  const centerY = finiteClamped(obj.centerY, 0, 1);
  const radiusX = finiteClamped(obj.radiusX, 0.04, 0.55);
  const radiusY = finiteClamped(obj.radiusY, 0.04, 0.55);
  if (
    yawDeg === null ||
    pitchDeg === null ||
    rollDeg === null ||
    centerX === null ||
    centerY === null ||
    radiusX === null ||
    radiusY === null
  ) {
    return null;
  }
  const eyeLineY = finiteClamped(obj.eyeLineY, -0.5, 0.5) ?? -0.08;
  const noseOffsetX = finiteClamped(obj.noseOffsetX, -1, 1) ?? 0;
  return {
    yawDeg: Math.round(yawDeg * 10) / 10,
    pitchDeg: Math.round(pitchDeg * 10) / 10,
    rollDeg: Math.round(rollDeg * 10) / 10,
    centerX: Math.round(centerX * 10000) / 10000,
    centerY: Math.round(centerY * 10000) / 10000,
    radiusX: Math.round(radiusX * 10000) / 10000,
    radiusY: Math.round(radiusY * 10000) / 10000,
    eyeLineY: Math.round(eyeLineY * 10000) / 10000,
    noseOffsetX: Math.round(noseOffsetX * 10000) / 10000,
    isProfile: typeof obj.isProfile === "boolean" ? obj.isProfile : Math.abs(yawDeg) >= 45,
    autoDetected: obj.autoDetected !== false
  };
}

/**
 * Валидирует целевой угол наклона камеры (`[2.7]`): целое число в `[-45..45]` или `null`.
 * @param {unknown} raw
 * @returns {number | null}
 */
export function sanitizeTargetPitchDeg(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  return Math.round(clamp(raw, TARGET_PITCH_MIN_DEG, TARGET_PITCH_MAX_DEG));
}
