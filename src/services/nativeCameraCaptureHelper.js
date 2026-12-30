/**
 * Помощник захвата нативного снимка (`PozyNativeCamera.captureShot`, Шаг 4 v1.5):
 * аппаратная vs экранная вспышка (вкл. `auto` в профиле `basic`), защита `connectGen`
 * и гарантированная очистка `nativeFilePath` при срыве сессии или пустом `convertFileSrc`.
 */
import { toSafeNativeErrorCode } from "../core/diagnosticsLogic.js";
import { convertNativeFileSrc } from "./capacitorRuntime.js";
import { recordDiagnosticError } from "./diagnosticsService.js";
import { extractNativeDeviceMeta } from "./nativeDiagnosticsBridge.js";
import { cleanupNativeShotFile } from "./nativeMediaBridge.js";

const [FLASH_MS, DARK_LUMA] = [180, 46];

export const NATIVE_START_BASE = Object.freeze({
  deviceId: "",
  facingMode: "",
  deviceLabel: "",
  error: null,
  errorInfo: null
});
export const NATIVE_EMPTY_FACE = Object.freeze({
  blendshapes: null,
  faceLandmarks: null,
  transformationMatrix: null,
  attempted: false
});
export const NATIVE_FRAME_BASE = Object.freeze({
  fresh: false,
  stale: false,
  preparedSource: null,
  faceDetection: null,
  candidates: [],
  userLandmarks: null,
  userWorldLandmarks: null
});
export const createInitialFlashState = () => ({
  torchSupported: false,
  facingMode: "",
  lastFlashMode: "off",
  lastFlashMethod: "none"
});
export const asNativeFacing = (/** @type {unknown} */ v) =>
  v === "user" || v === "environment" ? v : "";

const asFlash = (/** @type {unknown} */ v) =>
  v === "hardware" || v === "torch" || v === "screen" ? v : "none";

const safe = (/** @type {(() => void) | undefined} */ fn) => {
  try {
    fn?.();
  } catch {}
};

/** @param {any} l */
const isDark = (l) =>
  Boolean(
    l?.valid &&
    (l.status === "too_dark" || l.rawStatus === "too_dark" || l.metrics.globalLuma < DARK_LUMA)
  );

export const toNativeDeviceInfo = (/** @type {any} */ d) => {
  const [deviceId, label, groupId] = [
    String(d.deviceId || ""),
    String(d.label || ""),
    String(d.groupId || "")
  ];
  const it = { deviceId, label, kind: "videoinput", groupId };
  return /** @type {MediaDeviceInfo} */ ({ ...it, toJSON: () => it });
};

/**
 * Формирует payload запуска `PozyNativeCamera.start`.
 * @param {{ connectGen: number, facingMode: "user" | "environment", engineProfile: "basic" | "advanced", opts: import("../core/cameraAdapterTypes.js").CameraAdapterStartOptions, bounds: any }} ctx
 */
export function buildNativeStartRequest({ connectGen, facingMode, engineProfile, opts, bounds }) {
  /** @type {any} */
  const req = { connectGen, facingMode, engineProfile, hdQuality: Boolean(opts.hdQuality) };
  if (opts.deviceId) req.deviceId = opts.deviceId;
  if (typeof opts.mirrorFrontCamera === "boolean") req.mirrorFrontCamera = opts.mirrorFrontCamera;
  if (bounds) req.viewportBounds = bounds;
  if (opts.activeModel) req.activeModel = opts.activeModel;
  return req;
}

/**
 * Собирает снимок нативной диагностики для `CameraSessionAdapter.getDiagnosticsStatus`.
 * @param {{ raw: any, ml: string, fbReason: string | null, flashState: import("../core/diagnosticsLogic.js").FlashDiagnosticsInfo }} ctx
 * @returns {import("../core/cameraAdapterTypes.js").CameraAdapterDiagnosticsStatus}
 */
