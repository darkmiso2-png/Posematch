/**
 * DOM-free логика `[0.12]` Pre-Crop, лимитов фото (`20 МБ` / `24 Мп` / `< 96px`)
 * и детектора сетки коллажей `AI-35` (`2x2 | 1x2 | 2x1 | 3`) по RGBA-пробе `<= 160px`.
 */
import { clamp } from "./poseMath.js";
import { validateUploadPhotoMime } from "./trackingModeLogic.js";

export const PHOTO_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;
const PHOTO_UPLOAD_MAX_PIXELS = 24_000_000;
export const PHOTO_DECODE_TIMEOUT_MS = 10_000;
const PRECROP_MIN_PIXELS = 96;
export const COLLAGE_PROBE_MAX_SIDE = 160;

/**
 * @typedef {"free" | "3:4" | "4:3" | "1:1"} PreCropRatioId
 * @typedef {"2x2" | "1x2" | "2x1" | "3"} CollageLayoutId
 * @typedef {"tl" | "tr" | "bl" | "br"} CropCornerId
 * @typedef {{ x: number, y: number, w: number, h: number }} NormCropRect
 * @typedef {{ num: number, x: number, y: number, w: number, h: number }} CollageCellRect
 * @typedef {{ isCollage: boolean, layout: CollageLayoutId | null, confidence: number, seamX: number, seamY: number }} CollageDetectionResult
 */

const RATIO_VALUE = Object.freeze({ "3:4": 3 / 4, "4:3": 4 / 3, "1:1": 1 });
const SEAM_THRESHOLD = 0.6;
const GALLERY_HINT = "Подойдёт обычное фото из галереи (до 20 МБ)";

/** @param {number} bytes @returns {string} */
const formatMegabytesRu = (bytes) =>
  `${Math.max(0, bytes / (1024 * 1024))
    .toFixed(1)
    .replace(".", ",")} МБ`;

/** @template {string} R @param {R} reason @param {string} title @param {string} desc @param {string} error */
const fail = (reason, title, desc, error) => ({
  ok: /** @type {const} */ (false),
  reason,
  title,
  desc,
  error
});

/**
 * Проверяет MIME (без SVG) и размер файла (`<= 20 МБ`, поддержка `MockFile` без `.size`).
 * @param {{ type?: unknown, name?: unknown, size?: unknown } | null | undefined} file
 * @returns {{ ok: true, mime: "image/jpeg" | "image/png" | "image/webp" } | { ok: false, reason: "mime" | "size" | "empty", title: string, desc: string, error: string }}
 */
export function validatePhotoUploadEntry(file) {
  const mime = validateUploadPhotoMime(file);
  if (!mime.ok) return fail("mime", "Этот файл не получится открыть", GALLERY_HINT, mime.error);
  if (file && typeof file.size === "number" && Number.isFinite(file.size)) {
    if (file.size <= 0) {
      return fail(
        "empty",
        "Фото не выбрано",
        "Выбери снимок из галереи или отправь через «Поделиться»",
        "Выбранный файл пуст."
      );
    }
    if (file.size > PHOTO_UPLOAD_MAX_BYTES) {
      const mb = formatMegabytesRu(file.size);
      return fail(
        "size",
        `Фото слишком тяжёлое (${mb})`,
        "Подойдёт снимок до 20 МБ — выбери другой кадр",
        `Фото слишком тяжёлое (${mb}). Подойдёт снимок до 20 МБ.`
      );
    }
  }
  return { ok: true, mime: mime.mime };
}

/**
 * Проверяет разрешение фото (`<= 24 Мп`) до аллокации `<canvas>`.
 * @param {number} width @param {number} height
 * @returns {{ ok: true } | { ok: false, reason: "pixels", title: string, desc: string, error: string }}
 */
export function validatePhotoDimensions(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return fail(
      "pixels",
      "Не удалось открыть фото",
      GALLERY_HINT,
      "Некорректные размеры изображения."
    );
  }
  const px = width * height;
  if (px > PHOTO_UPLOAD_MAX_PIXELS) {
    const mp = (px / 1_000_000).toFixed(1).replace(".", ",");
    return fail(
      "pixels",
      `Фото слишком большое (${mp} Мп)`,
      "Подойдёт снимок до 24 Мп — выбери другой кадр",
      `Фото слишком большое (${mp} Мп). Подойдёт снимок до 24 Мп.`
    );
  }
  return { ok: true };
}

