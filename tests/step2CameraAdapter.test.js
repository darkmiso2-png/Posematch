/* global Blob, document */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  IDLE_BLINK_BLUR_RESULT,
  INVALID_SHARPNESS_RESULT
} from "../src/core/blinkBlurGateLogic.js";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import { formatDiagnosticsReport } from "../src/core/diagnosticsLogic.js";
import { INVALID_LIGHT_RESULT } from "../src/core/frameLightAnalyzer.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import * as burstSharpnessService from "../src/services/burstSharpnessService.js";
import * as cameraFlashService from "../src/services/cameraFlashService.js";
import * as cameraService from "../src/services/cameraService.js";
import {
  createCameraSessionAdapter,
  getActiveCameraAdapter,
  registerNativeCameraBackend,
  setActiveCameraAdapter
} from "../src/services/cameraSessionAdapter.js";
import { collectDiagnosticsSnapshot } from "../src/services/diagnosticsService.js";
import { createFaceImageService } from "../src/services/faceImageService.js";
import { createFaceLandmarkerService } from "../src/services/faceLandmarkerService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import {
  getLoadedMediapipeTasksVision,
  loadMediapipeTasksVision,
  resetMediapipeTasksLoaderForTest,
  setMediapipeTasksLoaderForTest
} from "../src/services/mediapipeTasksLoader.js";
import * as shotMediaService from "../src/services/shotMediaService.js";
import { createWebCameraSessionAdapter } from "../src/services/webCameraSessionAdapter.js";
import {
  clearActivePose,
  clearShots,
  getState,
  navigateTo,
  setActiveReference,
  updateSettings
} from "../src/state/store.js";
import { createBurstFrameCapture } from "../src/ui/cameraBurstPlaylistFlow.js";
import { createCameraController } from "../src/ui/cameraController.js";
import { syncOverlayCanvasSize } from "../src/ui/cameraFrameOverlayDraw.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";
import { createCameraGuidesOverlay } from "../src/ui/screens/cameraGuidesOverlay.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {Partial<import("../src/core/cameraAdapterTypes.js").CameraSessionAdapter>} [ov] */
function makeNativeAdapter(ov = {}) {
  const [unsubDevice, unsubDims, lms] = [vi.fn(), vi.fn(), createDefaultSkeleton()];
  /** @type {Array<() => void>} */
  const dimListeners = [];
  let dims = { width: 720, height: 1280, aspect: 720 / 1280 };
  const flash = {
    torchSupported: true,
    facingMode: /** @type {const} */ ("environment"),
    lastFlashMode: /** @type {const} */ ("auto"),
    lastFlashMethod: /** @type {const} */ ("torch")
  };
  const sharp = { valid: true, variance: 240, sampleCount: 400, usedRoi: false };
  const okStart = {
    ok: true,
    deviceId: "native-rear",
    facingMode: "environment",
    deviceLabel: "Задняя камера",
    error: null,
    errorInfo: null
  };
  const okShot = {
    imageBlob: new Blob(["native"], { type: "image/jpeg" }),
    imageUrl: "blob:native-1"
  };
  const okFace = {
    blendshapes: [{ categoryName: "eyeBlinkLeft", score: 0.05 }],
    faceLandmarks: null,
    transformationMatrix: null,
    attempted: true,
    status: /** @type {const} */ ("gpu")
  };
  /** @type {import("../src/core/cameraAdapterTypes.js").CameraSessionAdapter} */
  const adapter = {
    kind: "native",
    initPoseEngine: vi.fn(async (cb) => (cb("gpu", "Native GPU"), { native: true })),
    setEngineProfile: vi.fn(async () => {}),
    start: vi.fn(async () => okStart),
    stop: vi.fn(),
    isStreamReady: vi.fn(() => true),
    getFrameDims: vi.fn(() => dims),
    getFacingMode: vi.fn(() => /** @type {const} */ ("environment")),
    listDevices: vi.fn(async () => []),
    subscribeDeviceChange: vi.fn(() => unsubDevice),
    subscribeFrameDimsChange: vi.fn((cb) => (dimListeners.push(cb), unsubDims)),
    syncFlashDiagnostics: vi.fn(),
    getFlashDiagnostics: vi.fn(() => flash),
    turnOffTorch: vi.fn(async () => true),
    readTelemetryFrame: vi.fn(({ now, activeModel }) => ({
      activeModel,
      fresh: activeModel !== "none",
      preparedSource: null,
      candidates: activeModel === "pose" ? [lms] : [],
      userLandmarks: activeModel === "pose" ? lms : null,
      userWorldLandmarks: null,
      resolveWorldLandmarks: () => null,
      faceDetection: null,
      timestampMs: Math.round(now)
    })),
    detectFaceForVideo: vi.fn(() => okFace),
    sampleLight: vi.fn(() => ({ analysis: INVALID_LIGHT_RESULT, sampled: true, sampledAt: 100 })),
    getLastLightAnalysis: vi.fn(() => INVALID_LIGHT_RESULT),
    evaluateQualityGate: vi.fn(() => IDLE_BLINK_BLUR_RESULT),
    sampleBurstSharpness: vi.fn(() => sharp),
    captureShot: vi.fn(async () => okShot),
    getDiagnosticsStatus: vi.fn(async () => ({
      camera: "native-camerax (ready)",
      flash,
      backend: /** @type {const} */ ("native")
    })),
    resetDetection: vi.fn(),
    dispose: vi.fn(),
    ...ov
  };
  return {
    adapter,
    unsubDevice,
    unsubDims,
    emitDimsChange: (/** @type {{ width: number, height: number, aspect: number }} */ next) => {
      dims = next;
      dimListeners.forEach((cb) => cb());
    }
  };
}

