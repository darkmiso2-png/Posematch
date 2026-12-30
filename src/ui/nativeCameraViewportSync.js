/**
 * Синхронизация прозрачности WebView (`html.is-native-camera-active`) и экранных границ
 * `viewportBox` с нативным слоем `PreviewView` CameraX (Шаг 4 v1.5).
 * Класс `is-native-camera-active` включается строго после `start.ok` (через `setCameraActive(true)`).
 */
import { normalizeNativeViewportBounds } from "../core/nativeCameraLogic.js";

/**
 * @typedef {Object} NativeCameraViewportSyncOptions
 * @property {HTMLElement | null} viewportBox
 * @property {(bounds: import("../core/cameraAdapterTypes.js").NativeViewportBounds) => void} onBoundsChange
 */

/** @param {NativeCameraViewportSyncOptions} options */
export function createNativeCameraViewportSync(options) {
  const { viewportBox, onBoundsChange } = options;
  let attached = false;
  let cameraActive = false;
  let lastBoundsKey = "";
  /** @type {ResizeObserver | null} */
  let resizeObserver = null;

  /** @returns {HTMLElement | null} */
  function ensureRootEl() {
    if (typeof document === "undefined") return null;
    if (!document.documentElement && typeof document.createElement === "function") {
      try {
        /** @type {any} */ (document).documentElement = document.createElement("html");
      } catch {}
    }
    return document.documentElement || null;
  }

  /** @param {boolean} active */
  function toggleRootClass(active) {
    const root = ensureRootEl();
    if (!root?.classList) return;
    root.classList.toggle("is-native-camera-active", active);
  }

  /** @returns {import("../core/cameraAdapterTypes.js").NativeViewportBounds | null} */
  function readBounds() {
    if (!viewportBox || typeof viewportBox.getBoundingClientRect !== "function") return null;
    const dpr =
      typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio)
        ? window.devicePixelRatio
        : 1;
    return normalizeNativeViewportBounds(viewportBox.getBoundingClientRect(), dpr);
  }

  /** @param {boolean} [force] @returns {import("../core/cameraAdapterTypes.js").NativeViewportBounds | null} */
  function syncNow(force = false) {
    if (!attached || !cameraActive) return null;
    const bounds = readBounds();
    if (!bounds) return null;
    const key = `${bounds.x}:${bounds.y}:${bounds.width}:${bounds.height}:${bounds.dpr}`;
    if (!force && key === lastBoundsKey) return bounds;
    lastBoundsKey = key;
    onBoundsChange?.(bounds);
    return bounds;
  }

  const handleViewportChange = () => {
    syncNow(false);
  };

  function attach() {
    if (attached) return;
    attached = true;
    ensureRootEl();
    if (typeof window !== "undefined") {
      window.addEventListener?.("resize", handleViewportChange);
      window.visualViewport?.addEventListener?.("resize", handleViewportChange);
    }
    if (typeof ResizeObserver === "function" && viewportBox) {
      try {
        resizeObserver = new ResizeObserver(handleViewportChange);
        resizeObserver.observe(viewportBox);
      } catch {
        resizeObserver = null;
      }
    }
  }

  /** @param {boolean} active */
  function setCameraActive(active) {
    const next = Boolean(active);
    cameraActive = next;
    lastBoundsKey = "";
    toggleRootClass(next);
    if (next) syncNow(true);
  }

  function detach() {
    cameraActive = false;
    lastBoundsKey = "";
    toggleRootClass(false);
    if (!attached) return;
    attached = false;
    if (resizeObserver) {
      try {
        resizeObserver.disconnect();
      } catch {
        // Игнорируем ошибку отключения ResizeObserver
      }
      resizeObserver = null;
    }
    if (typeof window !== "undefined") {
      window.removeEventListener?.("resize", handleViewportChange);
      window.visualViewport?.removeEventListener?.("resize", handleViewportChange);
    }
  }

  return { attach, detach, setCameraActive, syncNow, readBounds };
}