/** @returns {NormCropRect} */
export const createFullCropRect = () => ({ x: 0, y: 0, w: 1, h: 1 });

/** @param {NormCropRect} r @returns {boolean} */
export const isFullCropRect = (r) => r.x <= 0.002 && r.y <= 0.002 && r.w >= 0.996 && r.h >= 0.996;

/** @param {number} imgAspect @param {PreCropRatioId} ratioId @returns {NormCropRect} */
export function fitAspectCropRect(imgAspect, ratioId) {
  const target = ratioId !== "free" ? RATIO_VALUE[ratioId] : null;
  if (!target || !Number.isFinite(imgAspect) || imgAspect <= 0) return createFullCropRect();
  if (imgAspect >= target) {
    const w = clamp(target / imgAspect, 0.1, 1);
    return { x: (1 - w) / 2, y: 0, w, h: 1 };
  }
  const h = clamp(imgAspect / target, 0.1, 1);
  return { x: 0, y: (1 - h) / 2, w: 1, h };
}

/**
 * Перетаскивание одного из 4 углов рамки обрезки в координатах `0..1`.
 * @param {NormCropRect} rect @param {CropCornerId} corner @param {number} normX @param {number} normY
 * @param {{ ratioId?: PreCropRatioId, imgAspect?: number, minNorm?: number }} [options]
 * @returns {NormCropRect}
 */
export function resizeCropRectByCorner(rect, corner, normX, normY, options = {}) {
  const minN = clamp(options.minNorm ?? 0.05, 0.02, 0.4);
  const [px, py] = [clamp(normX, 0, 1), clamp(normY, 0, 1)];
  const [isL, isT] = [corner === "tl" || corner === "bl", corner === "tl" || corner === "tr"];
  const [ax, ay] = [isL ? rect.x + rect.w : rect.x, isT ? rect.y + rect.h : rect.y];
  const [maxW, maxH] = [isL ? ax : 1 - ax, isT ? ay : 1 - ay];
  let w = clamp((isL ? -1 : 1) * (px - ax), Math.min(minN, maxW), maxW);
  let h = clamp((isT ? -1 : 1) * (py - ay), Math.min(minN, maxH), maxH);
  const target =
    options.ratioId && options.ratioId !== "free" ? RATIO_VALUE[options.ratioId] : null;
  if (target) {
    const nr = target / (options.imgAspect && options.imgAspect > 0 ? options.imgAspect : 1);
    if (w / nr <= maxH) h = w / nr;
    else ((h = maxH), (w = Math.min(maxW, h * nr)));
    if (w < minN && minN / nr <= maxH) ((w = Math.min(maxW, minN)), (h = w / nr));
  }
  return { x: clamp(isL ? ax - w : ax, 0, 1 - w), y: clamp(isT ? ay - h : ay, 0, 1 - h), w, h };
}

/** @param {NormCropRect} rect @param {number} naturalWidth @param {number} naturalHeight */
export function computeCropPixelRect(rect, naturalWidth, naturalHeight) {
  const [nw, nh] = [Math.max(1, Math.round(naturalWidth)), Math.max(1, Math.round(naturalHeight))];
  const sx = clamp(Math.round(rect.x * nw), 0, nw - 1);
  const sy = clamp(Math.round(rect.y * nh), 0, nh - 1);
  const sw = clamp(Math.round(rect.w * nw), 1, nw - sx);
  const sh = clamp(Math.round(rect.h * nh), 1, nh - sy);
  return { sx, sy, sw, sh, tooSmall: sw < PRECROP_MIN_PIXELS || sh < PRECROP_MIN_PIXELS };
}

/** @param {number} availW @param {number} availH @param {number} imgAspect */
export function computeContainedFrameSize(availW, availH, imgAspect) {
  const [sw, sh] = [Math.max(120, availW), Math.max(120, availH)];
  const r = Number.isFinite(imgAspect) && imgAspect > 0 ? imgAspect : 3 / 4;
  let [w, h] = [sw, Math.round(sw / r)];
  if (h > sh) ((h = sh), (w = Math.round(sh * r)));
  return { width: Math.max(120, w), height: Math.max(120, h) };
}

