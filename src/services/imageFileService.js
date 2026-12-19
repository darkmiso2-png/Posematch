/**
 * Сервис чтения, валидации и кропа растровых фото + захвата кадра видео.
 * Реэкспортируется через `cameraService.js` для сохранения `vi.spyOn`.
 */
import {
  COLLAGE_PROBE_MAX_SIDE,
  PHOTO_DECODE_TIMEOUT_MS,
  computeCropPixelRect,
  validatePhotoDimensions,
  validatePhotoUploadEntry
} from "../core/preCropLogic.js";

const STORED_MAX_SIDE = 960;

/**
 * @typedef {Object} LoadedImageResult
 * @property {HTMLImageElement} img
 * @property {string} dataUrl
 * @property {number} aspect
 * @property {number} [width]
 * @property {number} [height]
 */

/** @param {string} msg @param {string} code @param {string} [title] @param {string} [desc] */
function makePhotoError(msg, code, title, desc) {
  return Object.assign(new Error(msg), {
    code,
    ...(title ? { title } : {}),
    ...(desc ? { desc } : {})
  });
}

/**
 * Рисует кадр на временном `<canvas>`, кодирует через `toDataURL` под `try/catch`
 * и гарантированно сбрасывает `width = 0; height = 0` в `finally`.
 * @param {number} width
 * @param {number} height
 * @param {(ctx: CanvasRenderingContext2D) => void} draw
 * @param {string} [mimeType]
 * @param {number} [quality]
 * @returns {string | null}
 */
function encodeTempCanvas(width, height, draw, mimeType = "image/jpeg", quality = 0.86) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  try {
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    draw(ctx);
    try {
      return c.toDataURL(mimeType, quality);
    } catch {
      return null;
    }
  } finally {
    c.width = 0;
    c.height = 0;
  }
}

/**
 * Захват чистого кадра видео без HUD и наложений с освобождением временного `<canvas>`.
 * @param {HTMLVideoElement} videoEl
 * @param {boolean} [mirrored]
 * @param {string} [mimeType]
 * @param {number} [quality]
 * @returns {string | null}
 */
export function captureVideoFrame(
  videoEl,
  mirrored = true,
  mimeType = "image/jpeg",
  quality = 0.92
) {
  const vw = videoEl.videoWidth;
  const vh = videoEl.videoHeight;
  if (!vw || !vh) return null;
  return encodeTempCanvas(
    vw,
    vh,
    (ctx) => {
      if (mirrored) (ctx.translate(vw, 0), ctx.scale(-1, 1));
      ctx.drawImage(videoEl, 0, 0, vw, vh);
    },
    mimeType,
    quality
  );
}

/**
 * Декодирует `HTMLImageElement` из URL с таймаутом `10s`, очисткой `onload/onerror` и `revokeObjectURL`.
 * @param {string} url
 * @param {{ timeoutMs?: number, revokeOnSettle?: boolean }} [options]
 * @returns {Promise<HTMLImageElement>}
 */
function decodeImageFromUrl(url, options = {}) {
  const timeoutMs = options.timeoutMs ?? PHOTO_DECODE_TIMEOUT_MS;
  const revokeOnSettle = Boolean(options.revokeOnSettle);
  return new Promise((resolve, reject) => {
    const img = new Image();
    let done = false;
    const settleCleanup = () => {
      if (timer !== null) globalThis.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      if (revokeOnSettle) URL.revokeObjectURL(url);
    };
    const timer =
      timeoutMs > 0
        ? globalThis.setTimeout(() => {
            if (done) return;
            done = true;
            settleCleanup();
            img.src = "";
            reject(
              makePhotoError(
                "Фото открывалось слишком долго — попробуй выбрать другой кадр.",
                "timeout",
                "Не удалось открыть фото",
                "Попробуй выбрать другой снимок из галереи"
              )
            );
          }, timeoutMs)
        : null;
    img.onload = () => {
      if (done) return;
      done = true;
      settleCleanup();
      resolve(img);
    };
    img.onerror = () => {
      if (done) return;
      done = true;
      settleCleanup();
      reject(
        makePhotoError(
          "Не удалось прочитать изображение",
          "decode",
          "Этот файл не получится открыть",
          "Подойдёт обычное фото из галереи (до 20 МБ)"
        )
      );
    };
    img.src = url;
  });
}

