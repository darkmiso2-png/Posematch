export const CUTOUT_MIN_COVERAGE = 0.02;
export const CUTOUT_MAX_DIMENSION = 960;

const DEFAULT_EDGE_LOW = 0.32;
const DEFAULT_EDGE_HIGH = 0.68;

/**
 * Плавная S-образная интерполяция Hermite [0..1] с защитой от NaN.
 * @param {number} edge0
 * @param {number} edge1
 * @param {number} x
 * @returns {number}
 */
export function smoothstep(edge0, edge1, x) {
  if (!Number.isFinite(x)) return 0;
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Вычисляет долю пикселей маски со значением >= threshold (для отсечения пустых/мусорных масок).
 * @param {Float32Array | readonly number[]} maskData
 * @param {number} [threshold]
 * @returns {number}
 */
export function computeMaskCoverage(maskData, threshold = 0.5) {
  const len = maskData?.length || 0;
  if (len <= 0) return 0;
  let hits = 0;
  for (let i = 0; i < len; i++) {
    const v = maskData[i];
    if (Number.isFinite(v) && v >= threshold) hits++;
  }
  return hits / len;
}

/**
 * Масштабирует исходные габариты фото до потолка maxDim с сохранением пропорций.
 * @param {number} srcW
 * @param {number} srcH
 * @param {number} [maxDim]
 * @returns {{ width: number, height: number }}
 */
export function computeCutoutTargetSize(srcW, srcH, maxDim = CUTOUT_MAX_DIMENSION) {
  const w = Number.isFinite(srcW) && srcW > 0 ? srcW : 1;
  const h = Number.isFinite(srcH) && srcH > 0 ? srcH : 1;
  const cap = Number.isFinite(maxDim) && maxDim > 0 ? maxDim : CUTOUT_MAX_DIMENSION;
  const scale = Math.min(1, cap / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale))
  };
}

/**
 * Преобразует confidence-маску (0..1) в мягкий альфа-канал (0..255) целевого размера
 * с билинейным масштабированием и smoothstep-краем. Возвращает null при покрытии < minCoverage.
 * @param {Float32Array | readonly number[]} maskData
 * @param {number} maskW
 * @param {number} maskH
 * @param {number} targetW
 * @param {number} targetH
 * @param {{ edgeLow?: number, edgeHigh?: number, minCoverage?: number }} [options]
 * @returns {{ alpha: Uint8ClampedArray, coverage: number } | null}
 */
export function buildSoftAlphaMask(maskData, maskW, maskH, targetW, targetH, options = {}) {
  if (
    !maskData ||
    maskW <= 0 ||
    maskH <= 0 ||
    targetW <= 0 ||
    targetH <= 0 ||
    maskData.length < maskW * maskH
  ) {
    return null;
  }

  const edgeLow = options.edgeLow ?? DEFAULT_EDGE_LOW;
  const edgeHigh = options.edgeHigh ?? DEFAULT_EDGE_HIGH;
  const minCoverage = options.minCoverage ?? CUTOUT_MIN_COVERAGE;

  const coverage = computeMaskCoverage(maskData, 0.5);
  if (coverage < minCoverage) return null;

  const total = targetW * targetH;
  const alpha = new Uint8ClampedArray(total);

  if (maskW === targetW && maskH === targetH) {
    for (let i = 0; i < total; i++) {
      const s = smoothstep(edgeLow, edgeHigh, maskData[i]);
      alpha[i] = Math.round(s * 255);
    }
    return { alpha, coverage };
  }

  const scaleX = maskW / targetW;
  const scaleY = maskH / targetH;
  for (let y = 0; y < targetH; y++) {
    const gy = (y + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(maskH - 1, Math.floor(gy)));
    const y1 = Math.min(maskH - 1, y0 + 1);
    const fy = Math.max(0, Math.min(1, gy - y0));
    const row0 = y0 * maskW;
    const row1 = y1 * maskW;
    const outRow = y * targetW;

    for (let x = 0; x < targetW; x++) {
      const gx = (x + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(maskW - 1, Math.floor(gx)));
      const x1 = Math.min(maskW - 1, x0 + 1);
      const fx = Math.max(0, Math.min(1, gx - x0));

      const v00 = Number.isFinite(maskData[row0 + x0]) ? maskData[row0 + x0] : 0;
      const v10 = Number.isFinite(maskData[row0 + x1]) ? maskData[row0 + x1] : 0;
      const v01 = Number.isFinite(maskData[row1 + x0]) ? maskData[row1 + x0] : 0;
      const v11 = Number.isFinite(maskData[row1 + x1]) ? maskData[row1 + x1] : 0;

      const top = v00 + (v10 - v00) * fx;
      const bot = v01 + (v11 - v01) * fx;
      const val = top + (bot - top) * fy;
      alpha[outRow + x] = Math.round(smoothstep(edgeLow, edgeHigh, val) * 255);
    }
  }

  return { alpha, coverage };
}

