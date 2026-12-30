/**
 * Нативный мост `PozyNativeVision` (`Delegate.CPU`, Шаг 4 v1.5): источники без URL-литералов,
 * AI-35 кроп-проба (`<= 160px`, `0×0` в `finally`), сессии, статичное лицо, «Призрак» и dispose.
 */
import { IMAGE_PREPROCESS_PAD_RATIO } from "../core/constants.js";
import { CUTOUT_MAX_DIMENSION } from "../core/cutoutMaskLogic.js";
import * as facePose from "../core/facePoseLogic.js";
import { t } from "../core/i18n.js";
import { detectBlackBorderCrop, remapCroppedLandmarks } from "../core/imageBorderCropLogic.js";
import { clamp, remapPaddedLandmarks } from "../core/poseMath.js";
import { base64ToFileOrBlob, getCapacitorPlugin } from "./capacitorRuntime.js";

const [PROBE_MAX, DATAURL_MAX, IMG_TIMEOUT_MS] = [160, 2048, 10_000];
let attemptSeq = 0;

/** @typedef {{ sourceType: "asset" | "dataUrl", source: string }} NativeVisionSource */
/** @typedef {{ plugin: import("./capacitorRuntime.js").PozyNativeVisionPlugin, sessionId: string, attemptId: string, width: number, height: number }} OpenNativeVisionSession */

const visionPlugin = () => getCapacitorPlugin("PozyNativeVision");
/** @param {string} [error] */
const faceFail = (error) => ({
  found: false,
  faceData: null,
  blendshapes: null,
  ...(error ? { error } : {})
});

/**
 * Операция на временном `<canvas>` с гарантированным `0×0` в `finally`.
 * @template T
 * @param {number} w @param {number} h @param {boolean} willRead
 * @param {(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => T | null} fn
 * @returns {T | null}
 */
function withTempCanvas(w, h, willRead, fn) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  [c.width, c.height] = [w, h];
  try {
    const ctx = willRead
      ? c.getContext("2d", { willReadFrequently: true }) || c.getContext("2d")
      : c.getContext("2d");
    return ctx ? fn(ctx, c) : null;
  } catch {
    return null;
  } finally {
    try {
      [c.width, c.height] = [0, 0];
    } catch {}
  }
}

/** @param {HTMLImageElement | HTMLCanvasElement | null | undefined} img */
const readDims = (img) => {
  const el = /** @type {HTMLImageElement | null | undefined} */ (img);
  return { w: el?.naturalWidth || img?.width || 0, h: el?.naturalHeight || img?.height || 0 };
};

/**
 * Нормализует строковый источник фото в `{ sourceType: "asset" | "dataUrl", source }` без URL-литералов.
 * @param {unknown} raw @returns {NativeVisionSource | null}
 */
