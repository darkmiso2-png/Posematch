import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  isFaceTrackingMode,
  isSkeletonTrackingMode,
  normalizeTrackingMode,
  resolveEffectiveCameraOverlayStyle,
  validateCalibrationForMode
} from "../src/core/trackingModeLogic.js";
import { createCameraBurstRunner } from "../src/ui/cameraBurstRunner.js";
import { createCameraFrameGates } from "../src/ui/cameraFrameGates.js";
import { createCameraSpotAnchor } from "../src/ui/screens/cameraSpotAnchor.js";
import { installPosesMinimalDom } from "./posesDomMock.js";
import {
  GAZE_HINT_DICTIONARY,
  PITCH_HINT_DICTIONARY,
  PLAYLIST_HINT_DICTIONARY,
  PORTRAIT_HINT_DICTIONARY,
  VOICE_HINTS_CATALOG
} from "../src/core/voiceHintsCatalog.js";
import {
  DEFAULT_FACE_GUIDE_STYLE,
  TARGET_PITCH_MAX_DEG,
  TARGET_PITCH_MIN_DEG,
  sanitizeFaceGuideStyle,
  sanitizeFaceReferencePose,
  sanitizeTargetPitchDeg
} from "../src/core/waveBSanitizerHelpers.js";
import { AudioFX } from "../src/services/audioFx.js";
import {
  playAnchorPinTick,
  playBurstBestChime,
  playPitchLockPing,
  playPlaylistAdvanceStep,
  playPlaylistCompleteChord,
  playXrayFocusTick
} from "../src/services/audioFxV13.js";
import { addCapturedShot, annotateBurstGroup, clearShots, getState } from "../src/state/store.js";

