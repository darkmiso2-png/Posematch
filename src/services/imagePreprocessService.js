import { IMAGE_PREPROCESS_PAD_RATIO } from "../core/constants.js";
import { detectBlackBorderCrop } from "../core/imageBorderCropLogic.js";
import {
  SWEEP_FALLBACK_ANGLES,
  applyShadowBoostToRgba,
  isForeshortenedStaticPose,
  scoreSweepCandidate,
  selectBestSweepCandidate
} from "../core/orientationSweepLogic.js";

export const ALPHA_RESCUE_BG = "#9E9E9E";
const ALPHA_RESCUE_GRAY = 158;
const ALPHA_OPAQUE_THR = 250;
const MAX_PREPROCESS_DIM = 1024;
const BORDER_PROBE_MAX_DIM = 160;
const EARLY_ACCEPT_MIN_VISIBILITY = 0.65;
const EARLY_ACCEPT_MIN_JOINTS = 7;

/** @param {HTMLCanvasElement | null | undefined} canvas */
export function releaseCanvas(canvas) {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {}
}

/** @param {HTMLImageElement | HTMLCanvasElement} img */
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
 * Выделяет временный canvas (с опциональной заливкой #9E9E9E) и освобождает его при ошибке drawFn.
 * @param {number} w @param {number} h @param {boolean} willRead @param {boolean} fillBg
 * @param {(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => boolean | void} drawFn
 * @returns {HTMLCanvasElement | null}
 */
function buildCanvasSafe(w, h, willRead, fillBg, drawFn) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = willRead
    ? canvas.getContext("2d", { willReadFrequently: true }) || canvas.getContext("2d")
    : canvas.getContext("2d");
  if (!ctx) {
    releaseCanvas(canvas);
    return null;
  }
  try {
    if (fillBg) {
      ctx.fillStyle = ALPHA_RESCUE_BG;
      ctx.fillRect(0, 0, w, h);
    }
    if (drawFn(ctx, canvas) === false) {
      releaseCanvas(canvas);
      return null;
    }
    return canvas;
  } catch {
    releaseCanvas(canvas);
    return null;
  }
}

/** @param {Uint8ClampedArray | Uint8Array | number[]} rgba */
function compositeProbeIfTransparent(rgba) {
  let transparent = false;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < ALPHA_OPAQUE_THR) {
      transparent = true;
      break;
    }
  }
  if (!transparent) return false;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a >= 255) continue;
    const inv = 255 - a;
    for (let c = 0; c < 3; c += 1)
      rgba[i + c] = Math.round((rgba[i + c] * a + ALPHA_RESCUE_GRAY * inv) / 255);
    rgba[i + 3] = 255;
  }
  return true;
}

/**
 * Подготавливает фото: однократная проба <= 160px проверяет прозрачность (AI-44 -> #9E9E9E)
 * и чёрные поля (AI-35). Непрозрачные кадры без рамок проходят без лишнего canvas.
 * @param {HTMLImageElement | HTMLCanvasElement} img
 * @param {import("../core/engineTypes.js").BorderCropOptions} [options]
 * @returns {{ source: HTMLImageElement | HTMLCanvasElement, aspect: number, crop: import("../core/engineTypes.js").BorderCropRect | null, cleanup: () => void }}
 */
export function prepareBorderCroppedSource(img, options = {}) {
  const htmlImg = /** @type {HTMLImageElement} */ (img);
  const srcW = htmlImg?.naturalWidth || img?.width || 0;
  const srcH = htmlImg?.naturalHeight || img?.height || 0;
  const passthrough = {
    source: img,
    aspect: srcW > 0 && srcH > 0 ? srcW / srcH : 0.75,
    crop: null,
    cleanup: () => {}
  };
  if (typeof document === "undefined" || !img || srcW < 4 || srcH < 4) return passthrough;

  const probeScale = Math.min(1, BORDER_PROBE_MAX_DIM / Math.max(srcW, srcH));
  const probeW = Math.max(4, Math.round(srcW * probeScale));
  const probeH = Math.max(4, Math.round(srcH * probeScale));
  /** @type {{ detected: import("../core/engineTypes.js").BorderCropRect | null, hasTransparency: boolean }} */
  const probeRes = { detected: null, hasTransparency: false };
  const probeCanvas = buildCanvasSafe(probeW, probeH, true, false, (pCtx) => {
    pCtx.drawImage(img, 0, 0, probeW, probeH);
    const imageData = pCtx.getImageData(0, 0, probeW, probeH);
    probeRes.hasTransparency = compositeProbeIfTransparent(imageData.data);
    probeRes.detected = detectBlackBorderCrop(imageData.data, probeW, probeH, options);
  });
  releaseCanvas(probeCanvas);
  if (!probeCanvas) return passthrough;

  const det = probeRes.detected;
  const hasBorders = Boolean(det?.hasBorders);
  if (!probeRes.hasTransparency && !hasBorders) return passthrough;
  const sx = hasBorders && det ? Math.max(0, Math.min(srcW - 1, Math.round(det.normX * srcW))) : 0;
  const sy = hasBorders && det ? Math.max(0, Math.min(srcH - 1, Math.round(det.normY * srcH))) : 0;
  const sw =
    hasBorders && det ? Math.max(1, Math.min(srcW - sx, Math.round(det.normW * srcW))) : srcW;
  const sh =
    hasBorders && det ? Math.max(1, Math.min(srcH - sy, Math.round(det.normH * srcH))) : srcH;
  const crop = hasBorders
    ? {
        hasBorders: true,
        sx,
        sy,
        sw,
        sh,
        normX: sx / srcW,
        normY: sy / srcH,
        normW: sw / srcW,
        normH: sh / srcH
      }
    : null;
  const outScale = Math.min(1, MAX_PREPROCESS_DIM / Math.max(sw, sh));
  const outW = Math.max(1, Math.round(sw * outScale));
  const outH = Math.max(1, Math.round(sh * outScale));
  const outCanvas = buildCanvasSafe(outW, outH, false, true, (ctx) => {
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
  });
  if (!outCanvas) return passthrough;
  return {
    source: outCanvas,
    aspect: sw / Math.max(1, sh),
    crop,
    cleanup: () => releaseCanvas(outCanvas)
  };
}

