import {
  IDLE_BLINK_BLUR_RESULT,
  INVALID_SHARPNESS_RESULT,
  computeLaplacianVariance,
  createBlinkBlurGate,
  rgbaToLuma
} from "../core/blinkBlurGateLogic.js";

export const BLUR_SAMPLE_SIZE = 96;
export const DEFAULT_BLUR_SAMPLE_INTERVAL_MS = 130;
const DEFAULT_MAX_BLENDSHAPE_AGE_MS = 600;

/** @param {HTMLCanvasElement | null} canvas */
function resetCanvasBuffer(canvas) {
  try {
    if (canvas) canvas.width = canvas.height = 0;
  } catch {}
}

/** @param {HTMLVideoElement | HTMLCanvasElement | null | undefined} source */
function isSourceReady(source) {
  if (!source) return false;
  if ("videoWidth" in source) {
    const readyOk = typeof source.readyState !== "number" || source.readyState >= 2;
    return readyOk && source.videoWidth > 0 && source.videoHeight > 0;
  }
  return source.width > 0 && source.height > 0;
}

/**
 * Сервис анти-моргания и анти-смаза (AI-04): лениво выделяет один мини-canvas `96×96`
 * только при `score >= 85%` и троттлит расчёт резкости с гарантированной очисткой в `dispose()`.
 * @param {{ sampleIntervalMs?: number, sampleSize?: number, maxBlendshapeAgeMs?: number, gateOptions?: import("../core/blinkBlurGateLogic.js").BlinkBlurGateOptions, createCanvas?: () => HTMLCanvasElement | null }} [options]
 */
export function createShutterQualityGateService(options = {}) {
  const intervalMs = Math.max(50, options.sampleIntervalMs ?? DEFAULT_BLUR_SAMPLE_INTERVAL_MS);
  const sampleSize = Math.max(16, Math.round(options.sampleSize ?? BLUR_SAMPLE_SIZE));
  const maxAgeMs = Math.max(100, options.maxBlendshapeAgeMs ?? DEFAULT_MAX_BLENDSHAPE_AGE_MS);
  const makeCanvas =
    options.createCanvas ||
    (() => (typeof document !== "undefined" ? document.createElement("canvas") : null));
  const gate = createBlinkBlurGate(options.gateOptions);

  /** @type {HTMLCanvasElement | null} */
  let reusableCanvas = null;
  /** @type {CanvasRenderingContext2D | null} */
  let reusableCtx = null;
  /** @type {Uint8ClampedArray | null} */
  let lumaBuffer = null;
  /** @type {import("../core/blinkBlurGateLogic.js").LaplacianSharpnessResult | null} */
  let lastSharpness = null;
  let lastSampledAt = -Infinity;
  /** @type {import("../core/engineTypes.js").FaceBlendshapesInput | null} */
  let lastBlendshapes = null;
  let lastBlendshapesAt = -Infinity;

  /** @param {HTMLVideoElement | HTMLCanvasElement | null | undefined} video @param {import("../core/types.js").JointPoint[] | null | undefined} userLandmarks @param {number} now */
  function sampleSharpness(video, userLandmarks, now) {
    if (
      lastSharpness &&
      Number.isFinite(now) &&
      now >= lastSampledAt &&
      now - lastSampledAt < intervalMs
    )
      return lastSharpness;
    if (!isSourceReady(video)) return (lastSharpness = INVALID_SHARPNESS_RESULT);
    if (!reusableCanvas) {
      reusableCanvas = makeCanvas();
      if (reusableCanvas) {
        reusableCanvas.width = sampleSize;
        reusableCanvas.height = sampleSize;
        reusableCtx =
          reusableCanvas.getContext("2d", { willReadFrequently: true }) ||
          reusableCanvas.getContext("2d");
      }
    }
    if (!reusableCanvas || !reusableCtx) {
      resetCanvasBuffer(reusableCanvas);
      reusableCanvas = reusableCtx = null;
      return (lastSharpness = INVALID_SHARPNESS_RESULT);
    }
    try {
      reusableCtx.drawImage(/** @type {CanvasImageSource} */ (video), 0, 0, sampleSize, sampleSize);
      const imageData = reusableCtx.getImageData(0, 0, sampleSize, sampleSize);
      lumaBuffer = rgbaToLuma(imageData?.data, sampleSize, sampleSize, lumaBuffer);
      lastSharpness = computeLaplacianVariance({
        luma: lumaBuffer,
        width: sampleSize,
        height: sampleSize,
        userLandmarks
      });
      if (Number.isFinite(now)) lastSampledAt = now;
      return lastSharpness;
    } catch {
      return (lastSharpness = INVALID_SHARPNESS_RESULT);
    }
  }

  /** @param {{ video: HTMLVideoElement | HTMLCanvasElement | null | undefined, userLandmarks: import("../core/types.js").JointPoint[] | null | undefined, blendshapes?: import("../core/engineTypes.js").FaceBlendshapesInput | null, score: number, threshold: number, autoEnabled: boolean, isBlockedByState: boolean, dtMs: number, now: number }} input */
  function evaluate(input) {
    if (!gate.isEligible(input)) {
      reset();
      return IDLE_BLINK_BLUR_RESULT;
    }
    const now = input.now;
    if (input.blendshapes !== undefined) {
      lastBlendshapes = input.blendshapes;
      if (Number.isFinite(now)) lastBlendshapesAt = now;
    } else if (
      lastBlendshapes !== null &&
      Number.isFinite(now) &&
      (now < lastBlendshapesAt || now - lastBlendshapesAt > maxAgeMs)
    ) {
      lastBlendshapes = null;
    }
    const sharpness = sampleSharpness(input.video, input.userLandmarks, now);
    return gate.evaluate({
      sharpness,
      blendshapes: lastBlendshapes,
      score: input.score,
      threshold: input.threshold,
      autoEnabled: input.autoEnabled,
      isBlockedByState: input.isBlockedByState,
      dtMs: input.dtMs
    });
  }

  function reset() {
    gate.reset();
    lastSharpness = lastBlendshapes = null;
    lastSampledAt = lastBlendshapesAt = -Infinity;
  }

  function dispose() {
    reset();
    resetCanvasBuffer(reusableCanvas);
    reusableCanvas = reusableCtx = lumaBuffer = null;
  }

  return {
    evaluate,
    reset,
    dispose,
    hasAllocatedCanvas: () => reusableCanvas !== null,
    getLastSharpness: () => lastSharpness
  };
}
