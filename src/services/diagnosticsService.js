import { APP_VERSION, appendDiagnosticError } from "../core/diagnosticsLogic.js";
import { SHELL_CACHE_NAME } from "../core/pwaLogic.js";
import { getFlashDiagnosticsSnapshot } from "./cameraFlashService.js";
import { getActiveVideoTrack } from "./cameraService.js";
import { getActiveCameraAdapter, getConfiguredCameraBackend } from "./cameraSessionAdapter.js";
import {
  getCapacitorPlugin,
  getNativePlatform,
  isNativeCapacitorRuntime
} from "./capacitorRuntime.js";
import { clearAllCutouts } from "./cutoutCacheService.js";
import { purgeNativeShotCache } from "./nativeMediaBridge.js";

/** @type {import("../core/diagnosticsLogic.js").DiagnosticErrorEntry[]} */
let errorBuffer = [];
/** @type {(() => void) | null} */
let activeUninstall = null;

/**
 * Записывает ошибку в кольцевой буфер последних 5 ошибок.
 * @param {string} source
 * @param {unknown} error
 */
export function recordDiagnosticError(source, error) {
  errorBuffer = appendDiagnosticError(errorBuffer, source, error);
}

/**
 * Однократно подписывается на глобальные ошибки window ("error" и "unhandledrejection").
 * Возвращает функцию отписки (удобно для изоляции в тестах).
 * @returns {() => void}
 */
export function installGlobalErrorCapture() {
  if (activeUninstall) return activeUninstall;
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }

  /** @param {ErrorEvent} event */
  const onError = (event) => {
    recordDiagnosticError("window.error", event?.error ?? event?.message ?? "Script error");
  };

  /** @param {PromiseRejectionEvent} event */
  const onRejection = (event) => {
    recordDiagnosticError("unhandledrejection", event?.reason ?? "Unhandled promise rejection");
  };

  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);

  activeUninstall = () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
    activeUninstall = null;
  };
  return activeUninstall;
}

/**
 * Безопасно проверяет поддержку WebGL и освобождает временный контекст.
 * @returns {import("../core/diagnosticsLogic.js").WebGlStatus}
 */
function detectWebGlStatus() {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return "unavailable";
  }
  try {
    const canvas = document.createElement("canvas");
    if (!canvas || typeof canvas.getContext !== "function") return "unavailable";
    for (const kind of /** @type {const} */ (["webgl2", "webgl", "experimental-webgl"])) {
      const gl = canvas.getContext(kind);
      if (gl && "getExtension" in gl) {
        /** @type {{ loseContext?: () => void } | null} */
        const ext = gl.getExtension?.("WEBGL_lose_context") ?? null;
        ext?.loseContext?.();
        return kind === "webgl2" ? "webgl2" : "webgl";
      }
    }
  } catch {
    return "unavailable";
  }
  return "unavailable";
}

/**
 * Безопасно определяет статус камеры без запроса нового разрешения.
 * @returns {Promise<string>}
 */
async function detectCameraStatus() {
  if (typeof navigator === "undefined") return "unavailable";
  if (!navigator.mediaDevices?.getUserMedia) return "unavailable";
  try {
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query(
        /** @type {PermissionDescriptor} */ ({ name: /** @type {PermissionName} */ ("camera") })
      );
      if (typeof status?.state === "string") return `available (permission: ${status.state})`;
    }
  } catch {
    // permissions.query({ name: "camera" }) не поддерживается в части браузеров
  }
  return "available (permission: unknown)";
}

/** @returns {string} */
function detectServiceWorkerStatus() {
  if (isNativeCapacitorRuntime()) return "disabled (native)";
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return "unsupported";
  return navigator.serviceWorker?.controller ? "active" : "inactive";
}

/** @param {unknown} raw @returns {{ heavyModelReady: boolean, heavyModelBytes: number, heavyDownloading: boolean } | null} */
function normalizeVisionStatus(raw) {
  if (!raw || typeof raw !== "object") return null;
  const r = /** @type {Record<string, unknown>} */ (raw);
  const bytes = Number(r.heavyModelBytes);
  return {
    heavyModelReady: Boolean(r.heavyModelReady),
    heavyModelBytes: Number.isFinite(bytes) && bytes > 0 ? Math.trunc(bytes) : 0,
    heavyDownloading: Boolean(r.heavyDownloading)
  };
}

