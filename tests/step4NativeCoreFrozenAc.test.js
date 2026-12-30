/* global performance */
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import { INVALID_LIGHT_RESULT, createFrameLightAnalyzer } from "../src/core/frameLightAnalyzer.js";
import {
  computeCaptureReversedHorizontal,
  computePreviewScaleX,
  normalizeNativeTelemetryPacket,
  remapLandmarksToAspectCrop,
  resolveNativeMlDelegateDecision
} from "../src/core/nativeCameraLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { buildCapturedShotRecord } from "../src/core/shotRecordLogic.js";
import {
  registerNativeCameraBackend,
  setActiveCameraAdapter
} from "../src/services/cameraSessionAdapter.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import { updateSettings } from "../src/state/store.js";
import {
  flattenLandmarks,
  installNativeCameraBridgeMock
} from "./helpers/nativeCameraBridgeMock.js";
import { importOptional } from "./wave2AuditTestHelpers.js";

const flushMicro = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

afterEach(async () => {
  const reg = await importOptional("../src/services/nativeCoreRegistration.js");
  reg?.unregisterNativeCoreRuntime?.();
  registerNativeCameraBackend(null);
  setActiveCameraAdapter(null);
  setCapacitorGlobalForTest(undefined);
  updateSettings({ ...DEFAULT_SETTINGS });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Step 4 Native Camera Core — Frozen Acceptance Cases (AC-801..AC-808)", () => {
  it("AC-801: computePreviewScaleX maps front mirror/honest and rear camera deterministically", () => {
    expect(computePreviewScaleX({ facingMode: "user", mirrorFrontCamera: true })).toBe(1);
    expect(computePreviewScaleX({ facingMode: "user", mirrorFrontCamera: false })).toBe(-1);
    expect(computePreviewScaleX({ facingMode: "environment", mirrorFrontCamera: true })).toBe(1);
    expect(computePreviewScaleX({ facingMode: "environment", mirrorFrontCamera: false })).toBe(1);
  });

  it("AC-802: computeCaptureReversedHorizontal mirrors only front camera when mirrorCamera is true", () => {
    expect(computeCaptureReversedHorizontal({ facingMode: "user", mirrorCamera: true })).toBe(true);
    expect(computeCaptureReversedHorizontal({ facingMode: "user", mirrorCamera: false })).toBe(
      false
    );
    expect(
      computeCaptureReversedHorizontal({ facingMode: "environment", mirrorCamera: true })
    ).toBe(false);
    expect(
      computeCaptureReversedHorizontal({ facingMode: "environment", mirrorCamera: false })
    ).toBe(false);
  });

  it("AC-803: remapLandmarksToAspectCrop accurately maps 1:1/4:3/16:9/full without mutating input or producing NaN", () => {
    const pose = createDefaultSkeleton();
    pose[0] = { x: 0.5, y: 0.35, z: 0, visibility: 1 };
    const origY = pose[0].y;
    const crop1x1 = { sx: 0, sy: 227, sw: 390, sh: 390, srcWidth: 390, srcHeight: 844 };
    const mapped1x1 = remapLandmarksToAspectCrop(pose, crop1x1);
    expect(pose[0].y).toBe(origY);
    expect(mapped1x1?.[0].y).toBeCloseTo((0.35 * 844 - 227) / 390, 3);

    const mapped4x3 = remapLandmarksToAspectCrop(pose, {
      sx: 0,
      sy: 162,
      sw: 390,
      sh: 520,
      srcWidth: 390,
      srcHeight: 844
    });
    expect(mapped4x3?.[0].y).toBeCloseTo((0.35 * 844 - 162) / 520, 3);

    const mapped16x9 = remapLandmarksToAspectCrop(pose, {
      sx: 0,
      sy: 75,
      sw: 390,
      sh: 694,
      srcWidth: 390,
      srcHeight: 844
    });
    expect(mapped16x9?.[0].y).toBeCloseTo((0.35 * 844 - 75) / 694, 3);

    const mappedFull = remapLandmarksToAspectCrop(pose, {
      sx: 0,
      sy: 0,
      sw: 390,
      sh: 844,
      srcWidth: 390,
      srcHeight: 844
    });
    expect(mappedFull?.[0].y).toBeCloseTo(0.35, 5);

    const mappedBad = remapLandmarksToAspectCrop(pose, {
      sx: Number.NaN,
      sy: 0,
      sw: 0,
      sh: 0,
      srcWidth: 0,
      srcHeight: 0
    });
    expect(Number.isFinite(mappedBad?.[0].y)).toBe(true);

    const shot = buildCapturedShotRecord({
      activeRef: null,
      mirrorRefSetting: false,
      overlayFlipX: false,
      userLandmarks: pose,
      mirrorCamera: false,
      score: 90,
      frame: {
        imageBlob: null,
        imageUrl: "https://localhost/_capacitor_file_/s.jpg",
        frameCropRect: crop1x1
      }
    });
    expect(shot.userLandmarks?.[0].y).toBeCloseTo((0.35 * 844 - 227) / 390, 3);
  });

  it("AC-804: resolveNativeMlDelegateDecision handles all 5 crash-guard and GPU blocklist states", () => {
    const clean = resolveNativeMlDelegateDecision({
      probeInFlight: false,
      gpuDisabledPermanent: false,
      storedAppVersion: "1.0",
      currentAppVersion: "1.0",
      glRenderer: "Adreno (TM) 740"
    });
    expect([clean.delegate, clean.setProbeInFlight, clean.fallbackReason]).toEqual([
      "gpu",
      true,
      null
    ]);

    const crashed = resolveNativeMlDelegateDecision({
      probeInFlight: true,
      gpuDisabledPermanent: false,
      storedAppVersion: "1.0",
      currentAppVersion: "1.0",
      glRenderer: "Mali-G57"
    });
    expect([
      crashed.delegate,
      crashed.markPermanentDisabled,
      crashed.clearProbe,
      crashed.fallbackReason
    ]).toEqual(["cpu", true, true, "crash_guard"]);

    const cached = resolveNativeMlDelegateDecision({
      probeInFlight: false,
      gpuDisabledPermanent: true,
      storedAppVersion: "1.0",
      currentAppVersion: "1.0",
      glRenderer: "Mali-G57"
    });
    expect([cached.delegate, cached.fallbackReason]).toEqual(["cpu", "cached_disabled"]);

    const upgraded = resolveNativeMlDelegateDecision({
      probeInFlight: false,
      gpuDisabledPermanent: true,
      storedAppVersion: "1.0",
      currentAppVersion: "1.1",
      glRenderer: "Mali-G57"
    });
    expect([upgraded.delegate, upgraded.setProbeInFlight, upgraded.resetStoredVersion]).toEqual([
      "gpu",
      true,
      true
    ]);

    const blocked = resolveNativeMlDelegateDecision({
      probeInFlight: false,
      gpuDisabledPermanent: false,
      storedAppVersion: "1.0",
      currentAppVersion: "1.0",
      glRenderer: "PowerVR Rogue GE8320"
    });
    expect([blocked.delegate, blocked.fallbackReason]).toEqual(["cpu", "gpu_blocklist"]);
  });

  it("AC-805: normalizeNativeTelemetryPacket decodes poses, world landmarks, face, metrics and degrades safely on NaN", () => {
    const flat = flattenLandmarks(createDefaultSkeleton());
    const pkt = normalizeNativeTelemetryPacket(
      {
        sessionId: 7,
        connectGen: 3,
        frameId: 42,
        configRevision: 2,
        activeModel: "pose",
        frameDims: { width: 720, height: 1280 },
        candidatesFlat: [flat],
        worldCandidatesFlat: [flat],
        face: {
          mode: "aux",
          eyeLandmarks: [{ index: 468, x: 0.45, y: 0.42, z: 0 }],
          blendshapes: [{ categoryName: "eyeBlinkLeft", score: 0.12 }],
          transformationMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
          timestampMs: 999999
        },
        lightByCandidate: [
          {
            globalLuma: 120,
            faceLuma: 130,
            torsoLuma: 115,
            backgroundLuma: 90,
            faceClipRatio: 0,
            figureBgContrast: 25,
            hasFace: true,
            hasTorso: true
          }
        ],
        sharpnessByCandidate: [{ valid: true, variance: 140, sampleCount: 320, usedRoi: true }]
      },
      1234
    );
    expect(pkt.candidates).toHaveLength(1);
    expect(pkt.resolveWorldLandmarks(pkt.candidates[0])).toHaveLength(33);
    expect(pkt.faceDetection?.timestampMs).toBe(1234);
    expect(pkt.faceDetection?.result.faceLandmarks?.[468]?.x).toBeCloseTo(0.45, 4);
    expect(pkt.lightByCandidate[0]?.globalLuma).toBe(120);
    expect(pkt.sharpnessByCandidate[0]?.variance).toBe(140);

    const bad = normalizeNativeTelemetryPacket({
      candidatesFlat: [[Number.NaN, 1, 0, 1]],
      frameDims: { width: Number.NaN, height: -1 }
    });
    expect(bad.candidates).toEqual([]);
    expect(bad.frameDims).toEqual({ width: 0, height: 0, aspect: 1 });
    expect(bad.faceDetection).toBeNull();
  });

  it("AC-806: createFrameLightAnalyzer().analyzeMetrics preserves 2-sample hysteresis and null safety", () => {
    const analyzer = createFrameLightAnalyzer();
    const dark = {
      globalLuma: 28,
      faceLuma: 30,
      torsoLuma: 26,
      backgroundLuma: 30,
      faceClipRatio: 0,
      figureBgContrast: 4,
      hasFace: true,
      hasTorso: true
    };
    const back = {
      globalLuma: 140,
      faceLuma: 80,
      torsoLuma: 82,
      backgroundLuma: 195,
      faceClipRatio: 0,
      figureBgContrast: 113,
      hasFace: true,
      hasTorso: true
    };
    const ok = {
      globalLuma: 130,
      faceLuma: 135,
      torsoLuma: 120,
      backgroundLuma: 90,
      faceClipRatio: 0,
      figureBgContrast: 30,
      hasFace: true,
      hasTorso: true
    };

    expect(analyzer.analyzeMetrics(dark, 100).status).toBe("ok");
    expect(analyzer.analyzeMetrics(dark, 200).status).toBe("too_dark");
    expect(analyzer.analyzeMetrics(back, 300).status).toBe("too_dark");
    expect(analyzer.analyzeMetrics(back, 400).status).toBe("backlight");
    expect(analyzer.analyzeMetrics(ok, 500).status).toBe("backlight");
    expect(analyzer.analyzeMetrics(ok, 600).status).toBe("ok");
    expect(analyzer.analyzeMetrics(null, 700)).toEqual(INVALID_LIGHT_RESULT);
  });

  it("AC-807: NativeCameraSessionAdapter enforces adaptive stale thresholds (450ms GPU / 1000ms CPU)", async () => {
    const mod = await importOptional("../src/services/nativeCameraSessionAdapter.js");
    expect(mod?.createNativeCameraSessionAdapter).toBeTypeOf("function");
    let curNow = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => curNow);
    const mock = installNativeCameraBridgeMock({ mlDelegate: "gpu" });
    const adapter = mod.createNativeCameraSessionAdapter();
    await adapter.initPoseEngine(vi.fn());
    await adapter.start({ connectGen: 1, preferredFacingMode: "environment" });
    await flushMicro();

    mock.emitTelemetry({ frameId: 1 });
    const req = {
      ref: null,
      activeModel: /** @type {const} */ ("pose"),
      engineProfile: /** @type {const} */ ("basic"),
      facingMode: /** @type {const} */ ("environment"),
      videoAspect: 9 / 16
    };
    const fresh = adapter.readTelemetryFrame({ ...req, now: curNow });
    expect([fresh.fresh, Boolean(fresh.stale)]).toEqual([true, false]);

    let lastRead = fresh;
    for (let i = 1; i <= 7; i += 1) {
      curNow += 75;
      lastRead = adapter.readTelemetryFrame({ ...req, now: curNow });
    }
    expect([lastRead.fresh, Boolean(lastRead.stale)]).toEqual([false, true]);
    expect(adapter.detectFaceForVideo(curNow).blendshapes).toBeNull();
    adapter.dispose();

    mock.setState({ mlDelegate: "cpu" });
    curNow = 5000;
    const cpuAdapter = mod.createNativeCameraSessionAdapter();
    await cpuAdapter.initPoseEngine(vi.fn());
    await cpuAdapter.start({ connectGen: 2, preferredFacingMode: "environment" });
    await flushMicro();
    mock.emitTelemetry({ frameId: 2 });
    cpuAdapter.readTelemetryFrame({ ...req, now: curNow });
    curNow = 5600;
    expect(Boolean(cpuAdapter.readTelemetryFrame({ ...req, now: curNow }).stale)).toBe(false);
    curNow = 6100;
    expect(Boolean(cpuAdapter.readTelemetryFrame({ ...req, now: curNow }).stale)).toBe(true);
    cpuAdapter.dispose();
  });

  it("AC-808: NativeCameraSessionAdapter drops competing start(), stale events, and aborted captures cleanly", async () => {
    const mod = await importOptional("../src/services/nativeCameraSessionAdapter.js");
    expect(mod?.createNativeCameraSessionAdapter).toBeTypeOf("function");
    const mock = installNativeCameraBridgeMock();
    /** @type {(v: any) => void} */
    let resolveRear = () => {};
    mock.cameraPlugin.start
      .mockImplementationOnce(() => new Promise((res) => (resolveRear = res)))
      .mockResolvedValueOnce({
        ok: true,
        sessionId: 2,
        connectGen: 2,
        deviceId: "cam-front",
        facingMode: "user",
        deviceLabel: "Передняя камера",
        frameDims: { width: 720, height: 1280 },
        torchSupported: false
      });

    const adapter = mod.createNativeCameraSessionAdapter();
    const pRear = adapter.start({ connectGen: 1, preferredFacingMode: "environment" });
    const pFront = adapter.start({ connectGen: 2, preferredFacingMode: "user" });
    const frontRes = await pFront;
    resolveRear({
      ok: true,
      sessionId: 1,
      connectGen: 1,
      deviceId: "cam-rear",
      facingMode: "environment",
      deviceLabel: "Задняя камера",
      frameDims: { width: 720, height: 1280 },
      torchSupported: true
    });
    const rearRes = await pRear;
    expect([frontRes.ok, adapter.getFacingMode(), rearRes.ok, Boolean(rearRes.aborted)]).toEqual([
      true,
      "user",
      false,
      true
    ]);

    mock.emitTelemetry({ sessionId: 1, connectGen: 1, frameId: 99 });
    const staleFrame = adapter.readTelemetryFrame({
      ref: null,
      now: 1000,
      activeModel: "pose",
      engineProfile: "basic",
      facingMode: "user",
      videoAspect: 9 / 16
    });
    expect(staleFrame.fresh).toBe(false);

    const abortedShot = await adapter.captureShot({
      connectGen: 2,
      mirrorCamera: true,
      aspectRatio: "full",
      flashMode: "off",
      facingMode: "user",
      isStreamReady: () => false
    });
    expect(abortedShot).toBeNull();
    expect(mock.mediaPlugin.deleteCachedShot).toHaveBeenCalled();
    adapter.dispose();
  });
});
