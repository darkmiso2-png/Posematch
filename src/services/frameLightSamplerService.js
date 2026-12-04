import { createFrameLightAnalyzer, INVALID_LIGHT_RESULT } from "../core/frameLightAnalyzer.js";

export const LIGHT_SAMPLE_SIZE = 64;
export const DEFAULT_LIGHT_SAMPLE_INTERVAL_MS = 450;

/** @param {HTMLCanvasElement | null} canvas */
function resetCanvasBuffer(canvas) {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {}
}

/**
 * Создаёт лёгкий сервис сэмплирования освещённости на едином мини-canvas `64×64`
 * с жёстким троттлингом (450 мс) и гарантированной очисткой в `dispose()`.
 * @param {{
 *   sampleIntervalMs?: number,
 *   sampleSize?: number,
 *   analyzerOptions?: import("../core/engineTypes.js").FrameLightAnalysisOptions,
 *   createCanvas?: () => HTMLCanvasElement | null
 * }} [options]
 * @returns {import("../core/engineTypes.js").FrameLightSamplerService}
 */
export function createFrameLightSamplerService(options = {}) {
  const intervalMs = Math.max(100, options.sampleIntervalMs ?? DEFAULT_LIGHT_SAMPLE_INTERVAL_MS);
  const sampleSize = Math.max(16, Math.round(options.sampleSize ?? LIGHT_SAMPLE_SIZE));
  const makeCanvas =
    options.createCanvas ||
    (() => (typeof document !== "undefined" ? document.createElement("canvas") : null));
  const analyzer = createFrameLightAnalyzer(options.analyzerOptions);

  /** @type {HTMLCanvasElement | null} */
  let reusableCanvas = null;
  /** @type {CanvasRenderingContext2D | null} */
  let reusableCtx = null;
  /** @type {import("../core/engineTypes.js").FrameLightAnalysisResult | null} */
  let lastAnalysis = null;
  let lastSampledAt = -Infinity;

  const fallback = () => ({
    analysis: lastAnalysis || INVALID_LIGHT_RESULT,
    sampled: false,
    sampledAt: lastSampledAt
  });

  /**
   * @param {HTMLVideoElement} video
   * @param {import("../core/types.js").JointPoint[] | null | undefined} userLandmarks
   * @param {number} now
   * @returns {import("../core/engineTypes.js").FrameLightSampleResult}
   */
  function sample(video, userLandmarks, now) {
    if (
      lastAnalysis &&
      Number.isFinite(now) &&
      now >= lastSampledAt &&
      now - lastSampledAt < intervalMs
    ) {
      return { analysis: lastAnalysis, sampled: false, sampledAt: lastSampledAt };
    }
    const ready =
      Boolean(video) &&
      video.videoWidth > 0 &&
      video.videoHeight > 0 &&
      (typeof video.readyState !== "number" || video.readyState >= 2);
    if (!ready) return fallback();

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
      reusableCanvas = null;
      reusableCtx = null;
      return fallback();
    }
    if (reusableCanvas.width !== sampleSize) reusableCanvas.width = sampleSize;
    if (reusableCanvas.height !== sampleSize) reusableCanvas.height = sampleSize;

    try {
      reusableCtx.drawImage(video, 0, 0, sampleSize, sampleSize);
      const imageData = reusableCtx.getImageData(0, 0, sampleSize, sampleSize);
      const analysis = analyzer.analyze({
        rgba: imageData?.data,
        width: sampleSize,
        height: sampleSize,
        userLandmarks,
        now
      });
      lastAnalysis = analysis;
      lastSampledAt = Number.isFinite(now) ? now : lastSampledAt;
      return { analysis, sampled: true, sampledAt: lastSampledAt };
    } catch {
      return fallback();
    }
  }

  function reset() {
    analyzer.reset();
    lastAnalysis = null;
    lastSampledAt = -Infinity;
  }

  function dispose() {
    reset();
    resetCanvasBuffer(reusableCanvas);
    reusableCanvas = null;
    reusableCtx = null;
  }

  return {
    sample,
    getLastAnalysis: () => lastAnalysis,
    reset,
    dispose,
    hasAllocatedCanvas: () => reusableCanvas !== null
  };
}
