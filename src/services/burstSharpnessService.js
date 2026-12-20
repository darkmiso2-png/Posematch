/** Разовый синхронный замер резкости кадра по Лапласиану `96×96` в момент захвата серии (`[2.2]`). */
import { computeLaplacianVariance, INVALID_SHARPNESS_RESULT } from "../core/blinkBlurGateLogic.js";

export const BURST_SHARPNESS_SAMPLE_SIZE = 96;

/**
 * @param {HTMLCanvasElement | null} canvas
 */
function clearCanvasBuffer(canvas) {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    /* ignore detached canvas mock */
  }
}

/**
 * Синхронно снимает мини-кадр `96×96` с `<video>` в момент захвата кадра серии
 * (вне `rAF`, без JPEG-декода; работает в `basic` и `advanced`) и гарантированно
 * обнуляет `canvas.width = 0; canvas.height = 0` в `finally`.
 * @param {HTMLVideoElement | null | undefined} video
 * @param {import("../core/types.js").JointPoint[] | null} [userLandmarks]
 * @param {{
 *   sampleSize?: number,
 *   createCanvas?: () => HTMLCanvasElement | null
 * }} [options]
 * @returns {import("../core/blinkBlurGateLogic.js").LaplacianSharpnessResult}
 */
export function sampleVideoBurstSharpness(video, userLandmarks = null, options = {}) {
  const ready =
    Boolean(video) &&
    Number(video?.videoWidth) > 0 &&
    Number(video?.videoHeight) > 0 &&
    (typeof video?.readyState !== "number" || video.readyState >= 2);
  if (!ready || !video) return INVALID_SHARPNESS_RESULT;

  const size = Math.max(16, Math.round(options.sampleSize ?? BURST_SHARPNESS_SAMPLE_SIZE));
  const canvas = options.createCanvas
    ? options.createCanvas()
    : typeof document !== "undefined"
      ? document.createElement("canvas")
      : null;
  if (!canvas) return INVALID_SHARPNESS_RESULT;

  try {
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) || canvas.getContext("2d");
    if (!ctx) return INVALID_SHARPNESS_RESULT;

    ctx.drawImage(video, 0, 0, size, size);
    const imageData = ctx.getImageData(0, 0, size, size);
    if (!imageData?.data) return INVALID_SHARPNESS_RESULT;

    return computeLaplacianVariance({
      rgba: imageData.data,
      width: size,
      height: size,
      userLandmarks
    });
  } catch {
    return INVALID_SHARPNESS_RESULT;
  } finally {
    clearCanvasBuffer(canvas);
  }
}
