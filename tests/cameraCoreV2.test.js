/* global Blob */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BURST_INTERVAL_MS, BURST_SHOT_COUNT, SHUTTER_COOLDOWN_MS } from "../src/core/constants.js";
import { formatShotMetadata, resolveShotReference } from "../src/core/galleryLogic.js";
import { createSmoothingState } from "../src/core/poseAlignment.js";
import { evaluatePose } from "../src/core/poseEvaluator.js";
import {
  isAlmostMatch,
  isSegmentInAmberZone,
  POSE_HINT_DICTIONARY,
  resolveCameraTrackingState,
  selectTopPriorityHint
} from "../src/core/poseHints.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { normalizeSettings } from "../src/core/settingsLogic.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioVoiceService from "../src/services/audioVoiceService.js";
import * as shotMediaService from "../src/services/shotMediaService.js";
import {
  clearShots,
  getState,
  navigateTo,
  setActiveReference,
  updateSettings
} from "../src/state/store.js";
import { createCameraController } from "../src/ui/cameraController.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";
import { drawStageOverlay } from "../src/ui/overlayRenderer.js";

function createMockCtx() {
  /** @type {string[]} */
  const strokes = [];
  const ctx = {
    strokeStyle: "",
    fillStyle: "",
    shadowColor: "",
    shadowBlur: 0,
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(() => strokes.push(ctx.strokeStyle))
  };
  return { ctx: /** @type {unknown} */ (ctx), strokes };
}

function createMockCameraView() {
  return /** @type {ReturnType<import("../src/ui/screens/cameraScreen.js").createCameraScreen>} */ (
    /** @type {unknown} */ ({
      video: {
        srcObject: null,
        videoWidth: 640,
        videoHeight: 480,
        readyState: 4,
        currentTime: 0,
        pause: vi.fn(),
        play: vi.fn().mockResolvedValue(undefined)
      },
      overlayCanvas: { width: 640, height: 480, getContext: () => ({ clearRect: vi.fn() }) },
      render: vi.fn(),
      setCameraList: vi.fn(),
      setCameraSwitchState: vi.fn(),
      setCameraMirrored: vi.fn(),
      setCameraErrorInfo: vi.fn(),
      showNotice: vi.fn(),
      clearNotice: vi.fn(),
      notifyMissingRuVoice: vi.fn(),
      updateHud: vi.fn(),
      triggerFlash: vi.fn()
    })
  );
}

describe("poseHints dictionary (37 hints on «ты») & tracking states", () => {
  it("contains all 37 hints on «ты» without formal «вы» forms", () => {
    const entries = Object.values(POSE_HINT_DICTIONARY);
    expect(entries).toHaveLength(37);
    for (const entry of entries) {
      expect(entry.text.length).toBeGreaterThan(0);
      expect(entry.text).not.toMatch(/встаньте|выровняйте|поправьте|наклоните|удерживайте/i);
    }
  });

  it("filters legs on waist/closeup and arms on closeup, picking highest priority", () => {
    expect(selectTopPriorityHint(["bend_left_leg"], "waist")).toBeNull();
    expect(selectTopPriorityHint(["left_arm_up", "bend_left_leg"], "closeup")).toBeNull();
    expect(selectTopPriorityHint(["left_arm_up", "level_shoulders"], "waist")?.id).toBe(
      "level_shoulders"
    );
    expect(selectTopPriorityHint(["bend_left_leg", "step_back"], "full")?.id).toBe("step_back");
  });

  it("resolves all 4 camera tracking states and amber zones accurately", () => {
    expect(
      resolveCameraTrackingState({ hasPose: false, hasPerson: false, score: 0, threshold: 80 })
    ).toBe("free");
    expect(
      resolveCameraTrackingState({ hasPose: true, hasPerson: false, score: 0, threshold: 80 })
    ).toBe("waiting");
    expect(
      resolveCameraTrackingState({ hasPose: true, hasPerson: true, score: 65, threshold: 80 })
    ).toBe("in_frame");
    expect(
      resolveCameraTrackingState({ hasPose: true, hasPerson: true, score: 80, threshold: 80 })
    ).toBe("locked");
    expect(isAlmostMatch(74, 80)).toBe(true);
    expect(isAlmostMatch(80, 80)).toBe(false);
    expect(isSegmentInAmberZone("left_forearm", "leftArm")).toBe(true);
    expect(isSegmentInAmberZone("right_forearm", "leftArm")).toBe(false);
  });
});

