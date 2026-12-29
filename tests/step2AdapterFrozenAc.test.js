/* global Blob */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import * as cameraService from "../src/services/cameraService.js";
import { collectDiagnosticsSnapshot } from "../src/services/diagnosticsService.js";
import { createFaceImageService } from "../src/services/faceImageService.js";
import { createFaceLandmarkerService } from "../src/services/faceLandmarkerService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import * as shotMediaService from "../src/services/shotMediaService.js";
import {
  clearActivePose,
  clearShots,
  getState,
  navigateTo,
  setActiveReference,
  updateSettings
} from "../src/state/store.js";
import { createCameraController } from "../src/ui/cameraController.js";

const ROOT = process.cwd();
const MP_LOADER_MODULE = "../src/services/mediapipeTasksLoader.js";
const ADAPTER_MODULE = "../src/services/cameraSessionAdapter.js";

/** @param {string} dir @returns {string[]} */
function collectJsFiles(dir) {
  /** @type {string[]} */
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...collectJsFiles(full));
    else if (name.endsWith(".js")) out.push(full);
  }
  return out;
}

/** @returns {import("../src/core/types.js").PoseReference} */
function makeSkeletonRef() {
  const lm = createDefaultSkeleton();
  return {
    id: "ac-504-pose",
    name: "Тестовая поза",
    source: "preset",
    category: "fullbody",
    framing: "full",
    framingLabel: "Полный рост",
    aspect: 720 / 1280,
    landmarks: lm,
    autoLandmarks: lm,
    autoDetected: true,
    trackingMode: "skeleton",
    imageDataUrl: "",
    createdAt: 1700000000000
  };
}

/** @param {{ videoWidth?: number, videoHeight?: number, readyState?: number }} [videoOpts] */
function createMockCameraView(videoOpts = {}) {
  const noop = vi.fn();
  const ctx = {
    clearRect: noop,
    save: noop,
    restore: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    stroke: noop,
    arc: noop,
    fill: noop,
    ellipse: noop,
    closePath: noop,
    quadraticCurveTo: noop,
    setLineDash: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    translate: noop,
    scale: noop,
    rotate: noop
  };
  return /** @type {any} */ ({
    video: {
      videoWidth: videoOpts.videoWidth ?? 0,
      videoHeight: videoOpts.videoHeight ?? 0,
      readyState: videoOpts.readyState ?? 0,
      currentTime: 0,
      srcObject: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    },
    overlayCanvas: {
      width: 0,
      height: 0,
      clientWidth: 720,
      clientHeight: 1280,
      getContext: () => ctx
    },
    render: vi.fn(),
    setCameraAdapter: vi.fn(),
    setCameraList: vi.fn(),
    setCameraSwitchState: vi.fn(),
    setCameraMirrored: vi.fn(),
    setCameraErrorInfo: vi.fn(),
    showNotice: vi.fn(),
    clearNotice: vi.fn(),
    notifyMissingRuVoice: vi.fn(),
    updateHud: vi.fn(),
    triggerFlash: vi.fn(),
    onShotCaptured: vi.fn(),
    setSeriesToastHidden: vi.fn(),
    setTimerCountdown: vi.fn(),
    setScreenFlash: vi.fn(),
    getPitchSnapshot: vi.fn(() => null),
    setBurstStatus: vi.fn(),
    setBurstRingState: vi.fn(),
    setBurstThumbCount: vi.fn(),
    setPlaylistBanner: vi.fn(),
    evaluateSpotAnchorFrame: vi.fn(() => null),
    toggleSpotAnchor: vi.fn(() => false),
    isDockOpen: vi.fn(() => false),
    isFocusMode: vi.fn(() => false),
    hasActivePhotoOverlay: vi.fn(() => false),
    hasGhostCutout: vi.fn(() => false),
    setFocusMode: vi.fn(),
    cleanup: vi.fn()
  });
}