function normalizeNativeVisionSourceString(raw) {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return null;
  if (s.startsWith("data:image/")) return { sourceType: "dataUrl", source: s };
  if (s.startsWith("./assets/") || s.startsWith("/assets/") || s.startsWith("assets/")) {
    return { sourceType: "asset", source: s.replace(/^\.?\/+/, "").split(/[?#]/)[0] };
  }
  try {
    const u = new URL(s);
    if (u.hostname === "localhost" && u.pathname.startsWith("/assets/")) {
      return { sourceType: "asset", source: u.pathname.slice(1) };
    }
  } catch {}
  return null;
}

/** @param {HTMLImageElement | HTMLCanvasElement | null | undefined} img @returns {NativeVisionSource | null} */
function resolveImageSource(img) {
  if (!img) return null;
  const srcAttr = /** @type {HTMLImageElement} */ (img).src;
  const direct = typeof srcAttr === "string" ? normalizeNativeVisionSourceString(srcAttr) : null;
  if (direct) return direct;
  const { w, h } = readDims(img);
  if (w < 4 || h < 4) return null;
  const cv = /** @type {HTMLCanvasElement} */ (img);
  if (typeof cv.toDataURL === "function" && Math.max(w, h) <= DATAURL_MAX) {
    try {
      const url = cv.toDataURL("image/png");
      if (url.startsWith("data:image/")) return { sourceType: "dataUrl", source: url };
    } catch {}
  }
  const sc = Math.min(1, DATAURL_MAX / Math.max(w, h));
  const [ow, oh] = [Math.max(4, Math.round(w * sc)), Math.max(4, Math.round(h * sc))];
  return withTempCanvas(ow, oh, false, (ctx, c) => {
    if (!ctx.drawImage) return null;
    ctx.drawImage(img, 0, 0, ow, oh);
    const url = c.toDataURL("image/png");
    return url.startsWith("data:image/") ? { sourceType: "dataUrl", source: url } : null;
  });
}

/** Лёгкая AI-35 кроп-проба чёрных полей (`<= 160px`, `0×0` в `finally`). @param {HTMLImageElement | HTMLCanvasElement | null | undefined} img */
export function probeNativeBorderCrop(img) {
  const { w, h } = readDims(img);
  if (!img || w < 4 || h < 4) return null;
  const sc = Math.min(1, PROBE_MAX / Math.max(w, h));
  const [pw, ph] = [Math.max(4, Math.round(w * sc)), Math.max(4, Math.round(h * sc))];
  return withTempCanvas(pw, ph, true, (ctx) => {
    if (!ctx.drawImage || !ctx.getImageData) return null;
    ctx.fillStyle = "#9E9E9E";
    ctx.fillRect?.(0, 0, pw, ph);
    ctx.drawImage(img, 0, 0, pw, ph);
    const data = ctx.getImageData(0, 0, pw, ph)?.data;
    const det = data ? detectBlackBorderCrop(data, pw, ph) : null;
    return det?.hasBorders ? det : null;
  });
}

/** Декодирует плоский массив `[x, y, z, vis, ...]` в `JointPoint[]`. @param {unknown} flat @param {number} [minCount] */
export function decodeVisionFlatLandmarks(flat, minCount = 1) {
  if (!Array.isArray(flat) || flat.length < minCount * 4) return null;
  const count = Math.floor(flat.length / 4);
  /** @type {import("../core/types.js").JointPoint[]} */
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const o = i * 4;
    const [x, y, z, v] = [
      Number(flat[o]),
      Number(flat[o + 1]),
      Number(flat[o + 2]),
      Number(flat[o + 3])
    ];
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    out.push({
      x,
      y,
      z: Number.isFinite(z) ? z : 0,
      visibility: Number.isFinite(v) ? clamp(v, 0, 1) : 1
    });
  }
  return out;
}

/** Открывает сессию изображения в `PozyNativeVision`. @param {HTMLImageElement | HTMLCanvasElement} img @param {{ attemptId?: string, maxDim?: number }} [options] @returns {Promise<OpenNativeVisionSession | null>} */
export async function openNativeVisionSession(img, options = {}) {
  const plugin = visionPlugin();
  const src = plugin?.openImageSession ? resolveImageSource(img) : null;
  if (!plugin?.openImageSession || !src) return null;
  const attemptId = options.attemptId || `vision-${++attemptSeq}-${Date.now()}`;
  const req = {
    attemptId,
    ...src,
    ...(typeof options.maxDim === "number" ? { maxDim: options.maxDim } : {})
  };
  const res = await plugin.openImageSession(req);
  if (!res?.ok || !res.sessionId) return null;
  const { w, h } = readDims(img);
  return {
    plugin,
    sessionId: res.sessionId,
    attemptId,
    width: res.width || w || 480,
    height: res.height || h || 640
  };
}

/** Закрывает сессию изображения в `PozyNativeVision`. @param {import("./capacitorRuntime.js").PozyNativeVisionPlugin | null | undefined} plugin @param {string} sessionId @param {string} [attemptId] */
export async function closeNativeVisionSession(plugin, sessionId, attemptId) {
  if (plugin?.closeImageSession && sessionId) {
    await Promise.resolve(plugin.closeImageSession({ sessionId, attemptId })).catch(() => {});
  }
}

/** @param {import("../core/types.js").JointPoint[]} lms @param {ArrayLike<number> | null | undefined} matrix */
function resolveNativeFacePose(lms, matrix) {
  const hit = facePose.extractFacePoseFromDetection({
    faceLandmarks: lms,
    transformationMatrix: matrix || null
  });
  if (hit) return hit;
  const euler = facePose.extractEulerFromFaceMatrix(matrix || null);
  if (!euler || lms.length < 4) return null;
  let [sx, sy, n] = [0, 0, 0];
  for (const p of lms) {
    if (Number.isFinite(p.x) && Number.isFinite(p.y))
      [sx, sy, n] = [sx + clamp(p.x, 0, 1), sy + clamp(p.y, 0, 1), n + 1];
  }
  return n < 4
    ? null
    : facePose.sanitizeFaceReferencePose({
        ...euler,
        centerX: sx / n,
        centerY: sy / n,
        radiusX: 0.16,
        radiusY: 0.2,
        eyeLineY: -0.1,
        noseOffsetX: 0,
        isProfile: Math.abs(euler.yawDeg) >= 45,
        autoDetected: true
      });
}

/** Статичная IMAGE-детекция лица через `PozyNativeVision.detectFaceStep`. @param {HTMLImageElement | HTMLCanvasElement} img @param {unknown} [lang] */
export async function detectFaceOnImageNative(img, lang = "RU") {
  const { w, h } = readDims(img);
  if (!img || w < 4 || h < 4) return faceFail(t("face.err.notReady", lang));
  const plugin = visionPlugin();
  if (!plugin?.detectFaceStep) return faceFail(t("face.err.modelLoad", lang));
  const crop = probeNativeBorderCrop(img);
  const cropRect = crop ? { sx: crop.normX, sy: crop.normY, sw: crop.normW, sh: crop.normH } : null;
  const ses = await openNativeVisionSession(img);
  if (!ses) return faceFail(t("face.err.detect", lang));
  try {
    /** @param {number} padRatio */
    const runStep = async (padRatio) => {
      const res = await plugin.detectFaceStep?.({
        sessionId: ses.sessionId,
        ...(padRatio > 0 ? { padRatio } : {}),
        ...(cropRect ? { cropRect } : {})
      });
      let lms = res?.ok && res.found ? decodeVisionFlatLandmarks(res.faceLandmarksFlat, 10) : null;
      if (!lms) return null;
      if (padRatio > 0) lms = remapPaddedLandmarks(lms, padRatio, null);
      if (crop) lms = remapCroppedLandmarks(lms, crop);
      const faceData = resolveNativeFacePose(lms, res?.transformationMatrix);
      const bs =
        Array.isArray(res?.blendshapes) && res.blendshapes.length > 0 ? res.blendshapes : null;
      return faceData ? { found: true, faceData, blendshapes: bs } : null;
    };
    return (await runStep(0)) || (await runStep(IMAGE_PREPROCESS_PAD_RATIO)) || faceFail();
  } catch (err) {
    console.warn("Native static face detection error:", err);
    return faceFail(t("face.err.detect", lang));
  } finally {
    await closeNativeVisionSession(ses.plugin, ses.sessionId, ses.attemptId);
  }
}

/** @param {string} photoSrc @returns {Promise<NativeVisionSource | null>} */
async function resolveCutoutSource(photoSrc) {
  const direct = normalizeNativeVisionSourceString(photoSrc);
  if (direct || typeof Image === "undefined" || !photoSrc) return direct;
  if (!String(photoSrc).trim().startsWith("blob:")) return null;
  const img = await new Promise((resolve) => {
    const el = new Image();
    let done = false;
    const end = (/** @type {HTMLImageElement | null} */ v, timedOut = false) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      el.onload = null;
      el.onerror = null;
      if (timedOut) {
        try {
          el.src = "";
        } catch {}
      }
      resolve(v);
    };
    const timer = setTimeout(() => end(null, true), IMG_TIMEOUT_MS);
    [el.onload, el.onerror, el.src] = [() => end(el), () => end(null), photoSrc];
  });
  return resolveImageSource(/** @type {HTMLImageElement | null} */ (img));
}

/** Строит `Blob` вырезки «Призрака» через `PozyNativeVision.segmentCutout` (0 WASM). @param {string} photoSrc */
export async function buildNativeCutoutBlob(photoSrc) {
  const plugin = visionPlugin();
  const src = plugin?.segmentCutout ? await resolveCutoutSource(photoSrc) : null;
  if (!plugin?.segmentCutout || !src) return null;
  try {
    const res = await plugin.segmentCutout({ ...src, maxDim: CUTOUT_MAX_DIMENSION });
    return res?.ok && res.base64 ? base64ToFileOrBlob(res.base64, res.mime || "image/webp") : null;
  } catch (err) {
    console.warn("Native cutout segmentation error:", err);
    return null;
  }
}

/** Освобождает нативные IMAGE-модели `PozyNativeVision`. @returns {Promise<void>} */
export async function disposeNativeVisionModels() {
  await Promise.resolve(visionPlugin()?.disposeImageModels?.()).catch(() => {});
}
