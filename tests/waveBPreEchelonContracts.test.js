import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  isFaceTrackingMode,
  isSkeletonTrackingMode,
  normalizeTrackingMode,
  validateCalibrationForMode
} from "../src/core/trackingModeLogic.js";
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
});