/**
 * Загрузка `HTMLImageElement` с проверками MIME, `<= 20 МБ`, `<= 24 Мп`, таймаутом `10s` и `0×0` в `finally`.
 * @param {Blob | File} fileOrBlob
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<LoadedImageResult>}
 */
export async function loadImageFile(fileOrBlob, options = {}) {
  const check = validatePhotoUploadEntry(fileOrBlob);
  if (!check.ok) throw makePhotoError(check.error, check.reason, check.title, check.desc);
  const url = URL.createObjectURL(fileOrBlob);
  const img = await decodeImageFromUrl(url, {
    timeoutMs: options.timeoutMs ?? PHOTO_DECODE_TIMEOUT_MS,
    revokeOnSettle: true
  });
  const iw = img.naturalWidth || img.width || 480;
  const ih = img.naturalHeight || img.height || 640;
  const dim = validatePhotoDimensions(iw, ih);
  if (!dim.ok) throw makePhotoError(dim.error, dim.reason, dim.title, dim.desc);
  const scale = Math.min(1, STORED_MAX_SIDE / Math.max(iw, ih));
  const [tw, th] = [Math.max(1, Math.round(iw * scale)), Math.max(1, Math.round(ih * scale))];
  const dataUrl = encodeTempCanvas(tw, th, (ctx) => ctx.drawImage(img, 0, 0, tw, th));
  if (dataUrl === null) {
    throw makePhotoError(
      "Не удалось подготовить изображение для анализа.",
      "encode",
      "Этот файл не получится открыть",
      "Подойдёт обычное фото из галереи (до 20 МБ)"
    );
  }
  return { img, dataUrl, aspect: iw / ih, width: iw, height: ih };
}

/**
 * Снимает уменьшенную RGBA-пробу (`<= 160px`) для детектора коллажей `AI-35`.
 * @param {HTMLImageElement | HTMLCanvasElement} source
 * @param {number} [maxSide]
 * @returns {{ rgba: Uint8ClampedArray, width: number, height: number } | null}
 */
export function sampleImageCollageProbe(source, maxSide = COLLAGE_PROBE_MAX_SIDE) {
  const sw = ("naturalWidth" in source ? source.naturalWidth : 0) || source.width || 0;
  const sh = ("naturalHeight" in source ? source.naturalHeight : 0) || source.height || 0;
  if (sw < 16 || sh < 16) return null;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const [w, h] = [Math.max(16, Math.round(sw * scale)), Math.max(16, Math.round(sh * scale))];
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  try {
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, w, h);
    return { rgba: ctx.getImageData(0, 0, w, h).data, width: w, height: h };
  } catch {
    return null;
  } finally {
    c.width = 0;
    c.height = 0;
  }
}

/**
 * Вырезает нормализованный фрагмент `0..1` из фото в Data URL + `HTMLImageElement` (`0×0` в `finally`).
 * @param {HTMLImageElement} img
 * @param {import("../core/preCropLogic.js").NormCropRect} rect
 * @param {{ maxSide?: number, timeoutMs?: number }} [options]
 * @returns {Promise<LoadedImageResult>}
 */
export async function cropImageToLoadedResult(img, rect, options = {}) {
  const [nw, nh] = [img.naturalWidth || img.width || 480, img.naturalHeight || img.height || 640];
  const px = computeCropPixelRect(rect, nw, nh);
  const scale = Math.min(1, (options.maxSide ?? STORED_MAX_SIDE) / Math.max(px.sw, px.sh));
  const [tw, th] = [Math.max(1, Math.round(px.sw * scale)), Math.max(1, Math.round(px.sh * scale))];
  const dataUrl = encodeTempCanvas(tw, th, (ctx) =>
    ctx.drawImage(img, px.sx, px.sy, px.sw, px.sh, 0, 0, tw, th)
  );
  if (!dataUrl) throw makePhotoError("Не удалось обрезать изображение", "encode");
  const croppedImg = await decodeImageFromUrl(dataUrl, {
    timeoutMs: options.timeoutMs ?? PHOTO_DECODE_TIMEOUT_MS,
    revokeOnSettle: false
  });
  return { img: croppedImg, dataUrl, aspect: px.sw / px.sh, width: px.sw, height: px.sh };
}
