/**
 * Программируемый имитатор нативного моста Capacitor Android для Vitest (Шаг 4 v1.5):
 * `PozyNativeCamera`, `PozyNativeVision`, `PozyNativeMedia`, `App` и `Capacitor.convertFileSrc`.
 */
import { vi } from "vitest";
import { createDefaultSkeleton } from "../../src/core/poseMath.js";
import { setCapacitorGlobalForTest } from "../../src/services/capacitorRuntime.js";

/** @param {import("../../src/core/types.js").JointPoint[]} lms @returns {number[]} */
export function flattenLandmarks(lms) {
  /** @type {number[]} */
  const flat = [];
  for (const pt of lms) {
    flat.push(pt.x, pt.y, pt.z ?? 0, pt.visibility ?? 1);
  }
  return flat;
}

/**
 * Создаёт имитатор Capacitor Android и устанавливает его в `setCapacitorGlobalForTest`.
 * @param {{
 *   platform?: "android" | "ios",
 *   includeCameraPlugin?: boolean,
 *   includeVisionPlugin?: boolean,
 *   mlDelegate?: "gpu" | "cpu" | "error",
 *   gpuFallbackReason?: string | null,
 *   torchSupported?: boolean,
 *   zoomState?: { zoomRatio?: number, minZoomRatio?: number, maxZoomRatio?: number } | null,
 *   heavyModelReady?: boolean,
 *   heavyModelBytes?: number,
 *   heavyDownloading?: boolean,
 *   wifiUnmetered?: boolean,
 *   convertFileSrc?: (uri: string) => string
 * }} [opts]
 */
