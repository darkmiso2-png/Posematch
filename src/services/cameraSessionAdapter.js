/**
 * Реестр и фабрика `CameraSessionAdapter` (Web по умолчанию + точка регистрации нативного бэкенда
 * `CameraX + MediaPipe GPU` для Шагов 3–4 v1.5). В нативном рантайме (`isNativeCapacitorRuntime()`)
 * тихий откат на WebCameraSessionAdapter/WASM запрещён.
 */

import { IDLE_BLINK_BLUR_RESULT, INVALID_SHARPNESS_RESULT } from "../core/blinkBlurGateLogic.js";
import { INVALID_LIGHT_RESULT } from "../core/frameLightAnalyzer.js";
import { mapNativeCameraError } from "../core/nativeCameraLogic.js";
import { getState } from "../state/store.js";
import { isNativeCapacitorRuntime } from "./capacitorRuntime.js";
import { createWebCameraSessionAdapter } from "./webCameraSessionAdapter.js";

/** @type {import("../core/cameraAdapterTypes.js").NativeCameraBackendFactory | null} */
let nativeBackendFactory = null;
/** @type {import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null} */
let activeCameraAdapter = null;
let nativeFallbackToWeb = false;

/** Создаёт безопасную нативную заглушку без отката на web+WASM. @returns {import("../core/cameraAdapterTypes.js").CameraSessionAdapter} */
function createNativeUnavailableAdapter() {
  /** @type {import("../core/diagnosticsLogic.js").FlashDiagnosticsInfo} */
  const flash = {
    torchSupported: false,
    facingMode: "",
    lastFlashMode: "off",
    lastFlashMethod: "none"
  };
  return {
    kind: "native",
    initPoseEngine: async (onStatus) => {
      onStatus?.("error", "Native camera engine unavailable");
      return null;
    },
    setEngineProfile: async () => {},
    start: async () => {
      const mapped = mapNativeCameraError(
        "unsupported",
        "PozyNativeCamera plugin unavailable",
        getState().settings.lang
      );
      return {
        ok: false,
        deviceId: "",
        facingMode: "",
        deviceLabel: "",
        error: mapped.error,
        errorInfo: mapped.errorInfo,
        rawError: mapped.rawError
      };
    },
    stop: () => {},
    isStreamReady: () => false,
    getFrameDims: () => ({ width: 0, height: 0, aspect: 1 }),
    getFacingMode: () => "",
    listDevices: async () => [],
    subscribeDeviceChange: () => () => {},
    subscribeFrameDimsChange: () => () => {},
    syncFlashDiagnostics: () => {},
    getFlashDiagnostics: () => ({ ...flash }),
    turnOffTorch: async () => false,
    readTelemetryFrame: ({ activeModel }) => ({
      activeModel,
      fresh: false,
      stale: false,
      preparedSource: null,
      candidates: [],
      userLandmarks: null,
      userWorldLandmarks: null,
      resolveWorldLandmarks: () => null,
      faceDetection: null,
      timestampMs: 0
    }),
    detectFaceForVideo: () => ({
      blendshapes: null,
      faceLandmarks: null,
      transformationMatrix: null,
      attempted: false,
      status: "error"
    }),
    sampleLight: () => ({ analysis: INVALID_LIGHT_RESULT, sampled: false, sampledAt: -Infinity }),
    getLastLightAnalysis: () => null,
    evaluateQualityGate: () => IDLE_BLINK_BLUR_RESULT,
    sampleBurstSharpness: () => INVALID_SHARPNESS_RESULT,
    captureShot: async () => null,
    getDiagnosticsStatus: async () => ({
      camera: "native-unavailable",
      flash: { ...flash },
      backend: "native",
      nativeEngine: {
        cameraStack: "camerax",
        mlDelegate: "error",
        gpuFallbackReason: "unavailable"
      }
    }),
    resetDetection: () => {},
    dispose: () => {},
    isAwaitingPermission: () => false
  };
}

/**
 * Регистрирует (или снимает при `null`) фабрику нативного адаптера камеры.
 * @param {import("../core/cameraAdapterTypes.js").NativeCameraBackendFactory | null} factory
 * @returns {void}
 */
export function registerNativeCameraBackend(factory) {
  nativeBackendFactory = typeof factory === "function" ? factory : null;
  nativeFallbackToWeb = false;
}

/** @returns {import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null} */
export function getActiveCameraAdapter() {
  return activeCameraAdapter;
}

/** @returns {import("../core/cameraAdapterTypes.js").CameraAdapterKind} */
export function getConfiguredCameraBackend() {
  if (activeCameraAdapter?.kind) return activeCameraAdapter.kind;
  if (isNativeCapacitorRuntime()) return "native";
  return nativeBackendFactory && !nativeFallbackToWeb ? "native" : "web";
}

/** @param {import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null} adapter */
export function setActiveCameraAdapter(adapter) {
  activeCameraAdapter = adapter || null;
}

/**
 * Создаёт экземпляр `CameraSessionAdapter`.
 * В нативном рантайме (`isNativeCapacitorRuntime()`) всегда возвращает нативный адаптер
 * (или error-stub без тихого отката на web/WASM).
 * @param {import("../core/cameraAdapterTypes.js").CreateCameraAdapterOptions} [options]
 * @returns {import("../core/cameraAdapterTypes.js").CameraSessionAdapter}
 */
export function createCameraSessionAdapter(options = {}) {
  const hasLegacyWebDi = Boolean(options.listDevices || options.startStream || options.stopStream);
  if (!hasLegacyWebDi && nativeBackendFactory) {
    const nativeAdapter = nativeBackendFactory(options);
    if (nativeAdapter) {
      nativeFallbackToWeb = false;
      return nativeAdapter;
    }
    if (isNativeCapacitorRuntime()) {
      nativeFallbackToWeb = false;
      return createNativeUnavailableAdapter();
    }
    nativeFallbackToWeb = true;
  } else if (!hasLegacyWebDi && isNativeCapacitorRuntime()) {
    nativeFallbackToWeb = false;
    return createNativeUnavailableAdapter();
  }
  return createWebCameraSessionAdapter(options);
}
