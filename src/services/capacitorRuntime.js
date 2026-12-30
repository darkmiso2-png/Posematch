/**
 * Типизированный фасад над `window.Capacitor` (`0` импортов `@capacitor/*` и `0` `fetch()` в `src/`).
 * Обеспечивает доступ к плагинам Capacitor 9, безопасный чанковый `blobToBase64` (`8192` байт)
 * и тестовую подмену `setCapacitorGlobalForTest`.
 */
import { detectNativeCapacitorRuntime } from "../core/nativePlatformLogic.js";

/**
 * @typedef {{ remove: () => Promise<void> | void }} CapacitorListenerHandle
 *
 * @typedef {Object} CapacitorAppPlugin
 * @property {() => Promise<{ url?: string } | undefined>} [getLaunchUrl]
 * @property {(eventName: string, cb: (data: any) => void) => Promise<CapacitorListenerHandle> | CapacitorListenerHandle} [addListener]
 * @property {() => Promise<void> | void} [exitApp]
 *
 * @typedef {Object} CapacitorHapticsPlugin
 * @property {(options?: { style?: "LIGHT" | "MEDIUM" | "HEAVY" }) => Promise<void> | void} [impact]
 * @property {() => Promise<void> | void} [selectionChanged]
 *
 * @typedef {Object} CapacitorSharePlugin
 * @property {(options: { title?: string, text?: string, url?: string, files?: string[], dialogTitle?: string }) => Promise<{ activityType?: string } | void>} [share]
 *
 * @typedef {Object} PozyNativeMediaPlugin
 * @property {(opts: { filePath?: string, base64Data?: string, filename: string, mimeType: string }) => Promise<{ ok: boolean, storage?: "gallery" | "saf", uri?: string, aborted?: boolean, error?: string }>} [saveToGallery]
 * @property {(opts: { filePath?: string, base64Data?: string, filename: string, mimeType: string, title?: string, text?: string, url?: string }) => Promise<{ ok: boolean, aborted?: boolean, error?: string }>} [shareFile]
 * @property {(opts: { jsonText: string, filename: string, title?: string }) => Promise<{ ok: boolean, aborted?: boolean, error?: string }>} [exportJsonFile]
 * @property {(opts: { filePath: string }) => Promise<{ deleted?: boolean }>} [deleteCachedShot]
 * @property {(opts?: { includeCurrentSession?: boolean }) => Promise<{ deletedCount?: number }>} [purgeShotCache]
 *
 * @typedef {Object} PozyNativeCameraPlugin
 * @property {() => Promise<{ status: "gpu" | "cpu" | "error", delegate?: "gpu" | "cpu" | "error", fallbackReason?: string | null, message?: string }>} [initPoseEngine]
 * @property {(opts: { engineProfile: "basic" | "advanced" }) => Promise<{ ok?: boolean, configRevision?: number }>} [setEngineProfile]
 * @property {(opts: { activeModel: "pose" | "face" | "none", wantAuxFace?: boolean, wantSharpness?: boolean }) => Promise<{ ok?: boolean, configRevision?: number }>} [setActiveVideoModel]
 * @property {(opts: { connectGen: number, facingMode: "user" | "environment", deviceId?: string, hdQuality?: boolean, mirrorFrontCamera?: boolean, viewportBounds?: import("../core/cameraAdapterTypes.js").NativeViewportBounds | null, engineProfile?: "basic" | "advanced", activeModel?: "pose" | "face" | "none" }) => Promise<{ ok: boolean, aborted?: boolean, sessionId?: number, connectGen?: number, bindEpoch?: number, deviceId?: string, facingMode?: "user" | "environment", deviceLabel?: string, frameDims?: { width: number, height: number }, torchSupported?: boolean, zoomState?: { zoomRatio: number, minZoomRatio: number, maxZoomRatio: number, bindEpoch?: number, zoomSeq?: number, zoomEpoch?: number }, errorCode?: string, errorMessage?: string }>} [start]
 * @property {(opts?: { connectGen?: number }) => Promise<{ ok?: boolean }>} [stop]
 * @property {(opts: { mirrored: boolean }) => Promise<{ ok?: boolean }>} [setPreviewMirror]
 * @property {(opts: import("../core/cameraAdapterTypes.js").NativeViewportBounds) => Promise<{ ok?: boolean }>} [setViewportBounds]
 * @property {(opts: { zoomRatio: number, connectGen?: number, bindEpoch?: number, requestSeq?: number }) => Promise<{ ok: boolean, zoomRatio?: number, minZoomRatio?: number, maxZoomRatio?: number, bindEpoch?: number, zoomSeq?: number, zoomEpoch?: number, aborted?: boolean, error?: string }>} [setZoomRatio]
 * @property {() => Promise<{ devices?: Array<{ deviceId: string, label: string, facingMode: "user" | "environment", kind?: string, groupId?: string }> }>} [listDevices]
 * @property {(opts: { flashMode: string, facingMode: string }) => Promise<{ torchSupported?: boolean, facingMode?: string, lastFlashMode?: string, lastFlashMethod?: string }>} [syncFlash]
 * @property {(opts?: { force?: boolean }) => Promise<{ ok?: boolean }>} [turnOffTorch]
 * @property {(opts: { connectGen: number, mirrorCamera: boolean, aspectRatio: string, flashMode: string, facingMode: string, hdQuality?: boolean, skipFlash?: boolean }) => Promise<{ ok: boolean, nativeFilePath?: string, fileUri?: string, width?: number, height?: number, frameCropRect?: import("../core/cameraAdapterTypes.js").NativeFrameCropRect | null, flashMethod?: string, error?: string }>} [captureShot]
 * @property {() => Promise<{ permission?: string, cameraStack?: string, mlDelegate?: "gpu" | "cpu" | "error", gpuFallbackReason?: string | null, torchSupported?: boolean, deviceModel?: string | null, androidVersion?: string | null, appVersionName?: string | null, appVersionCode?: number | null, glRenderer?: string | null, availableLenses?: string[] | null, zoomRange?: string | null, cameraCount?: { rear?: number, front?: number } | null }>} [getDiagnostics]
 * @property {(eventName: string, cb: (data: any) => void) => Promise<CapacitorListenerHandle> | CapacitorListenerHandle} [addListener]
 *
 * @typedef {Object} PozyNativeVisionPlugin
 * @property {(opts: { attemptId: string, sourceType: "asset" | "dataUrl", source: string, maxDim?: number }) => Promise<{ ok: boolean, sessionId?: string, width?: number, height?: number, error?: string }>} [openImageSession]
 * @property {(opts: { sessionId: string, model: "lite" | "heavy", rotationDeg?: 0 | 90 | 180 | 270, flipHorizontal?: boolean, padRatio?: number, shadowBoost?: boolean, cropRect?: { sx: number, sy: number, sw: number, sh: number } | null, triggerBackgroundHeavyDownload?: boolean, timeoutMs?: number }) => Promise<{ ok: boolean, landmarksFlat?: number[], worldLandmarksFlat?: number[], usedModel?: "lite" | "heavy", heavyMissing?: boolean, downloadStarted?: boolean, timedOut?: boolean, offline?: boolean, error?: string }>} [detectPoseStep]
 * @property {(opts: { sessionId: string, padRatio?: number, cropRect?: { sx: number, sy: number, sw: number, sh: number } | null }) => Promise<{ ok: boolean, found?: boolean, faceLandmarksFlat?: number[], blendshapes?: Array<{ categoryName: string, score: number }>, transformationMatrix?: number[], error?: string }>} [detectFaceStep]
 * @property {(opts: { sessionId?: string, attemptId?: string }) => Promise<{ ok?: boolean }>} [closeImageSession]
 * @property {(opts: { sourceType: "asset" | "dataUrl", source: string, maxDim?: number }) => Promise<{ ok: boolean, base64?: string, mime?: "image/webp" | "image/png", width?: number, height?: number, coverage?: number, error?: string }>} [segmentCutout]
 * @property {() => Promise<{ ok?: boolean }>} [disposeImageModels]
 * @property {() => Promise<{ started: boolean, alreadyReady?: boolean, skippedReason?: "metered_or_no_wifi" | "already_downloading" | "no_permission" }>} [maybePrefetchHeavyOnWifi]
 * @property {() => Promise<{ heavyModelReady?: boolean, heavyModelBytes?: number, heavyDownloading?: boolean, mlDelegate?: string }>} [getVisionStatus]
 *
 * @typedef {Object} PozyShareIntentPlugin
 * @property {() => Promise<{ batchId?: string, items?: Array<{ path?: string, mime?: string, size?: number, name?: string }>, rejectedReason?: string | null }>} [consumePendingSharedPhotos]
 * @property {(opts: { path: string }) => Promise<{ base64?: string, mime?: string, size?: number }>} [readSharedPhotoBase64]
 * @property {(opts?: { batchId?: string }) => Promise<{ cleared?: boolean }>} [clearBatch]
 * @property {(eventName: string, cb: (data: any) => void) => Promise<CapacitorListenerHandle> | CapacitorListenerHandle} [addListener]
 *
 * @typedef {Object} CapacitorPluginsMap
 * @property {CapacitorAppPlugin} [App]
 * @property {CapacitorHapticsPlugin} [Haptics]
 * @property {CapacitorSharePlugin} [Share]
 * @property {PozyNativeMediaPlugin} [PozyNativeMedia]
 * @property {PozyShareIntentPlugin} [PozyShareIntent]
 * @property {PozyNativeCameraPlugin} [PozyNativeCamera]
 * @property {PozyNativeVisionPlugin} [PozyNativeVision]
 *
 * @typedef {Object} CapacitorGlobalLike
 * @property {() => boolean} [isNativePlatform]
 * @property {() => string} [getPlatform]
 * @property {(filePath: string) => string} [convertFileSrc]
 * @property {CapacitorPluginsMap & Record<string, unknown>} [Plugins]
 */