/** @param {{ videoWidth?: number, videoHeight?: number, readyState?: number }} [v] */
function makeMockView(v = {}) {
  const ctx = new Proxy({}, { get: () => vi.fn() });
  const video = {
    videoWidth: v.videoWidth ?? 640,
    videoHeight: v.videoHeight ?? 480,
    readyState: v.readyState ?? 4,
    currentTime: 1,
    srcObject: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  };
  const overlayCanvas = {
    width: 0,
    height: 0,
    clientWidth: 390,
    clientHeight: 844,
    getContext: () => ctx
  };
  const base = { video, overlayCanvas, isDockOpen: () => false };
  return /** @type {any} */ (
    new Proxy(base, { get: (t, k) => (k in t ? t[k] : (t[k] = vi.fn())) })
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  registerNativeCameraBackend(null);
  setActiveCameraAdapter(null);
  setMediapipeTasksLoaderForTest(null);
  resetMediapipeTasksLoaderForTest();
  updateSettings({ ...DEFAULT_SETTINGS });
  clearShots();
  clearActivePose();
  navigateTo("hub");
});

describe("mediapipeTasksLoader lazy caching & retry", () => {
  it("deduplicates loads, clears rejected cache and works without FaceLandmarker", async () => {
    const mod = { FilesetResolver: { ok: 1 }, PoseLandmarker: { ok: 2 } };
    let calls = 0;
    setMediapipeTasksLoaderForTest(() =>
      ++calls === 1 ? Promise.reject(new Error("network down")) : Promise.resolve(mod)
    );
    expect(getLoadedMediapipeTasksVision()).toBeNull();
    await expect(loadMediapipeTasksVision()).rejects.toThrow("network down");
    const [a, b] = await Promise.all([loadMediapipeTasksVision(), loadMediapipeTasksVision()]);
    expect([a, b, getLoadedMediapipeTasksVision(), calls]).toEqual([mod, mod, mod, 2]);
    resetMediapipeTasksLoaderForTest();
    expect(getLoadedMediapipeTasksVision()).toBeNull();
  });

  it("defers loading FaceLandmarker until ensureInit in face services", async () => {
    const createFace = vi.fn(async () => ({
      detectForVideo: vi.fn(() => ({ faceLandmarks: [] })),
      detect: vi.fn(() => ({ faceLandmarks: [] })),
      close: vi.fn()
    }));
    const loaderSpy = vi.fn(async () => ({ FaceLandmarker: { createFromOptions: createFace } }));
    setMediapipeTasksLoaderForTest(loaderSpy);
    const getVisionFileset = vi.fn(async () => /** @type {any} */ ({ wasm: true }));
    const [videoFace, imageFace] = [
      createFaceLandmarkerService({ getVisionFileset }),
      createFaceImageService({ getVisionFileset })
    ];
    expect(loaderSpy).toHaveBeenCalledTimes(0);
    const vid = /** @type {any} */ ({ videoWidth: 320, videoHeight: 240, readyState: 4 });
    videoFace.detectForVideo(vid, 100);
    await vi.waitFor(() => expect(videoFace.isInitialized()).toBe(true));
    expect([loaderSpy.mock.calls.length, createFace.mock.calls.length]).toEqual([1, 1]);
    videoFace.dispose();
    await imageFace.disposeFaceImageLandmarker();
  });
});

