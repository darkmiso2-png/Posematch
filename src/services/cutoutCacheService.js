import {
  CUTOUT_MAX_DIMENSION,
  applyMonochromeGhostSilhouette,
  buildCutoutCacheKey,
  buildSoftAlphaMask,
  computeCutoutTargetSize,
  featherAlphaMask
} from "../core/cutoutMaskLogic.js";
import { createCutoutIdbStore } from "./cutoutIdbStore.js";
import { segmentPersonMaskOnImage } from "./mediapipeService.js";

const MEMORY_MAX_ENTRIES = 16;
const IDB_MAX_ENTRIES = 24;
const DEFAULT_IMAGE_LOAD_TIMEOUT_MS = 10_000;
const UNSAFE_CUTOUT_SRC_RE = /^\s*(?:javascript:|vbscript:|data:(?:text\/html|image\/svg\+xml))/i;

/** @type {((photoSrc: string) => Promise<Blob | null>) | null} */
let nativeCutoutBuilder = null;

/**
 * Регистрирует (или снимает при `null`) нативный генератор `Blob` вырезки «Призрака».
 * @param {((photoSrc: string) => Promise<Blob | null>) | null} builder
 */
export function setNativeCutoutBuilder(builder) {
  nativeCutoutBuilder = typeof builder === "function" ? builder : null;
}

/**
 * @typedef {{ width: number, height: number, data: Float32Array, coverage: number }} SegmentedMask
 * @typedef {{ key: string, poseId: string, blob: Blob, updatedAt: number }} CutoutIdbRecord
 * @typedef {{
 *   maxMemoryEntries?: number,
 *   maxIdbEntries?: number,
 *   imageLoadTimeoutMs?: number,
 *   idbTimeoutMs?: number,
 *   segmentMask?: (src: HTMLImageElement | HTMLCanvasElement) => Promise<SegmentedMask | null>,
 *   buildBlob?: (photoSrc: string, segmentMask: (src: HTMLImageElement | HTMLCanvasElement) => Promise<SegmentedMask | null>) => Promise<Blob | null>,
 *   createObjectUrl?: (blob: Blob) => string,
 *   revokeObjectUrl?: (url: string) => void,
 *   idbFactory?: IDBFactory | null
 * }} CutoutCacheDeps
 */

/** @param {string} url @param {(u: string) => void} revoke */
function safeRevoke(url, revoke) {
  if (!url || !url.startsWith("blob:")) return;
  try {
    revoke(url);
  } catch {
    /* ignore revoke error */
  }
}

/** @param {string} photoSrc @param {number} [timeoutMs] @returns {Promise<HTMLImageElement | null>} */
function loadImageForCutout(photoSrc, timeoutMs = DEFAULT_IMAGE_LOAD_TIMEOUT_MS) {
  if (typeof Image === "undefined" || !photoSrc || UNSAFE_CUTOUT_SRC_RE.test(photoSrc)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let timer = null;

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      img.onload = null;
      img.onerror = null;
    };

    const fail = () => {
      if (settled) return;
      settled = true;
      cleanup();
      img.src = "";
      resolve(null);
    };

    img.decoding = "async";
    if (/^https?:\/\//i.test(photoSrc)) img.crossOrigin = "anonymous";
    img.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(img);
    };
    img.onerror = fail;
    if (timeoutMs > 0) timer = setTimeout(fail, timeoutMs);
    img.src = photoSrc;
  });
}

/** @param {HTMLCanvasElement} canvas @returns {Promise<Blob | null>} */
async function canvasToCutoutBlob(canvas) {
  if (typeof canvas.toBlob !== "function") return null;
  /** @param {string} mime @param {number} [quality] */
  const encode = (mime, quality) =>
    new Promise((resolve) => {
      try {
        canvas.toBlob((blob) => resolve(blob && blob.size > 0 ? blob : null), mime, quality);
      } catch {
        resolve(null);
      }
    });
  return (await encode("image/webp", 0.9)) || (await encode("image/png"));
}