/** @param {unknown} v @param {string} fallback @returns {string} */
const nonEmptyStr = (v, fallback) => (typeof v === "string" && v.trim() ? v.trim() : fallback);

/** @returns {Promise<{ heavyModelReady: boolean, heavyModelBytes: number, heavyDownloading: boolean } | null>} */
async function readNativeVisionStatus() {
  const vision = getCapacitorPlugin("PozyNativeVision");
  if (!vision || typeof vision.getVisionStatus !== "function") return null;
  try {
    return normalizeVisionStatus(await vision.getVisionStatus());
  } catch {
    return null;
  }
}

/**
 * Собирает диагностику напрямую от `PozyNativeCamera` и `PozyNativeVision` при неактивной камере.
 * @returns {Promise<{ camera: string, flash: import("../core/diagnosticsLogic.js").FlashDiagnosticsInfo, backend: import("../core/cameraAdapterTypes.js").CameraAdapterKind, nativeEngine: import("../core/cameraAdapterTypes.js").NativeCameraEngineDiagnostics }>}
 */
async function collectNativePluginDiagnostics() {
  const cam = getCapacitorPlugin("PozyNativeCamera");
  const vision = getCapacitorPlugin("PozyNativeVision");
  const [camRes, visionRes] = await Promise.allSettled([
    cam?.getDiagnostics ? Promise.resolve(cam.getDiagnostics()) : Promise.resolve(null),
    vision?.getVisionStatus ? Promise.resolve(vision.getVisionStatus()) : Promise.resolve(null)
  ]);
  const camDiag =
    camRes.status === "fulfilled" && camRes.value && typeof camRes.value === "object"
      ? camRes.value
      : null;
  const visionDiag =
    visionRes.status === "fulfilled" ? normalizeVisionStatus(visionRes.value) : null;
  const cameraStack = nonEmptyStr(camDiag?.cameraStack, "camerax");
  const permission = nonEmptyStr(camDiag?.permission, camDiag ? "unknown" : "unavailable");
  const mlDelegate =
    camDiag?.mlDelegate === "gpu" ||
    camDiag?.mlDelegate === "cpu" ||
    camDiag?.mlDelegate === "error"
      ? camDiag.mlDelegate
      : "unknown";
  const gpuFallbackReason = nonEmptyStr(camDiag?.gpuFallbackReason, "") || null;
  return {
    backend: "native",
    camera: `${cameraStack} (permission: ${permission})`,
    flash: {
      torchSupported: Boolean(camDiag?.torchSupported),
      facingMode: "",
      lastFlashMode: "off",
      lastFlashMethod: "none"
    },
    nativeEngine: {
      cameraStack,
      mlDelegate,
      gpuFallbackReason,
      heavyModelReady: Boolean(visionDiag?.heavyModelReady),
      heavyModelBytes: visionDiag?.heavyModelBytes ?? 0,
      heavyDownloading: Boolean(visionDiag?.heavyDownloading)
    }
  };
}

/**
 * Собирает снимок диагностической информации для отчёта.
 * @returns {Promise<import("../core/diagnosticsLogic.js").DiagnosticsSnapshot>}
 */
