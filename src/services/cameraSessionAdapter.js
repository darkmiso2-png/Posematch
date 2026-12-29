/**
 * Реестр и фабрика `CameraSessionAdapter` (Web по умолчанию + точка регистрации нативного бэкенда
 * `CameraX + MediaPipe GPU` для Шагов 3–4 v1.5).
 */

import { createWebCameraSessionAdapter } from "./webCameraSessionAdapter.js";

/** @type {import("../core/cameraAdapterTypes.js").NativeCameraBackendFactory | null} */
let nativeBackendFactory = null;
/** @type {import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null} */
let activeCameraAdapter = null;

/**
 * Регистрирует (или снимает при `null`) фабрику нативного адаптера камеры.
 * @param {import("../core/cameraAdapterTypes.js").NativeCameraBackendFactory | null} factory
 * @returns {void}
 */
export function registerNativeCameraBackend(factory) {
  nativeBackendFactory = typeof factory === "function" ? factory : null;
}

/**
 * Возвращает текущий активный адаптер камеры (для диагностики и платформенных хуков).
 * @returns {import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null}
 */
export function getActiveCameraAdapter() {
  return activeCameraAdapter;
}

/**
 * Устанавливает текущий активный адаптер камеры (`null` снимает привязку).
 * @param {import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null} adapter
 * @returns {void}
 */
export function setActiveCameraAdapter(adapter) {
  activeCameraAdapter = adapter || null;
}

/**
 * Создаёт экземпляр `CameraSessionAdapter`.
 * Если зарегистрирован нативный бэкенд и не передан web-специфичный legacy DI (`listDevices`/`startStream`/`stopStream`),
 * использует нативную фабрику с безопасным откатом на `WebCameraSessionAdapter`.
 * @param {import("../core/cameraAdapterTypes.js").CreateCameraAdapterOptions} [options]
 * @returns {import("../core/cameraAdapterTypes.js").CameraSessionAdapter}
 */
export function createCameraSessionAdapter(options = {}) {
  const hasLegacyWebDi = Boolean(options.listDevices || options.startStream || options.stopStream);
  if (!hasLegacyWebDi && nativeBackendFactory) {
    const nativeAdapter = nativeBackendFactory(options);
    if (nativeAdapter) return nativeAdapter;
  }
  return createWebCameraSessionAdapter(options);
}
