/**
 * Мост чтения нативной диагностики (`PozyNativeCamera` + `PozyNativeVision`).
 * Вынесено из `src/services/diagnosticsService.js` (`pre-extract`) для бюджета строк.
 */
import { getCapacitorPlugin } from "./capacitorRuntime.js";

/** @param {unknown} v @param {string} fallback @returns {string} */
const nonEmptyStr = (v, fallback) => (typeof v === "string" && v.trim() ? v.trim() : fallback);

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

/** @returns {Promise<{ heavyModelReady: boolean, heavyModelBytes: number, heavyDownloading: boolean } | null>} */
export async function readNativeVisionStatus() {
  const vision = getCapacitorPlugin("PozyNativeVision");
  if (!vision || typeof vision.getVisionStatus !== "function") return null;
  try {
    return normalizeVisionStatus(await vision.getVisionStatus());
  } catch {
    return null;
  }
}

/**
 * Извлекает опциональные диагностические поля устройства и линз из ответа `PozyNativeCamera.getDiagnostics`.
 * @param {any} camDiag
 * @returns {Partial<import("../core/cameraAdapterTypes.js").NativeCameraEngineDiagnostics>}
 */
export function extractNativeDeviceMeta(camDiag) {
  if (!camDiag || typeof camDiag !== "object") return {};
  /** @type {Partial<import("../core/cameraAdapterTypes.js").NativeCameraEngineDiagnostics>} */
  const out = {};
  const deviceModel = nonEmptyStr(camDiag.deviceModel, "");
  if (deviceModel) out.deviceModel = deviceModel;
  const androidVersion = nonEmptyStr(camDiag.androidVersion, "");
  if (androidVersion) out.androidVersion = androidVersion;
  const appVersionName = nonEmptyStr(camDiag.appVersionName, "");
  if (appVersionName) out.appVersionName = appVersionName;
  const appVersionCode = Number(camDiag.appVersionCode);
  if (Number.isInteger(appVersionCode) && appVersionCode > 0) out.appVersionCode = appVersionCode;
  const glRenderer = nonEmptyStr(camDiag.glRenderer, "");
  if (glRenderer) out.glRenderer = glRenderer;
  if (Array.isArray(camDiag.availableLenses)) {
    const clean = camDiag.availableLenses
      .map((s) => (typeof s === "string" ? s.trim() : ""))
      .filter(Boolean);
    if (clean.length > 0) out.availableLenses = clean;
  }
  const zoomRange = nonEmptyStr(camDiag.zoomRange, "");
  if (zoomRange) out.zoomRange = zoomRange;
  if (camDiag.cameraCount && typeof camDiag.cameraCount === "object") {
    const rear = Number(camDiag.cameraCount.rear);
    const front = Number(camDiag.cameraCount.front);
    if (Number.isFinite(rear) || Number.isFinite(front)) {
      out.cameraCount = {
        rear: Number.isFinite(rear) && rear >= 0 ? Math.trunc(rear) : 0,
        front: Number.isFinite(front) && front >= 0 ? Math.trunc(front) : 0
      };
    }
  }
  return out;
}

/**
 * Собирает диагностику напрямую от `PozyNativeCamera` и `PozyNativeVision` при неактивной камере.
 * @returns {Promise<{ camera: string, flash: import("../core/diagnosticsLogic.js").FlashDiagnosticsInfo, backend: import("../core/cameraAdapterTypes.js").CameraAdapterKind, nativeEngine: import("../core/cameraAdapterTypes.js").NativeCameraEngineDiagnostics }>}
 */
export async function collectNativePluginDiagnostics() {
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
      heavyDownloading: Boolean(visionDiag?.heavyDownloading),
      ...extractNativeDeviceMeta(camDiag)
    }
  };
}
