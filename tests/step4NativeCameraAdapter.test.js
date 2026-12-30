import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import {
  STALE_TELEMETRY_CPU_MS,
  STALE_TELEMETRY_MS,
  mapNativeCameraError,
  normalizeNativeTelemetryPacket,
  normalizeNativeViewportBounds,
  resolveStaleTelemetryThresholdMs
} from "../src/core/nativeCameraLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  registerNativeCameraBackend,
  setActiveCameraAdapter
} from "../src/services/cameraSessionAdapter.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import { createNativeCameraSessionAdapter } from "../src/services/nativeCameraSessionAdapter.js";
import { getState, navigateTo, updateRuntime, updateSettings } from "../src/state/store.js";
import {
  applyStaleTelemetryReset,
  resolveNativeTelemetryFlags,
  syncFrameProcessorEngineProfile
} from "../src/ui/cameraFrameStateHelpers.js";
import { createCameraStreamConnector } from "../src/ui/cameraStreamConnect.js";
import {
  flattenLandmarks,
  installNativeCameraBridgeMock
} from "./helpers/nativeCameraBridgeMock.js";

const CYRILLIC_RE = /[А-Яа-яЁё]/;
const FORBIDDEN_CAM_RU_RE = /(?:^|[^А-Яа-яЁё])(?:фронт\w*|тыл\w*)(?=$|[^А-Яа-яЁё])/iu;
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Step 4 Regression — nativeCameraLogic (errors RU/EN, bounds, stale, telemetry)", () => {
  it("maps every native camera error code in RU and EN without forbidden vocabulary or Cyrillic leaks", () => {
    const cases = /** @type {const} */ ([
      ["permission_denied", "NotAllowedError", "permission", false],
      ["camera_not_found", "NotFoundError", "not_found", false],
      ["camera_busy", "NotReadableError", "busy", false],
      ["camera_timeout", "CameraStartTimeoutError", "busy", true],
      ["unsupported", "UnsupportedCameraError", "unsupported", false],
      ["hardware_error", "HardwareCameraError", "unknown", false],
      ["unexpected_code", "NativeCameraError", "unknown", false]
    ]);
    for (const [code, expectedName, expectedInfoCode, expectedTimeout] of cases) {
      const ru = mapNativeCameraError(code, "Detail", "RU");
      const en = mapNativeCameraError(code, "Detail", "EN");
      expect(ru.rawError.name, code).toBe(expectedName);
      expect(ru.errorInfo.code, code).toBe(expectedInfoCode);
      expect(en.errorInfo.code, code).toBe(expectedInfoCode);
      expect(ru.timedOut, code).toBe(expectedTimeout);
      expect(ru.error, code).toBeTruthy();
      expect(en.error, code).toBeTruthy();
      expect(ru.error, code).not.toBe(en.error);
      expect(en.error, code).not.toMatch(CYRILLIC_RE);
      expect(ru.error, code).not.toMatch(FORBIDDEN_CAM_RU_RE);
    }
  });

  it("normalizes viewport bounds with DPR clamping and rejects invalid rectangles", () => {
    expect(
      normalizeNativeViewportBounds({ left: 12.345, top: 8.1, width: 390, height: 844 }, 2.5)
    ).toEqual({
      x: 12.35,
      y: 8.1,
      width: 390,
      height: 844,
      dpr: 2.5
    });
    expect(normalizeNativeViewportBounds({ x: 0, y: 0, width: 360, height: 640 }, 12)?.dpr).toBe(6);
    expect(normalizeNativeViewportBounds({ x: 0, y: 0, width: 360, height: 640 }, 0.1)?.dpr).toBe(
      0.5
    );
    expect(
      normalizeNativeViewportBounds({ x: 0, y: 0, width: 360, height: 640 }, Number.NaN)?.dpr
    ).toBe(1);
    expect(normalizeNativeViewportBounds({ x: 0, y: 0, width: 0, height: 640 }, 2)).toBeNull();
    expect(normalizeNativeViewportBounds({ x: 0, y: 0, width: 360, height: -5 }, 2)).toBeNull();
    expect(normalizeNativeViewportBounds(null, 2)).toBeNull();
  });

  it("resolves adaptive stale threshold and decodes full face + fallback metrics safely", () => {
    expect(resolveStaleTelemetryThresholdMs("gpu")).toBe(STALE_TELEMETRY_MS);
    expect(resolveStaleTelemetryThresholdMs("cpu")).toBe(STALE_TELEMETRY_CPU_MS);
    expect(resolveStaleTelemetryThresholdMs(null)).toBe(STALE_TELEMETRY_MS);

    const flatPose = flattenLandmarks(createDefaultSkeleton());
    const fullFaceFlat = Array.from({ length: 478 * 4 }, (_, i) => (i % 4 === 3 ? 0.9 : 0.4));
    const pkt = normalizeNativeTelemetryPacket(
      {
        sessionId: 3,
        connectGen: 5,
        frameId: 12,
        activeModel: "face",
        frameDims: { width: 720, height: 1280 },
        candidatesFlat: [flatPose, flatPose],
        worldCandidatesFlat: [flatPose],
        face: {
          mode: "full",
          landmarksFlat: fullFaceFlat,
          blendshapes: [
            { categoryName: "mouthSmileLeft", score: 1.5 },
            { categoryName: "", score: 0.2 },
            { categoryName: "bad", score: Number.NaN }
          ],
          transformationMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
          timestampMs: 777
        },
        frameLightFallback: {
          globalLuma: 110,
          faceClipRatio: 0.02,
          hasFace: false,
          hasTorso: false
        },
        frameSharpnessFallback: { valid: true, variance: 95, sampleCount: 200, usedRoi: false }
      },
      4321
    );
    expect(pkt.candidates).toHaveLength(2);
    expect(pkt.resolveWorldLandmarks(pkt.candidates[0])).toHaveLength(33);
    expect(pkt.resolveWorldLandmarks(pkt.candidates[1])).toBeNull();
    expect(pkt.faceDetection?.timestampMs).toBe(4321);
    expect(pkt.faceDetection?.result.faceLandmarks).toHaveLength(478);
    expect(pkt.faceDetection?.result.blendshapes).toEqual([
      { categoryName: "mouthSmileLeft", score: 1 }
    ]);
    expect(pkt.frameLightFallback?.globalLuma).toBe(110);
    expect(pkt.frameSharpnessFallback?.variance).toBe(95);
    expect(normalizeNativeTelemetryPacket(null, 500).candidates).toEqual([]);
  });
});

