import { inferFacingModeFromDevice } from "./cameraHudLogic.js";
import { resolveDeviceFacing } from "./cameraSwitchLogic.js";
import { CAMERA_RELEASE_DELAY_MS } from "./constants.js";
import {
  isStoredDeviceOppositeDefault,
  resolveCameraFacingFromDefault
} from "./engineProfileLogic.js";

export const CAMERA_HAL_RELEASE_DELAY_MS = CAMERA_RELEASE_DELAY_MS;
export const CAMERA_START_TIMEOUT_MS = 6000;
const CAMERA_BUSY_RETRY_DELAY_MS = 250;
export const CAMERA_DEVICE_REFRESH_DELAY_MS = 300;

/**
 * @typedef {Object} StartCameraResult
 * @property {boolean} ok
 * @property {boolean} [aborted]
 * @property {boolean} [timedOut]
 * @property {unknown} [rawError]
 * @property {string} deviceId
 * @property {string} facingMode
 * @property {string} deviceLabel
 * @property {string | null} error
 * @property {import("./cameraHudLogic.js").CameraErrorInfo | null} [errorInfo]
 */

class CameraStartTimeoutError extends Error {
  /** @param {"getUserMedia" | "video_ready"} stage @param {number} [timeoutMs] */
  constructor(stage, timeoutMs = CAMERA_START_TIMEOUT_MS) {
    super(`Camera start timed out at ${stage} (${timeoutMs}ms)`);
    this.name = "CameraStartTimeoutError";
    this.stage = stage;
    this.timeoutMs = timeoutMs;
  }
}

/**
 * Вычисляет оставшееся время до дедлайна или бросает CameraStartTimeoutError.
 * @param {number} deadlineMs
 * @param {number} nowMs
 * @param {number} totalTimeoutMs
 * @param {"getUserMedia" | "video_ready"} stage
 * @returns {number}
 */
export function resolveRemainingTimeoutMs(deadlineMs, nowMs, totalTimeoutMs, stage) {
  const remaining = deadlineMs - nowMs;
  if (remaining <= 0) throw new CameraStartTimeoutError(stage, totalTimeoutMs);
  return remaining;
}

/**
 * Ограничивает ожидание асинхронной операции жёстким таймаутом.
 * @template T
 * @param {Promise<T>} promise
 * @param {number} timeoutMs
 * @param {"getUserMedia" | "video_ready"} stage
 * @returns {Promise<T>}
 */
export function withCameraTimeout(promise, timeoutMs, stage) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return Promise.reject(new CameraStartTimeoutError(stage, Math.max(0, timeoutMs)));
  }
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timerId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => reject(new CameraStartTimeoutError(stage, timeoutMs)), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timerId !== null) clearTimeout(timerId);
  });
}

/** @param {unknown} err @returns {boolean} */
export function isConstraintError(err) {
  const name = /** @type {{ name?: string } | null} */ (err)?.name || "";
  return (
    name === "OverconstrainedError" ||
    name === "NotFoundError" ||
    name === "ConstraintNotSatisfiedError"
  );
}

/** @param {unknown} err @returns {boolean} */
export function isRetryableCameraError(err) {
  const name = /** @type {{ name?: string } | null} */ (err)?.name || "";
  return name === "NotReadableError" || name === "AbortError";
}

/** @param {unknown} err @returns {boolean} */
export function isTimeoutError(err) {
  return /** @type {{ name?: string } | null} */ (err)?.name === "CameraStartTimeoutError";
}

/** @type {readonly MediaTrackConstraints[]} */
const FRONT_CAMERA_BASE_CASCADE = Object.freeze([
  Object.freeze({ facingMode: { exact: "user" } }),
  Object.freeze({ facingMode: { ideal: "user" } })
]);

/**
 * @param {Array<{ deviceId?: string, label?: string }>} devices
 * @param {string} [preferredDeviceId]
 * @returns {string}
 */
