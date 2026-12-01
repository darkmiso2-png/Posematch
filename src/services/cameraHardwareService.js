/**
 * Аппаратные контролы камеры: сборка HD/базовых video-constraints,
 * fallback при OverconstrainedError и безопасное управление torch-вспышкой.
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
 * @typedef {Object} FlashActionPlan
 * @property {import("../core/types.js").FlashMode} mode
 * @property {boolean} useHardwareTorch
 * @property {boolean} torchContinuous
 * @property {boolean} torchPulse
 * @property {boolean} needsScreenFlash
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

/**
 * Безопасно проверяет поддержку аппаратного torch на текущем видео-треке.
 * @param {MediaStreamTrack | null | undefined} track
 * @returns {boolean}
 */
function supportsTrackTorch(track) {
  if (!track || typeof track.getCapabilities !== "function") return false;
  try {
    const caps = /** @type {{ torch?: boolean } | null} */ (track.getCapabilities());
    return Boolean(caps?.torch);
  } catch {
    return false;
  }
}

/**
 * Определяет стратегию вспышки для текущего режима, направления камеры и возможностей трека.
 * Возвращает needsScreenFlash = true на передней камере при flashMode !== "off" (задел для 0.9b).
 * @param {import("../core/types.js").FlashMode} flashMode
 * @param {"user" | "environment" | ""} facingMode
 * @param {MediaStreamTrack | null | undefined} track
 * @returns {FlashActionPlan}
 */
export function resolveFlashAction(flashMode, facingMode, track) {
  if (flashMode === "off") {
    return {
      mode: "off",
      useHardwareTorch: false,
      torchContinuous: false,
      torchPulse: false,
      needsScreenFlash: false
    };
  }

  if (facingMode === "user") {
    return {
      mode: flashMode,
      useHardwareTorch: false,
      torchContinuous: false,
      torchPulse: false,
      needsScreenFlash: true
    };
  }

  const hasTorch = supportsTrackTorch(track);
  if (!hasTorch) {
    return {
      mode: flashMode,
      useHardwareTorch: false,
      torchContinuous: false,
      torchPulse: false,
      needsScreenFlash: false
    };
  }

  return {
    mode: flashMode,
    useHardwareTorch: true,
    torchContinuous: flashMode === "on",
    torchPulse: flashMode === "auto",
    needsScreenFlash: false
  };
}

/**
 * Безопасно включает или выключает аппаратный torch на задней камере.
 * На передней камере, при отсутствии capabilities.torch или ошибке applyConstraints — тихий no-op.
 * @param {MediaStreamTrack | null | undefined} track
 * @param {boolean} enabled
 * @param {"user" | "environment" | ""} [facingMode]
 * @returns {Promise<boolean>}
 */
export async function applyTorchState(track, enabled, facingMode = "") {
  if (!track || typeof track.applyConstraints !== "function") return false;
  if (enabled && facingMode === "user") return false;
  if (!supportsTrackTorch(track)) return false;

  try {
    const constraint = /** @type {MediaTrackConstraints} */ ({
      advanced: [
        /** @type {MediaTrackConstraintSet} */ (/** @type {unknown} */ ({ torch: enabled }))
      ]
    });
    await track.applyConstraints(constraint);
    return true;
  } catch {
    return false;
  }
}

/**
 * Гарантированно и безопасно выключает torch на переданном треке (без исключений).
 * @param {MediaStreamTrack | null | undefined} track
 * @returns {Promise<boolean>}
 */
export async function turnOffTorchSafe(track) {
  return applyTorchState(track, false, "");
}

const SCREEN_FLASH_PRE_CAPTURE_MS = 90;

/**
 * Координатор аппаратной (torch) и экранной (Screen Flash) вспышки для контроллера камеры.
 * Инкапсулирует непрерывный torch, импульсный torch и подсветку экрана передней камеры.
 * @param {{
 *   getTrack: () => MediaStreamTrack | null | undefined,
 *   getFacingMode: () => "user" | "environment" | "",
 *   setScreenFlash?: (active: boolean) => void,
 *   screenFlashDelayMs?: number
 * }} deps
 */
export function createCameraFlashCoordinator(deps) {
  const delayMs =
    typeof deps.screenFlashDelayMs === "number" && deps.screenFlashDelayMs >= 0
      ? deps.screenFlashDelayMs
      : SCREEN_FLASH_PRE_CAPTURE_MS;

  /** @type {import("../core/types.js").FlashMode} */
  let flashMode = "off";
  let pulsedTorchActive = false;
  let screenFlashActive = false;

  function syncContinuousTorch() {
    const track = deps.getTrack();
    const facing = deps.getFacingMode();
    const plan = resolveFlashAction(flashMode, facing, track);
    if (plan.torchContinuous) {
      void applyTorchState(track, true, facing);
    } else if (!pulsedTorchActive) {
      void turnOffTorchSafe(track);
    }
  }

  /** @param {import("../core/types.js").FlashMode} nextMode */
  function setMode(nextMode) {
    flashMode = nextMode;
    syncContinuousTorch();
  }

  async function prepareForCapture() {
    const track = deps.getTrack();
    const facing = deps.getFacingMode();
    const plan = resolveFlashAction(flashMode, facing, track);
    if (plan.torchPulse) {
      pulsedTorchActive = await applyTorchState(track, true, facing);
    }
    if (plan.needsScreenFlash) {
      screenFlashActive = true;
      deps.setScreenFlash?.(true);
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
    return plan;
  }

  function releaseCaptureFlash() {
    if (screenFlashActive) {
      screenFlashActive = false;
      deps.setScreenFlash?.(false);
    }
    if (pulsedTorchActive) {
      pulsedTorchActive = false;
      void turnOffTorchSafe(deps.getTrack());
    }
  }

  function resetAll() {
    releaseCaptureFlash();
    void turnOffTorchSafe(deps.getTrack());
  }

  return {
    setMode,
    syncContinuousTorch,
    prepareForCapture,
    releaseCaptureFlash,
    resetAll
  };
}