describe("Step 4 Regression — cameraStreamConnect (connectGen & rollback)", () => {
  /** @param {Record<string, any>} [overrides] */
  function createConnectorHarness(overrides = {}) {
    navigateTo("camera");
    let session = 1;
    let active = true;
    const cameraView = /** @type {any} */ ({
      setCameraErrorInfo: vi.fn(),
      updateHud: vi.fn()
    });
    const deps = {
      cameraView,
      openStream: vi.fn(async () => ({
        ok: true,
        deviceId: "cam-rear",
        facingMode: /** @type {const} */ ("environment"),
        deviceLabel: "Задняя камера",
        error: null,
        errorInfo: null
      })),
      stopActiveStream: vi.fn(),
      isActive: () => active,
      getSessionToken: () => session,
      isSessionValid: (/** @type {number} */ s) =>
        active && s === session && getState().currentScreen === "camera",
      getDefaultFacing: () => /** @type {const} */ ("environment"),
      getCurDeviceId: () => "cam-rear",
      getActiveFacingMode: () => /** @type {const} */ ("environment"),
      applyConnected: vi.fn(async () => {}),
      cancelPending: vi.fn(),
      clearDetectionState: vi.fn(),
      emitErr: vi.fn(),
      onToast: vi.fn(),
      mistLoader: /** @type {any} */ ({
        start: vi.fn(() => 1),
        hideImmediate: vi.fn(),
        complete: vi.fn()
      }),
      ...overrides
    };
    const connector = createCameraStreamConnector(deps);
    return {
      connector,
      deps,
      setActive: (/** @type {boolean} */ v) => (active = v),
      bumpSession: () => ++session
    };
  }

  it("increments connectGen on switch failure rollback and restores previous camera cleanly", async () => {
    updateRuntime({ cameraReady: true, cameraError: null });
    const seenGens = /** @type {number[]} */ ([]);
    const { connector, deps } = createConnectorHarness({
      openStream: vi.fn(async (_id, _facing, gen) => {
        seenGens.push(gen);
        if (seenGens.length === 1) {
          return {
            ok: false,
            deviceId: "",
            facingMode: "",
            deviceLabel: "",
            error: "Busy",
            errorInfo: { code: "busy", title: "Busy", message: "Busy" },
            timedOut: true
          };
        }
        return {
          ok: true,
          deviceId: "cam-rear",
          facingMode: "environment",
          deviceLabel: "Задняя камера",
          error: null,
          errorInfo: null
        };
      })
    });

    await connector.runConnect("cam-front", "user", true, "user");
    expect(seenGens).toEqual([1, 2]);
    expect(connector.getConnectGen()).toBe(2);
    expect(deps.applyConnected).toHaveBeenCalledTimes(1);
    expect(deps.emitErr).toHaveBeenCalledTimes(1);
  });

  it("drops stale competing openStream and handles aborted & reset() without applying stale stream", async () => {
    /** @type {(v: any) => void} */
    let resolveFirst = () => {};
    const { connector, deps } = createConnectorHarness({
      openStream: vi
        .fn()
        .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
        .mockResolvedValueOnce({
          ok: true,
          deviceId: "cam-front",
          facingMode: "user",
          deviceLabel: "Передняя камера",
          error: null,
          errorInfo: null
        })
    });

    const p1 = connector.runConnect("cam-rear", "environment", false, "environment");
    const p2 = connector.runConnect("cam-front", "user", true, "user");
    await p2;
    resolveFirst({
      ok: true,
      deviceId: "cam-rear",
      facingMode: "environment",
      deviceLabel: "Задняя камера",
      error: null,
      errorInfo: null
    });
    await p1;
    expect(deps.applyConnected).toHaveBeenCalledTimes(1);
    expect(deps.stopActiveStream).not.toHaveBeenCalled();

    deps.openStream.mockResolvedValueOnce(
      /** @type {any} */ ({ ok: false, aborted: true, error: null, errorInfo: null })
    );
    await connector.runConnect("cam-rear", "environment", false, "environment");
    expect(deps.mistLoader.hideImmediate).toHaveBeenCalled();
    expect(deps.applyConnected).toHaveBeenCalledTimes(1);

    const beforeReset = connector.getConnectGen();
    connector.reset();
    expect(connector.getConnectGen()).toBe(beforeReset + 1);
  });
});

