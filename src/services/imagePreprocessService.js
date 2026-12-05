import { IMAGE_PREPROCESS_PAD_RATIO } from "../core/constants.js";
import { detectBlackBorderCrop } from "../core/imageBorderCropLogic.js";
import {
  SWEEP_FALLBACK_ANGLES,
  applyShadowBoostToRgba,
  scoreSweepCandidate,
  selectBestSweepCandidate
} from "../core/orientationSweepLogic.js";

const MAX_PREPROCESS_DIM = 1024;
const BORDER_PROBE_MAX_DIM = 160;
const EARLY_ACCEPT_MIN_VISIBILITY = 0.65;
const EARLY_ACCEPT_MIN_JOINTS = 7;

/**
 * Безопасно освобождает буфер временного canvas для предотвращения утечек памяти.
 * @param {HTMLCanvasElement | null | undefined} canvas
 */
export function releaseCanvas(canvas) {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {}
}

/**
 * Вычисляет масштабированные размеры изображения и исходное соотношение сторон.
 * @param {HTMLImageElement | HTMLCanvasElement} img
 * @returns {{ imgW: number, imgH: number, aspect: number }}
 */
function resolveImageMetrics(img) {
  const htmlImg = /** @type {HTMLImageElement} */ (img);
  const srcW = htmlImg.naturalWidth || img.width || 480;
  const srcH = htmlImg.naturalHeight || img.height || 640;
  const scale = Math.min(1, MAX_PREPROCESS_DIM / Math.max(srcW, srcH));
  return {
    imgW: Math.max(1, Math.round(srcW * scale)),
    imgH: Math.max(1, Math.round(srcH * scale)),
    aspect: srcW / Math.max(1, srcH)
  };
}

/**
 * Детектирует и обрезает однотонные чёрные поля (letterbox/pillarbox) перед подачей в MediaPipe.
 * При отсутствии рамок возвращает исходный элемент без создания кроп-холста и без лишних расходов.
 * @param {HTMLImageElement | HTMLCanvasElement} img
 * @param {import("../core/engineTypes.js").BorderCropOptions} [options]
 * @returns {{
 *   source: HTMLImageElement | HTMLCanvasElement,
 *   aspect: number,
 *   crop: import("../core/engineTypes.js").BorderCropRect | null,
 *   cleanup: () => void
 * }}
 */
export function prepareBorderCroppedSource(img, options = {}) {
  const htmlImg = /** @type {HTMLImageElement} */ (img);
  const srcW = htmlImg?.naturalWidth || img?.width || 0;
  const srcH = htmlImg?.naturalHeight || img?.height || 0;
  const baseAspect = srcW > 0 && srcH > 0 ? srcW / srcH : 0.75;
  const passthrough = { source: img, aspect: baseAspect, crop: null, cleanup: () => {} };
  if (typeof document === "undefined" || !img || srcW < 4 || srcH < 4) return passthrough;

  const probeScale = Math.min(1, BORDER_PROBE_MAX_DIM / Math.max(srcW, srcH));
  const probeW = Math.max(4, Math.round(srcW * probeScale));
  const probeH = Math.max(4, Math.round(srcH * probeScale));
  const probeCanvas = document.createElement("canvas");
  probeCanvas.width = probeW;
  probeCanvas.height = probeH;
  /** @type {import("../core/engineTypes.js").BorderCropRect | null} */
  let detected = null;
  try {
    const pCtx =
      probeCanvas.getContext("2d", { willReadFrequently: true }) || probeCanvas.getContext("2d");
    if (!pCtx) return passthrough;
    pCtx.drawImage(img, 0, 0, probeW, probeH);
    const imageData = pCtx.getImageData(0, 0, probeW, probeH);
    detected = detectBlackBorderCrop(imageData.data, probeW, probeH, options);
  } catch {
    return passthrough;
  } finally {
    releaseCanvas(probeCanvas);
  }

  if (!detected?.hasBorders) return passthrough;

  const sx = Math.max(0, Math.min(srcW - 1, Math.round(detected.normX * srcW)));
  const sy = Math.max(0, Math.min(srcH - 1, Math.round(detected.normY * srcH)));
  const sw = Math.max(1, Math.min(srcW - sx, Math.round(detected.normW * srcW)));
  const sh = Math.max(1, Math.min(srcH - sy, Math.round(detected.normH * srcH)));
  /** @type {import("../core/engineTypes.js").BorderCropRect} */
  const crop = {
    hasBorders: true,
    sx,
    sy,
    sw,
    sh,
    normX: sx / srcW,
    normY: sy / srcH,
    normW: sw / srcW,
    normH: sh / srcH
  };

  const outScale = Math.min(1, MAX_PREPROCESS_DIM / Math.max(sw, sh));
  const outW = Math.max(1, Math.round(sw * outScale));
  const outH = Math.max(1, Math.round(sh * outScale));
  const cropCanvas = document.createElement("canvas");
  cropCanvas.width = outW;
  cropCanvas.height = outH;
  const cCtx = cropCanvas.getContext("2d");
  if (!cCtx) {
    releaseCanvas(cropCanvas);
    return passthrough;
  }
  cCtx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
  return {
    source: cropCanvas,
    aspect: sw / Math.max(1, sh),
    crop,
    cleanup: () => releaseCanvas(cropCanvas)
  };
}

/**
 * Рисует копию изображения на сером фоне с отступами 15% и мягким фильтром.
 * @param {HTMLImageElement | HTMLCanvasElement} img
 * @param {number} [padRatio]
 * @returns {{ canvas: HTMLCanvasElement, layout: import("../core/poseMath.js").PaddedCanvasLayout } | null}
 */
