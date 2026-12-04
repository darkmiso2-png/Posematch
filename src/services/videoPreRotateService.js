import { createPreRotateAngleState } from "../core/videoPreRotateLogic.js";
import { createOrientationService } from "./orientationService.js";

/** @typedef {HTMLCanvasElement & { videoWidth?: number, videoHeight?: number, readyState?: number }} VideoCompatibleCanvas */

/**
 * Синхронизирует video-совместимые поля canvas для совместимости с mediapipeService.
 * @param {HTMLCanvasElement} canvas
 * @param {number} width
 * @param {number} height
 * @param {number} readyState
 */
function syncCanvasVideoMeta(canvas, width, height, readyState) {
  const target = /** @type {VideoCompatibleCanvas} */ (canvas);
  target.videoWidth = width;
  target.videoHeight = height;
  target.readyState = readyState;
}

/** @param {HTMLCanvasElement | null} canvas */
function resetCanvasBuffer(canvas) {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {}
  syncCanvasVideoMeta(canvas, 0, 0, 0);
}

/**
 * Создаёт сервис пре-ротации VIDEO-кадра для MediaPipe: быстрый путь `0°` без canvas,
 * единый переиспользуемый offscreen `<canvas>` на `90°/180°/270°` и очистка в `dispose()`.
 * @param {{
 *   hysteresisDeg?: number,
 *   autoStartOrientation?: boolean,
 *   createOrientation?: typeof createOrientationService,
 *   createCanvas?: () => HTMLCanvasElement | null
 * }} [options]
 * @returns {import("../core/engineTypes.js").VideoPreRotateService}
 */
export function createVideoPreRotateService(options = {}) {
  const autoStart = options.autoStartOrientation !== false;
  const makeOrientation = options.createOrientation || createOrientationService;
  const makeCanvas =
    options.createCanvas ||
    (() => (typeof document !== "undefined" ? document.createElement("canvas") : null));

  const angleState = createPreRotateAngleState({ hysteresisDeg: options.hysteresisDeg });
  /** @type {number | null} */
  let lastRollDeg = null;
  /** @type {HTMLCanvasElement | null} */
  let reusableCanvas = null;
  /** @type {CanvasRenderingContext2D | null} */
  let reusableCtx = null;

  const orientation = makeOrientation({
    onChange: (reading) => {
      lastRollDeg = reading.hasData && Number.isFinite(reading.angleDeg) ? reading.angleDeg : null;
    }
  });

  function start() {
    if (autoStart && !orientation.isActive()) orientation.start();
  }

  /** @param {number | null | undefined} rollDeg */
  function setRollDeg(rollDeg) {
    lastRollDeg = typeof rollDeg === "number" && Number.isFinite(rollDeg) ? rollDeg : null;
  }

  /**
   * @param {HTMLVideoElement} video
   * @param {import("../core/engineTypes.js").VideoPreRotateFrameOptions} [frameOptions]
   * @returns {import("../core/engineTypes.js").PreparedVideoFrame}
   */
  function prepareFrame(video, frameOptions = {}) {
    start();
    const roll = frameOptions.rollDeg !== undefined ? frameOptions.rollDeg : lastRollDeg;
    const invertRoll =
      frameOptions.invertRoll !== undefined
        ? Boolean(frameOptions.invertRoll)
        : frameOptions.facingMode === "user";

    const angleDeg = angleState.update(roll, { invertRoll });
    const srcW = video?.videoWidth || 0;
    const srcH = video?.videoHeight || 0;
    if (angleDeg === 0 || srcW <= 0 || srcH <= 0) {
      return { source: video, angleDeg: 0, rotated: false };
    }

    if (!reusableCanvas) {
      reusableCanvas = makeCanvas();
      reusableCtx = reusableCanvas ? reusableCanvas.getContext("2d") : null;
    }
    if (!reusableCanvas || !reusableCtx) {
      resetCanvasBuffer(reusableCanvas);
      reusableCanvas = null;
      reusableCtx = null;
      return { source: video, angleDeg: 0, rotated: false };
    }

    const swapAxes = angleDeg === 90 || angleDeg === 270;
    const targetW = swapAxes ? srcH : srcW;
    const targetH = swapAxes ? srcW : srcH;
    if (reusableCanvas.width !== targetW) reusableCanvas.width = targetW;
    if (reusableCanvas.height !== targetH) reusableCanvas.height = targetH;

    reusableCtx.save();
    if (angleDeg === 90) {
      reusableCtx.translate(targetW, 0);
      reusableCtx.rotate(Math.PI / 2);
    } else if (angleDeg === 180) {
      reusableCtx.translate(targetW, targetH);
      reusableCtx.rotate(Math.PI);
    } else if (angleDeg === 270) {
      reusableCtx.translate(0, targetH);
      reusableCtx.rotate(-Math.PI / 2);
    }
    reusableCtx.drawImage(video, 0, 0, srcW, srcH);
    reusableCtx.restore();

    syncCanvasVideoMeta(reusableCanvas, targetW, targetH, 4);
    return { source: reusableCanvas, angleDeg, rotated: true };
  }

  function dispose() {
    orientation.stop();
    lastRollDeg = null;
    angleState.reset();
    resetCanvasBuffer(reusableCanvas);
    reusableCanvas = null;
    reusableCtx = null;
  }

  return {
    start,
    setRollDeg,
    getAngleDeg: angleState.getAngle,
    prepareFrame,
    reset: () => angleState.reset(),
    dispose,
    hasAllocatedCanvas: () => reusableCanvas !== null
  };
}
