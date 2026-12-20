/**
 * DOM-free логика Pre-Crop одной позы, лимитов фото (`20 МБ` / `24 Мп` / `< 96px`),
 * перетаскивания рамки целиком (pan) и контекстных советов Пози.
 */
import { clamp } from "./poseMath.js";
import { validateUploadPhotoMime } from "./trackingModeLogic.js";

export const PHOTO_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;
const PHOTO_UPLOAD_MAX_PIXELS = 24_000_000;
export const PHOTO_DECODE_TIMEOUT_MS = 10_000;
const PRECROP_MIN_PIXELS = 96;

/**
 * @typedef {"free" | "3:4" | "4:3" | "1:1"} PreCropRatioId
 * @typedef {"tl" | "tr" | "bl" | "br"} CropCornerId
 * @typedef {{ x: number, y: number, w: number, h: number }} NormCropRect
 */

const RATIO_VALUE = Object.freeze({ "3:4": 3 / 4, "4:3": 4 / 3, "1:1": 1 });
const GALLERY_HINT = "Подойдёт обычное фото из галереи (до 20 МБ)";

/** @type {Readonly<Record<PreCropRatioId, string>>} */
const RATIO_TIPS = Object.freeze({
  free: "Оставь в рамке одного человека — так я точнее найду все точки позы",
  "3:4": "3:4 — классический вертикальный кадр для портретов и ленты",
  "4:3": "4:3 — удобно для горизонтальных кадров и широких поз в движении",
  "1:1": "1:1 — квадратный кроп отлично выделяет силуэт по центру"
});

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

/**
 * Перемещает рамку обрезки целиком в координатах `0..1` без изменения размеров и пропорций.
 * @param {NormCropRect} rect
 * @param {number} deltaX
 * @param {number} deltaY
 * @returns {NormCropRect}
 */
export function panCropRect(rect, deltaX, deltaY) {
  const w = clamp(Number.isFinite(rect.w) ? rect.w : 1, 0.02, 1);
  const h = clamp(Number.isFinite(rect.h) ? rect.h : 1, 0.02, 1);
  const dx = Number.isFinite(deltaX) ? deltaX : 0;
  const dy = Number.isFinite(deltaY) ? deltaY : 0;
  return {
    x: clamp((Number.isFinite(rect.x) ? rect.x : 0) + dx, 0, Math.max(0, 1 - w)),
    y: clamp((Number.isFinite(rect.y) ? rect.y : 0) + dy, 0, Math.max(0, 1 - h)),
    w,
    h
  };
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

/** @param {boolean} [tooSmall] */
export const formatPreCropCtaText = (tooSmall = false) =>
  tooSmall ? "Раздвинь рамку" : "Найти позу";

/**
 * Контекстная 1-строчная подсказка Пози в Прекропе.
 * @param {PreCropRatioId} ratioId
 * @param {boolean} [tooSmall]
 * @param {boolean} [expanded]
 * @returns {string}
 */
export function getPreCropMentorTip(ratioId, tooSmall = false, expanded = false) {
  if (tooSmall) return "Рамка слишком маленькая — раздвинь уголки, чтобы я разглядел позу";
  if (expanded) return "Двигай саму рамку целиком или тяни за любой из 4 уголков";
  return RATIO_TIPS[ratioId] || RATIO_TIPS.free;
}