describe("cameraSessionAdapter registry, WebCameraSessionAdapter & legacy DI", () => {
  it("routes registry native backend and falls back to web on legacy DI or null factory", () => {
    const { adapter: nativeAdapter } = makeNativeAdapter();
    const factory = vi.fn(() => nativeAdapter);
    registerNativeCameraBackend(factory);
    expect([createCameraSessionAdapter({ video: null }), factory.mock.calls.length]).toEqual([
      nativeAdapter,
      1
    ]);
    const listDevices = vi.fn(async () => []);
    expect(createCameraSessionAdapter({ video: null, listDevices }).kind).toBe("web");
    registerNativeCameraBackend(() => null);
    expect(createCameraSessionAdapter({ video: null }).kind).toBe("web");
  });

  it("delegates WebCameraSessionAdapter via namespaces so vi.spyOn keeps working", async () => {
    const video = /** @type {any} */ ({
      videoWidth: 640,
      videoHeight: 480,
      readyState: 4,
      currentTime: 2,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    });
    const pose = createDefaultSkeleton();
    const [spyInit, spyProfile, spyDetect, spyWorld, spyTrack] = [
      vi.spyOn(mediapipeService, "initPoseLandmarker").mockResolvedValue(null),
      vi.spyOn(mediapipeService, "setVideoEngineProfile").mockResolvedValue(undefined),
      vi.spyOn(mediapipeService, "detectPosesOnVideo").mockReturnValue([pose]),
      vi.spyOn(mediapipeService, "getWorldLandmarksForPose").mockReturnValue(pose),
      vi.spyOn(cameraService, "getActiveVideoTrack").mockReturnValue(null)
    ];
    const [spyCap, spySharp, spyTorch, spyFlash] = [
      vi.spyOn(shotMediaService, "captureVideoFrameBlob").mockResolvedValue({
        imageBlob: new Blob(["ok"], { type: "image/jpeg" }),
        imageUrl: "blob:web-1"
      }),
      vi
        .spyOn(burstSharpnessService, "sampleVideoBurstSharpness")
        .mockReturnValue(INVALID_SHARPNESS_RESULT),
      vi.spyOn(cameraFlashService, "turnOffTorchSafe").mockResolvedValue(true),
      vi.spyOn(cameraFlashService, "syncFlashDiagnostics").mockImplementation(() => {})
    ];

    const faceDispose = vi.fn();
    const faceSvc = {
      detectForVideo: vi.fn(() => ({
        blendshapes: null,
        faceLandmarks: null,
        transformationMatrix: null,
        attempted: true,
        status: /** @type {const} */ ("gpu")
      })),
      getStatus: () => /** @type {const} */ ("gpu"),
      isInitialized: () => true,
      dispose: faceDispose
    };
    const adapter = createWebCameraSessionAdapter({ video, faceLandmarkerService: faceSvc });
    await adapter.initPoseEngine(() => {});
    await adapter.setEngineProfile("advanced");
    expect([spyInit.mock.calls.length, spyProfile.mock.calls[0]?.[0]]).toEqual([1, "advanced"]);
    expect(adapter.getFrameDims()).toEqual({ width: 640, height: 480, aspect: 640 / 480 });
    const unsubDims = adapter.subscribeFrameDimsChange(vi.fn());
    unsubDims();
    unsubDims();
    expect(video.removeEventListener).toHaveBeenCalledTimes(1);

    const req = {
      ref: null,
      engineProfile: /** @type {const} */ ("basic"),
      facingMode: /** @type {const} */ ("user"),
      videoAspect: 640 / 480
    };
    const frame = adapter.readTelemetryFrame({ ...req, now: 500, activeModel: "pose" });
    expect([frame.fresh, frame.resolveWorldLandmarks(frame.candidates[0])]).toEqual([true, pose]);
    expect(spyDetect).toHaveBeenCalledTimes(1);
    expect(spyWorld).toHaveBeenCalled();
    video.currentTime = 3;
    adapter.readTelemetryFrame({ ...req, now: 600, activeModel: "face" });
    video.currentTime = 4;
    adapter.readTelemetryFrame({ ...req, now: 700, activeModel: "pose" });
    expect(faceDispose).toHaveBeenCalledTimes(1);

    adapter.syncFlashDiagnostics("environment", "auto");
    await adapter.turnOffTorch(true);
    adapter.sampleBurstSharpness(pose);
    const shot = await adapter.captureShot({ mirrorCamera: true, flashMode: "off" });
    const spies = [spyFlash, spyTorch, spySharp, spyCap, spyTrack];
    expect([shot?.imageUrl, spies.every((s) => s.mock.calls.length > 0)]).toEqual([
      "blob:web-1",
      true
    ]);
    expect((await adapter.getDiagnosticsStatus()).backend).toBe("web");
    adapter.dispose();
  });

  it("wraps legacy DI in WebCameraSessionAdapter inside createCameraController", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const spyCap = vi.spyOn(shotMediaService, "captureVideoFrameBlob").mockResolvedValue({
      imageBlob: new Blob(["w"], { type: "image/jpeg" }),
      imageUrl: "blob:di-1"
    });
    const [listDevices, stopStream] = [vi.fn(async () => []), vi.fn()];
    const startStream = vi.fn(async () => ({
      ok: true,
      deviceId: "w1",
      facingMode: "user",
      deviceLabel: "Передняя",
      error: null,
      errorInfo: null
    }));
    const view = makeMockView();
    navigateTo("camera");
    const ctrl = createCameraController(view, { listDevices, startStream, stopStream });
    expect([ctrl.getCameraAdapter().kind, view.setCameraAdapter.mock.calls[0]?.[0]]).toEqual([
      "web",
      ctrl.getCameraAdapter()
    ]);
    ctrl.activate();
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
    await ctrl.takeManualShot();
    expect([startStream.mock.calls.length, spyCap.mock.calls.length]).toEqual([1, 1]);
    ctrl.deactivate();
    expect(stopStream).toHaveBeenCalledTimes(1);
  });
});