/**
 * Рисует копию изображения на нейтрально-сером фоне #9E9E9E с отступами 15% и мягким фильтром.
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
  const canvas = buildCanvasSafe(canvasW, canvasH, false, true, (ctx) => {
    ctx.save();
    ctx.filter = "contrast(1.18) brightness(1.15) blur(1px)";
    ctx.drawImage(img, padX, padY, imgW, imgH);
    ctx.restore();
  });
  return canvas
    ? { canvas, layout: { imgX: padX, imgY: padY, imgW, imgH, canvasW, canvasH } }
    : null;
}

/**
 * Строит повёрнутый на 0/90/180/270° холст на фоне #9E9E9E с опциональным Shadow Boost.
 * @param {HTMLImageElement | HTMLCanvasElement} img
 * @param {import("../core/engineTypes.js").SweepAngleDeg} angleDeg
 * @param {{ shadowBoost?: boolean, shadowBoostOptions?: import("../core/engineTypes.js").ShadowBoostOptions }} [options]
 * @returns {HTMLCanvasElement | null}
 */
export function buildRotatedPreprocessedCanvas(img, angleDeg, options = {}) {
  if (typeof document === "undefined" || !img) return null;
  const { imgW, imgH } = resolveImageMetrics(img);
  const swap = angleDeg === 90 || angleDeg === 270;
  const [canvasW, canvasH] = swap ? [imgH, imgW] : [imgW, imgH];
  return buildCanvasSafe(canvasW, canvasH, true, true, (ctx) => {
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
  });
}

/**
 * Строит зеркально отражённый по горизонтали холст на фоне #9E9E9E для Flip TTA (AI-43).
 * @param {HTMLImageElement | HTMLCanvasElement} img
 * @returns {HTMLCanvasElement | null}
 */
export function buildHorizontallyFlippedCanvas(img) {
  if (typeof document === "undefined" || !img) return null;
  const { imgW, imgH } = resolveImageMetrics(img);
  return buildCanvasSafe(imgW, imgH, false, true, (ctx) => {
    if (typeof ctx.scale !== "function") return false;
    ctx.save();
    ctx.translate(imgW, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(img, 0, 0, imgW, imgH);
    ctx.restore();
  });
}

/**
 * Ленивый fallback-конвейер AI-33: Shadow Boost (0°) -> Orientation Sweep (90°/270°/180°) -> Sweep + Shadow Boost.
 * @param {HTMLImageElement | HTMLCanvasElement} img
 * @param {(canvas: HTMLCanvasElement) => { landmarks?: import("../core/types.js").JointPoint[][], worldLandmarks?: import("../core/types.js").JointPoint[][] } | null | undefined} detectOnCanvas
 * @param {import("../core/engineTypes.js").SweepCandidateInput | null} [baseCandidate]
 * @returns {import("../core/engineTypes.js").ScoredSweepCandidate | null}
 */
export function runOrientationSweepFallback(img, detectOnCanvas, baseCandidate = null) {
  if (!img || typeof detectOnCanvas !== "function") return null;
  const { aspect } = resolveImageMetrics(img);
  /** @type {(import("../core/engineTypes.js").SweepCandidateInput | import("../core/engineTypes.js").ScoredSweepCandidate)[]} */
  const candidates = baseCandidate ? [baseCandidate] : [];

  /** @param {import("../core/engineTypes.js").SweepAngleDeg} angleDeg @param {boolean} shadowBoost */
  const tryAttempt = (angleDeg, shadowBoost) => {
    const canvas = buildRotatedPreprocessedCanvas(img, angleDeg, { shadowBoost });
    if (!canvas) return null;
    try {
      const res = detectOnCanvas(canvas);
      const landmarks = res?.landmarks?.[0];
      if (!Array.isArray(landmarks) || landmarks.length === 0) return null;
      const scored = scoreSweepCandidate(
        {
          angleDeg,
          shadowBoosted: shadowBoost,
          landmarks,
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
    boostedZero?.anatomyValid &&
    boostedZero.meanVisibility >= EARLY_ACCEPT_MIN_VISIBILITY &&
    boostedZero.activeJoints >= EARLY_ACCEPT_MIN_JOINTS
  ) {
    return boostedZero;
  }
  for (const angle of SWEEP_FALLBACK_ANGLES) tryAttempt(angle, false);
  const validUnboosted = selectBestSweepCandidate(candidates, aspect);
  if (validUnboosted?.anatomyValid) return validUnboosted;
  for (const angle of SWEEP_FALLBACK_ANGLES) tryAttempt(angle, true);
  const best = selectBestSweepCandidate(candidates, aspect);
  return best && (best.anatomyValid || isForeshortenedStaticPose(best.landmarks, aspect))
    ? best
    : null;
}