const BASE64_CHUNK_BYTES = 8192;

/** @type {CapacitorGlobalLike | null | undefined} */
let testOverride = undefined;

/**
 * Позволяет тестам подменить `window.Capacitor` (передай `undefined` для сброса).
 * @param {CapacitorGlobalLike | null | undefined} mockCap
 * @returns {void}
 */
export function setCapacitorGlobalForTest(mockCap) {
  testOverride = mockCap;
}

/**
 * Возвращает объект `window.Capacitor` (или тестовый override), либо `null`.
 * @returns {CapacitorGlobalLike | null}
 */
export function getCapacitorGlobal() {
  if (testOverride !== undefined) return testOverride;
  if (typeof window === "undefined") return null;
  const win = /** @type {Window & { Capacitor?: CapacitorGlobalLike }} */ (window);
  return win.Capacitor && typeof win.Capacitor === "object" ? win.Capacitor : null;
}

/**
 * Возвращает `true` строго в нативной оболочке Capacitor (Android / iOS).
 * @returns {boolean}
 */
export function isNativeCapacitorRuntime() {
  return detectNativeCapacitorRuntime(getCapacitorGlobal()).isNative;
}

/**
 * Возвращает нормализованную платформу (`"android" | "ios" | "web"`).
 * @returns {import("../core/nativePlatformLogic.js").NativePlatformName}
 */
