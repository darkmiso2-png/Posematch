/**
 * Нативный вход Android Capacitor (`v1.4 Core`, Шаг 3): `getShareBaseUrl`, cold-start
 * (`getLaunchUrl` + `consumePendingSharedPhotos` с таймаутом и поздней доставкой) и warm-start
 * (`appUrlOpen` + `shareIntentReceived`) с общим `sharedEntrySeq`. `0` `fetch()`, `0` `@capacitor/*`.
 */
import {
  normalizeNativeShareIntentBatch,
  resolveCanonicalShareBaseUrl
} from "../core/nativePlatformLogic.js";
import { extractIdeaPoseIdFromUrl, extractPosePayloadFromUrl } from "../core/poseQrCodec.js";
import {
  base64ToFileOrBlob,
  getCapacitorPlugin,
  isNativeCapacitorRuntime
} from "./capacitorRuntime.js";

const DEFAULT_COLD_START_TIMEOUT_MS = 800;
const ALLOWED_RASTER_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Единый монотонный счётчик входящих нативных событий (cold-start late + warm-start). */
let sharedEntrySeq = 0;
/** Отдельный счётчик `appUrlOpen`, чтобы URL-диплинк перебивал in-flight `consumePendingSharedPhotos`. */
let urlOpenSeq = 0;

/**
 * @typedef {{ files: Array<File | Blob>, rejectedReason: "mime" | "size" | "empty" | null }} NativeSharedPhotosResult
 * @typedef {{ hasEntry: boolean, launchUrl: string | null, sharedPhotos: NativeSharedPhotosResult | null, timedOut: boolean }} NativeColdStartEntryResult
 * @typedef {{ onBeforeDeliver?: () => void, onDeepLinkUrl: (url: string) => void, onSharedPhotos: (result: NativeSharedPhotosResult) => void }} NativeEntryListenerDeps
 */

/** @param {unknown} url @returns {url is string} */
function isActionableDeepLinkUrl(url) {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  const posePayload = extractPosePayloadFromUrl(trimmed);
  if (posePayload !== null && posePayload.trim().length > 0) return true;
  return extractIdeaPoseIdFromUrl(trimmed) !== null;
}

/**
 * Канонический публичный базовый URL для QR-кодов и диплинков `#pose=` / `#idea=`.
 * @param {string} [locationHref]
 * @returns {string}
 */
export function getShareBaseUrl(locationHref) {
  return resolveCanonicalShareBaseUrl({
    locationHref: locationHref ?? (typeof window !== "undefined" ? window.location?.href : ""),
    isNative: isNativeCapacitorRuntime()
  });
}

/** @returns {Promise<string | null>} */
async function readActionableLaunchUrl() {
  const appPlugin = getCapacitorPlugin("App");
  if (!appPlugin || typeof appPlugin.getLaunchUrl !== "function") return null;
  try {
    const res = await appPlugin.getLaunchUrl();
    const url = typeof res?.url === "string" ? res.url.trim() : "";
    return isActionableDeepLinkUrl(url) ? url : null;
  } catch {
    return null;
  }
}

/**
 * Забирает батч из `PozyShareIntent`, материализует файлы последовательно и вызывает `clearBatch` в `finally`.
 * Опционально вызывает `onNonEmptyBatch()` сразу после получения непустого батча (до чтения файлов),
 * чтобы монотонный `sharedEntrySeq` рос только на реальных батчах, а не на пустых/дублирующих опросах.
 * @param {{ onNonEmptyBatch?: () => void }} [hooks]
 * @returns {Promise<NativeSharedPhotosResult | null>}
 */
async function consumeAndMaterializeSharedPhotos(hooks = {}) {
  const sharePlugin = getCapacitorPlugin("PozyShareIntent");
  if (!sharePlugin || typeof sharePlugin.consumePendingSharedPhotos !== "function") return null;

  /** @type {unknown} */
  let rawBatch;
  try {
    rawBatch = await sharePlugin.consumePendingSharedPhotos();
  } catch {
    return null;
  }

  const normalized = normalizeNativeShareIntentBatch(rawBatch);
  if (!normalized.batchId && normalized.items.length === 0 && !normalized.rejectedReason) {
    return null;
  }
  hooks.onNonEmptyBatch?.();

  /** @type {Array<File | Blob>} */
  const files = [];
  try {
    if (normalized.items.length > 0 && typeof sharePlugin.readSharedPhotoBase64 === "function") {
      for (const item of normalized.items) {
        try {
          const readRes = await sharePlugin.readSharedPhotoBase64({ path: item.path });
          const base64 = typeof readRes?.base64 === "string" ? readRes.base64 : "";
          const rawMime =
            typeof readRes?.mime === "string" ? readRes.mime.trim().toLowerCase() : "";
          const mime = ALLOWED_RASTER_MIMES.has(rawMime) ? rawMime : item.mime;
          const fileOrBlob = base64ToFileOrBlob(base64, mime, item.name);
          if (fileOrBlob) files.push(fileOrBlob);
        } catch {
          // пропускаем один битый файл, не теряя остальные и очистку батча
        }
      }
    }
  } finally {
    if (normalized.batchId && typeof sharePlugin.clearBatch === "function") {
      try {
        await sharePlugin.clearBatch({ batchId: normalized.batchId });
      } catch {
        // best-effort очистка кэша
      }
    }
  }

  if (files.length === 0 && !normalized.rejectedReason) return null;
  return { files, rejectedReason: normalized.rejectedReason };
}

