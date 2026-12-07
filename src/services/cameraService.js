import {
  CAMERA_HAL_RELEASE_DELAY_MS,
  CAMERA_START_TIMEOUT_MS,
  createTimedCameraRequester,
  isConstraintError,
  isRetryableCameraError,
  isTimeoutError,
  requestFrontCameraCascade,
  resolveDeviceFallbackConstraints,
  resolveRemainingTimeoutMs,
  waitCameraDelay,
  withCameraTimeout
} from "../core/cameraConstraintsLogic.js";
import { classifyCameraError } from "../core/cameraHudLogic.js";
import { turnOffTorchSafe } from "./cameraFlashService.js";
import { requestVideoStreamWithHdFallback } from "./cameraHardwareService.js";

/** @type {MediaStream | null} */
let activeStream = null;
/** @type {(() => void) | null} */
let activeTrackCleanup = null;
let streamRequestId = 0;
/** @type {Map<string, string>} */
const deviceLabels = new Map();

/** @param {MediaStream | null | undefined} stream */
export function stopStreamTracks(stream) {
  stream?.getTracks().forEach((t) => t.stop());
}

/** @param {HTMLVideoElement | null | undefined} videoEl */
function safeResetVideoElement(videoEl) {
  if (!videoEl) return;
  if (typeof videoEl.pause === "function") videoEl.pause();
  videoEl.srcObject = null;
  if (typeof videoEl.load === "function") {
    try {
      videoEl.load();
    } catch {
      // Безопасный no-op в средах без реализации HTMLMediaElement.load
    }
  }
}

/** @param {HTMLVideoElement} videoEl @param {MediaStream} stream */
function cleanupAttachedStream(videoEl, stream) {
  activeTrackCleanup?.();
  activeTrackCleanup = null;
  stopStreamTracks(stream);
  if (activeStream === stream) activeStream = null;
  safeResetVideoElement(videoEl);
}

/** @returns {Promise<MediaDeviceInfo[]>} */
export async function listVideoDevices() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  const videos = devices.filter((d) => d.kind === "videoinput");
  videos.forEach((d) => {
    if (d.deviceId && d.label) deviceLabels.set(d.deviceId, d.label);
  });
  return videos;
}

/** @returns {MediaStreamTrack | null} */
export const getActiveVideoTrack = () => activeStream?.getVideoTracks?.()[0] || null;

/**
 * Остановка текущего видеопотока с инвалидацией незавершенных асинхронных запусков.
 * @param {HTMLVideoElement | null} [videoEl]
 */
export function stopCameraStream(videoEl = null) {
  streamRequestId += 1;
  activeTrackCleanup?.();
  activeTrackCleanup = null;
  const prevStream = activeStream;
  void turnOffTorchSafe(prevStream?.getVideoTracks?.()[0]);
  stopStreamTracks(prevStream);
  activeStream = null;
  if (videoEl) {
    const attached = videoEl.srcObject;
    if (
      attached &&
      attached !== prevStream &&
      typeof attached === "object" &&
      "getTracks" in attached
    ) {
      stopStreamTracks(/** @type {MediaStream} */ (attached));
    }
    safeResetVideoElement(videoEl);
  }
}

/**
 * @param {HTMLVideoElement} videoEl
 * @param {MediaStream} stream
 * @param {number} timeoutMs
 * @returns {Promise<void>}
 */
function attachAndPlayVideo(videoEl, stream, timeoutMs) {
  videoEl.srcObject = stream;
  let cleanup = () => {};
  const waitMetadata = () => {
    if (
      typeof videoEl.readyState !== "number" ||
      videoEl.readyState >= 1 ||
      typeof videoEl.addEventListener !== "function"
    ) {
      return Promise.resolve();
    }
    return new Promise((/** @type {(value?: void) => void} */ resolve, reject) => {
      const onReady = () => (cleanup(), resolve());
      const onErr = () => (cleanup(), reject(new Error("Video metadata error")));
      cleanup = () => {
        videoEl.removeEventListener?.("loadedmetadata", onReady);
        videoEl.removeEventListener?.("error", onErr);
      };
      videoEl.addEventListener("loadedmetadata", onReady, { once: true });
      videoEl.addEventListener("error", onErr, { once: true });
      if (videoEl.readyState >= 1) onReady();
    });
  };
  const playPromise =
    typeof videoEl.play === "function" ? Promise.resolve(videoEl.play()) : Promise.resolve();
  return withCameraTimeout(Promise.all([waitMetadata(), playPromise]), timeoutMs, "video_ready")
    .then(() => undefined)
    .finally(() => cleanup());
}

/** @returns {import("../core/cameraConstraintsLogic.js").StartCameraResult} */
const createAbortedResult = () => ({
  ok: false,
  aborted: true,
  deviceId: "",
  facingMode: "",
  deviceLabel: "",
  error: null,
  errorInfo: null
});

/**
 * @param {import("../core/cameraHudLogic.js").CameraErrorInfo} info
 * @param {boolean} [timedOut]
 * @param {unknown} [rawError]
 * @returns {import("../core/cameraConstraintsLogic.js").StartCameraResult}
 */
const createFailedResult = (info, timedOut = false, rawError = undefined) => ({
  ok: false,
  timedOut,
  rawError,
  deviceId: "",
  facingMode: "",
  deviceLabel: "",
  error: info.message,
  errorInfo: info
});

/**
 * Запуск камеры с освобождением HAL, таймаутом 6000ms и каскадом для передней камеры.
 * @param {HTMLVideoElement} videoEl
 * @param {string} [deviceId]
 * @param {() => void} [onTrackEnded]
 * @param {"user" | "environment" | ""} [preferredFacingMode]
 * @param {{ hdQuality?: boolean }} [options]
 * @returns {Promise<import("../core/cameraConstraintsLogic.js").StartCameraResult>}
 */