export function getNativePlatform() {
  return detectNativeCapacitorRuntime(getCapacitorGlobal()).platform;
}

/**
 * Безопасно возвращает зарегистрированный нативный плагин из `Capacitor.Plugins`.
 * @template {keyof CapacitorPluginsMap} K
 * @param {K} name
 * @returns {CapacitorPluginsMap[K] | null}
 */
export function getCapacitorPlugin(name) {
  const cap = getCapacitorGlobal();
  const plugin = cap?.Plugins?.[name];
  return plugin && typeof plugin === "object" ? plugin : null;
}

/**
 * Конвертирует нативный путь файла в WebView-URL через `Capacitor.convertFileSrc`.
 * @param {string} filePath
 * @returns {string}
 */
export function convertNativeFileSrc(filePath) {
  if (typeof filePath !== "string" || !filePath.trim()) return "";
  const cap = getCapacitorGlobal();
  if (cap && typeof cap.convertFileSrc === "function") {
    try {
      return cap.convertFileSrc(filePath) || "";
    } catch {
      return "";
    }
  }
  return "";
}

/**
 * Безопасно кодирует `Uint8Array` в base64 чанками по `8192` байт без `String.fromCharCode(...bytes)`.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function uint8ArrayToBase64(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return "";
  if (typeof btoa !== "function") return "";
  /** @type {string[]} */
  const chunks = [];
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK_BYTES) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + BASE64_CHUNK_BYTES));
    let bin = "";
    for (let j = 0; j < slice.length; j += 1) {
      bin += String.fromCharCode(slice[j]);
    }
    chunks.push(bin);
  }
  return btoa(chunks.join(""));
}

/**
 * Безопасно конвертирует `Blob` в чистую base64-строку (без `data:...;base64,` префикса).
 * Не вызывает переполнения стека на многомегабайтных файлах.
 * @param {Blob} blob
 * @returns {Promise<string | null>}
 */
export async function blobToBase64(blob) {
  if (!(blob instanceof Blob)) return null;
  if (typeof FileReader === "function") {
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
        reader.onerror = () => reject(reader.error || new Error("FileReader failed"));
        reader.readAsDataURL(blob);
      });
      if (typeof dataUrl === "string") {
        const idx = dataUrl.indexOf(",");
        if (idx >= 0) return dataUrl.slice(idx + 1);
      }
    } catch {
      // fallback на arrayBuffer + чанковый uint8ArrayToBase64
    }
  }
  if (typeof blob.arrayBuffer === "function") {
    try {
      const buf = await blob.arrayBuffer();
      return uint8ArrayToBase64(new Uint8Array(buf));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Декодирует base64-строку в `Blob` / `File` без сетевых вызовов (`0` `fetch()`).
 * @param {string} base64
 * @param {string} mimeType
 * @param {string} [filename]
 * @returns {File | Blob | null}
 */
export function base64ToFileOrBlob(base64, mimeType, filename = "") {
  if (typeof base64 !== "string" || !base64.trim()) return null;
  const clean = base64.replace(/\s+/g, "");
  /** @type {Uint8Array<ArrayBuffer>} */
  let bytes;
  try {
    if (typeof atob !== "function") return null;
    const bin = atob(clean);
    bytes = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
  } catch {
    return null;
  }
  const type = mimeType || "image/jpeg";
  if (filename && typeof File === "function") {
    try {
      return new File([bytes], filename, { type });
    } catch {
      // fallback на Blob
    }
  }
  return new Blob([bytes], { type });
}