export async function collectDiagnosticsSnapshot() {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const uaData = /** @type {{ userAgentData?: { platform?: string } } | null} */ (nav);
  const isNative = isNativeCapacitorRuntime();
  const activeAdapter = getActiveCameraAdapter();
  let camera = "unavailable";
  /** @type {import("../core/diagnosticsLogic.js").FlashDiagnosticsInfo | null} */
  let flash = null;
  /** @type {import("../core/cameraAdapterTypes.js").CameraAdapterKind} */
  let backend = getConfiguredCameraBackend();
  /** @type {import("../core/cameraAdapterTypes.js").NativeCameraEngineDiagnostics | null} */
  let nativeEngine = null;

  if (activeAdapter && typeof activeAdapter.getDiagnosticsStatus === "function") {
    const status = await activeAdapter.getDiagnosticsStatus();
    camera = status?.camera || "unknown";
    flash = status?.flash ?? null;
    backend = status?.backend || activeAdapter.kind || "web";
    nativeEngine = status?.nativeEngine ? { ...status.nativeEngine } : null;
    if (backend === "native" || activeAdapter.kind === "native") {
      const vision = await readNativeVisionStatus();
      if (vision) {
        nativeEngine = {
          cameraStack: nativeEngine?.cameraStack || "camerax",
          mlDelegate: nativeEngine?.mlDelegate || "unknown",
          gpuFallbackReason: nativeEngine?.gpuFallbackReason ?? null,
          ...nativeEngine,
          heavyModelReady: nativeEngine?.heavyModelReady ?? vision.heavyModelReady,
          heavyModelBytes: nativeEngine?.heavyModelBytes ?? vision.heavyModelBytes,
          heavyDownloading: nativeEngine?.heavyDownloading ?? vision.heavyDownloading
        };
      }
    }
  } else if (isNative) {
    ({ camera, flash, backend, nativeEngine } = await collectNativePluginDiagnostics());
  } else {
    camera = await detectCameraStatus();
    flash = getFlashDiagnosticsSnapshot(getActiveVideoTrack());
  }

  return {
    appVersion: APP_VERSION,
    cacheName: SHELL_CACHE_NAME,
    userAgent: nav?.userAgent || "unknown",
    platform: isNative
      ? `capacitor-${getNativePlatform()}`
      : uaData?.userAgentData?.platform || nav?.platform || "unknown",
    webgl: detectWebGlStatus(),
    camera,
    backend,
    ...(nativeEngine ? { nativeEngine } : {}),
    flash,
    serviceWorker: detectServiceWorkerStatus(),
    errors: [...errorBuffer],
    collectedAt: Date.now()
  };
}

/**
 * Очищает временный нативный кэш (снимки сессии, вырезки «Призрака», IMAGE-модели)
 * через `Promise.allSettled`, не затрагивая `localStorage` (настройки и позы).
 * @param {{ onClearShots?: () => void }} [options]
 * @returns {Promise<{ ok: boolean, deletedFiles: number }>}
 */
export async function resetNativeAppCache(options = {}) {
  const clearCutouts = async () => {
    await clearAllCutouts({ throwOnError: true });
  };
  const clearShots = async () => {
    if (typeof options?.onClearShots === "function") await options.onClearShots();
  };
  const disposeVision = async () => {
    const vision = getCapacitorPlugin("PozyNativeVision");
    if (vision && typeof vision.disposeImageModels === "function") {
      await vision.disposeImageModels();
    }
  };
  const results = await Promise.allSettled([
    purgeNativeShotCache({ includeCurrentSession: true, throwOnError: true }),
    clearCutouts(),
    clearShots(),
    disposeVision()
  ]);
  const purgeRes = results[0];
  const deletedFiles =
    purgeRes.status === "fulfilled" &&
    typeof purgeRes.value?.deletedCount === "number" &&
    Number.isFinite(purgeRes.value.deletedCount)
      ? Math.max(0, Math.trunc(purgeRes.value.deletedCount))
      : 0;
  return { ok: results.every((r) => r.status === "fulfilled"), deletedFiles };
}

/**
 * Безопасно отменяет регистрации Service Worker и очищает все кэши CacheStorage.
 * @returns {Promise<{ ok: boolean, clearedCaches: number, unregisteredWorkers: number }>}
 */
export async function resetServiceWorkerCache() {
  let unregisteredWorkers = 0;
  let clearedCaches = 0;
  let ok = true;
  try {
    if (typeof navigator !== "undefined" && navigator.serviceWorker?.getRegistrations) {
      const regs = await navigator.serviceWorker.getRegistrations();
      const res = await Promise.all(regs.map((r) => (r?.unregister ? r.unregister() : false)));
      unregisteredWorkers = res.filter(Boolean).length;
    }
  } catch {
    ok = false;
  }
  try {
    if (typeof caches !== "undefined" && caches.keys && caches.delete) {
      const keys = await caches.keys();
      const res = await Promise.all(keys.map((key) => caches.delete(key)));
      clearedCaches = res.filter(Boolean).length;
    }
  } catch {
    ok = false;
  }
  return { ok, clearedCaches, unregisteredWorkers };
}
