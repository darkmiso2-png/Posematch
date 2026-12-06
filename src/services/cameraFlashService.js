/** Управление вспышкой при съёмке: torch (задняя камера), экранный fallback и диагностика. */

export const FLASH_STABILIZE_DELAY_MS = 180;
const AUTO_FLASH_DARK_LUMA = 46;
const FALLBACK_LUMA_SIZE = 16;

/**
 * @typedef {"torch" | "screen" | "none"} FlashMethod
 * @typedef {"user" | "environment" | ""} CameraFacingMode
 * @typedef {{ torchSupported: boolean, facingMode: CameraFacingMode, lastFlashMode: import("../core/types.js").FlashMode, lastFlashMethod: FlashMethod }} FlashDiagnosticsSnapshot
 * @typedef {{ flashMode?: import("../core/types.js").FlashMode, facingMode?: CameraFacingMode, track?: MediaStreamTrack | null, video?: HTMLVideoElement | null, lightAnalysis?: import("../core/engineTypes.js").FrameLightAnalysisResult | null, setScreenFlash?: (active: boolean) => void, delayMs?: number, skipFlash?: boolean }} CaptureFlashOptions
 */

/** @type {FlashDiagnosticsSnapshot} */
let lastDiag;

/** @param {MediaStreamTrack | null | undefined} track @returns {boolean} */
function supportsTrackTorch(track) {
  if (!track || track.readyState === "ended" || typeof track.getCapabilities !== "function")
    return false;
  try {
    return Boolean(/** @type {{ torch?: boolean } | null} */ (track.getCapabilities())?.torch);
  } catch {
    return false;
  }
}

/** @param {MediaStreamTrack | null | undefined} track @param {boolean} enabled @returns {Promise<boolean>} */
async function applyTorch(track, enabled) {
  if (!track || typeof track.applyConstraints !== "function" || track.readyState === "ended")
    return false;
  try {
    const c = /** @type {MediaTrackConstraints} */ (
      /** @type {unknown} */ ({ advanced: [{ torch: enabled }] })
    );
    await track.applyConstraints(c);
    return true;
  } catch {
    return false;
  }
}

/** @param {MediaStreamTrack | null | undefined} track @param {boolean} [force] @returns {Promise<boolean>} */
export async function turnOffTorchSafe(track, force = false) {
  if (!force && !supportsTrackTorch(track)) return false;
  return applyTorch(track, false);
}

/** @param {MediaStreamTrack | null | undefined} track @param {CameraFacingMode} facingMode @param {import("../core/types.js").FlashMode} [flashMode] */
export function syncFlashDiagnostics(track, facingMode, flashMode) {
  lastDiag = {
    torchSupported: supportsTrackTorch(track),
    facingMode,
    lastFlashMode: flashMode ?? lastDiag.lastFlashMode,
    lastFlashMethod: lastDiag.lastFlashMethod
  };
}

/** @param {MediaStreamTrack | null | undefined} [track] @returns {FlashDiagnosticsSnapshot} */
export function getFlashDiagnosticsSnapshot(track = null) {
  return {
    ...lastDiag,
    torchSupported: track ? supportsTrackTorch(track) : lastDiag.torchSupported
  };
}

/** Сбрасывает диагностическое состояние вспышки (для тестов). */
export function resetFlashDiagnostics() {
  lastDiag = {
    torchSupported: false,
    facingMode: "",
    lastFlashMode: "off",
    lastFlashMethod: "none"
  };
  return lastDiag;
}
lastDiag = resetFlashDiagnostics();

/** @param {import("../core/engineTypes.js").FrameLightAnalysisResult | null | undefined} light @param {HTMLVideoElement | null | undefined} video @returns {boolean} */
function isSceneDarkForAutoFlash(light, video) {
  if (light?.valid) {
    const luma = light.metrics?.globalLuma;
    return (
      light.status === "too_dark" ||
      light.rawStatus === "too_dark" ||
      (Number.isFinite(luma) && luma < AUTO_FLASH_DARK_LUMA)
    );
  }
  if (
    !video ||
    !video.videoWidth ||
    !video.videoHeight ||
    typeof document === "undefined" ||
    typeof document.createElement !== "function"
  ) {
    return false;
  }
  /** @type {HTMLCanvasElement | null} */
  let canvas = null;
  try {
    canvas = document.createElement("canvas");
    if (!canvas || typeof canvas.getContext !== "function") return false;
    canvas.width = canvas.height = FALLBACK_LUMA_SIZE;
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) || canvas.getContext("2d");
    if (!ctx || typeof ctx.drawImage !== "function" || typeof ctx.getImageData !== "function") {
      return false;
    }
    ctx.drawImage(video, 0, 0, FALLBACK_LUMA_SIZE, FALLBACK_LUMA_SIZE);
    const data = ctx.getImageData(0, 0, FALLBACK_LUMA_SIZE, FALLBACK_LUMA_SIZE)?.data;
    if (!data || data.length < 4) return false;
    let sum = 0;
    for (let i = 0; i < data.length; i += 4)
      sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    return sum / (data.length / 4) < AUTO_FLASH_DARK_LUMA;
  } catch {
    return false;
  } finally {
    try {
      if (canvas) canvas.width = canvas.height = 0;
    } catch {}
  }
}

/**
 * Оборачивает захват кадра вспышкой (`torch` или экранный fallback) с гарантированным выключением в `finally`.
 * @template T
 * @param {CaptureFlashOptions} options
 * @param {() => Promise<T>} captureFn
 * @returns {Promise<T>}
 */
export async function withCaptureFlash(options, captureFn) {
  const mode = options?.flashMode || "off";
  const facingMode = options?.facingMode || "";
  const track = options?.track || null;
  const waitMs = Number.isFinite(options?.delayMs)
    ? Math.max(0, /** @type {number} */ (options.delayMs))
    : FLASH_STABILIZE_DELAY_MS;
  const torchSupported = supportsTrackTorch(track);
  /** @param {FlashMethod} method */
  const setDiag = (method) => {
    lastDiag = { torchSupported, facingMode, lastFlashMode: mode, lastFlashMethod: method };
  };
  /** @param {boolean} on */
  const setScreen = (on) => {
    try {
      options?.setScreenFlash?.(on);
    } catch {}
  };

  if (
    options?.skipFlash ||
    mode === "off" ||
    (mode === "auto" && !isSceneDarkForAutoFlash(options?.lightAnalysis, options?.video))
  ) {
    if (!options?.skipFlash) setDiag("none");
    return captureFn();
  }

  const torchOn = facingMode !== "user" && torchSupported ? await applyTorch(track, true) : false;
  const screenOn = !torchOn;
  if (screenOn) setScreen(true);
  setDiag(torchOn ? "torch" : "screen");

  try {
    if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
    return await captureFn();
  } finally {
    if (screenOn) setScreen(false);
    if (torchOn) await turnOffTorchSafe(track, true);
  }
}