export async function startCameraStream(
  videoEl,
  deviceId = "",
  onTrackEnded,
  preferredFacingMode = "",
  options = {}
) {
  stopCameraStream(videoEl);
  const reqId = ++streamRequestId;
  const isAborted = () => reqId !== streamRequestId;
  const targetFacing = preferredFacingMode || (deviceId ? "" : "user");
  const isSecure = typeof window === "undefined" ? true : window.isSecureContext !== false;
  const hasMediaDevices = Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  if (!isSecure || !hasMediaDevices) {
    return createFailedResult(classifyCameraError(null, hasMediaDevices, isSecure));
  }

  await waitCameraDelay(CAMERA_HAL_RELEASE_DELAY_MS);
  if (isAborted()) return createAbortedResult();

  const deadline = Date.now() + CAMERA_START_TIMEOUT_MS;
  const requestWithRetry = createTimedCameraRequester(
    (c) => navigator.mediaDevices.getUserMedia({ audio: false, video: c }),
    deadline,
    isAborted,
    stopStreamTracks
  );

  /** @returns {Promise<MediaStream>} */
  async function requestDeviceOrRearStream() {
    try {
      return await requestVideoStreamWithHdFallback(requestWithRetry, {
        deviceId,
        preferredFacingMode: targetFacing,
        hdQuality: Boolean(options?.hdQuality)
      });
    } catch (firstErr) {
      if (isAborted()) throw firstErr;
      let label = deviceId ? deviceLabels.get(deviceId) || "" : "";
      if (deviceId && !label) {
        const videos = await listVideoDevices().catch(() => /** @type {MediaDeviceInfo[]} */ ([]));
        label = videos.find((d) => d.deviceId === deviceId)?.label || "";
      }
      if (isAborted()) throw firstErr;
      const fallback = resolveDeviceFallbackConstraints(
        deviceId,
        label,
        targetFacing,
        isConstraintError(firstErr),
        isRetryableCameraError(firstErr)
      );
      if (fallback) return requestWithRetry(fallback);
      throw firstErr;
    }
  }

  try {
    const stream =
      targetFacing === "user"
        ? await requestFrontCameraCascade(
            requestWithRetry,
            listVideoDevices,
            stopStreamTracks,
            deviceId,
            isAborted
          )
        : await requestDeviceOrRearStream();
    if (isAborted()) {
      stopStreamTracks(stream);
      return createAbortedResult();
    }

    activeStream = stream;
    const track = stream.getVideoTracks()[0];
    const trackSettings = track?.getSettings?.();
    const actualId = trackSettings?.deviceId || "";
    const facingMode =
      typeof trackSettings?.facingMode === "string" ? trackSettings.facingMode : "";
    const deviceLabel = track?.label || "";
    if (actualId && deviceLabel) deviceLabels.set(actualId, deviceLabel);

    if (track && onTrackEnded) {
      const handleEnded = () => {
        if (isAborted() || activeStream !== stream) return;
        activeTrackCleanup = null;
        activeStream = null;
        onTrackEnded();
      };
      track.addEventListener("ended", handleEnded, { once: true });
      activeTrackCleanup = () => {
        track.removeEventListener("ended", handleEnded);
        track.onended = null;
      };
    }

    const videoTimeout = resolveRemainingTimeoutMs(
      deadline,
      Date.now(),
      CAMERA_START_TIMEOUT_MS,
      "video_ready"
    );
    try {
      await attachAndPlayVideo(videoEl, stream, videoTimeout);
    } catch (videoErr) {
      cleanupAttachedStream(videoEl, stream);
      throw videoErr;
    }
    if (isAborted()) {
      cleanupAttachedStream(videoEl, stream);
      return createAbortedResult();
    }
    return { ok: true, deviceId: actualId, facingMode, deviceLabel, error: null, errorInfo: null };
  } catch (err) {
    if (isAborted()) return createAbortedResult();
    return createFailedResult(
      classifyCameraError(err, hasMediaDevices, isSecure),
      isTimeoutError(err),
      err
    );
  }
}

/**
 * Захват чистого кадра видео без HUD и наложений.
 * @param {HTMLVideoElement} videoEl
 * @param {boolean} [mirrored]
 * @param {string} [mimeType]
 * @param {number} [quality]
 * @returns {string | null}
 */
export function captureVideoFrame(
  videoEl,
  mirrored = true,
  mimeType = "image/jpeg",
  quality = 0.92
) {
  const vw = videoEl.videoWidth;
  const vh = videoEl.videoHeight;
  if (!vw || !vh) return null;
  const off = document.createElement("canvas");
  off.width = vw;
  off.height = vh;
  const ctx = off.getContext("2d");
  if (!ctx) return null;
  if (mirrored) {
    ctx.translate(vw, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(videoEl, 0, 0, vw, vh);
  return off.toDataURL(mimeType, quality);
}

/**
 * Загрузка HTMLImageElement и генерация компактного Data URL для хранения.
 * @param {Blob | File} fileOrBlob
 * @returns {Promise<{ img: HTMLImageElement, dataUrl: string, aspect: number }>}
 */
export function loadImageFile(fileOrBlob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(fileOrBlob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const iw = img.naturalWidth || img.width || 480;
      const ih = img.naturalHeight || img.height || 640;
      const scale = Math.min(1, 960 / Math.max(iw, ih));
      const c = document.createElement("canvas");
      c.width = Math.round(iw * scale);
      c.height = Math.round(ih * scale);
      c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
      resolve({ img, dataUrl: c.toDataURL("image/jpeg", 0.86), aspect: iw / ih });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Не удалось прочитать изображение"));
    };
    img.src = url;
  });
}
