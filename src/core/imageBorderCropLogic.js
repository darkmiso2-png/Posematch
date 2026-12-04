import { clamp } from "./poseMath.js";

const DEFAULT_DARK_THRESHOLD = 28;
const DEFAULT_MAX_CHANNEL_DIFF = 18;
const DEFAULT_MAX_OUTLIER_RATIO = 0.03;
const DEFAULT_MAX_BORDER_VARIANCE = 18;
const DEFAULT_MIN_BORDER_RATIO = 0.04;
const DEFAULT_MIN_CONTENT_RATIO = 0.25;

/** @param {unknown} v @param {number} fb @param {number} min @param {number} max */
const optNum = (v, fb, min, max) =>
  typeof v === "number" && Number.isFinite(v) ? clamp(v, min, max) : fb;

/**
 * Создаёт identity-результат без обрезки кадра.
 * @param {number} width
 * @param {number} height
 * @returns {import("./engineTypes.js").BorderCropRect}
 */
function createNoBorderCrop(width, height) {
  const sw = Number.isFinite(width) && width > 0 ? Math.round(width) : 1;
  const sh = Number.isFinite(height) && height > 0 ? Math.round(height) : 1;
  return { hasBorders: false, sx: 0, sy: 0, sw, sh, normX: 0, normY: 0, normW: 1, normH: 1 };
}

/**
 * Проверяет, является ли линия (строка или столбец) однотонной тёмной полосой letterbox/pillarbox.
 * @param {Uint8ClampedArray | Uint8Array | number[]} rgba
 * @param {number} width
 * @param {boolean} isRow
 * @param {number} fixedIdx
 * @param {number} start
 * @param {number} end
 * @param {{ darkThr: number, maxDiff: number, maxOutlier: number, maxVar: number }} cfg
 * @returns {boolean}
 */
function isDarkUniformLine(rgba, width, isRow, fixedIdx, start, end, cfg) {
  const count = end - start + 1;
  if (count <= 0) return false;
  let outliers = 0;
  let minLuma = 255;
  let maxLuma = 0;
  for (let i = start; i <= end; i += 1) {
    const px = ((isRow ? fixedIdx : i) * width + (isRow ? i : fixedIdx)) * 4;
    const a = rgba[px + 3];
    if (Number.isFinite(a) && a < 16) {
      if (0 < minLuma) minLuma = 0;
      continue;
    }
    const r = Number.isFinite(rgba[px]) ? rgba[px] : 0;
    const g = Number.isFinite(rgba[px + 1]) ? rgba[px + 1] : 0;
    const b = Number.isFinite(rgba[px + 2]) ? rgba[px + 2] : 0;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const diff = Math.max(r, g, b) - Math.min(r, g, b);
    if (luma < minLuma) minLuma = luma;
    if (luma > maxLuma) maxLuma = luma;
    if (luma > cfg.darkThr || diff > cfg.maxDiff) outliers += 1;
  }
  return outliers / count <= cfg.maxOutlier && maxLuma - minLuma <= cfg.maxVar;
}

/**
 * Определяет однотонные тёмные/чёрные поля (letterbox/pillarbox) по краям RGBA-буфера.
 * На полностью чёрном или однотонном изображении и при отсутствии рамок возвращает `hasBorders: false`.
 * @param {Uint8ClampedArray | Uint8Array | number[] | null | undefined} rgba
 * @param {number} width
 * @param {number} height
 * @param {import("./engineTypes.js").BorderCropOptions} [options]
 * @returns {import("./engineTypes.js").BorderCropRect}
 */