function pickFrontCameraDeviceId(devices, preferredDeviceId = "") {
  const list = Array.isArray(devices) ? devices : [];
  const frontByList = list.find(
    (d) => Boolean(d?.deviceId) && inferFacingModeFromDevice(d.deviceId, d.label || "") === "user"
  );
  if (frontByList?.deviceId) return frontByList.deviceId;
  if (preferredDeviceId) {
    const matched = list.find((d) => d?.deviceId === preferredDeviceId);
    if (inferFacingModeFromDevice(preferredDeviceId, matched?.label || "") !== "environment") {
      return preferredDeviceId;
    }
  }
  return "";
}

/**
 * @param {{ facingMode?: string, deviceId?: string } | null | undefined} trackSettings
 * @param {string} [trackLabel]
 * @returns {boolean}
 */
function isRearStreamForFrontRequest(trackSettings, trackLabel = "") {
  const facing = typeof trackSettings?.facingMode === "string" ? trackSettings.facingMode : "";
  if (facing === "environment") return true;
  if (!facing) {
    return inferFacingModeFromDevice(trackSettings?.deviceId || "", trackLabel) === "environment";
  }
  return false;
}

/** @param {string} targetFacing @param {boolean} isTimeout @returns {string} */
export function formatCameraSwitchFallbackToast(targetFacing, isTimeout) {
  if (targetFacing === "environment") {
    return isTimeout
      ? "Задняя камера не отвечает — вернул переднюю"
      : "Задняя камера недоступна — вернул переднюю";
  }
  return isTimeout
    ? "Передняя камера не отвечает — вернул заднюю"
    : "Передняя камера недоступна — вернул заднюю";
}

/**
 * Подбирает fallback-constraints при сбое по deviceId/задней камере.
 * @param {string} deviceId
 * @param {string} deviceLabel
 * @param {"user" | "environment" | ""} targetFacing
 * @param {boolean} isConstraintErr
 * @param {boolean} isRetryableErr
 * @returns {MediaTrackConstraints | null}
 */
export function resolveDeviceFallbackConstraints(
  deviceId,
  deviceLabel,
  targetFacing,
  isConstraintErr,
  isRetryableErr
) {
  if (deviceId && (isRetryableErr || isConstraintErr)) {
    const inferredFacing = inferFacingModeFromDevice(deviceId, deviceLabel) || targetFacing || null;
    if (inferredFacing) {
      return {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        facingMode: { ideal: inferredFacing }
      };
    }
    return isConstraintErr
      ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" }
      : null;
  }
  if (!deviceId && targetFacing && isConstraintErr) {
    return { width: { ideal: 1280 }, height: { ideal: 720 } };
  }
  return null;
}

/** @param {number} ms @returns {Promise<void>} */
export const waitCameraDelay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Создаёт функцию запроса getUserMedia с общим дедлайном и 1-ретраем при NotReadableError/AbortError.
 * @param {(constraints: MediaTrackConstraints) => Promise<MediaStream>} requestRaw
 * @param {number} deadlineMs
 * @param {() => boolean} isAborted
 * @param {(stream: MediaStream) => void} stopTracks
 * @returns {(constraints: MediaTrackConstraints) => Promise<MediaStream>}
 */
export function createTimedCameraRequester(requestRaw, deadlineMs, isAborted, stopTracks) {
  /** @param {MediaTrackConstraints} constraints */
  const runOnce = async (constraints) => {
    const rem = resolveRemainingTimeoutMs(
      deadlineMs,
      Date.now(),
      CAMERA_START_TIMEOUT_MS,
      "getUserMedia"
    );
    let timedOut = false;
    const raw = requestRaw(constraints);
    raw.then(
      (late) => {
        if (timedOut || isAborted()) stopTracks(late);
      },
      () => {}
    );
    try {
      return await withCameraTimeout(raw, rem, "getUserMedia");
    } catch (err) {
      if (isTimeoutError(err)) timedOut = true;
      throw err;
    }
  };
  return async (constraints) => {
    try {
      return await runOnce(constraints);
    } catch (err) {
      if (!isRetryableCameraError(err) || isAborted()) throw err;
      await waitCameraDelay(CAMERA_BUSY_RETRY_DELAY_MS);
      if (isAborted()) throw err;
      return runOnce(constraints);
    }
  };
}