describe("Step 4 Regression — cameraFrameStateHelpers", () => {
  it("computes wantAuxFace/wantSharpness across basic, advanced, burst, face, and cooldown states", () => {
    const fakeRef = /** @type {any} */ ({ id: "p1" });
    const base = {
      engineProfile: /** @type {const} */ ("advanced"),
      trackingMode: /** @type {const} */ ("skeleton"),
      ref: fakeRef,
      lastScore: 88,
      threshold: 85,
      captureMode: /** @type {const} */ ("auto"),
      shootingRole: /** @type {const} */ ("solo"),
      isTimerRunning: false,
      cooldownMs: 0
    };
    expect(resolveNativeTelemetryFlags(base)).toEqual({ wantAuxFace: true, wantSharpness: true });
    expect(resolveNativeTelemetryFlags({ ...base, engineProfile: "basic" })).toEqual({
      wantAuxFace: false,
      wantSharpness: false
    });
    expect(
      resolveNativeTelemetryFlags({ ...base, engineProfile: "basic", captureMode: "burst" })
    ).toEqual({ wantAuxFace: false, wantSharpness: true });
    expect(resolveNativeTelemetryFlags({ ...base, lastScore: 80 })).toEqual({
      wantAuxFace: false,
      wantSharpness: false
    });
    expect(resolveNativeTelemetryFlags({ ...base, isTimerRunning: true })).toEqual({
      wantAuxFace: false,
      wantSharpness: false
    });
    expect(resolveNativeTelemetryFlags({ ...base, trackingMode: "face" })).toEqual({
      wantAuxFace: false,
      wantSharpness: true
    });
    expect(resolveNativeTelemetryFlags({ ...base, shootingRole: "friend" })).toEqual({
      wantAuxFace: true,
      wantSharpness: false
    });
  });

  it("applies stale telemetry reset and engine profile sync cleanly", () => {
    const runtime = /** @type {any} */ ({ holdMs: 620 });
    const pipeline = /** @type {any} */ ({ resetDetection: vi.fn() });
    const gates = /** @type {any} */ ({ resetForWaiting: vi.fn(), resetForSession: vi.fn() });
    const feedback = /** @type {any} */ ({ reset: vi.fn() });
    const adapter = /** @type {any} */ ({
      resetDetection: vi.fn(),
      setEngineProfile: vi.fn(async () => {})
    });

    expect(applyStaleTelemetryReset({ stale: false, runtime, pipeline, gates, feedback })).toBe(
      false
    );
    expect(runtime.holdMs).toBe(620);
    expect(applyStaleTelemetryReset({ stale: true, runtime, pipeline, gates, feedback })).toBe(
      true
    );
    expect(runtime.holdMs).toBe(0);
    expect(pipeline.resetDetection).toHaveBeenCalledWith(false);
    expect(gates.resetForWaiting).toHaveBeenCalledTimes(1);
    expect(feedback.reset).toHaveBeenCalledWith(true);

    expect(
      syncFrameProcessorEngineProfile({
        nextProfile: "basic",
        activeEngineProfile: "basic",
        pipeline,
        gates,
        adapter
      })
    ).toBe("basic");
    expect(adapter.setEngineProfile).not.toHaveBeenCalled();

    expect(
      syncFrameProcessorEngineProfile({
        nextProfile: "advanced",
        activeEngineProfile: "basic",
        pipeline,
        gates,
        adapter
      })
    ).toBe("advanced");
    expect(adapter.resetDetection).toHaveBeenCalledWith(true);
    expect(adapter.setEngineProfile).toHaveBeenCalledWith("advanced");
  });
});