/**
 * Мягкое сепарабельное размытие края альфа-маски (1–1.5 px) без DOM.
 * @param {Uint8ClampedArray} alpha
 * @param {number} width
 * @param {number} height
 * @param {number} [radiusPx]
 * @returns {Uint8ClampedArray}
 */
export function featherAlphaMask(alpha, width, height, radiusPx = 1.25) {
  const total = width * height;
  if (!alpha || width <= 0 || height <= 0 || alpha.length < total) {
    return new Uint8ClampedArray(0);
  }
  const r = Number.isFinite(radiusPx) ? Math.max(0, Math.min(6, radiusPx)) : 0;
  if (r <= 0) return new Uint8ClampedArray(alpha.subarray(0, total));

  const full = Math.floor(r);
  const frac = r - full;
  const reach = Math.ceil(r);
  /** @type {number[]} */
  const weights = [];
  let weightSum = 0;
  for (let d = -reach; d <= reach; d++) {
    const absD = Math.abs(d);
    const w = absD <= full ? 1 : frac;
    weights.push(w);
    weightSum += w;
  }
  const invSum = weightSum > 0 ? 1 / weightSum : 1;

  const horiz = new Float32Array(total);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -reach; k <= reach; k++) {
        const sx = Math.max(0, Math.min(width - 1, x + k));
        acc += alpha[row + sx] * weights[k + reach];
      }
      horiz[row + x] = acc * invSum;
    }
  }

  const out = new Uint8ClampedArray(total);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -reach; k <= reach; k++) {
        const sy = Math.max(0, Math.min(height - 1, y + k));
        acc += horiz[sy * width + x] * weights[k + reach];
      }
      out[row + x] = Math.round(Math.max(0, Math.min(255, acc * invSum)));
    }
  }
  return out;
}

/**
 * Превращает вырезку в мягкий монохромный полупрозрачный силуэт тела без цветного фото и фона.
 * @param {Uint8ClampedArray} pixels
 * @param {Uint8ClampedArray} alpha
 * @returns {void}
 */
export function applyMonochromeGhostSilhouette(pixels, alpha) {
  const count = Math.min(alpha.length, Math.floor(pixels.length / 4));
  for (let i = 0; i < count; i++) {
    const a = alpha[i];
    const off = i * 4;
    if (a <= 0) {
      pixels[off] = 0;
      pixels[off + 1] = 0;
      pixels[off + 2] = 0;
      pixels[off + 3] = 0;
      continue;
    }
    const isRim = a < 235;
    pixels[off] = isRim ? 248 : 226;
    pixels[off + 1] = isRim ? 250 : 232;
    pixels[off + 2] = isRim ? 252 : 240;
    const baseA = Math.round((pixels[off + 3] * a) / 255);
    pixels[off + 3] = Math.round(baseA * (isRim ? 0.62 : 0.48));
  }
}

/**
 * Короткая детерминированная FNV-1a сигнатура строки для ключа кэша вырезки.
 * @param {string} poseId
 * @param {string} photoSrc
 * @returns {string}
 */
export function buildCutoutCacheKey(poseId, photoSrc) {
  const safeId = String(poseId || "pose").trim() || "pose";
  const src = String(photoSrc || "");
  let hash = 0x811c9dc5;
  for (let i = 0; i < src.length; i++) {
    hash ^= src.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${safeId}::g3_${(hash >>> 0).toString(36)}_${src.length.toString(36)}`;
}
