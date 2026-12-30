import { APP_VERSION, appendDiagnosticError } from "../core/diagnosticsLogic.js";
import { SHELL_CACHE_NAME } from "../core/pwaLogic.js";
import { getFlashDiagnosticsSnapshot } from "./cameraFlashService.js";
import { getActiveVideoTrack } from "./cameraService.js";
import { getActiveCameraAdapter, getConfiguredCameraBackend } from "./cameraSessionAdapter.js";
import { getNativePlatform, isNativeCapacitorRuntime } from "./capacitorRuntime.js";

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

/**
 * Собирает снимок диагностической информации для отчёта.
 * @returns {Promise<import("../core/diagnosticsLogic.js").DiagnosticsSnapshot>}
 */
export async function collectDiagnosticsSnapshot() {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const uaData = /** @type {{ userAgentData?: { platform?: string } } | null} */ (nav);
  const activeAdapter = getActiveCameraAdapter();
  let camera = "unavailable";
  /** @type {import("../core/diagnosticsLogic.js").FlashDiagnosticsInfo | null} */
  let flash = null;
  /** @type {import("../core/cameraAdapterTypes.js").CameraAdapterKind} */
  let backend = getConfiguredCameraBackend();

  if (activeAdapter && typeof activeAdapter.getDiagnosticsStatus === "function") {
    const status = await activeAdapter.getDiagnosticsStatus();
    camera = status?.camera || "unknown";
    flash = status?.flash ?? null;
    backend = status?.backend || activeAdapter.kind || "web";
  } else {
    camera = await detectCameraStatus();
    flash = getFlashDiagnosticsSnapshot(getActiveVideoTrack());
  }

  const isNative = isNativeCapacitorRuntime();
  const platform = isNative
    ? `capacitor-${getNativePlatform()}`
    : uaData?.userAgentData?.platform || nav?.platform || "unknown";

  return {
    appVersion: APP_VERSION,
    cacheName: SHELL_CACHE_NAME,
    userAgent: nav?.userAgent || "unknown",
    platform,
    webgl: detectWebGlStatus(),
    camera,
    backend,
    flash,
    serviceWorker: detectServiceWorkerStatus(),
    errors: [...errorBuffer],
    collectedAt: Date.now()
  };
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
