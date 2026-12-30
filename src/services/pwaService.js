import { canRegisterServiceWorker } from "../core/pwaLogic.js";
import { isNativeCapacitorRuntime } from "./capacitorRuntime.js";

/**
 * Безопасно снимает все существующие регистрации Service Worker в нативной оболочке Capacitor.
 * @returns {Promise<boolean>}
 */
async function unregisterExistingServiceWorkers() {
  try {
    const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
    if (!sw || typeof sw.getRegistrations !== "function") {
      return false;
    }
    const regs = await sw.getRegistrations();
    if (Array.isArray(regs) && regs.length > 0) {
      await Promise.allSettled(
        regs.map((registration) => Promise.resolve().then(() => registration?.unregister?.()))
      );
    }
  } catch (err) {
    console.warn("Native Service Worker cleanup skipped:", err);
  }
  return false;
}

/**
 * Выполняет регистрацию Service Worker после загрузки страницы.
 * @returns {Promise<boolean>}
 */
async function performRegistration() {
  try {
    await navigator.serviceWorker.register("./sw.js", {
      scope: "./",
      type: "module"
    });
    return true;
  } catch (err) {
    console.warn("Service Worker registration skipped:", err);
    return false;
  }
}

/**
 * Безопасно регистрирует PWA Service Worker, не блокируя старт камеры и MediaPipe.
 * В нативном Capacitor отключает регистрацию и очищает возможные старые SW.
 * @returns {Promise<boolean>}
 */
export function registerPwaServiceWorker() {
  if (isNativeCapacitorRuntime()) {
    return unregisterExistingServiceWorkers();
  }
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return Promise.resolve(false);
  }
  const allowed = canRegisterServiceWorker({
    hasServiceWorker: "serviceWorker" in navigator,
    isSecureContext: Boolean(window.isSecureContext),
    protocol: window.location.protocol,
    hostname: window.location.hostname,
    isNativeCapacitor: false
  });
  if (!allowed) {
    return Promise.resolve(false);
  }
  if (typeof document !== "undefined" && document.readyState === "complete") {
    return performRegistration();
  }
  return new Promise((resolve) => {
    window.addEventListener(
      "load",
      () => {
        void performRegistration().then(resolve);
      },
      { once: true }
    );
  });
}