/** @param {CollageLayoutId} layout @param {number} [seamX] @param {number} [seamY] @returns {CollageCellRect[]} */
export function getCollageCells(layout, seamX = 0.5, seamY = 0.5) {
  const [sx, sy] = [clamp(seamX, 0.25, 0.75), clamp(seamY, 0.25, 0.75)];
  const [rx, ry] = [1 - sx, 1 - sy];
  const c = (
    /** @type {number} */ num,
    /** @type {number} */ x,
    /** @type {number} */ y,
    /** @type {number} */ w,
    /** @type {number} */ h
  ) => ({ num, x, y, w, h });
  if (layout === "1x2") return [c(1, 0, 0, sx, 1), c(2, sx, 0, rx, 1)];
  if (layout === "2x1") return [c(1, 0, 0, 1, sy), c(2, 0, sy, 1, ry)];
  if (layout === "3") return [c(1, 0, 0, sx, 1), c(2, sx, 0, rx, sy), c(3, sx, sy, rx, ry)];
  return [c(1, 0, 0, sx, sy), c(2, sx, 0, rx, sy), c(3, 0, sy, sx, ry), c(4, sx, sy, rx, ry)];
}

/** @param {Uint8ClampedArray | Uint8Array | number[]} rgba @param {number} p1 @param {number} p2 */
const pxDelta = (rgba, p1, p2) =>
  (Math.abs(rgba[p1] - rgba[p2]) +
    Math.abs(rgba[p1 + 1] - rgba[p2 + 1]) +
    Math.abs(rgba[p1 + 2] - rgba[p2 + 2])) /
  3;

/** @param {Uint8ClampedArray | Uint8Array | number[]} rgba @param {number} w @param {boolean} isV @param {number} pos @param {number} s0 @param {number} s1 */
function lineStats(rgba, w, isV, pos, s0, s1) {
  const n = Math.max(1, s1 - s0 + 1);
  let [sr, sg, sb, close] = [0, 0, 0, 0];
  for (let i = s0; i <= s1; i += 1) {
    const p = ((isV ? i : pos) * w + (isV ? pos : i)) * 4;
    sr += rgba[p];
    sg += rgba[p + 1];
    sb += rgba[p + 2];
  }
  const [mr, mg, mb] = [sr / n, sg / n, sb / n];
  for (let i = s0; i <= s1; i += 1) {
    const p = ((isV ? i : pos) * w + (isV ? pos : i)) * 4;
    if (
      (Math.abs(rgba[p] - mr) + Math.abs(rgba[p + 1] - mg) + Math.abs(rgba[p + 2] - mb)) / 3 <=
      22
    )
      close += 1;
  }
  return { mr, mg, mb, uniform: close / n };
}

/** @param {Uint8ClampedArray | Uint8Array | number[]} rgba @param {number} w @param {boolean} isV @param {number} a @param {number} b @param {number} s0 @param {number} s1 */
function lineDelta(rgba, w, isV, a, b, s0, s1) {
  const n = Math.max(1, s1 - s0 + 1);
  let [sum, strong] = [0, 0];
  for (let i = s0; i <= s1; i += 1) {
    const d = pxDelta(
      rgba,
      ((isV ? i : a) * w + (isV ? a : i)) * 4,
      ((isV ? i : b) * w + (isV ? b : i)) * 4
    );
    sum += d;
    if (d >= 22) strong += 1;
  }
  return { mean: sum / n, frac: strong / n };
}