export function buildNativeDiagnosticsStatus({ raw, ml, fbReason, flashState }) {
  const r = raw?.mlDelegate || ml;
  const mlDelegate = r === "gpu" || r === "cpu" || r === "error" ? r : "unknown";
  const nativeEngine = {
    cameraStack: raw?.cameraStack || "camerax",
    mlDelegate: /** @type {"gpu" | "cpu" | "error" | "unknown"} */ (mlDelegate),
    gpuFallbackReason: raw?.gpuFallbackReason ?? fbReason,
    ...extractNativeDeviceMeta(raw)
  };
  const camera = raw?.permission ? `camerax (permission: ${raw.permission})` : "camerax";
  return { camera, flash: { ...flashState }, backend: "native", nativeEngine };
}

/**
 * Выполняет нативный захват кадра через `PozyNativeCamera.captureShot`.
 * @param {{
 *   plugin: import("./capacitorRuntime.js").PozyNativeCameraPlugin | null,
 *   opts: import("../core/cameraAdapterTypes.js").CameraCaptureShotOptions,
 *   activeGen: number,
 *   flashState: import("../core/diagnosticsLogic.js").FlashDiagnosticsInfo,
 *   lastLight: any,
 *   rawLightMetrics: { globalLuma: number } | null,
 *   isCaptureBad: (connectGen: number, isStreamReady?: () => boolean) => boolean
 * }} ctx
 */
export async function captureNativeShot(ctx) {
  const { plugin, opts, activeGen, flashState, lastLight, rawLightMetrics, isCaptureBad } = ctx;
  if (!plugin?.captureShot) return null;
  const connectGen = opts.connectGen && opts.connectGen > 0 ? opts.connectGen : activeGen;
  const facingMode = opts.facingMode || flashState.facingMode;
  const flashMode = opts.flashMode || "off";
  const skip = Boolean(opts.skipFlash);
  const knownLight = opts.lightAnalysis ?? lastLight;
  const dark =
    isDark(knownLight) ||
    Boolean(!knownLight && rawLightMetrics && rawLightMetrics.globalLuma < DARK_LUMA);
  const wantFlash = !skip && (flashMode === "on" || (flashMode === "auto" && dark));
  const useScr = wantFlash && (facingMode === "user" || !flashState.torchSupported);
  const waitMs = Number.isFinite(opts.delayMs) ? Math.max(0, Number(opts.delayMs)) : FLASH_MS;
  const skipFlash = skip || useScr;

  if (!skip) flashState.lastFlashMode = flashMode;
  if (useScr) {
    flashState.lastFlashMethod = "screen";
    safe(() => opts.setScreenFlash?.(true));
  }
  try {
    if (useScr && waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
      if (isCaptureBad(connectGen, opts.isStreamReady)) return null;
    }
    const mirrorCamera = Boolean(opts.mirrorCamera);
    const aspectRatio = String(opts.aspectRatio || "full");
    const res = await plugin.captureShot({
      connectGen,
      mirrorCamera,
      aspectRatio,
      flashMode,
      facingMode,
      skipFlash
    });
    if (!res?.ok) {
      recordDiagnosticError("camera_capture", toSafeNativeErrorCode(res?.error, "capture_failed"));
      return null;
    }
    const bad = isCaptureBad(connectGen, opts.isStreamReady);
    const imageUrl = !bad && res.fileUri ? convertNativeFileSrc(res.fileUri) : "";
    if (bad || !imageUrl) {
      cleanupNativeShotFile(res.nativeFilePath);
      return null;
    }
    if (!skipFlash) flashState.lastFlashMethod = asFlash(res.flashMethod);
    return {
      imageBlob: null,
      imageUrl,
      nativeFilePath: res.nativeFilePath || "",
      frameCropRect: res.frameCropRect ?? null
    };
  } catch (err) {
    recordDiagnosticError("camera_capture", toSafeNativeErrorCode(err, "capture_exception"));
    return null;
  } finally {
    if (useScr) safe(() => opts.setScreenFlash?.(false));
  }
}
