import { withCameraTimeout } from "../core/cameraConstraintsLogic.js";

/** @param {HTMLVideoElement | null | undefined} videoEl */
export function safeResetVideoElement(videoEl) {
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

/**
 * Привязывает поток к video и ждёт готовности метаданных/воспроизведения с поддержкой отмены.
 * @param {HTMLVideoElement} videoEl
 * @param {MediaStream} stream
 * @param {number} timeoutMs
 * @returns {{ promise: Promise<void>, abort: () => void }}
 */
export function createAbortableVideoAttach(videoEl, stream, timeoutMs) {
  videoEl.srcObject = stream;
  let aborted = false;
  let cleanupListeners = () => {};
  /** @type {(err: Error) => void} */
  let rejectAbort = () => {};
  /** @type {Promise<never>} */
  const abortPromise = new Promise((_, reject) => {
    rejectAbort = reject;
  });

  const waitMetadata = () => {
    if (
      typeof videoEl.readyState !== "number" ||
      videoEl.readyState >= 1 ||
      typeof videoEl.addEventListener !== "function"
    ) {
      return Promise.resolve();
    }
    return new Promise((/** @type {(value?: void) => void} */ resolve, reject) => {
      const onReady = () => (cleanupListeners(), resolve());
      const onErr = () => (cleanupListeners(), reject(new Error("Video metadata error")));
      cleanupListeners = () => {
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
  const readyPromise = Promise.all([waitMetadata(), playPromise]).then(() => undefined);
  const promise = withCameraTimeout(
    Promise.race([readyPromise, abortPromise]),
    timeoutMs,
    "video_ready"
  ).finally(() => cleanupListeners());

  const abort = () => {
    if (aborted) return;
    aborted = true;
    cleanupListeners();
    rejectAbort(Object.assign(new Error("Aborted"), { name: "AbortError" }));
  };

  return { promise, abort };
}