/**
 * Разрешает холодный старт (`getLaunchUrl` + `consumePendingSharedPhotos`) с таймаутом и `onLateEntry`.
 * @param {{ timeoutMs?: number, onLateEntry?: (result: NativeColdStartEntryResult) => void }} [options]
 * @returns {Promise<NativeColdStartEntryResult>}
 */
export async function resolveNativeColdStartEntry(options = {}) {
  if (!isNativeCapacitorRuntime()) {
    return { hasEntry: false, launchUrl: null, sharedPhotos: null, timedOut: false };
  }

  const timeoutMs =
    typeof options.timeoutMs === "number" &&
    Number.isFinite(options.timeoutMs) &&
    options.timeoutMs >= 0
      ? options.timeoutMs
      : DEFAULT_COLD_START_TIMEOUT_MS;
  const mySeq = ++sharedEntrySeq;

  let finished = false;
  let timedOut = false;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timerId = null;

  const workPromise = Promise.all([
    readActionableLaunchUrl(),
    consumeAndMaterializeSharedPhotos()
  ]).then(([launchUrl, sharedPhotos]) => {
    const hasShared = Boolean(
      sharedPhotos && (sharedPhotos.files.length > 0 || sharedPhotos.rejectedReason)
    );
    finished = true;
    if (mySeq !== sharedEntrySeq) {
      return { hasEntry: false, launchUrl: null, sharedPhotos: null, timedOut: false };
    }
    /** @type {NativeColdStartEntryResult} */
    const result = {
      hasEntry: Boolean(launchUrl || hasShared),
      launchUrl: launchUrl || null,
      sharedPhotos: hasShared ? sharedPhotos : null,
      timedOut: false
    };
    if (timedOut && result.hasEntry) {
      try {
        options.onLateEntry?.(result);
      } catch {
        // изолируем ошибки фоновой доставки
      }
    }
    return result;
  });

  /** @type {Promise<NativeColdStartEntryResult>} */
  const timeoutPromise = new Promise((resolve) => {
    timerId = setTimeout(() => {
      if (finished) return;
      timedOut = true;
      resolve({ hasEntry: false, launchUrl: null, sharedPhotos: null, timedOut: true });
    }, timeoutMs);
  });

  try {
    return await Promise.race([workPromise, timeoutPromise]);
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

/** @param {import("./capacitorRuntime.js").CapacitorListenerHandle | null | undefined} handle */
function safeRemoveHandle(handle) {
  if (!handle || typeof handle.remove !== "function") return;
  try {
    void Promise.resolve(handle.remove()).catch(() => {});
  } catch {
    // игнорируем ошибки снятия слушателя
  }
}

/**
 * Устанавливает слушатели warm-start (`appUrlOpen`, `shareIntentReceived`) с защитой `Promise<PluginListenerHandle>`.
 * @param {NativeEntryListenerDeps} deps
 * @returns {() => void}
 */
export function installNativeEntryListeners(deps) {
  if (!isNativeCapacitorRuntime()) return () => {};

  let disposed = false;
  /** @type {import("./capacitorRuntime.js").CapacitorListenerHandle[]} */
  const handles = [];

  /** @param {Promise<import("./capacitorRuntime.js").CapacitorListenerHandle> | import("./capacitorRuntime.js").CapacitorListenerHandle | undefined} maybeHandle */
  const trackHandle = (maybeHandle) => {
    if (!maybeHandle) return;
    if (typeof (/** @type {{ then?: unknown }} */ (maybeHandle).then) === "function") {
      void Promise.resolve(maybeHandle)
        .then((handle) => {
          if (disposed) safeRemoveHandle(handle);
          else if (handle) handles.push(handle);
        })
        .catch(() => {});
      return;
    }
    const syncHandle = /** @type {import("./capacitorRuntime.js").CapacitorListenerHandle} */ (
      maybeHandle
    );
    if (disposed) safeRemoveHandle(syncHandle);
    else handles.push(syncHandle);
  };

  const appPlugin = getCapacitorPlugin("App");
  if (appPlugin && typeof appPlugin.addListener === "function") {
    try {
      trackHandle(
        appPlugin.addListener("appUrlOpen", (event) => {
          if (disposed) return;
          const url = typeof event?.url === "string" ? event.url.trim() : "";
          if (!isActionableDeepLinkUrl(url)) return;
          urlOpenSeq += 1;
          sharedEntrySeq += 1;
          deps.onBeforeDeliver?.();
          deps.onDeepLinkUrl(url);
        })
      );
    } catch {
      // игнорируем сбой подписки плагина
    }
  }

  const sharePlugin = getCapacitorPlugin("PozyShareIntent");
  if (sharePlugin && typeof sharePlugin.addListener === "function") {
    try {
      trackHandle(
        sharePlugin.addListener("shareIntentReceived", () => {
          if (disposed) return;
          const urlSeqAtArrival = urlOpenSeq;
          let claimedSeq = -1;
          void consumeAndMaterializeSharedPhotos({
            onNonEmptyBatch: () => {
              if (!disposed && urlOpenSeq === urlSeqAtArrival) {
                claimedSeq = ++sharedEntrySeq;
              }
            }
          })
            .then((sharedPhotos) => {
              if (disposed || claimedSeq < 0 || claimedSeq !== sharedEntrySeq || !sharedPhotos) {
                return;
              }
              if (sharedPhotos.files.length === 0 && !sharedPhotos.rejectedReason) return;
              deps.onBeforeDeliver?.();
              deps.onSharedPhotos(sharedPhotos);
            })
            .catch(() => {});
        })
      );
    } catch {
      // игнорируем сбой подписки плагина
    }
  }

  return () => {
    disposed = true;
    for (const handle of handles.splice(0)) safeRemoveHandle(handle);
  };
}