describe("settingsLogic captureMode & autoCapture migration", () => {
  it("migrates legacy autoCapture boolean and respects explicit captureMode", () => {
    expect(normalizeSettings({ autoCapture: false }).captureMode).toBe("manual");
    expect(normalizeSettings({ autoCapture: true }).captureMode).toBe("auto");
    expect(normalizeSettings({ autoCapture: false, captureMode: "burst" }).captureMode).toBe(
      "burst"
    );
    expect(normalizeSettings({ captureMode: "invalid" }).captureMode).toBe("auto");
  });
});

describe("evaluatePose & overlayRenderer palette (amber zones + strict #34D399)", () => {
  it("returns hold at >= threshold and amberZone for mismatched arm in_frame", () => {
    const ref = createDefaultSkeleton();
    const match = evaluatePose(ref, ref, 1, 1, "full", 80);
    expect(match.hintId).toBe("hold");
    expect(match.worstHint).toBe("Замри");
    expect(match.amberZone).toBeNull();

    const user = createDefaultSkeleton();
    user[13] = { x: 0.72, y: 0.15, z: 0, visibility: 1 };
    user[15] = { x: 0.78, y: 0.05, z: 0, visibility: 1 };
    const evalRes = evaluatePose(user, ref, 1, 1, "full", 95);
    expect(evalRes.totalScore).toBeLessThan(95);
    expect(POSE_HINT_DICTIONARY[evalRes.hintId].text).toBe(evalRes.worstHint);
    expect(evalRes.amberZone).toBe("leftArm");
  });

  it("draws neutral silver in waiting, #F59E0B on amberZone in_frame, and #34D399 strictly when locked", () => {
    const ref = createDefaultSkeleton();
    const sm = createSmoothingState();
    const baseGroups = { shoulders: 80, elbows: 80, torso: 80, head: 80, hips: 80 };
    /**
     * @param {import("../src/core/types.js").JointPoint[] | null} u
     * @param {import("../src/core/types.js").JointPoint[] | null} r
     * @param {import("../src/core/types.js").PoseEvaluation | null} ev
     */
    const runDraw = (u, r, ev) => {
      const m = createMockCtx();
      drawStageOverlay(
        /** @type {CanvasRenderingContext2D} */ (m.ctx),
        400,
        600,
        u,
        r,
        0.75,
        true,
        sm,
        ev,
        80
      );
      return m.strokes;
    };

    expect(runDraw(null, null, null)).toHaveLength(0);
    const waitStrokes = runDraw(null, ref, null);
    expect(waitStrokes.length).toBeGreaterThan(0);
    expect(waitStrokes).not.toContain("#34D399");
    expect(waitStrokes).not.toContain("#F59E0B");

    const hintStrokes = runDraw(ref, ref, {
      totalScore: 68,
      groupScores: baseGroups,
      segResults: new Map(),
      worstHint: "Левую руку выше",
      hintId: "left_arm_up",
      amberZone: "leftArm"
    });
    expect(hintStrokes).toContain("#F59E0B");
    expect(hintStrokes).not.toContain("#34D399");

    const lockStrokes = runDraw(ref, ref, {
      totalScore: 88,
      groupScores: baseGroups,
      segResults: new Map(),
      worstHint: "Замри",
      hintId: "hold",
      amberZone: null
    });
    expect(lockStrokes).toContain("#34D399");
  });
});