/** @param {Uint8ClampedArray | Uint8Array | number[]} rgba @param {number} w @param {number} h @param {boolean} isV @param {number} s0 @param {number} s1 */
function findSeam(rgba, w, h, isV, s0, s1) {
  const dim = isV ? w : h;
  const [loL, hiL, maxH] = [
    Math.max(4, Math.floor(dim * 0.35)),
    Math.min(dim - 5, Math.ceil(dim * 0.65)),
    Math.max(2, Math.round(dim * 0.04))
  ];
  let [bestPos, bestScore] = [Math.floor(dim / 2), 0];
  for (let pos = loL; pos <= hiL; pos += 1) {
    let score = 0;
    const st = lineStats(rgba, w, isV, pos, s0, s1);
    if (st.uniform >= 0.88) {
      let [lo, hi] = [pos, pos];
      const same = (/** @type {number} */ k) => {
        const ks = lineStats(rgba, w, isV, k, s0, s1);
        return (
          ks.uniform >= 0.84 &&
          (Math.abs(ks.mr - st.mr) + Math.abs(ks.mg - st.mg) + Math.abs(ks.mb - st.mb)) / 3 <= 22
        );
      };
      while (lo > 2 && pos - lo < maxH && same(lo - 1)) lo -= 1;
      while (hi < dim - 3 && hi - pos < maxH && same(hi + 1)) hi += 1;
      const dA = lineDelta(rgba, w, isV, pos, Math.max(0, lo - 2), s0, s1);
      const dB = lineDelta(rgba, w, isV, pos, Math.min(dim - 1, hi + 2), s0, s1);
      const minFl = Math.min(dA.mean, dB.mean);
      if (minFl >= 24 && Math.min(dA.frac, dB.frac) >= 0.65)
        score = clamp(0.65 + (minFl - 24) / 100, 0.65, 0.98);
    }
    if (score < 0.7 && pos >= 3 && pos <= dim - 4) {
      const cr = lineDelta(rgba, w, isV, pos - 1, pos + 1, s0, s1);
      if (cr.mean >= 26 && cr.frac >= 0.68) {
        const intra =
          (lineDelta(rgba, w, isV, pos - 3, pos - 1, s0, s1).mean +
            lineDelta(rgba, w, isV, pos + 1, pos + 3, s0, s1).mean) *
          0.5;
        const ratio = cr.mean / Math.max(4, intra);
        if (ratio >= 2.4) score = Math.max(score, clamp(0.6 + (ratio - 2.4) * 0.08, 0.6, 0.94));
      }
    }
    if (score > bestScore) ((bestScore = score), (bestPos = pos));
  }
  return { pos: bestPos, norm: clamp(bestPos / dim, 0.25, 0.75), score: bestScore };
}

/**
 * AI-35 DOM-free детектор сетки коллажей (`2x2 | 1x2 | 2x1 | 3`) по RGBA-пробе `<= 160px`.
 * @param {Uint8ClampedArray | Uint8Array | number[] | null | undefined} rgba
 * @param {number} width @param {number} height @returns {CollageDetectionResult}
 */
export function detectCollageGrid(rgba, width, height) {
  const [w, h] = [Math.floor(Number(width) || 0), Math.floor(Number(height) || 0)];
  /** @param {boolean} isCollage @param {CollageLayoutId | null} layout @param {number} confidence @param {number} seamX @param {number} seamY */
  const res = (isCollage, layout, confidence, seamX, seamY) => ({
    isCollage,
    layout,
    confidence,
    seamX,
    seamY
  });
  if (!rgba || w < 16 || h < 16 || rgba.length < w * h * 4) return res(false, null, 0, 0.5, 0.5);
  const v = findSeam(rgba, w, h, true, 0, h - 1);
  const hz = findSeam(rgba, w, h, false, 0, w - 1);
  if (v.score >= SEAM_THRESHOLD && hz.score >= SEAM_THRESHOLD)
    return res(true, "2x2", (v.score + hz.score) / 2, v.norm, hz.norm);
  if (v.score >= SEAM_THRESHOLD) {
    const rH = findSeam(rgba, w, h, false, Math.min(w - 2, v.pos + 2), w - 1);
    const lH = findSeam(rgba, w, h, false, 0, Math.max(1, v.pos - 2));
    if (rH.score >= SEAM_THRESHOLD && lH.score < SEAM_THRESHOLD * 0.72)
      return res(true, "3", (v.score + rH.score) / 2, v.norm, rH.norm);
    return res(true, "1x2", v.score, v.norm, 0.5);
  }
  if (hz.score >= SEAM_THRESHOLD) return res(true, "2x1", hz.score, 0.5, hz.norm);
  return res(false, null, Math.max(v.score, hz.score), 0.5, 0.5);
}

/** @param {number} count @returns {string} */
export function pluralizePoseAccusative(count) {
  const n = Math.max(0, Math.floor(count));
  const [m10, m100] = [n % 10, n % 100];
  if (m10 === 1 && m100 !== 11) return `${n} позу`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return `${n} позы`;
  return `${n} поз`;
}

/** @param {"crop" | "splitter"} mode @param {number} activeCount @param {boolean} [tooSmall] */
export const formatPreCropCtaText = (mode, activeCount, tooSmall = false) =>
  mode === "crop"
    ? tooSmall
      ? "Раздвинь рамку"
      : "Найти позу"
    : activeCount <= 0
      ? "Выбери хотя бы один кадр"
      : `Найти ${pluralizePoseAccusative(activeCount)}`;

/** @param {number} activeCount @param {number} totalCount */
export const formatCollageHeaderTitle = (activeCount, totalCount) =>
  activeCount === totalCount
    ? `Коллаж из ${totalCount} кадров`
    : `Коллаж: ${activeCount} из ${totalCount}`;