describe("Native adapter isolation, guides rebinding & diagnostics backend", () => {
  it("routes controller, processor, burst sharpness & diagnostics via native adapter", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const [spyMpInit, spyMpProf, spyMpVideo, spySharp, spyTrack] = [
      vi.spyOn(mediapipeService, "initPoseLandmarker"),
      vi.spyOn(mediapipeService, "setVideoEngineProfile"),
      vi.spyOn(mediapipeService, "detectPosesOnVideo"),
      vi.spyOn(burstSharpnessService, "sampleVideoBurstSharpness"),
      vi.spyOn(cameraService, "getActiveVideoTrack")
    ];
    const { adapter } = makeNativeAdapter();
    const view = makeMockView({ videoWidth: 0, videoHeight: 0, readyState: 0 });
    const ref = getState().presets[0];
    setActiveReference(ref);
    updateSettings({ engineProfile: "advanced", captureMode: "manual", voice: false });
    navigateTo("camera");

    const ctrl = createCameraController(view, { cameraAdapter: adapter });
    await ctrl.initPoseEngine(vi.fn());
    ctrl.activate();
    await Promise.resolve();
    expect(getActiveCameraAdapter()).toBe(adapter);
    updateSettings({ engineProfile: "basic" });
    ctrl.syncSettings(getState().settings);
    expect([spyMpInit.mock.calls.length, spyMpProf.mock.calls.length]).toEqual([0, 0]);
    expect(adapter.setEngineProfile).toHaveBeenCalledWith("basic");

    const proc = createCameraFrameProcessor(view, { cameraAdapter: adapter });
    updateSettings({ engineProfile: "advanced" });
    proc.processFrame(33, 500, true, false);
    const calls = [adapter.readTelemetryFrame, adapter.sampleLight, adapter.evaluateQualityGate];
    expect([view.overlayCanvas.width, view.overlayCanvas.height]).toEqual([720, 1280]);
    expect(spyMpVideo).toHaveBeenCalledTimes(0);
    expect(calls.every((fn) => /** @type {any} */ (fn).mock.calls.length > 0)).toBe(true);

    const burstCap = createBurstFrameCapture({
      cameraAdapter: adapter,
      getUserLandmarks: () => ref.landmarks,
      getLastFaceBlendshapes: () => null,
      takeShot: vi.fn(async () => true),
      buildFlashContext: () => ({ flashMode: "off" })
    });
    await burstCap(90, false, true, true, { burstGroupId: "g1", burstIndex: 1, burstCount: 3 });
    expect(adapter.sampleBurstSharpness).toHaveBeenCalledWith(ref.landmarks);
    expect(spySharp).toHaveBeenCalledTimes(0);

    const snap = await collectDiagnosticsSnapshot();
    expect([snap.backend, snap.camera, spyTrack.mock.calls.length]).toEqual([
      "native",
      "native-camerax (ready)",
      0
    ]);
    expect(formatDiagnosticsReport(snap)).toContain("Бэкенд камеры: native");
    syncOverlayCanvasSize({ width: 1080, height: 1920, aspect: 9 / 16 }, view.overlayCanvas);
    expect([view.overlayCanvas.width, view.overlayCanvas.height]).toEqual([1080, 1920]);
    ctrl.deactivate();
    expect(getActiveCameraAdapter()).toBeNull();
    proc.dispose();
  });

  it("rebinds guides & cameraScreen.setCameraAdapter across init -> cleanup -> re-enter", () => {
    installPosesMinimalDom();
    const { adapter, unsubDims, emitDimsChange } = makeNativeAdapter();
    const root = document.createElement("section");
    const actions = { onSwitchCamera: vi.fn(), onRetryCamera: vi.fn(), onManualShutter: vi.fn() };
    const screen = createCameraScreen(root, actions);
    screen.setCameraAdapter(adapter);
    screen.setCameraAdapter(adapter);
    expect(adapter.subscribeFrameDimsChange).toHaveBeenCalledTimes(1);
    screen.cleanup();
    navigateTo("camera");
    screen.render(getState());
    expect(adapter.subscribeFrameDimsChange).toHaveBeenCalledTimes(2);
    expect(unsubDims).toHaveBeenCalledTimes(1);
    screen.cleanup();
    expect(unsubDims).toHaveBeenCalledTimes(2);

    const box = document.createElement("div");
    const zeroRect = { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
    box.getBoundingClientRect = () => /** @type {any} */ (zeroRect);
    const video = /** @type {any} */ (document.createElement("video"));
    [video.videoWidth, video.videoHeight] = [0, 0];
    const guides = createCameraGuidesOverlay({ viewportBox: box, video });
    guides.setAdapter({
      getFrameDims: () => adapter.getFrameDims(),
      subscribeFrameDimsChange: (cb) => adapter.subscribeFrameDimsChange(cb)
    });
    const syncOpts = {
      grid: true,
      horizonLevel: false,
      aspectRatio: /** @type {const} */ ("1:1"),
      hasCameraError: false,
      isCameraScreen: true
    };
    guides.sync(syncOpts);
    const grid = /** @type {HTMLElement} */ (box.querySelector(".cam-grid"));
    const heightBefore = Number.parseFloat(grid.style.height);
    emitDimsChange({ width: 1000, height: 1000, aspect: 1 });
    expect(Number.parseFloat(grid.style.height)).toBeGreaterThan(heightBefore);
    guides.cleanup();
    expect(unsubDims).toHaveBeenCalledTimes(3);
  });
});