export function detectBlackBorderCrop(rgba, width, height, options = {}) {
  if (!rgba || !Number.isFinite(width) || !Number.isFinite(height)) {
    return createNoBorderCrop(width, height);
  }
  const w = Math.floor(width);
  const h = Math.floor(height);
  if (w < 4 || h < 4 || rgba.length < w * h * 4) return createNoBorderCrop(w, h);

  const cfg = {
    darkThr: optNum(options.darkThreshold, DEFAULT_DARK_THRESHOLD, 1, 120),
    maxDiff: optNum(options.maxChannelDiff, DEFAULT_MAX_CHANNEL_DIFF, 1, 80),
    maxOutlier: optNum(options.maxOutlierRatio, DEFAULT_MAX_OUTLIER_RATIO, 0, 0.25),
    maxVar: optNum(options.maxBorderVariance, DEFAULT_MAX_BORDER_VARIANCE, 1, 80)
  };
  const minRatio = optNum(options.minBorderRatio, DEFAULT_MIN_BORDER_RATIO, 0.01, 0.35);
  const minContent = optNum(options.minContentRatio, DEFAULT_MIN_CONTENT_RATIO, 0.1, 0.9);

  let top = 0;
  while (top < h && isDarkUniformLine(rgba, w, true, top, 0, w - 1, cfg)) top += 1;
  if (top >= h) return createNoBorderCrop(w, h);

  let bottom = h - 1;
  while (bottom > top && isDarkUniformLine(rgba, w, true, bottom, 0, w - 1, cfg)) bottom -= 1;

  let left = 0;
  while (left < w && isDarkUniformLine(rgba, w, false, left, top, bottom, cfg)) left += 1;
  let right = w - 1;
  while (right > left && isDarkUniformLine(rgba, w, false, right, top, bottom, cfg)) right -= 1;

  const minBandY = Math.max(1, Math.floor(h * minRatio));
  const minBandX = Math.max(1, Math.floor(w * minRatio));
  if (top < minBandY) top = 0;
  if (h - 1 - bottom < minBandY) bottom = h - 1;
  if (left < minBandX) left = 0;
  if (w - 1 - right < minBandX) right = w - 1;

  const sw = right - left + 1;
  const sh = bottom - top + 1;
  if (
    sw / w < minContent ||
    sh / h < minContent ||
    (left === 0 && top === 0 && sw === w && sh === h)
  ) {
    return createNoBorderCrop(w, h);
  }

  return {
    hasBorders: true,
    sx: left,
    sy: top,
    sw,
    sh,
    normX: left / w,
    normY: top / h,
    normW: sw / w,
    normH: sh / h
  };
}

/**
 * Пересчитывает нормализованные landmarks [0..1] из обрезанного кадра в координаты [0..1] исходного фото.
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @param {import("./engineTypes.js").BorderCropRect | null | undefined} crop
 * @returns {import("./types.js").JointPoint[]}
 */
export function remapCroppedLandmarks(landmarks, crop) {
  if (!Array.isArray(landmarks)) return [];
  const validCrop =
    Boolean(crop?.hasBorders) &&
    Number.isFinite(crop?.normX) &&
    Number.isFinite(crop?.normY) &&
    Number.isFinite(crop?.normW) &&
    Number.isFinite(crop?.normH) &&
    /** @type {number} */ (crop?.normW) > 0 &&
    /** @type {number} */ (crop?.normH) > 0;
  const nx = validCrop ? /** @type {number} */ (crop?.normX) : 0;
  const ny = validCrop ? /** @type {number} */ (crop?.normY) : 0;
  const nw = validCrop ? /** @type {number} */ (crop?.normW) : 1;
  const nh = validCrop ? /** @type {number} */ (crop?.normH) : 1;

  return landmarks.map((pt) => {
    const sx = Number.isFinite(pt?.x) ? clamp(/** @type {number} */ (pt.x), 0, 1) : 0.5;
    const sy = Number.isFinite(pt?.y) ? clamp(/** @type {number} */ (pt.y), 0, 1) : 0.5;
    const vis = Number.isFinite(pt?.visibility)
      ? clamp(/** @type {number} */ (pt.visibility), 0, 1)
      : 1;
    return {
      x: clamp(nx + sx * nw, 0, 1),
      y: clamp(ny + sy * nh, 0, 1),
      z: Number.isFinite(pt?.z) ? /** @type {number} */ (pt.z) : 0,
      visibility: vis
    };
  });
}