/**
 * @param {string} photoSrc
 * @param {(src: HTMLImageElement | HTMLCanvasElement) => Promise<SegmentedMask | null>} segmentMask
 * @param {number} [imageLoadTimeoutMs]
 * @returns {Promise<Blob | null>}
 */
async function defaultBuildCutoutBlob(
  photoSrc,
  segmentMask,
  imageLoadTimeoutMs = DEFAULT_IMAGE_LOAD_TIMEOUT_MS
) {
  if (nativeCutoutBuilder) return nativeCutoutBuilder(photoSrc);
  if (typeof document === "undefined") return null;
  const img = await loadImageForCutout(photoSrc, imageLoadTimeoutMs);
  const srcW = img?.naturalWidth || img?.width || 0;
  const srcH = img?.naturalHeight || img?.height || 0;
  if (!img || !srcW || !srcH) return null;

  const { width, height } = computeCutoutTargetSize(srcW, srcH, CUTOUT_MAX_DIMENSION);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }

  try {
    ctx.drawImage(img, 0, 0, width, height);
    const mask = await segmentMask(canvas);
    const soft = mask && buildSoftAlphaMask(mask.data, mask.width, mask.height, width, height);
    if (!soft) return null;
    const featheredAlpha = featherAlphaMask(soft.alpha, width, height, 1.25);
    const imageData = ctx.getImageData(0, 0, width, height);
    applyMonochromeGhostSilhouette(imageData.data, featheredAlpha);
    ctx.putImageData(imageData, 0, 0);
    return await canvasToCutoutBlob(canvas);
  } catch (err) {
    console.warn("Cutout canvas raster error:", err);
    return null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Безопасное чтение global indexedDB (в restricted/private-режимах геттер может бросить SecurityError).
 * @returns {IDBFactory | null}
 */
function getSafeIdbFactory() {
  try {
    return typeof indexedDB !== "undefined" ? indexedDB : null;
  } catch {
    return null;
  }
}

/**
 * Создаёт двухуровневый (Memory LRU + IndexedDB) сервис кэширования вырезок
 * с post-await epoch guard и очисткой `inFlight` при инвалидации.
 * @param {CutoutCacheDeps} [deps]
 */
export function createCutoutCacheService(deps = {}) {
  const maxMemoryEntries = deps.maxMemoryEntries ?? MEMORY_MAX_ENTRIES;
  const maxIdbEntries = deps.maxIdbEntries ?? IDB_MAX_ENTRIES;
  const imageLoadTimeoutMs = deps.imageLoadTimeoutMs ?? DEFAULT_IMAGE_LOAD_TIMEOUT_MS;
  const segmentMask = deps.segmentMask ?? segmentPersonMaskOnImage;
  const buildBlob =
    deps.buildBlob ?? ((src, seg) => defaultBuildCutoutBlob(src, seg, imageLoadTimeoutMs));
  const createUrl =
    deps.createObjectUrl ??
    ((blob) =>
      typeof URL !== "undefined" && URL.createObjectURL ? URL.createObjectURL(blob) : "");
  const revokeUrl =
    deps.revokeObjectUrl ??
    ((url) => {
      if (typeof URL !== "undefined" && URL.revokeObjectURL) URL.revokeObjectURL(url);
    });
  const idbFactory = deps.idbFactory !== undefined ? deps.idbFactory : getSafeIdbFactory();

  /** @type {Map<string, { url: string, poseId: string }>} */
  const memoryCache = new Map();
  /** @type {Map<string, { promise: Promise<string | null>, poseId: string }>} */
  const inFlight = new Map();
  /** @type {Map<string, number>} */
  const poseEpochs = new Map();
  let globalEpoch = 0;
  const idb = createCutoutIdbStore(idbFactory, maxIdbEntries, {
    opTimeoutMs: deps.idbTimeoutMs
  });

  /** @param {string} key @param {string} poseId @param {string} url */
  function putMemoryLru(key, poseId, url) {
    const existing = memoryCache.get(key);
    if (existing) {
      memoryCache.delete(key);
      if (existing.url !== url) safeRevoke(existing.url, revokeUrl);
    }
    memoryCache.set(key, { url, poseId });
    while (memoryCache.size > maxMemoryEntries) {
      const oldestKey = memoryCache.keys().next().value;
      if (oldestKey === undefined) break;
      const evicted = memoryCache.get(oldestKey);
      memoryCache.delete(oldestKey);
      if (evicted) safeRevoke(evicted.url, revokeUrl);
    }
  }

  /** @param {string} poseId @param {string} photoSrc @returns {Promise<string | null>} */
  function getOrCreateCutoutUrl(poseId, photoSrc) {
    if (!poseId || !photoSrc || UNSAFE_CUTOUT_SRC_RE.test(photoSrc)) return Promise.resolve(null);
    const key = buildCutoutCacheKey(poseId, photoSrc);
    const memHit = memoryCache.get(key);
    if (memHit) {
      memoryCache.delete(key);
      memoryCache.set(key, memHit);
      return Promise.resolve(memHit.url);
    }
    const pending = inFlight.get(key);
    if (pending) return pending.promise;

    const startPoseEpoch = poseEpochs.get(poseId) || 0;
    const startGlobalEpoch = globalEpoch;
    const isStale = () =>
      (poseEpochs.get(poseId) || 0) !== startPoseEpoch || globalEpoch !== startGlobalEpoch;

    /** @type {Promise<string | null>} */
    const job = (async () => {
      try {
        let blob = await idb.readBlob(key);
        const fromIdb = Boolean(blob);
        if (isStale()) return null;
        if (!blob) {
          blob = await buildBlob(photoSrc, segmentMask);
          if (!blob || isStale()) return null;
        }
        if (!fromIdb) {
          if (isStale()) return null;
          await idb.writeRecord({ key, poseId, blob, updatedAt: Date.now() });
          if (isStale()) return null;
        }
        const url = createUrl(blob);
        if (!url) return null;
        if (isStale()) {
          safeRevoke(url, revokeUrl);
          return null;
        }
        putMemoryLru(key, poseId, url);
        return url;
      } catch (err) {
        console.warn("Cutout cache error:", err);
        return null;
      }
    })();

    inFlight.set(key, { promise: job, poseId });
    void job.finally(() => {
      if (inFlight.get(key)?.promise === job) inFlight.delete(key);
    });
    return job;
  }

  /** @param {string} poseId */
  function invalidateCutout(poseId) {
    if (!poseId) return;
    poseEpochs.set(poseId, (poseEpochs.get(poseId) || 0) + 1);
    for (const [key, entry] of [...inFlight.entries()]) {
      if (entry.poseId === poseId) inFlight.delete(key);
    }
    for (const [key, entry] of [...memoryCache.entries()]) {
      if (entry.poseId === poseId) {
        memoryCache.delete(key);
        safeRevoke(entry.url, revokeUrl);
      }
    }
    void idb.deleteByPoseId(poseId);
  }

  function clearCutoutMemoryCache() {
    globalEpoch += 1;
    inFlight.clear();
    for (const entry of memoryCache.values()) safeRevoke(entry.url, revokeUrl);
    memoryCache.clear();
  }

  /** @param {{ throwOnError?: boolean }} [options] */
  async function clearAllCutouts(options) {
    clearCutoutMemoryCache();
    await idb.clearAll(options);
  }

  return { getOrCreateCutoutUrl, invalidateCutout, clearCutoutMemoryCache, clearAllCutouts };
}

const defaultCutoutCache = createCutoutCacheService();

export const getOrCreateCutoutUrl = defaultCutoutCache.getOrCreateCutoutUrl;
export const invalidateCutout = defaultCutoutCache.invalidateCutout;
export const clearCutoutMemoryCache = defaultCutoutCache.clearCutoutMemoryCache;
export const clearAllCutouts = defaultCutoutCache.clearAllCutouts;
