/**
 * Сервис чтения и немедленной очистки кэша входящих фото PWA Web Share Target (`posematch-share-target-v1`).
 */
import { validatePhotoUploadEntry } from "../core/preCropLogic.js";
import {
  SHARE_META_CACHE_PATH,
  SHARE_TARGET_CACHE_NAME,
  SHARE_TARGET_MAX_FILES
} from "../core/shareTargetLogic.js";

/** @type {Record<string, string>} */
const MIME_TO_EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** @param {Blob} blob @param {number} index @param {string} mime @returns {File | Blob} */
function wrapBlob(blob, index, mime) {
  if (typeof File === "function") {
    try {
      return new File([blob], `shared-photo-${index + 1}.${MIME_TO_EXT[mime] || "jpg"}`, {
        type: mime
      });
    } catch {
      // fallback на Blob
    }
  }
  return blob;
}

/**
 * Безопасно удаляет кэш входящей пачки Web Share Target.
 * @param {CacheStorage | null} [cacheStorage]
 * @returns {Promise<void>}
 */
async function clearPendingSharedPhotos(cacheStorage) {
  const storage = cacheStorage ?? (typeof caches !== "undefined" ? caches : null);
  if (!storage || typeof storage.delete !== "function") return;
  try {
    await storage.delete(SHARE_TARGET_CACHE_NAME);
  } catch {
    // игнорируем сбой очистки
  }
}

/**
 * Забирает `1..4` валидных фото из `posematch-share-target-v1` и немедленно очищает кэш.
 * Совместим с форматом `sw.js` (`meta.json` + `file-N`) и прямым сидом Cache API.
 * @param {{ cacheStorage?: CacheStorage | null, baseUrl?: string }} [options]
 * @returns {Promise<{ files: Array<File | Blob>, rejectedReason: "mime" | "size" | "empty" | null }>}
 */
export async function consumePendingSharedPhotos(options = {}) {
  const storage = options.cacheStorage ?? (typeof caches !== "undefined" ? caches : null);
  if (!storage || typeof storage.open !== "function") return { files: [], rejectedReason: null };
  try {
    const hasCache =
      typeof storage.has === "function"
        ? await storage.has(SHARE_TARGET_CACHE_NAME)
        : typeof storage.keys === "function"
          ? (await storage.keys()).includes(SHARE_TARGET_CACHE_NAME)
          : true;
    if (!hasCache) return { files: [], rejectedReason: null };

    const cache = await storage.open(SHARE_TARGET_CACHE_NAME);
    const baseHref =
      options.baseUrl ||
      (typeof window !== "undefined" && window.location?.href
        ? window.location.href
        : "https://pozy.local/");

    /** @type {Array<{ url: string, type?: string }>} */
    let entries = [];
    for (const metaUrl of [
      new URL(`.${SHARE_META_CACHE_PATH}`, baseHref).href,
      SHARE_META_CACHE_PATH
    ]) {
      const metaResp = await cache.match(metaUrl);
      if (!metaResp) continue;
      try {
        const meta = /** @type {{ items?: Array<{ url?: string, type?: string }> } | null} */ (
          await metaResp.json()
        );
        if (Array.isArray(meta?.items) && meta.items.length > 0) {
          entries = meta.items
            .filter((it) => typeof it?.url === "string" && it.url.trim())
            .map((it) => ({ url: /** @type {string} */ (it.url), type: it.type }));
          break;
        }
      } catch {
        // fallback к cache.keys()
      }
    }

    if (entries.length === 0 && typeof cache.keys === "function") {
      entries = (await cache.keys())
        .map((req) => (typeof req === "string" ? req : req.url))
        .filter((u) => u && !u.endsWith("meta.json"))
        .sort()
        .map((url) => ({ url }));
    }

    /** @type {Array<File | Blob>} */
    const files = [];
    /** @type {"mime" | "size" | "empty" | null} */
    let rejectedReason = null;
    for (const item of entries) {
      if (files.length >= SHARE_TARGET_MAX_FILES) break;
      const resp = await cache.match(item.url);
      if (!resp) continue;
      const blob = await resp.blob();
      const hdrType = resp.headers?.get?.("Content-Type")?.split(";")[0]?.trim() || "";
      const effType = blob.type || item.type || hdrType;
      const cand = blob.type === effType || !effType ? blob : new Blob([blob], { type: effType });
      const check = validatePhotoUploadEntry(cand);
      if (check.ok) files.push(wrapBlob(cand, files.length, check.mime));
      else if (!rejectedReason) rejectedReason = check.reason;
    }
    return { files, rejectedReason };
  } catch {
    return { files: [], rejectedReason: null };
  } finally {
    await clearPendingSharedPhotos(storage);
  }
}