describe("Wave B Pre-Echelon contracts: sanitizers, hints, burst annotation, audioFxV13", () => {
  afterEach(() => {
    clearShots();
    AudioFX.setEnabled(true);
    vi.restoreAllMocks();
  });

  it("validates faceData, faceGuideStyle, targetPitchDeg, and trackingMode face", () => {
    expect(DEFAULT_FACE_GUIDE_STYLE).toBe("oval");
    expect(TARGET_PITCH_MIN_DEG).toBe(-45);
    expect(TARGET_PITCH_MAX_DEG).toBe(45);
    expect(sanitizeFaceGuideStyle("axes")).toBe("axes");
    expect(sanitizeFaceGuideStyle("other")).toBe("oval");
    expect(sanitizeTargetPitchDeg(null)).toBeNull();
    expect(sanitizeTargetPitchDeg(-15)).toBe(-15);
    expect(sanitizeTargetPitchDeg(90)).toBe(45);
    expect(sanitizeTargetPitchDeg(Number.NaN)).toBeNull();

    expect(sanitizeFaceReferencePose(null)).toBeNull();
    expect(sanitizeFaceReferencePose({ yawDeg: Number.NaN })).toBeNull();
    const face = sanitizeFaceReferencePose({
      yawDeg: 52.34,
      pitchDeg: -8.12,
      rollDeg: 4.5,
      centerX: 0.5,
      centerY: 0.42,
      radiusX: 0.22,
      radiusY: 0.3
    });
    expect(face?.isProfile).toBe(true);
    expect(face?.autoDetected).toBe(true);

    expect(normalizeTrackingMode("face")).toBe("face");
    expect(isFaceTrackingMode({ trackingMode: "face" })).toBe(true);
    expect(isSkeletonTrackingMode({ trackingMode: "skeleton" })).toBe(true);
    expect(isSkeletonTrackingMode({ trackingMode: "face" })).toBe(false);
    expect(validateCalibrationForMode(createDefaultSkeleton(), "face", null).ok).toBe(false);
    expect(validateCalibrationForMode(createDefaultSkeleton(), "face", face).ok).toBe(true);
  });

  it("exports frozen Wave B voice hint dictionaries integrated into VOICE_HINTS_CATALOG", () => {
    for (const dict of [
      PORTRAIT_HINT_DICTIONARY,
      GAZE_HINT_DICTIONARY,
      PITCH_HINT_DICTIONARY,
      PLAYLIST_HINT_DICTIONARY
    ]) {
      expect(Object.isFrozen(dict)).toBe(true);
      for (const [key, val] of Object.entries(dict)) {
        expect(VOICE_HINTS_CATALOG[/** @type {keyof typeof VOICE_HINTS_CATALOG} */ (key)]).toBe(
          val
        );
        expect(val).not.toMatch(/фронт|тыл|·/i);
      }
    }
  });

  it("annotates burst siblings without deleting frames and selects the winner", () => {
    const base = {
      referenceId: "stand-straight",
      score: 82,
      userLandmarks: null,
      refLandmarks: null,
      createdAt: 1000,
      burstGroupId: "grp-1",
      burstCount: 3
    };
    addCapturedShot({ ...base, id: "s1", burstIndex: 1, imageDataUrl: "data:image/jpeg;base64,A" });
    addCapturedShot({ ...base, id: "s2", burstIndex: 2, imageDataUrl: "data:image/jpeg;base64,B" });
    addCapturedShot({ ...base, id: "s3", burstIndex: 3, imageDataUrl: "data:image/jpeg;base64,C" });

    expect(annotateBurstGroup("grp-1", "s2", 3, { s1: 71, s2: 94, s3: 80 })).toBe(true);
    const st = getState();
    expect(st.shots).toHaveLength(3);
    expect(st.selectedShotId).toBe("s2");
    expect(st.shots.find((s) => s.id === "s2")?.isBurstBest).toBe(true);
    expect(st.shots.find((s) => s.id === "s1")?.isBurstBest).toBe(false);
    expect(st.shots.find((s) => s.id === "s2")?.burstQualityScore).toBe(94);
  });

  it("produces 0 audio voices for all 6 Wave B recipes when audioFxEnabled is false", () => {
    const withCtxSpy = vi.spyOn(AudioFX.engine, "withContext");
    AudioFX.setEnabled(false);
    playPitchLockPing(true);
    playBurstBestChime(true);
    playPlaylistAdvanceStep(true);
    playPlaylistCompleteChord(true);
    playAnchorPinTick(true);
    playXrayFocusTick(true);
    expect(withCtxSpy).not.toHaveBeenCalled();
  });

  it("enforces Wave B Review Swarm P1 regressions (face overlay, burst cancel, gaze profile yaw, anchor floor)", async () => {
    // 1. Face-mode overlay style forces outline (never ghost cutout) while preserving photo
    expect(resolveEffectiveCameraOverlayStyle({ trackingMode: "face" }, "ghost")).toBe("outline");
    expect(resolveEffectiveCameraOverlayStyle({ trackingMode: "face" }, "skeleton")).toBe(
      "outline"
    );
    expect(resolveEffectiveCameraOverlayStyle({ trackingMode: "face" }, "photo")).toBe("photo");
    expect(annotateBurstGroup("grp-1", "s2", Number.NaN, /** @type {any} */ (null))).toBe(false);

    // 2. Cancelled burst while camera remains active MUST NOT invoke onScoringStart/onFinish
    vi.useFakeTimers();
    try {
      const onFinish = vi.fn();
      const onScoringStart = vi.fn();
      const runner = createCameraBurstRunner({
        capture: vi.fn().mockResolvedValue(true),
        getLastScore: () => 85,
        getMirror: () => false,
        isStreamReady: () => true,
        isCameraViewActive: () => true,
        onScoringStart,
        onFinish
      });
      await runner.start(85, false, true);
      runner.cancel();
      await vi.runAllTimersAsync();
      expect(onScoringStart).not.toHaveBeenCalled();
      expect(onFinish).toHaveBeenCalledTimes(1);
      expect(onFinish.mock.calls[0]?.[3]).toBe(true);
      expect(runner.isBursting()).toBe(false);
    } finally {
      vi.useRealTimers();
    }

    // 3. [AI-29] Profile rejection (|yaw| > 25°) in skeleton + advanced derives yaw from face matrix
    const rad = (45 * Math.PI) / 180;
    const [cy, sy] = [Math.cos(rad), Math.sin(rad)];
    const profileMat = new Float32Array([cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, -40, 1]);
    const gazeAwayBs = [
      { categoryName: "eyeLookOutLeft", score: 0.78 },
      { categoryName: "eyeLookInRight", score: 0.76 }
    ];
    const gates = createCameraFrameGates({
      faceLandmarkerService: /** @type {any} */ ({
        detectForVideo: () => ({
          blendshapes: gazeAwayBs,
          faceLandmarks: null,
          transformationMatrix: profileMat,
          attempted: true,
          status: "gpu"
        }),
        dispose: vi.fn()
      })
    });
    const skel = createDefaultSkeleton();
    const ref = /** @type {any} */ ({ id: "p1", trackingMode: "skeleton", landmarks: skel });
    let lastGaze = null;
    for (let i = 0; i < 4; i += 1) {
      const res = gates.evaluateGates({
        decision: /** @type {any} */ ({ mode: "detected", score: 90, shouldShoot: false }),
        ref,
        video: /** @type {any} */ ({ videoWidth: 480, videoHeight: 640 }),
        preparedSource: null,
        candidates: [skel],
        userLandmarks: skel,
        threshold: 80,
        captureMode: "auto",
        isRecordingPose: false,
        isTimerRunning: false,
        dtMs: 220,
        now: 1000 + i * 250,
        lastTimestamp: 1000 + i * 250,
        engineProfile: "advanced",
        facingMode: "environment",
        trackingMode: "skeleton"
      });
      lastGaze = res.gazeResult;
    }
    expect(lastGaze?.status).toBe("ok");
    expect(lastGaze?.metrics.rejectedReason).toBe("profile");

    // 4. [AI-24] Spot Anchor clamps CSS top to clear 375x667 playlist pill + safe-bottom
    installPosesMinimalDom();
    try {
      const viewportBox = globalThis.document.createElement("div");
      const anchor = createCameraSpotAnchor({ viewportBox });
      anchor.syncContext({
        activePlaylist: true,
        pose: /** @type {any} */ ({ id: "f1", framing: "full", trackingMode: "skeleton" })
      });
      anchor.toggle(null, false);
      expect(anchor.el.style.top).toContain("calc(100% - 250px - var(--safe-bottom, 0px))");
      anchor.cleanup();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
