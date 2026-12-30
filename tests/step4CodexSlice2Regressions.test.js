import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import { mapNativeCameraError } from "../src/core/nativeCameraLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  registerNativeCameraBackend,
  setActiveCameraAdapter
} from "../src/services/cameraSessionAdapter.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import { createCutoutIdbStore } from "../src/services/cutoutIdbStore.js";
import { resetNativeAppCache } from "../src/services/diagnosticsService.js";
import { createNativeCameraSessionAdapter } from "../src/services/nativeCameraSessionAdapter.js";
import { getState, navigateTo, updateRuntime, updateSettings } from "../src/state/store.js";
import { createCameraFrameGates } from "../src/ui/cameraFrameGates.js";
import { createCameraStreamActions } from "../src/ui/cameraStreamActions.js";
import { createCameraStreamConnector } from "../src/ui/cameraStreamConnect.js";
import { installNativeAppLifecycleAndBack } from "../src/ui/nativeBackHandler.js";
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

describe("Step 4 Codex Slice 2 Regressions (P1 races, blink gate, model rev, auto flash, cache error)", () => {
  it("keeps live preview on late aborted A after B ok, retries foreground-resumed aborted start, & reconnects during listDevices", async () => {
    navigateTo("camera");
    /** @type {(v: any) => void} */
    let resolveA = () => {};
    const onInactive = vi.fn();
    const connector = createCameraStreamConnector({
      cameraView: /** @type {any} */ ({ setCameraErrorInfo: vi.fn(), updateHud: vi.fn() }),
      openStream: vi
        .fn()
        .mockImplementationOnce(() => new Promise((r) => (resolveA = r)))
        .mockResolvedValueOnce({
          ok: true,
          deviceId: "cam-front",
          facingMode: "user",
          deviceLabel: "Передняя камера",
          error: null,
          errorInfo: null
        }),
      stopActiveStream: vi.fn(),
      isActive: () => true,
      getSessionToken: () => 1,
      isSessionValid: () => true,
      getDefaultFacing: () => "environment",
      getCurDeviceId: () => "",
      getActiveFacingMode: () => "",
      applyConnected: vi.fn(async () => {}),
      cancelPending: vi.fn(),
      clearDetectionState: vi.fn(),
      onConnectInactive: onInactive,
      emitErr: vi.fn()
    });
    const pA = connector.runConnect("cam-rear", "environment", false, "environment");
    const pB = connector.runConnect("cam-front", "user", true, "user");
    await pB;
    resolveA({ ok: false, aborted: true, error: null, errorInfo: null });
    await pA;
    expect(onInactive).not.toHaveBeenCalled();

    const mock = installNativeCameraBridgeMock();
    let resolveStart = /** @type {(v: any) => void} */ (() => {});
    let startCalls = 0;
    const onResume = vi.fn();
    const cleanupBack = installNativeAppLifecycleAndBack(
      /** @type {any} */ ({
        getState,
        isWelcomeOpen: () => false,
        isCameraAwaitingPermission: () => true,
        onResumeWhileAwaitingPermission: onResume,
        activateCamera: vi.fn(),
        deactivateCamera: vi.fn()
      })
    );
    await flushMicro();
    mock.emitAppState(false);
    mock.emitAppState(true);
    expect(onResume).toHaveBeenCalledTimes(1);
    cleanupBack();

    const connectorRetry = createCameraStreamConnector({
      cameraView: /** @type {any} */ ({ setCameraErrorInfo: vi.fn(), updateHud: vi.fn() }),
      openStream: vi.fn(() => {
        startCalls += 1;
        if (startCalls === 1) return new Promise((r) => (resolveStart = r));
        return Promise.resolve({
          ok: true,
          deviceId: "cam-rear",
          facingMode: "environment",
          deviceLabel: "Задняя камера",
          error: null,
          errorInfo: null
        });
      }),
      stopActiveStream: vi.fn(),
      isActive: () => true,
      getSessionToken: () => 1,
      isSessionValid: () => true,
      getDefaultFacing: () => "environment",
      getCurDeviceId: () => "",
      getActiveFacingMode: () => "",
      applyConnected: vi.fn(async () => {}),
      cancelPending: vi.fn(),
      clearDetectionState: vi.fn(),
      emitErr: vi.fn()
    });
    const first = connectorRetry.runConnect("cam-rear", "environment", false, "environment");
    connectorRetry.noteResumeWhilePending();
    resolveStart({ ok: false, aborted: true, error: null, errorInfo: null });
    await first;
    await flushMicro();
    expect(startCalls).toBe(2);

    let resolveDevices = /** @type {(v: any) => void} */ (() => {});
    let trackCb = /** @type {(() => void) | null} */ (null);
    let adapterStarts = 0;
    const actions = createCameraStreamActions({
      cameraView: /** @type {any} */ ({
        video: null,
        setCameraErrorInfo: vi.fn(),
        setCameraMirrored: vi.fn(),
        setCameraSwitchState: vi.fn(),
        setCameraList: vi.fn(),
        updateHud: vi.fn(),
        clearNotice: vi.fn(),
        showNotice: vi.fn()
      }),
      cameraAdapter: /** @type {any} */ ({
        kind: "native",
        start: vi.fn(async (opts) => {
          adapterStarts += 1;
          trackCb = opts.onTrackEnded || null;
          return {
            ok: true,
            deviceId: "cam-rear",
            facingMode: "environment",
            deviceLabel: "Задняя камера",
            error: null,
            errorInfo: null
          };
        }),
        stop: vi.fn(),
        isStreamReady: () => true,
        listDevices: vi.fn(() => new Promise((r) => (resolveDevices = r))),
        subscribeDeviceChange: () => () => {},
        setPreviewMirror: vi.fn(),
        getFacingMode: () => "environment"
      }),
      isActive: () => true,
      getSessionToken: () => 1,
      deactivate: vi.fn(),
      clearDetectionState: vi.fn()
    });
    const initConn = actions.connectCamera("cam-rear");
    await flushMicro();
    trackCb?.();
    resolveDevices([]);
    await initConn;
    await flushMicro();
    expect(adapterStarts).toBe(2);
  });

  it("preserves blink gate on undefined frames, drops stale model packets, preserves auxFace ts, triggers basic auto flash, & reports cache fail", async () => {
    let curNow = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => curNow);
    const mock = installNativeCameraBridgeMock({ mlDelegate: "gpu", torchSupported: false });
    const adapter = createNativeCameraSessionAdapter();
    await adapter.initPoseEngine(() => {});
    await adapter.start({ connectGen: 1, preferredFacingMode: "environment" });
    await flushMicro();

    const flatPose = flattenLandmarks(createDefaultSkeleton());
    const darkMetrics = {
      globalLuma: 12,
      faceLuma: 14,
      torsoLuma: 12,
      backgroundLuma: 15,
      faceClipRatio: 0,
      figureBgContrast: 3,
      hasFace: false,
      hasTorso: false
    };
    const readM = (/** @type {"pose" | "face"} */ m, /** @type {number} */ now) =>
      adapter.readTelemetryFrame({
        ref: null,
        now,
        activeModel: m,
        engineProfile: "advanced",
        facingMode: "environment",
        videoAspect: 9 / 16
      });
    readM("pose", curNow);
    mock.emitTelemetry({
      frameId: 1,
      activeModel: "pose",
      configRevision: 1,
      candidatesFlat: [flatPose],
      frameLightFallback: darkMetrics,
      face: { mode: "aux", blendshapes: [{ categoryName: "eyeBlinkLeft", score: 0.95 }] }
    });
    readM("pose", curNow);
    const g1 = adapter.evaluateQualityGate({
      userLandmarks: null,
      blendshapes: [{ categoryName: "eyeBlinkLeft", score: 0.95 }],
      score: 94,
      threshold: 85,
      autoEnabled: true,
      isBlockedByState: false,
      dtMs: 16,
      now: curNow
    });
    curNow += 16;
    const g2 = adapter.evaluateQualityGate({
      userLandmarks: null,
      blendshapes: undefined,
      score: 94,
      threshold: 85,
      autoEnabled: true,
      isBlockedByState: false,
      dtMs: 16,
      now: curNow
    });
    expect([g1.blocked, g2.blocked]).toEqual([true, true]);

    const setScreenFlash = vi.fn();
    await adapter.captureShot({
      connectGen: 1,
      mirrorCamera: false,
      aspectRatio: "full",
      flashMode: "auto",
      facingMode: "environment",
      setScreenFlash,
      delayMs: 0,
      isStreamReady: () => true
    });
    expect(setScreenFlash.mock.calls).toEqual([[true], [false]]);

    const gates = createCameraFrameGates({ cameraAdapter: adapter });
    const fakeRef = /** @type {any} */ ({ id: "p1", trackingMode: "skeleton" });
    const fakeVideo = /** @type {any} */ ({ videoWidth: 0, videoHeight: 0 });
    const runGate = (/** @type {number} */ now) =>
      gates.evaluateGates({
        ref: fakeRef,
        video: fakeVideo,
        preparedSource: null,
        engineProfile: "advanced",
        decision: /** @type {any} */ ({
          score: 92,
          hintId: null,
          cooldownMs: 0,
          shouldShoot: false
        }),
        userLandmarks: createDefaultSkeleton(),
        candidates: [createDefaultSkeleton()],
        facingMode: "environment",
        captureMode: "auto",
        isTimerRunning: false,
        threshold: 85,
        dtMs: 16,
        now,
        lastTimestamp: now
      });
    runGate(curNow);
    curNow += 200;
    mock.emitTelemetry({ frameId: 2, activeModel: "pose", candidatesFlat: [flatPose], face: null });
    readM("pose", curNow);
    runGate(curNow);
    expect(gates.getLastFaceBlendshapes(curNow)).not.toBeNull();
    curNow += 450;
    mock.emitTelemetry({ frameId: 3, activeModel: "pose", candidatesFlat: [flatPose], face: null });
    readM("pose", curNow);
    runGate(curNow);
    expect(gates.getLastFaceBlendshapes(curNow)).toBeNull();
    expect(adapter.detectFaceForVideo(curNow).blendshapes).toBeNull();

    readM("face", curNow);
    mock.emitTelemetry({
      frameId: 4,
      activeModel: "pose",
      candidatesFlat: [flatPose],
      face: { mode: "aux", blendshapes: [{ categoryName: "mouthSmileLeft", score: 0.9 }] }
    });
    expect(readM("face", curNow).fresh).toBe(false);
    adapter.dispose();

    mock.mediaPlugin.purgeShotCache.mockRejectedValueOnce(new Error("io_fail"));
    expect((await resetNativeAppCache()).ok).toBe(false);

    const abortIdb = /** @type {any} */ ({
      open: () => {
        const req = /** @type {any} */ ({});
        queueMicrotask(() => {
          req.result = {
            objectStoreNames: { contains: () => true },
            close: vi.fn(),
            transaction: () => {
              const tx = /** @type {any} */ ({
                objectStore: () => ({ clear: () => queueMicrotask(() => tx.onabort?.()) })
              });
              return tx;
            }
          };
          req.onsuccess?.();
        });
        return req;
      }
    });
    await expect(
      createCutoutIdbStore(abortIdb, 8).clearAll({ throwOnError: true })
    ).rejects.toThrow();

    const enErr = mapNativeCameraError("hardware_error", "Ошибка камеры", "EN");
    expect(enErr.error).not.toMatch(CYRILLIC_RE);
  });

  it("delta regressions: rollback aborted retries on resume, 600ms blink parity & auto-off reset, stale rev1 eviction", async () => {
    navigateTo("camera");
    // 1. Switch failure -> rollback -> background/foreground -> rollback aborted -> retries prev camera
    let curCall = 0;
    /** @type {Array<(v: any) => void>} */
    const resolvers = [];
    const applyConnected = vi.fn(async () => {});
    const onConnectInactive = vi.fn();
    updateRuntime({ cameraReady: true });
    const conn = createCameraStreamConnector({
      cameraView: /** @type {any} */ ({ setCameraErrorInfo: vi.fn(), updateHud: vi.fn() }),
      mistLoader: /** @type {any} */ ({ start: () => ({}), hideImmediate: vi.fn() }),
      openStream: vi.fn(() => {
        curCall += 1;
        if (curCall === 1) {
          return Promise.resolve(
            /** @type {any} */ ({
              ok: false,
              error: "switch_fail",
              errorInfo: { code: "hardware" }
            })
          );
        }
        return new Promise((r) => resolvers.push(r));
      }),
      applyConnected,
      stopActiveStream: vi.fn(),
      isActive: () => true,
      getSessionToken: () => 1,
      isSessionValid: () => true,
      getCurDeviceId: () => "rear-0",
      getActiveFacingMode: () => "environment",
      getDefaultFacing: () => "environment",
      cancelPending: vi.fn(),
      clearDetectionState: vi.fn(),
      emitErr: vi.fn(),
      onConnectInactive
    });
    const swTask = conn.runConnect("front-1", "user", true, "user");
    await flushMicro();
    conn.noteResumeWhilePending();
    resolvers.shift()?.({ ok: false, aborted: true });
    await swTask;
    await flushMicro();
    expect(resolvers.length).toBe(1);
    resolvers.shift()?.({ ok: true, deviceId: "rear-0", facingMode: "environment" });
    await flushMicro();
    expect(applyConnected).toHaveBeenCalledTimes(1);

    // 2. GPU blink parity up to 600ms (500ms still blocked), autoEnabled=false clears blink, stale rev1 evicted
    let now = 2000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const mock = installNativeCameraBridgeMock();
    let rev = 1;
    const revReply = async () => ({ ok: true, configRevision: rev });
    mock.cameraPlugin.setActiveVideoModel.mockImplementation(revReply);
    mock.cameraPlugin.setEngineProfile.mockImplementation(revReply);
    const adapter = createNativeCameraSessionAdapter({
      cameraPlugin: /** @type {any} */ (mock.cameraPlugin)
    });
    await adapter.initPoseEngine(vi.fn());
    await adapter.start({ preferredFacingMode: "environment" });
    const flatPose = Array.from({ length: 33 * 4 }, (_, i) => (i % 4 === 3 ? 0.95 : 0.5));
    const q = (
      /** @type {any} */ bs,
      /** @type {boolean} */ autoEnabled,
      /** @type {number} */ ts
    ) =>
      adapter.evaluateQualityGate({
        userLandmarks: null,
        blendshapes: bs,
        score: 94,
        threshold: 85,
        autoEnabled,
        isBlockedByState: false,
        dtMs: 16,
        now: ts
      });
    const emitR = (
      /** @type {number} */ frameId,
      /** @type {number} */ configRevision,
      /** @type {any} */ face
    ) => {
      mock.emitTelemetry({
        frameId,
        configRevision,
        activeModel: "pose",
        candidatesFlat: [flatPose],
        face
      });
    };
    const readR = (/** @type {number} */ ts) =>
      adapter.readTelemetryFrame({
        activeModel: "pose",
        ref: null,
        engineProfile: "advanced",
        facingMode: "environment",
        videoAspect: 9 / 16,
        wantAuxFace: true,
        wantSharpness: true,
        now: ts
      });
    emitR(10, 1, { mode: "aux", blendshapes: [{ categoryName: "eyeBlinkLeft", score: 0.95 }] });
    readR(now);
    const b0 = q([{ categoryName: "eyeBlinkLeft", score: 0.95 }], true, now);
    now += 250;
    emitR(11, 1, null);
    readR(now);
    now += 250;
    emitR(12, 1, null);
    readR(now);
    expect([b0.blocked, q(undefined, true, now).blocked]).toEqual([true, true]);
    expect([q(undefined, false, now + 16).blocked, q(undefined, true, now + 32).blocked]).toEqual([
      false,
      false
    ]);

    emitR(13, 1, { mode: "aux", blendshapes: [{ categoryName: "mouthSmileLeft", score: 0.9 }] });
    rev = 2;
    await adapter.setEngineProfile("advanced");
    expect(readR(now + 48).fresh).toBe(false);
    expect(adapter.detectFaceForVideo(now + 48).blendshapes).toBeNull();

    // Race: rev-2 blink cached in gateBs, then rev-3 face arrives BEFORE rev-3 ack -> ack must clear rev-2 gateBs
    expect(q([{ categoryName: "eyeBlinkLeft", score: 0.95 }], true, now + 64).blocked).toBe(true);
    emitR(14, 3, { mode: "aux", blendshapes: [{ categoryName: "mouthSmileLeft", score: 0.8 }] });
    rev = 3;
    await adapter.setEngineProfile("basic");
    expect(adapter.detectFaceForVideo(now + 80).blendshapes).not.toBeNull();
    expect(q(undefined, true, now + 80).blocked).toBe(false);
    adapter.dispose();
  });
});