export function buildPreprocessedPaddedCanvas(img, padRatio = IMAGE_PREPROCESS_PAD_RATIO) {
  if (typeof document === "undefined" || !img) return null;
  const { imgW, imgH } = resolveImageMetrics(img);
  const padX = Math.round(imgW * padRatio);
  const padY = Math.round(imgH * padRatio);
  const canvasW = imgW + padX * 2;
  const canvasH = imgH + padY * 2;

  const canvas = document.createElement("canvas");
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    releaseCanvas(canvas);
    return null;
  }

  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, canvasW, canvasH);
  ctx.save();
  ctx.filter = "contrast(1.18) brightness(1.15) blur(1px)";
  ctx.drawImage(img, padX, padY, imgW, imgH);
  ctx.restore();
  return { canvas, layout: { imgX: padX, imgY: padY, imgW, imgH, canvasW, canvasH } };
}

/**
 * Строит повёрнутый на 0/90/180/270° холст с опциональным Shadow Boost.
 * @param {HTMLImageElement | HTMLCanvasElement} img
 * @param {import("../core/engineTypes.js").SweepAngleDeg} angleDeg
 * @param {{ shadowBoost?: boolean, shadowBoostOptions?: import("../core/engineTypes.js").ShadowBoostOptions }} [options]
 * @returns {HTMLCanvasElement | null}
 */
export function buildRotatedPreprocessedCanvas(img, angleDeg, options = {}) {
  if (typeof document === "undefined" || !img) return null;
  const { imgW, imgH } = resolveImageMetrics(img);
  const swapAxes = angleDeg === 90 || angleDeg === 270;
  const canvasW = swapAxes ? imgH : imgW;
  const canvasH = swapAxes ? imgW : imgH;

  const canvas = document.createElement("canvas");
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true }) || canvas.getContext("2d");
  if (!ctx) {
    releaseCanvas(canvas);
    return null;
  }

  ctx.save();
  if (angleDeg === 90) {
    ctx.translate(canvasW, 0);
    ctx.rotate(Math.PI / 2);
  } else if (angleDeg === 180) {
    ctx.translate(canvasW, canvasH);
    ctx.rotate(Math.PI);
  } else if (angleDeg === 270) {
    ctx.translate(0, canvasH);
    ctx.rotate(-Math.PI / 2);
  }
  ctx.drawImage(img, 0, 0, imgW, imgH);
  ctx.restore();

  if (options.shadowBoost) {
    try {
      const imageData = ctx.getImageData(0, 0, canvasW, canvasH);
      applyShadowBoostToRgba(imageData.data, options.shadowBoostOptions);
      ctx.putImageData(imageData, 0, 0);
    } catch {
      // Tainted canvas или неполный 2D-контекст в моках: продолжаем с базовым поворотом
    }
  }
  return canvas;
}

/**
 * Ленивый fallback-конвейер AI-33: Shadow Boost (0°) -> Orientation Sweep (90°/270°/180°) -> Sweep + Shadow Boost.
 * Гарантированно освобождает все временные canvas и возвращает координаты в исходную систему [0..1].
 * @param {HTMLImageElement | HTMLCanvasElement} img
 * @param {(canvas: HTMLCanvasElement) => { landmarks?: import("../core/types.js").JointPoint[][], worldLandmarks?: import("../core/types.js").JointPoint[][] } | null | undefined} detectOnCanvas
 * @param {import("../core/engineTypes.js").SweepCandidateInput | null} [baseCandidate]
 * @returns {import("../core/engineTypes.js").ScoredSweepCandidate | null}
 */
export function runOrientationSweepFallback(img, detectOnCanvas, baseCandidate = null) {
  if (!img || typeof detectOnCanvas !== "function") return null;
  const { aspect } = resolveImageMetrics(img);
  /** @type {(import("../core/engineTypes.js").SweepCandidateInput | import("../core/engineTypes.js").ScoredSweepCandidate)[]} */
  const candidates = [];
  if (baseCandidate) candidates.push(baseCandidate);

  /**
   * @param {import("../core/engineTypes.js").SweepAngleDeg} angleDeg
   * @param {boolean} shadowBoost
   * @returns {import("../core/engineTypes.js").ScoredSweepCandidate | null}
   */
  const tryAttempt = (angleDeg, shadowBoost) => {
    const canvas = buildRotatedPreprocessedCanvas(img, angleDeg, { shadowBoost });
    if (!canvas) return null;
    try {
      const res = detectOnCanvas(canvas);
      const rawLandmarks = res?.landmarks?.[0];
      if (!Array.isArray(rawLandmarks) || rawLandmarks.length === 0) return null;
      const scored = scoreSweepCandidate(
        {
          angleDeg,
          shadowBoosted: shadowBoost,
          landmarks: rawLandmarks,
          worldLandmarks: res?.worldLandmarks?.[0] || null
        },
        aspect
      );
      if (scored) candidates.push(scored);
      return scored;
    } finally {
      releaseCanvas(canvas);
    }
  };

  const boostedZero = tryAttempt(0, true);
  if (
    boostedZero &&
    boostedZero.anatomyValid &&
    boostedZero.meanVisibility >= EARLY_ACCEPT_MIN_VISIBILITY &&
    boostedZero.activeJoints >= EARLY_ACCEPT_MIN_JOINTS
  ) {
    return boostedZero;
  }

  for (const angle of SWEEP_FALLBACK_ANGLES) tryAttempt(angle, false);
  const validUnboosted = selectBestSweepCandidate(candidates, aspect);
  if (validUnboosted?.anatomyValid) return validUnboosted;

  for (const angle of SWEEP_FALLBACK_ANGLES) tryAttempt(angle, true);
  return selectBestSweepCandidate(candidates, aspect);
}