/** @param {import("../src/core/types.js").JointPoint[]} landmarks */
function createMockNativeAdapter(landmarks) {
  const unsubDevice = vi.fn();
  const unsubDims = vi.fn();
  let frameSeq = 0;
  const flash = {
    mode: /** @type {const} */ ("off"),
    facingMode: /** @type {const} */ ("environment"),
    torchSupported: true,
    torchActive: false,
    lastStrategy: /** @type {const} */ ("none")
  };
  const light = {
    level: /** @type {const} */ ("normal"),
    luma: 128,
    isLowLight: false,
    isDark: false
  };
  const adapter = {
    kind: /** @type {const} */ ("native"),
    initPoseEngine: vi.fn(async () => ({ native: true })),
    setEngineProfile: vi.fn(async () => {}),
    start: vi.fn(async () => ({
      ok: true,
      stream: null,
      facingMode: /** @type {const} */ ("environment"),
      deviceId: "native-rear",
      deviceLabel: "Back Camera",
      error: null
    })),
    stop: vi.fn(),
    isStreamReady: vi.fn(() => true),
    getFrameDims: vi.fn(() => ({ width: 720, height: 1280, aspect: 720 / 1280 })),
    getFacingMode: vi.fn(() => /** @type {const} */ ("environment")),
    listDevices: vi.fn(async () => [
      /** @type {MediaDeviceInfo} */ ({
        deviceId: "native-rear",
        groupId: "g1",
        kind: "videoinput",
        label: "Back Camera",
        toJSON: () => ({})
      })
    ]),
    subscribeDeviceChange: vi.fn(() => unsubDevice),
    subscribeFrameDimsChange: vi.fn(() => unsubDims),
    syncFlashDiagnostics: vi.fn(),
    getFlashDiagnostics: vi.fn(() => flash),
    turnOffTorch: vi.fn(async () => true),
    readTelemetryFrame: vi.fn(({ now, activeModel }) => ({
      activeModel,
      fresh: true,
      preparedSource: null,
      candidates: [landmarks],
      userLandmarks: landmarks,
      userWorldLandmarks: null,
      resolveWorldLandmarks: () => null,
      faceDetection: null,
      timestampMs: Math.round(now) + ++frameSeq
    })),
    detectFaceForVideo: vi.fn(() => ({
      blendshapes: null,
      faceLandmarks: null,
      transformationMatrix: null,
      attempted: false,
      status: /** @type {const} */ ("idle")
    })),
    sampleLight: vi.fn(() => ({ analysis: light, sampled: true })),
    getLastLightAnalysis: vi.fn(() => light),
    evaluateQualityGate: vi.fn(() => ({
      blocked: false,
      reason: null,
      isBlink: false,
      isBlurred: false,
      sharpness: 120
    })),
    sampleBurstSharpness: vi.fn(() => ({ score: 120, usable: true })),
    captureShot: vi.fn(async () => ({
      imageBlob: new Blob(["native-frame"], { type: "image/jpeg" }),
      imageUrl: "blob:native-shot-1"
    })),
    getDiagnosticsStatus: vi.fn(async () => ({
      camera: "native-camerax (ready)",
      flash,
      backend: /** @type {const} */ ("native")
    })),
    resetDetection: vi.fn(),
    dispose: vi.fn()
  };
  return { adapter, unsubDevice, unsubDims };
}

function installFakeRafWindow() {
  /** @type {Array<(t: number) => void>} */
  let pendingRafs = [];
  vi.stubGlobal("requestAnimationFrame", (/** @type {(t: number) => void} */ cb) => {
    pendingRafs.push(cb);
    return pendingRafs.length;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal("window", {
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  });
  return (/** @type {number} */ ts) => {
    const batch = pendingRafs;
    pendingRafs = [];
    for (const fn of batch) fn(ts);
  };
}

async function flushMicrotasks(count = 8) {
  for (let i = 0; i < count; i += 1) await Promise.resolve();
}

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  updateSettings({ ...DEFAULT_SETTINGS });
  clearShots();
  clearActivePose();
  navigateTo("hub");
  try {
    const loaderMod = await import(MP_LOADER_MODULE);
    loaderMod.setMediapipeTasksLoaderForTest?.(null);
    loaderMod.resetMediapipeTasksLoaderForTest?.();
  } catch {}
  try {
    const adapterMod = await import(ADAPTER_MODULE);
    adapterMod.setActiveCameraAdapter?.(null);
  } catch {}
});