/**
 * Каскадный подбор передней камеры без молчаливого отката на заднюю.
 * @param {(constraints: MediaTrackConstraints) => Promise<MediaStream>} requestStream
 * @param {() => Promise<Array<{ deviceId?: string, label?: string }>>} listDevices
 * @param {(stream: MediaStream) => void} stopTracks
 * @param {string} preferredDeviceId
 * @param {() => boolean} isAborted
 * @returns {Promise<MediaStream>}
 */
export async function requestFrontCameraCascade(
  requestStream,
  listDevices,
  stopTracks,
  preferredDeviceId,
  isAborted
) {
  /** @type {unknown} */
  let lastErr = null;
  try {
    return await requestStream(FRONT_CAMERA_BASE_CASCADE[0]);
  } catch (err) {
    if (!isConstraintError(err) || isAborted()) throw err;
    lastErr = err;
  }
  try {
    const idealStream = await requestStream(FRONT_CAMERA_BASE_CASCADE[1]);
    const track = idealStream.getVideoTracks?.()[0];
    if (!isRearStreamForFrontRequest(track?.getSettings?.(), track?.label || "")) {
      return idealStream;
    }
    stopTracks(idealStream);
  } catch (err) {
    if (!isConstraintError(err) || isAborted()) throw err;
    lastErr = err;
  }
  const devices = await listDevices().catch(() => []);
  if (isAborted()) throw lastErr || new Error("Aborted");
  const frontId = pickFrontCameraDeviceId(devices, preferredDeviceId);
  if (frontId) return requestStream({ deviceId: { exact: frontId } });
  throw (
    lastErr || Object.assign(new Error("Front camera not found"), { name: "OverconstrainedError" })
  );
}

/**
 * Вычисляет целевой deviceId и preferredFacing для очередного connectCamera.
 * @param {{
 *   explicitDeviceId?: string,
 *   settingsActiveDeviceId: string,
 *   defaultCamera: import("./types.js").DefaultCameraFacing,
 *   lastDefaultCamera: import("./types.js").DefaultCameraFacing,
 *   forceDefaultFacing: boolean,
 *   activeDeviceLabel: string,
 *   activeFacingMode: "user" | "environment" | ""
 * }} input
 * @returns {{ targetDeviceId: string, preferredFacing: "user" | "environment", nextDefaultCamera: import("./types.js").DefaultCameraFacing }}
 */
export function resolveConnectCameraPlan(input) {
  const defaultFacing = resolveCameraFacingFromDefault(input.defaultCamera);
  const hasExplicit = typeof input.explicitDeviceId === "string";
  let targetDeviceId = hasExplicit ? input.explicitDeviceId || "" : input.settingsActiveDeviceId;
  if (
    !hasExplicit &&
    (input.forceDefaultFacing ||
      input.defaultCamera !== input.lastDefaultCamera ||
      isStoredDeviceOppositeDefault(targetDeviceId, input.activeDeviceLabel, input.defaultCamera))
  ) {
    targetDeviceId = "";
  }
  const preferredFacing = targetDeviceId
    ? resolveDeviceFacing(
        { deviceId: targetDeviceId, label: input.activeDeviceLabel },
        targetDeviceId,
        input.activeFacingMode
      ) || defaultFacing
    : defaultFacing;
  return { targetDeviceId, preferredFacing, nextDefaultCamera: input.defaultCamera };
}

/**
 * Вычисляет целевые facing-параметры для selectCamera по выбранному deviceId.
 * @param {Array<{ deviceId: string, label?: string }>} devices
 * @param {string} deviceId
 * @param {string} activeFacingMode
 * @returns {{ preferredFacing: "user" | "environment" | "", targetFacing: "user" | "environment" }}
 */
export function resolveSelectCameraPlan(devices, deviceId, activeFacingMode) {
  const dev = devices.find((d) => d.deviceId === deviceId);
  const preferredFacing = resolveDeviceFacing(dev, "", "") || "";
  const targetFacing =
    preferredFacing || (activeFacingMode === "environment" ? "user" : "environment");
  return { preferredFacing, targetFacing };
}
