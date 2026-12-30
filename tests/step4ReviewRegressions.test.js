import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import { createGazeLockAnalyzer } from "../src/core/gazeLockAnalyzer.js";
import { normalizeNativeTelemetryPacket } from "../src/core/nativeCameraLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  createCameraSessionAdapter,
  registerNativeCameraBackend,
  setActiveCameraAdapter
} from "../src/services/cameraSessionAdapter.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import { createNativeCameraSessionAdapter } from "../src/services/nativeCameraSessionAdapter.js";
import { getState, navigateTo, updateRuntime, updateSettings } from "../src/state/store.js";
import { createAppNativeWiring } from "../src/ui/appNativeWiring.js";
import { createCameraController } from "../src/ui/cameraController.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";
import {
  flattenLandmarks,
  installNativeCameraBridgeMock
} from "./helpers/nativeCameraBridgeMock.js";

const CYRILLIC_RE = /[А-Яа-яЁё]/;
const flushMicro = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

afterEach(() => {
  registerNativeCameraBackend(null);
  setActiveCameraAdapter(null);
  setCapacitorGlobalForTest(undefined);
  updateSettings({ ...DEFAULT_SETTINGS });
  updateRuntime({ cameraReady: false, cameraError: null, holdMs: 0 });
  navigateTo("hub");
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Step 4 Sterile Review Regressions (AI-29, stale blendshapes, aborted start recovery, EN stub)", () => {
  it("expires non-empty blendshapes on GPU (>450ms) & CPU (>1000ms), feeds AI-29 10 eye indices & resets holdMs", async () => {
    let curNow = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => curNow);
    const mock = installNativeCameraBridgeMock({ mlDelegate: "gpu" });
    const adapter = createNativeCameraSessionAdapter();
    await adapter.initPoseEngine(() => {});
    await adapter.start({ connectGen: 1, preferredFacingMode: "environment" });
    await flushMicro();

    const eyeCoords = [
      [468, 0.42, 0.4],
      [33, 0.38, 0.4],
      [133, 0.46, 0.4],
      [159, 0.42, 0.38],
      [145, 0.42, 0.42],
      [473, 0.58, 0.4],
      [362, 0.54, 0.4],
      [263, 0.62, 0.4],
      [386, 0.58, 0.38],
      [374, 0.58, 0.42]
    ];
    const eyeLandmarks = eyeCoords.map(([index, x, y]) => ({ index, x, y, z: 0 }));
    const pkt = normalizeNativeTelemetryPacket({ face: { mode: "aux", eyeLandmarks } }, curNow);
    expect(Number.isNaN(pkt.faceDetection?.result.faceLandmarks?.[0]?.x)).toBe(true);
    expect(
      createGazeLockAnalyzer().analyze({
        facingMode: "environment",
        faceLandmarks: pkt.faceDetection?.result.faceLandmarks,
        blendshapes: null,
        headYawDeg: 0,
        now: curNow
      }).metrics.usedIris
    ).toBe(true);

    const flatPose = flattenLandmarks(createDefaultSkeleton());
    const emitFace = (/** @type {number} */ frameId) =>
      mock.emitTelemetry({
        frameId,
        candidatesFlat: [flatPose],
        face: {
          mode: "aux",
          eyeLandmarks,
          blendshapes: [{ categoryName: "mouthSmileLeft", score: 0.8 }]
        }
      });
    const readAt = (/** @type {number} */ now) =>
      adapter.readTelemetryFrame({
        ref: null,
        now,
        activeModel: "pose",
        engineProfile: "advanced",
        facingMode: "environment",
        videoAspect: 9 / 16
      });
    emitFace(1);
    readAt(curNow);
    expect(adapter.detectFaceForVideo(curNow).blendshapes?.[0]?.categoryName).toBe(
      "mouthSmileLeft"
    );
    curNow += 470;
    expect([readAt(curNow).stale, adapter.detectFaceForVideo(curNow).blendshapes]).toEqual([
      true,
      null
    ]);

    mock.emitMlStatus({ status: "cpu", fallbackReason: "crash_guard", message: "CPU" });
    emitFace(2);
    readAt(curNow);
    curNow += 600;
    expect(adapter.detectFaceForVideo(curNow).blendshapes).toHaveLength(1);
    curNow += 450;
    expect([readAt(curNow).stale, adapter.detectFaceForVideo(curNow).blendshapes]).toEqual([
      true,
      null
    ]);

    const onAuto = vi.fn();
    const n = vi.fn();
    const fakeView = /** @type {any} */ ({
      video: { videoWidth: 0, videoHeight: 0 },
      overlayCanvas: { width: 390, height: 844, getContext: () => null },
      updateHud: n,
      setHoldProgress: n,
      setPortraitGuide: n,
      setPhotobomberState: n,
      setLightWarning: n,
      setGazeHint: n,
      setPoseQualityHint: n,
      updatePoseOverlayTransform: n
    });
    const proc = createCameraFrameProcessor(fakeView, {
      cameraAdapter: adapter,
      onAutoShutterTriggered: onAuto,
      isTimerRunning: () => false,
      getSessionToken: () => 1,
      getConnectGen: () => 1,
      getFacingMode: () => "environment"
    });
    updateRuntime({ holdMs: 520 });
    proc.processFrame(33, curNow + 100, true, false);
    expect([getState().runtime.holdMs, onAuto.mock.calls.length]).toEqual([0, 0]);
    adapter.dispose();
  });

  it("localizes unavailable native adapter in EN, tolerates missing vision plugin & recovers cameraController after aborted start", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    installNativeCameraBridgeMock({ includeCameraPlugin: false, includeVisionPlugin: false });
    updateSettings({ lang: "EN" });
    registerNativeCameraBackend(null);
    const stubRes = await createCameraSessionAdapter({ video: null }).start();
    expect(stubRes.ok).toBe(false);
    expect(stubRes.error || "").not.toMatch(CYRILLIC_RE);

    const coord = createAppNativeWiring({
      getState,
      navigateTo,
      clearSeriesSelection: vi.fn(),
      cancelCalibrationDraft: vi.fn(),
      clearShots: vi.fn(),
      welcomeWiring: null,
      mistLoader: null,
      bottomSheet: null,
      importFlow: null,
      cameraView: /** @type {any} */ ({}),
      ideasView: { hasOpenShelf: () => false, closeShelf: vi.fn() },
      settingsView: {},
      activateCamera: vi.fn(),
      deactivateCamera: vi.fn(),
      handleIncomingDeepLinkUrl: vi.fn(),
      handleNativeSharedPhotos: vi.fn()
    });
    await coord.bootAppWithNativeEntry(vi.fn());
    await vi.advanceTimersByTimeAsync(2500);
    coord.teardown();

    navigateTo("camera");
    let ready = false;
    const startMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, aborted: true, error: null, errorInfo: null })
      .mockImplementationOnce(async () => {
        ready = true;
        return {
          ok: true,
          deviceId: "cam-rear",
          facingMode: "environment",
          deviceLabel: "Задняя камера",
          error: null,
          errorInfo: null
        };
      });
    const fakeAdapter = /** @type {any} */ ({
      kind: "native",
      start: startMock,
      stop: vi.fn(() => (ready = false)),
      isStreamReady: () => ready,
      setEngineProfile: vi.fn(async () => {}),
      setPreviewMirror: vi.fn(),
      setViewportBounds: vi.fn(),
      listDevices: vi.fn(async () => []),
      subscribeDeviceChange: () => () => {},
      subscribeFrameDimsChange: () => () => {},
      syncFlashDiagnostics: vi.fn(),
      getFlashDiagnostics: () => ({
        torchSupported: false,
        facingMode: "environment",
        lastFlashMode: "off",
        lastFlashMethod: "none"
      }),
      turnOffTorch: vi.fn(async () => true),
      getFrameDims: () => ({ width: 720, height: 1280, aspect: 9 / 16 }),
      getFacingMode: () => "environment",
      readTelemetryFrame: () => ({ fresh: false, stale: false, candidates: [] }),
      resetDetection: vi.fn(),
      dispose: vi.fn()
    });
    const fakeCamView = /** @type {any} */ ({
      video: null,
      viewportBox: {
        getBoundingClientRect: () => ({ left: 10, top: 0, width: 390, height: 844 })
      },
      overlayCanvas: { width: 390, height: 844, getContext: () => null },
      setCameraAdapter: vi.fn(),
      setCameraErrorInfo: vi.fn(),
      setCameraMirrored: vi.fn(),
      setCameraSwitchState: vi.fn(),
      setCameraList: vi.fn(),
      updateHud: vi.fn(),
      clearNotice: vi.fn(),
      showNotice: vi.fn(),
      syncFlashUi: vi.fn()
    });
    const ctrl = createCameraController(fakeCamView, { cameraAdapter: fakeAdapter });
    ctrl.activate();
    await flushMicro();
    expect(startMock).toHaveBeenCalledTimes(1);
    expect(startMock.mock.calls[0]?.[0]?.viewportBounds).toMatchObject({ x: 10, width: 390 });
    ctrl.activate();
    await flushMicro();
    expect(startMock).toHaveBeenCalledTimes(2);
    expect(ready).toBe(true);
    ctrl.deactivate();
  });
});