describe("Step 2 Echelon 2A — Frozen Acceptance Cases (AC-501..AC-507)", () => {
  it("AC-501: src/ has 0 static @mediapipe/tasks-vision imports and uses lazy mediapipeTasksLoader", () => {
    const files = collectJsFiles(resolve(ROOT, "src"));
    const staticRe = /^\s*import\s+[^;]*?from\s+["']@mediapipe\/tasks-vision["']/m;
    expect(files.filter((f) => staticRe.test(readFileSync(f, "utf8")))).toEqual([]);
    const loaderSrc = readFileSync(resolve(ROOT, "src/services/mediapipeTasksLoader.js"), "utf8");
    expect(loaderSrc).toMatch(/import\(\s*["']@mediapipe\/tasks-vision["']\s*\)/);
  });

  it("AC-502: creating face services triggers 0 loads of @mediapipe/tasks-vision before ensureInit", async () => {
    const loaderMod = await import(MP_LOADER_MODULE);
    const spy = vi.fn(async () => ({
      FilesetResolver: {},
      PoseLandmarker: {},
      FaceLandmarker: {}
    }));
    loaderMod.resetMediapipeTasksLoaderForTest();
    loaderMod.setMediapipeTasksLoaderForTest(spy);
    const videoFace = createFaceLandmarkerService();
    const imageFace = createFaceImageService();
    expect(videoFace.getStatus()).toBe("idle");
    expect(typeof imageFace.detectFaceOnImage).toBe("function");
    expect(spy).toHaveBeenCalledTimes(0);
    videoFace.dispose();
    await imageFace.disposeFaceImageLandmarker();
  });

  it("AC-503: mediapipeTasksLoader clears rejected promise cache and resolves on retry", async () => {
    const loaderMod = await import(MP_LOADER_MODULE);
    const fakeModule = { FilesetResolver: { ok: true }, PoseLandmarker: { ok: true } };
    let attempts = 0;
    loaderMod.resetMediapipeTasksLoaderForTest();
    loaderMod.setMediapipeTasksLoaderForTest(() => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(new Error("offline wasm"))
        : Promise.resolve(fakeModule);
    });
    await expect(loaderMod.loadMediapipeTasksVision()).rejects.toThrow("offline wasm");
    expect(await loaderMod.loadMediapipeTasksVision()).toBe(fakeModule);
    expect(attempts).toBe(2);
  });

  it("AC-504: native CameraSessionAdapter runs full auto-shutter with videoWidth=0 and 0 web video/MP calls", async () => {
    const stepRaf = installFakeRafWindow();
    const spyCaptureBlob = vi.spyOn(shotMediaService, "captureVideoFrameBlob");
    const spyActiveTrack = vi.spyOn(cameraService, "getActiveVideoTrack");
    const spyInitMp = vi.spyOn(mediapipeService, "initPoseLandmarker");
    const spySetProfile = vi.spyOn(mediapipeService, "setVideoEngineProfile");

    const ref = makeSkeletonRef();
    const { adapter } = createMockNativeAdapter(ref.landmarks);
    const cameraView = createMockCameraView({ videoWidth: 0, videoHeight: 0, readyState: 0 });
    updateSettings({
      captureMode: "auto",
      autoThreshold: 85,
      threshold: 85,
      timer: 0,
      voice: false,
      voiceHints: false,
      parktronic: false
    });
    setActiveReference(ref);
    navigateTo("camera");

    const controller = createCameraController(
      cameraView,
      /** @type {any} */ ({ cameraAdapter: adapter })
    );
    controller.activate();
    await flushMicrotasks();
    for (let ts = 100; ts <= 1300; ts += 100) {
      stepRaf(ts);
      await flushMicrotasks();
    }

    expect(adapter.isStreamReady()).toBe(true);
    expect(cameraView.overlayCanvas.width).toBe(720);
    expect(cameraView.overlayCanvas.height).toBe(1280);
    expect(adapter.captureShot).toHaveBeenCalled();
    expect(getState().shots.length).toBeGreaterThanOrEqual(1);
    expect(spyCaptureBlob).toHaveBeenCalledTimes(0);
    expect(spyActiveTrack).toHaveBeenCalledTimes(0);
    expect(spyInitMp).toHaveBeenCalledTimes(0);
    expect(spySetProfile).toHaveBeenCalledTimes(0);
    controller.deactivate();
  });

  it("AC-505: legacy DI (listDevices/startStream/stopStream) wraps WebCameraSessionAdapter and keeps vi.spyOn", async () => {
    installFakeRafWindow();
    const spyCapture = vi.spyOn(shotMediaService, "captureVideoFrameBlob").mockResolvedValue({
      imageBlob: new Blob(["web"], { type: "image/jpeg" }),
      imageUrl: "blob:web-shot-1"
    });
    const listDevices = vi.fn(async () => []);
    const startStream = vi.fn(async () => ({
      ok: true,
      stream: /** @type {any} */ ({ getVideoTracks: () => [] }),
      facingMode: /** @type {const} */ ("user"),
      deviceId: "web-front",
      deviceLabel: "Front Camera",
      error: null
    }));
    const stopStream = vi.fn();
    const cameraView = createMockCameraView({ videoWidth: 640, videoHeight: 480, readyState: 4 });
    navigateTo("camera");

    const controller = createCameraController(cameraView, { listDevices, startStream, stopStream });
    expect(cameraView.setCameraAdapter).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "web" })
    );
    controller.activate();
    await flushMicrotasks();
    expect(startStream).toHaveBeenCalled();
    expect(listDevices).toHaveBeenCalled();
    await controller.takeManualShot();
    expect(spyCapture).toHaveBeenCalledTimes(1);
    expect(getState().shots.length).toBeGreaterThanOrEqual(1);
    controller.deactivate();
    expect(stopStream).toHaveBeenCalled();
  });

  it("AC-506: deactivate -> activate calls adapter.stop/resetDetection and rebinds subscriptions without leaks", async () => {
    installFakeRafWindow();
    const ref = makeSkeletonRef();
    const { adapter, unsubDevice } = createMockNativeAdapter(ref.landmarks);
    const cameraView = createMockCameraView();
    navigateTo("camera");

    const controller = createCameraController(
      cameraView,
      /** @type {any} */ ({ cameraAdapter: adapter })
    );
    controller.activate();
    await flushMicrotasks();
    expect(adapter.subscribeDeviceChange).toHaveBeenCalledTimes(1);
    expect(cameraView.setCameraAdapter).toHaveBeenCalledWith(adapter);

    controller.deactivate();
    expect(adapter.stop).toHaveBeenCalledTimes(1);
    expect(adapter.resetDetection).toHaveBeenCalled();
    expect(unsubDevice).toHaveBeenCalledTimes(1);

    controller.activate();
    await flushMicrotasks();
    expect(adapter.subscribeDeviceChange).toHaveBeenCalledTimes(2);
    controller.deactivate();
    expect(unsubDevice).toHaveBeenCalledTimes(2);
  });

  it("AC-507: collectDiagnosticsSnapshot reads active native adapter without calling getActiveVideoTrack", async () => {
    const adapterMod = await import(ADAPTER_MODULE);
    const { adapter } = createMockNativeAdapter(makeSkeletonRef().landmarks);
    const spyActiveTrack = vi.spyOn(cameraService, "getActiveVideoTrack");
    adapterMod.setActiveCameraAdapter(adapter);
    const snap = /** @type {any} */ (await collectDiagnosticsSnapshot());
    expect(snap.backend).toBe("native");
    expect(snap.camera).toBe("native-camerax (ready)");
    expect(snap.flash?.torchSupported).toBe(true);
    expect(spyActiveTrack).toHaveBeenCalledTimes(0);
  });
});