export function installNativeCameraBridgeMock(opts = {}) {
  const platform = opts.platform ?? "android";
  let mlDelegate = opts.mlDelegate ?? "gpu";
  let gpuFallbackReason = opts.gpuFallbackReason ?? null;
  let torchSupported = opts.torchSupported ?? true;
  let heavyModelReady = opts.heavyModelReady ?? false;
  let heavyModelBytes = opts.heavyModelBytes ?? (heavyModelReady ? 30_664_242 : 0);
  let heavyDownloading = opts.heavyDownloading ?? false;
  let wifiUnmetered = opts.wifiUnmetered ?? true;
  let activeSessionId = 0;
  let activeConnectGen = 0;
  let activeBindEpoch = 0;
  let activeFacingMode = /** @type {"user" | "environment"} */ ("environment");
  let configRevision = 0;
  let zoomRatio = opts.zoomState?.zoomRatio ?? 1;
  const minZoomRatio = opts.zoomState?.minZoomRatio ?? 0.5;
  const maxZoomRatio = opts.zoomState?.maxZoomRatio ?? 10;

  /** @type {Record<string, Set<(ev: any) => void>>} */
  const cameraListeners = {};
  /** @type {Record<string, Set<(ev: any) => void>>} */
  const appListeners = {};
  /** @type {Set<string>} */
  const openVisionSessions = new Set();

  /** @param {Record<string, Set<(ev: any) => void>>} map @param {string} ev @param {(d: any) => void} cb */
  const addListenerTo = (map, ev, cb) => {
    if (!map[ev]) map[ev] = new Set();
    map[ev].add(cb);
    return Promise.resolve({
      remove: vi.fn(() => {
        map[ev]?.delete(cb);
      })
    });
  };

  const defaultFlatPose = flattenLandmarks(createDefaultSkeleton());

  const cameraPlugin = {
    initPoseEngine: vi.fn(async () => ({
      status: mlDelegate,
      delegate: mlDelegate,
      fallbackReason: gpuFallbackReason,
      message: mlDelegate === "gpu" ? "Native GPU" : "Native CPU"
    })),
    setEngineProfile: vi.fn(async () => ({ ok: true, configRevision: ++configRevision })),
    setActiveVideoModel: vi.fn(async () => ({ ok: true, configRevision: ++configRevision })),
    start: vi.fn(
      /** @returns {Promise<any>} */ async (req) => {
        activeSessionId += 1;
        activeConnectGen = Number(req?.connectGen || activeSessionId);
        activeBindEpoch += 1;
        activeFacingMode = req?.facingMode === "user" ? "user" : "environment";
        zoomRatio = 1;
        const zMin = activeFacingMode === "environment" ? minZoomRatio : 1;
        const zMax = activeFacingMode === "environment" ? maxZoomRatio : 1;
        return {
          ok: true,
          sessionId: activeSessionId,
          connectGen: activeConnectGen,
          bindEpoch: activeBindEpoch,
          deviceId: activeFacingMode === "user" ? "cam-front" : "cam-rear",
          facingMode: activeFacingMode,
          deviceLabel: activeFacingMode === "user" ? "Передняя камера" : "Задняя камера",
          frameDims: { width: 720, height: 1280 },
          torchSupported: activeFacingMode === "environment" ? torchSupported : false,
          ...(opts.zoomState !== null
            ? {
                zoomState: {
                  zoomRatio,
                  minZoomRatio: zMin,
                  maxZoomRatio: zMax,
                  bindEpoch: activeBindEpoch
                }
              }
            : {})
        };
      }
    ),
    stop: vi.fn(async () => ({ ok: true })),
    setPreviewMirror: vi.fn(async () => ({ ok: true })),
    setViewportBounds: vi.fn(async () => ({ ok: true })),
    setZoomRatio: vi.fn(
      /** @returns {Promise<any>} */ async (req) => {
        const zMin = activeFacingMode === "environment" ? minZoomRatio : 1;
        const zMax = activeFacingMode === "environment" ? maxZoomRatio : 1;
        const target = Number(req?.zoomRatio);
        zoomRatio = Number.isFinite(target) ? Math.min(zMax, Math.max(zMin, target)) : 1;
        return {
          ok: true,
          zoomRatio,
          minZoomRatio: zMin,
          maxZoomRatio: zMax,
          bindEpoch: activeBindEpoch
        };
      }
    ),
    listDevices: vi.fn(async () => ({
      devices: [
        {
          deviceId: "cam-rear",
          label: "Задняя камера",
          facingMode: "environment",
          kind: "videoinput",
          groupId: "rear"
        },
        {
          deviceId: "cam-front",
          label: "Передняя камера",
          facingMode: "user",
          kind: "videoinput",
          groupId: "front"
        }
      ]
    })),
    syncFlash: vi.fn(async (req) => ({
      torchSupported: req?.facingMode === "environment" ? torchSupported : false,
      facingMode: req?.facingMode || activeFacingMode,
      lastFlashMode: req?.flashMode || "off",
      lastFlashMethod: "none"
    })),
    turnOffTorch: vi.fn(async () => ({ ok: true })),
    captureShot: vi.fn(async (req) => ({
      ok: true,
      nativeFilePath: `pozy_shots/shot-${activeSessionId}-1.jpg`,
      fileUri: `file:///data/user/0/app.pozy.posematch/cache/pozy_shots/shot-${activeSessionId}-1.jpg`,
      width: 720,
      height: 1280,
      frameCropRect: { sx: 0, sy: 0, sw: 720, sh: 1280, srcWidth: 720, srcHeight: 1280 },
      flashMethod:
        !req?.skipFlash &&
        req?.facingMode === "environment" &&
        req?.flashMode !== "off" &&
        torchSupported
          ? "hardware"
          : "none"
    })),
    getDiagnostics: vi.fn(async () => ({
      permission: "granted",
      cameraStack: "camerax",
      mlDelegate,
      gpuFallbackReason,
      torchSupported
    })),
    addListener: vi.fn((ev, cb) => addListenerTo(cameraListeners, ev, cb))
  };

  let visionSessionSeq = 0;
  const visionPlugin = {
    openImageSession: vi.fn(async () => {
      const sessionId = `vs-${++visionSessionSeq}`;
      openVisionSessions.add(sessionId);
      return { ok: true, sessionId, width: 720, height: 1280 };
    }),
    detectPoseStep: vi.fn(
      /** @returns {Promise<any>} */ async (req) => {
        if (req?.model === "heavy" && !heavyModelReady) {
          const started = Boolean(req?.triggerBackgroundHeavyDownload && !heavyDownloading);
          if (started) heavyDownloading = true;
          return {
            ok: false,
            usedModel: "heavy",
            heavyMissing: true,
            downloadStarted: started,
            timedOut: false
          };
        }
        return {
          ok: true,
          landmarksFlat: defaultFlatPose,
          worldLandmarksFlat: defaultFlatPose,
          usedModel: req?.model === "heavy" ? "heavy" : "lite"
        };
      }
    ),
    detectFaceStep: vi.fn(async () => ({
      ok: true,
      found: true,
      faceLandmarksFlat: Array.from({ length: 478 * 4 }, (_, i) => (i % 4 === 3 ? 1 : 0.5)),
      blendshapes: [{ categoryName: "mouthSmileLeft", score: 0.4 }],
      transformationMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    })),
    closeImageSession: vi.fn(async (req) => {
      if (req?.sessionId) openVisionSessions.delete(req.sessionId);
      return { ok: true };
    }),
    segmentCutout: vi.fn(
      /** @returns {Promise<any>} */ async () => ({
        ok: true,
        base64: Buffer.from("webp-ghost-mock").toString("base64"),
        mime: "image/webp",
        width: 360,
        height: 640,
        coverage: 0.34
      })
    ),
    disposeImageModels: vi.fn(async () => ({ ok: true })),
    maybePrefetchHeavyOnWifi: vi.fn(async () => {
      if (heavyModelReady) return { started: false, alreadyReady: true };
      if (heavyDownloading) return { started: false, skippedReason: "already_downloading" };
      if (!wifiUnmetered) return { started: false, skippedReason: "metered_or_no_wifi" };
      heavyDownloading = true;
      return { started: true };
    }),
    getVisionStatus: vi.fn(async () => ({
      heavyModelReady,
      heavyModelBytes,
      heavyDownloading,
      mlDelegate: "cpu"
    }))
  };

  const mediaPlugin = {
    deleteCachedShot: vi.fn(async () => ({ deleted: true })),
    purgeShotCache: vi.fn(async () => ({ deletedCount: 2 })),
    saveToGallery: vi.fn(async () => ({ ok: true, storage: "gallery" })),
    shareFile: vi.fn(async () => ({ ok: true })),
    exportJsonFile: vi.fn(async () => ({ ok: true }))
  };

  const appPlugin = {
    getLaunchUrl: vi.fn(async () => ({ url: "" })),
    addListener: vi.fn((ev, cb) => addListenerTo(appListeners, ev, cb)),
    exitApp: vi.fn()
  };

  const convertFileSrc = vi.fn(
    opts.convertFileSrc ||
      ((uri) => `https://localhost/_capacitor_file_${uri.replace(/^file:\/\//, "")}`)
  );

  /** @type {Record<string, any>} */
  const plugins = {
    App: appPlugin,
    PozyNativeMedia: mediaPlugin,
    PozyShareIntent: {
      consumePendingSharedPhotos: vi.fn(async () => ({
        batchId: "",
        items: [],
        rejectedReason: null
      })),
      addListener: vi.fn(async () => ({ remove: vi.fn() }))
    }
  };
  if (opts.includeCameraPlugin !== false) plugins.PozyNativeCamera = cameraPlugin;
  if (opts.includeVisionPlugin !== false) plugins.PozyNativeVision = visionPlugin;

  setCapacitorGlobalForTest({
    isNativePlatform: () => true,
    getPlatform: () => platform,
    convertFileSrc,
    Plugins: plugins
  });

  return {
    cameraPlugin,
    visionPlugin,
    mediaPlugin,
    appPlugin,
    convertFileSrc,
    openVisionSessions,
    emitTelemetry: (/** @type {Record<string, any>} */ payload) => {
      const full = {
        sessionId: activeSessionId,
        connectGen: activeConnectGen,
        frameId: 1,
        configRevision,
        sensorTimestampMs: Date.now(),
        activeModel: "pose",
        frameDims: { width: 720, height: 1280 },
        candidatesFlat: [defaultFlatPose],
        worldCandidatesFlat: [defaultFlatPose],
        ...payload
      };
      cameraListeners.telemetryFrame?.forEach((cb) => cb(full));
    },
    emitTrackEnded: (/** @type {Record<string, any>} */ payload = {}) => {
      cameraListeners.cameraTrackEnded?.forEach((cb) =>
        cb({ sessionId: activeSessionId, connectGen: activeConnectGen, ...payload })
      );
    },
    emitMlStatus: (/** @type {Record<string, any>} */ payload) => {
      cameraListeners.mlStatusChanged?.forEach((cb) => cb(payload));
    },
    emitZoomState: (/** @type {Record<string, any>} */ payload) => {
      cameraListeners.zoomStateChanged?.forEach((cb) =>
        cb({
          sessionId: activeSessionId,
          connectGen: activeConnectGen,
          bindEpoch: activeBindEpoch,
          facingMode: activeFacingMode,
          ...payload
        })
      );
    },
    emitAppState: (/** @type {boolean} */ isActive) => {
      appListeners.appStateChange?.forEach((cb) => cb({ isActive }));
    },
    setState: (
      /** @type {{ mlDelegate?: "gpu" | "cpu" | "error", gpuFallbackReason?: string | null, torchSupported?: boolean, heavyModelReady?: boolean, heavyModelBytes?: number, heavyDownloading?: boolean, wifiUnmetered?: boolean }} */ patch
    ) => {
      if (patch.mlDelegate !== undefined) mlDelegate = patch.mlDelegate;
      if (patch.gpuFallbackReason !== undefined) gpuFallbackReason = patch.gpuFallbackReason;
      if (patch.torchSupported !== undefined) torchSupported = patch.torchSupported;
      if (patch.heavyModelReady !== undefined) heavyModelReady = patch.heavyModelReady;
      if (patch.heavyModelBytes !== undefined) heavyModelBytes = patch.heavyModelBytes;
      if (patch.heavyDownloading !== undefined) heavyDownloading = patch.heavyDownloading;
      if (patch.wifiUnmetered !== undefined) wifiUnmetered = patch.wifiUnmetered;
    },
    cleanup: () => setCapacitorGlobalForTest(undefined)
  };
}
