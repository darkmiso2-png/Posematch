/**
 * Аппаратные контролы камеры: сборка HD/базовых video-constraints
 * и автоматический fallback при OverconstrainedError.
 */

const BASE_VIDEO_SIZE = Object.freeze({ width: 1280, height: 720 });
const HD_VIDEO_SIZE = Object.freeze({ width: 1920, height: 1080 });

/**
 * @typedef {Object} VideoConstraintOptions
 * @property {string} [deviceId]
 * @property {"user" | "environment" | ""} [preferredFacingMode]
 * @property {boolean} [hdQuality]
 */

/**
 * Собирает MediaTrackConstraints для video с учётом HD-профиля, deviceId и facingMode.
 * @param {VideoConstraintOptions} [options]
 * @returns {MediaTrackConstraints}
 */
export function buildVideoConstraints(options = {}) {
  const { deviceId = "", preferredFacingMode = "", hdQuality = false } = options;
  const size = hdQuality ? HD_VIDEO_SIZE : BASE_VIDEO_SIZE;

  if (deviceId) {
    return {
      deviceId: { exact: deviceId },
      width: { ideal: size.width },
      height: { ideal: size.height }
    };
  }

  return {
    width: { ideal: size.width },
    height: { ideal: size.height },
    facingMode: preferredFacingMode ? { ideal: preferredFacingMode } : "user"
  };
}

/**
 * Проверяет, является ли ошибка getUserMedia ошибкой несовместимых constraints.
 * @param {unknown} err
 * @returns {boolean}
 */
function isOverconstrainedError(err) {
  const name = /** @type {{ name?: string } | null} */ (err)?.name || "";
  return name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError";
}

/**
 * Запрашивает видеопоток с автоматическим откатом HD -> базовый профиль при OverconstrainedError.
 * @param {(constraints: MediaTrackConstraints) => Promise<MediaStream>} requestStream
 * @param {VideoConstraintOptions} options
 * @returns {Promise<MediaStream>}
 */
export async function requestVideoStreamWithHdFallback(requestStream, options) {
  const primary = buildVideoConstraints(options);
  try {
    return await requestStream(primary);
  } catch (err) {
    if (options.hdQuality && isOverconstrainedError(err)) {
      const fallback = buildVideoConstraints({ ...options, hdQuality: false });
      return requestStream(fallback);
    }
    throw err;
  }
}