describe("Step 4 Regression — NativeCameraSessionAdapter bridge lifecycle", () => {
  it("forwards setViewportBounds, setPreviewMirror, turnOffTorch, listDevices & filters cameraTrackEnded by session/gen", async () => {
    const mock = installNativeCameraBridgeMock({ mlDelegate: "gpu", torchSupported: true });
    const adapter = createNativeCameraSessionAdapter();
    const onStatus = vi.fn();
    await adapter.initPoseEngine(onStatus);
    expect(onStatus).toHaveBeenCalledWith("gpu", expect.any(String));

    const onTrackEnded = vi.fn();
    const startRes = await adapter.start({
      connectGen: 4,
      preferredFacingMode: "user",
      mirrorFrontCamera: true,
      viewportBounds: { x: 10, y: 20, width: 390, height: 800, dpr: 2 },
      onTrackEnded
    });
    await flushMicro();
    expect(startRes.ok).toBe(true);
    expect(adapter.isAwaitingPermission?.()).toBe(false);

    adapter.setViewportBounds?.({ x: 40, y: 0, width: 480, height: 900, dpr: 2 });
    adapter.setViewportBounds?.(null);
    expect(mock.cameraPlugin.setViewportBounds).toHaveBeenCalledWith({
      x: 40,
      y: 0,
      width: 480,
      height: 900,
      dpr: 2
    });

    adapter.setPreviewMirror?.(false);
    expect(mock.cameraPlugin.setPreviewMirror).toHaveBeenCalledWith({ mirrored: false });

    const devices = await adapter.listDevices();
    expect(devices).toHaveLength(2);
    expect(devices.map((d) => d.label).join(" ")).not.toMatch(FORBIDDEN_CAM_RU_RE);

    await adapter.turnOffTorch(true);
    expect(mock.cameraPlugin.turnOffTorch).toHaveBeenCalledWith({ force: true });

    mock.emitTrackEnded({ sessionId: 999, connectGen: 4 });
    mock.emitTrackEnded({ sessionId: 1, connectGen: 999 });
    expect(onTrackEnded).not.toHaveBeenCalled();
    mock.emitTrackEnded({ sessionId: 1, connectGen: 4 });
    expect(onTrackEnded).toHaveBeenCalledTimes(1);

    mock.emitMlStatus({ status: "cpu", fallbackReason: "runtime_error", message: "CPU" });
    expect(onStatus).toHaveBeenLastCalledWith("cpu", "CPU");

    const diag = await adapter.getDiagnosticsStatus();
    expect(diag.backend).toBe("native");
    expect(diag.camera.toLowerCase()).toContain("camerax");
    adapter.dispose();
  });

  it("tracks isAwaitingPermission during pending start() and maps error codes in RU/EN", async () => {
    const mock = installNativeCameraBridgeMock();
    /** @type {(v: any) => void} */
    let settleStart = () => {};
    mock.cameraPlugin.start.mockImplementationOnce(() => new Promise((r) => (settleStart = r)));

    const adapter = createNativeCameraSessionAdapter();
    updateSettings({ lang: "EN" });
    const pending = adapter.start({ connectGen: 1, preferredFacingMode: "environment" });
    expect(adapter.isAwaitingPermission?.()).toBe(true);
    settleStart({ ok: false, errorCode: "camera_timeout", errorMessage: "Timeout" });
    const res = await pending;
    expect(adapter.isAwaitingPermission?.()).toBe(false);
    expect([res.ok, res.errorInfo?.code, Boolean(res.timedOut)]).toEqual([false, "busy", true]);
    expect(res.error || "").not.toMatch(CYRILLIC_RE);
    adapter.dispose();
  });
});