describe("cameraFrameProcessor free shooting & cameraController burst protection", () => {
  /** @type {import("../src/core/types.js").PoseReference | null} */
  let savedRef = null;
  const origRaf = globalThis.requestAnimationFrame;
  const origCaf = globalThis.cancelAnimationFrame;

  beforeEach(() => {
    vi.useFakeTimers();
    savedRef = getState().activeReference;
    clearShots();
    navigateTo("camera");
    updateSettings({ captureMode: "auto", parktronic: true, voice: false, threshold: 80 });
    globalThis.requestAnimationFrame = vi.fn(() => 1);
    globalThis.cancelAnimationFrame = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCaf;
    clearShots();
    if (savedRef) setActiveReference(savedRef);
    updateSettings({ captureMode: "auto" });
  });

  it("supports free shooting (activeReference === null) with empty referenceId and gallery compatibility", async () => {
    const view = createMockCameraView();
    const st = getState();
    st.activeReference = null;
    const pingSpy = vi.spyOn(AudioFX, "proximityPing").mockImplementation(() => {});
    const shutterSpy = vi.spyOn(AudioFX, "shutter").mockImplementation(() => {});
    vi.spyOn(shotMediaService, "captureVideoFrameBlob").mockResolvedValue({
      imageBlob: new Blob(["jpg"], { type: "image/jpeg" }),
      imageUrl: "blob:free-shot-1"
    });

    const processor = createCameraFrameProcessor(view);
    processor.processFrame(16, 1000, true, true);
    expect(view.updateHud).toHaveBeenCalledWith(0, "", 0, "free");
    expect(pingSpy).not.toHaveBeenCalled();

    const ok = await processor.takeShot(0, true, true);
    expect(ok).toBe(true);
    expect(shutterSpy).toHaveBeenCalledWith(true);

    const shot = getState().shots[0];
    expect(shot.referenceId).toBe("");
    expect(shot.score).toBe(0);
    const resolvedRef = resolveShotReference(shot, st.presets, st.savedCalibrations, null, false);
    expect(resolvedRef.name).toBe("Свободный кадр");
    const meta = formatShotMetadata(shot, getState().shots, resolvedRef.name);
    expect(meta.score).toBe(0);
    expect(meta.referenceName).toBe("Свободный кадр");
  });

  it("takes 3 burst shots (125ms apart), blocks duplicate clicks, sets cooldown and cancels on deactivate/switch/select/trackEnded", async () => {
    const view = createMockCameraView();
    vi.spyOn(audioVoiceService, "speakRussianHint").mockReturnValue({
      ok: false,
      reason: "disabled"
    });
    vi.spyOn(AudioFX, "shutter").mockImplementation(() => {});
    const captureSpy = vi
      .spyOn(shotMediaService, "captureVideoFrameBlob")
      .mockImplementation(async () => ({
        imageBlob: new Blob(["jpg"], { type: "image/jpeg" }),
        imageUrl: `blob:burst-${Math.random()}`
      }));

    const trackEnded = { fn: /** @type {(() => void) | null} */ (null) };
    const startStream = vi.fn(async (_video, _deviceId, onEnded) => {
      trackEnded.fn = onEnded || null;
      return {
        ok: true,
        aborted: false,
        error: null,
        errorInfo: null,
        deviceId: "front-1",
        deviceLabel: "Front Camera",
        facingMode: "user"
      };
    });
    const listDevices = vi.fn(async () => [
      /** @type {MediaDeviceInfo} */ ({
        deviceId: "front-1",
        label: "Front Camera",
        kind: "videoinput"
      }),
      /** @type {MediaDeviceInfo} */ ({
        deviceId: "rear-1",
        label: "Back Camera",
        kind: "videoinput"
      })
    ]);

    setActiveReference(getState().presets[0]);
    updateSettings({ captureMode: "burst" });
    const controller = createCameraController(view, {
      listDevices,
      startStream,
      stopStream: vi.fn()
    });
    controller.activate();
    await Promise.resolve();
    await Promise.resolve();

    await controller.takeManualShot();
    await controller.takeManualShot();
    expect(captureSpy).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(BURST_INTERVAL_MS);
    expect(captureSpy).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(BURST_INTERVAL_MS);
    expect(captureSpy).toHaveBeenCalledTimes(BURST_SHOT_COUNT);
    expect(getState().runtime.shutterCooldownMs).toBe(SHUTTER_COOLDOWN_MS);

    for (const cancelAction of [
      () => controller.switchCamera(),
      () => controller.selectCamera("front-1"),
      () => trackEnded.fn?.(),
      () => controller.deactivate()
    ]) {
      captureSpy.mockClear();
      await controller.takeManualShot();
      expect(captureSpy).toHaveBeenCalledTimes(1);
      const pending = cancelAction();
      await vi.advanceTimersByTimeAsync(BURST_INTERVAL_MS * 3);
      await pending;
      expect(captureSpy).toHaveBeenCalledTimes(1);
    }
  });
});
