/**
 * Мост к нативному плагину `PozyNativeMedia` (`MediaStore` / `SAF` / `FileProvider` / кэш кадров).
 * Не импортирует `shotMediaService.js` для сохранения ацикличного графа модулей (`0` `fetch()`).
 */
import {
  NATIVE_SHOTS_CACHE_DIR,
  isSafeNativeCacheRelativePath
} from "../core/nativePlatformLogic.js";
import {
  base64ToFileOrBlob,
  blobToBase64,
  getCapacitorPlugin,
  isNativeCapacitorRuntime
} from "./capacitorRuntime.js";

/**
 * @typedef {import("../core/types.js").CapturedShot | {
 *   id?: string,
 *   nativeFilePath?: string,
 *   imageBlob?: Blob | null,
 *   imageUrl?: string,
 *   imageDataUrl?: string
 * }} NativeMediaShotInput
 *
 * @typedef {{ ok: boolean, storage?: "gallery" | "saf", uri?: string, aborted?: boolean, error?: string }} NativeSaveResult
 */

/**
 * Конвертирует `data:` URL в `Blob` без сетевых вызовов и без импорта `shotMediaService.js`.
 * @param {string} dataUrl
 * @returns {Blob | null}
 */
function dataUrlToBlobSafe(dataUrl) {
  const commaIdx = dataUrl.indexOf(",");
  if (!dataUrl.startsWith("data:") || commaIdx < 0) return null;
  const header = dataUrl.slice(5, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  if (!payload) return null;

  const mime = header.split(";")[0] || "image/jpeg";
  if (!header.includes(";base64")) {
    try {
      return new Blob([decodeURIComponent(payload)], { type: mime });
    } catch {
      return null;
    }
  }
  return base64ToFileOrBlob(payload, mime);
}

/**
 * Извлекает `Blob` кадра из `imageBlob`, опционального резолвера или `data:` URL.
 * @param {NativeMediaShotInput} shot
 * @param {(shot: NativeMediaShotInput) => Promise<Blob | null>} [customResolver]
 * @returns {Promise<Blob | null>}
 */
async function resolveShotBlobForBridge(shot, customResolver) {
  if (shot.imageBlob instanceof Blob) return shot.imageBlob;
  if (typeof customResolver === "function") {
    try {
      const resolved = await customResolver(shot);
      if (resolved instanceof Blob) return resolved;
    } catch {
      // Переходим к запасному чтению dataUrl
    }
  }
  if (typeof shot.imageDataUrl === "string" && shot.imageDataUrl.startsWith("data:")) {
    return dataUrlToBlobSafe(shot.imageDataUrl);
  }
  if (typeof shot.imageUrl === "string" && shot.imageUrl.startsWith("data:")) {
    return dataUrlToBlobSafe(shot.imageUrl);
  }
  return null;
}

/**
 * Готовит payload для `PozyNativeMedia` (`filePath` без конвертации Blob либо `base64Data`).
 * @param {NativeMediaShotInput} shot
 * @param {string} filename
 * @param {(shot: NativeMediaShotInput) => Promise<Blob | null>} [customResolver]
 * @returns {Promise<{ filePath?: string, base64Data?: string, filename: string, mimeType: string } | null>}
 */
async function buildNativeShotPayload(shot, filename, customResolver) {
  const safeFilename =
    typeof filename === "string" && filename.trim() ? filename.trim() : "pozy-shot.jpg";
  const nativePath = typeof shot.nativeFilePath === "string" ? shot.nativeFilePath.trim() : "";

  if (isSafeNativeCacheRelativePath(nativePath, NATIVE_SHOTS_CACHE_DIR)) {
    return {
      filePath: nativePath,
      filename: safeFilename,
      mimeType: "image/jpeg"
    };
  }

  const blob = await resolveShotBlobForBridge(shot, customResolver);
  if (!blob) return null;
  const base64Data = await blobToBase64(blob);
  if (!base64Data) return null;
  return {
    base64Data,
    filename: safeFilename,
    mimeType: blob.type || "image/jpeg"
  };
}

/**
 * Сохраняет снимок в системную галерею Android (`MediaStore` API 29+ / `SAF` API 26–28).
 * При валидном `shot.nativeFilePath` читает файл напрямую из `cacheDir/pozy_shots/` без base64.
 * @param {NativeMediaShotInput | null | undefined} shot
 * @param {string} filename
 * @returns {Promise<NativeSaveResult>}
 */
export async function saveShotToGallery(shot, filename) {
  if (!shot || !isNativeCapacitorRuntime()) return { ok: false };
  const plugin = getCapacitorPlugin("PozyNativeMedia");
  if (!plugin || typeof plugin.saveToGallery !== "function") return { ok: false };

  const payload = await buildNativeShotPayload(shot, filename);
  if (!payload) return { ok: false };

  try {
    const res = await plugin.saveToGallery(payload);
    if (res?.ok) {
      return {
        ok: true,
        ...(res.storage ? { storage: res.storage } : {}),
        ...(res.uri ? { uri: res.uri } : {})
      };
    }
    if (res?.aborted) return { ok: false, aborted: true };
    return { ok: false, ...(res?.error ? { error: res.error } : {}) };
  } catch {
    return { ok: false };
  }
}

/**
 * Делится снимком через системный Android chooser (`FileProvider` + `ClipData`).
 * @param {NativeMediaShotInput | null | undefined} shot
 * @param {string} filename
 * @param {string} [title]
 * @param {{ resolveBlob?: (shot: NativeMediaShotInput) => Promise<Blob | null> }} [options]
 * @returns {Promise<{ ok: boolean, method: "share" | "aborted" | "error" }>}
 */
export async function shareShotNative(shot, filename, title = "Pozy", options = {}) {
  if (!shot || !isNativeCapacitorRuntime()) return { ok: false, method: "error" };
  const plugin = getCapacitorPlugin("PozyNativeMedia");
  if (!plugin || typeof plugin.shareFile !== "function") return { ok: false, method: "error" };

  const payload = await buildNativeShotPayload(shot, filename, options.resolveBlob);
  if (!payload) return { ok: false, method: "error" };

  const shareTitle = typeof title === "string" && title.trim() ? title.trim() : "Pozy";
  try {
    const res = await plugin.shareFile({ ...payload, title: shareTitle });
    if (res?.ok) return { ok: true, method: "share" };
    if (res?.aborted) return { ok: false, method: "aborted" };
    return { ok: false, method: "error" };
  } catch {
    return { ok: false, method: "error" };
  }
}

/**
 * Экспортирует JSON-коллекцию поз через нативный SAF `ACTION_CREATE_DOCUMENT`.
 * @param {string} jsonText
 * @param {string} filename
 * @param {string} [title]
 * @returns {Promise<{ ok: boolean, method: "native" | "aborted" | "error" }>}
 */
export async function exportPosesJsonNative(jsonText, filename, title) {
  if (!isNativeCapacitorRuntime() || typeof jsonText !== "string") {
    return { ok: false, method: "error" };
  }
  const plugin = getCapacitorPlugin("PozyNativeMedia");
  if (!plugin || typeof plugin.exportJsonFile !== "function") {
    return { ok: false, method: "error" };
  }
  const safeFilename =
    typeof filename === "string" && filename.trim() ? filename.trim() : "pozy-poses.json";
  try {
    const res = await plugin.exportJsonFile({
      jsonText,
      filename: safeFilename,
      ...(typeof title === "string" && title.trim() ? { title: title.trim() } : {})
    });
    if (res?.ok) return { ok: true, method: "native" };
    if (res?.aborted) return { ok: false, method: "aborted" };
    return { ok: false, method: "error" };
  } catch {
    return { ok: false, method: "error" };
  }
}

/**
 * Безопасно удаляет нативный кэш-файл кадра из `cacheDir/pozy_shots/` (fire-and-forget, 0 rejections).
 * @param {unknown} filePath
 * @returns {void}
 */
export function cleanupNativeShotFile(filePath) {
  if (!isNativeCapacitorRuntime()) return;
  if (!isSafeNativeCacheRelativePath(filePath, NATIVE_SHOTS_CACHE_DIR)) return;
  const plugin = getCapacitorPlugin("PozyNativeMedia");
  if (!plugin || typeof plugin.deleteCachedShot !== "function") return;
  try {
    const safePath = /** @type {string} */ (filePath).trim();
    void Promise.resolve(plugin.deleteCachedShot({ filePath: safePath })).catch(() => {});
  } catch {
    // Ошибка удаления кэша не должна прерывать очистку состояния
  }
}

/**
 * Очищает временные файлы (`pozy_shots`, `pozy_share_out`, осиротевший inbox).
 * При `includeCurrentSession: true` удаляет и кэш снимков текущей сессии (сброс кэша в Настройках).
 * @param {{ includeCurrentSession?: boolean, throwOnError?: boolean }} [options]
 * @returns {Promise<{ deletedCount: number }>}
 */
export async function purgeNativeShotCache(options = {}) {
  if (!isNativeCapacitorRuntime()) return { deletedCount: 0 };
  const plugin = getCapacitorPlugin("PozyNativeMedia");
  if (!plugin || typeof plugin.purgeShotCache !== "function") return { deletedCount: 0 };
  try {
    const res = await Promise.resolve(
      options?.includeCurrentSession
        ? plugin.purgeShotCache({ includeCurrentSession: true })
        : plugin.purgeShotCache()
    );
    const count =
      typeof res?.deletedCount === "number" && Number.isFinite(res.deletedCount)
        ? res.deletedCount
        : 0;
    return { deletedCount: count };
  } catch (err) {
    if (options?.throwOnError) throw err;
    return { deletedCount: 0 };
  }
}
