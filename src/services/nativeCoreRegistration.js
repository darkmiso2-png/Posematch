/**
 * Точка регистрации нативного ядра камеры и компьютерного зрения Android (Шаг 4 v1.5).
 * Вызывается до `createCameraController`, подключая `CameraX + MediaPipe` и отключая WASM-ветки.
 */
import { registerNativeCameraBackend } from "./cameraSessionAdapter.js";
import { isNativeCapacitorRuntime } from "./capacitorRuntime.js";
import { setNativeCutoutBuilder } from "./cutoutCacheService.js";
import { setNativeFaceImageProvider } from "./faceImageService.js";
import { setNativePoseImageProvider } from "./mediapipeService.js";
import { createNativeCameraSessionAdapter } from "./nativeCameraSessionAdapter.js";
import {
  buildNativeCutoutBlob,
  detectFaceOnImageNative,
  disposeNativeVisionModels
} from "./nativeVisionBridge.js";
import { detectPoseOnImageNative } from "./nativeVisionCascade.js";

/** @param {boolean} active */
function toggleNativeAndroidRootClass(active) {
  if (typeof document !== "undefined" && document.documentElement?.classList) {
    document.documentElement.classList.toggle("is-native-android", active);
  }
}

/**
 * Регистрирует все 4 нативных провайдера (CameraX, Pose IMAGE, Face IMAGE, Ghost cutout),
 * если приложение запущено в нативном Capacitor runtime.
 * @returns {boolean}
 */
export function registerNativeCoreRuntime() {
  if (!isNativeCapacitorRuntime()) return false;
  toggleNativeAndroidRootClass(true);
  registerNativeCameraBackend(() => createNativeCameraSessionAdapter());
  setNativePoseImageProvider(detectPoseOnImageNative);
  setNativeFaceImageProvider({
    detectFaceOnImage: detectFaceOnImageNative,
    disposeFaceImageLandmarker: disposeNativeVisionModels
  });
  setNativeCutoutBuilder(buildNativeCutoutBlob);
  return true;
}

/**
 * Снимает регистрацию всех 4 нативных провайдеров (для изоляции тестов и teardown).
 * @returns {void}
 */
export function unregisterNativeCoreRuntime() {
  toggleNativeAndroidRootClass(false);
  registerNativeCameraBackend(null);
  setNativePoseImageProvider(null);
  setNativeFaceImageProvider(null);
  setNativeCutoutBuilder(null);
}
