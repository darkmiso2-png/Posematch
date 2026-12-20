import { describe, expect, it } from "vitest";
import { cloneLandmarks, createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  BREAKDOWN_HIDE_SCORE_THRESHOLD,
  computeShotBreakdown,
  getBreakdownReasonText,
  SHOT_BREAKDOWN_REASONS_EN,
  SHOT_BREAKDOWN_REASONS_RU,
  shouldShowShotBreakdown
} from "../src/core/shotBreakdownLogic.js";

const cloneBasePose = () => cloneLandmarks(createDefaultSkeleton());

describe("shotBreakdownLogic: dictionaries, visibility gates & thresholds", () => {
  it("freezes RU/EN dictionaries with 1:1 keys, zero middots and zero forbidden camera terms", () => {
    expect(BREAKDOWN_HIDE_SCORE_THRESHOLD).toBe(96);
    expect(Object.isFrozen(SHOT_BREAKDOWN_REASONS_RU)).toBe(true);
    expect(Object.isFrozen(SHOT_BREAKDOWN_REASONS_EN)).toBe(true);

    const ruKeys = Object.keys(SHOT_BREAKDOWN_REASONS_RU).sort();
    expect(ruKeys).toEqual(Object.keys(SHOT_BREAKDOWN_REASONS_EN).sort());
    expect(ruKeys.length).toBeGreaterThanOrEqual(30);

    for (const key of /** @type {import("../src/core/runtimeTypes.js").ShotBreakdownReasonId[]} */ (
      ruKeys
    )) {
      const ru = getBreakdownReasonText(key, "RU");
      const en = getBreakdownReasonText(key, "EN");
      expect(ru.length).toBeGreaterThan(4);
      expect(en.length).toBeGreaterThan(4);
      expect(ru).not.toContain("·");
      expect(en).not.toContain("·");
      expect(ru).not.toMatch(/фронт|тыл/i);
    }
  });

  it("returns null / hides breakdown for >=96%, unrecognized (<=0), silhouette and legacy shots", () => {
    const ref = cloneBasePose();
    const user = cloneBasePose();
    user[12].y -= 0.12;

    expect(computeShotBreakdown({ score: 96, userLandmarks: user, refLandmarks: ref })).toBeNull();
    expect(computeShotBreakdown({ score: 0, userLandmarks: user, refLandmarks: ref })).toBeNull();
    expect(
      computeShotBreakdown({ score: Number.NaN, userLandmarks: user, refLandmarks: ref })
    ).toBeNull();
    expect(
      computeShotBreakdown({
        score: 75,
        trackingMode: "silhouette",
        userLandmarks: user,
        refLandmarks: ref
      })
    ).toBeNull();

    const sample = {
      version: /** @type {const} */ (1),
      reasons: [
        {
          reasonId: /** @type {const} */ ("right_shoulder_high"),
          category: /** @type {const} */ ("shoulders"),
          jointIndex: 12,
          lossWeight: 40
        }
      ]
    };
    const base = {
      id: "s1",
      referenceId: "p",
      score: 84,
      userLandmarks: user,
      refLandmarks: ref,
      createdAt: 1
    };
    expect(shouldShowShotBreakdown(base)).toBe(false);
    expect(shouldShowShotBreakdown({ ...base, breakdown: sample })).toBe(true);
    expect(shouldShowShotBreakdown({ ...base, score: 96, breakdown: sample })).toBe(false);
    expect(shouldShowShotBreakdown({ ...base, score: 0, breakdown: sample })).toBe(false);
    expect(
      shouldShowShotBreakdown({ ...base, trackingMode: "silhouette", breakdown: sample })
    ).toBe(false);
  });
});

describe("shotBreakdownLogic: body evaluation, mirror L/R swap, 3D, pitch & face", () => {
  it("computes deterministic top 1-3 reasons and swaps jointIndex once via LR_SWAP_PAIRS when cameraMirrored", () => {
    const ref = cloneBasePose();
    const user = cloneBasePose();
    user[12].y -= 0.11;
    user[15] = { x: 0.62, y: 0.34, z: 0, visibility: 1 };

    const plain = computeShotBreakdown({ score: 82, userLandmarks: user, refLandmarks: ref });
    const mirrored = computeShotBreakdown({
      score: 82,
      userLandmarks: user,
      refLandmarks: ref,
      cameraMirrored: true
    });

    expect(plain?.version).toBe(1);
    expect(plain?.reasons).toHaveLength(2);
    expect(mirrored?.reasons.map((r) => r.reasonId)).toEqual(plain?.reasons.map((r) => r.reasonId));
    expect(plain?.reasons.find((r) => r.category === "shoulders")).toMatchObject({
      reasonId: "right_shoulder_high",
      jointIndex: 12
    });
    expect(mirrored?.reasons.find((r) => r.category === "shoulders")).toMatchObject({
      jointIndex: 11
    });
    expect(plain?.reasons.find((r) => r.category === "arms")).toMatchObject({
      reasonId: "left_elbow_bent",
      jointIndex: 13
    });
    expect(mirrored?.reasons.find((r) => r.category === "arms")).toMatchObject({ jointIndex: 14 });
  });

  it("keeps head jointIndex 0 unswapped on mirrored capture and detects head tilt", () => {
    const ref = cloneBasePose();
    const user = cloneBasePose();
    user[0] = { x: 0.68, y: 0.21, z: 0, visibility: 1 };

    const res = computeShotBreakdown({
      score: 85,
      userLandmarks: user,
      refLandmarks: ref,
      cameraMirrored: true
    });
    expect(res?.reasons[0]).toMatchObject({
      reasonId: "head_tilted_left",
      category: "head",
      jointIndex: 0
    });
  });

  it("merges [2.7] camera pitch (+/-5 deg threshold) and 3D yaw/slouch signals", () => {
    const ref = cloneBasePose();
    const user = cloneBasePose();

    expect(
      computeShotBreakdown({
        score: 88,
        userLandmarks: user,
        refLandmarks: ref,
        cameraPitchDiffDeg: 4.9
      })
    ).toBeNull();

    const highPitch = computeShotBreakdown({
      score: 80,
      userLandmarks: user,
      refLandmarks: ref,
      cameraPitchDiffDeg: 14,
      analysis3d: {
        isBackView: false,
        hasWorldData: true,
        hasRefWorldData: true,
        hintId: "straighten_posture",
        shoulderYawDiffDeg: 26,
        slouchDetected: true,
        scorePenalty: 6
      }
    });
    expect(highPitch?.reasons[0]).toMatchObject({
      reasonId: "camera_pitch_high",
      category: "camera",
      jointIndex: null
    });
    expect(highPitch?.reasons[1]).toMatchObject({
      reasonId: "torso_turned",
      category: "torso",
      jointIndex: 11
    });

    const lowPitch = computeShotBreakdown({
      score: 80,
      userLandmarks: user,
      refLandmarks: ref,
      cameraPitchDiffDeg: -9
    });
    expect(lowPitch?.reasons[0]).toMatchObject({
      reasonId: "camera_pitch_low",
      category: "camera",
      jointIndex: null
    });
  });

  it("supports [AI-40] portrait trackingMode='face' via faceBreakdownFactors and faceMetrics fallback", () => {
    const fromFactors = computeShotBreakdown({
      score: 79,
      trackingMode: "face",
      cameraMirrored: true,
      faceBreakdownFactors: [
        { reasonId: "face_pitch_down", lossWeight: 22 },
        { reasonId: "face_yaw_left", lossWeight: 38 },
        { reasonId: "face_yaw_right", lossWeight: 15 },
        { reasonId: "face_too_far", lossWeight: 12 }
      ]
    });
    expect(fromFactors).toEqual({
      version: 1,
      reasons: [
        { reasonId: "face_yaw_left", category: "face", jointIndex: null, lossWeight: 38 },
        { reasonId: "face_pitch_down", category: "face", jointIndex: null, lossWeight: 22 },
        { reasonId: "face_too_far", category: "face", jointIndex: null, lossWeight: 12 }
      ]
    });

    const fromMetrics = computeShotBreakdown({
      score: 81,
      trackingMode: "face",
      faceMetrics: { yawDiffDeg: 18, rollDiffDeg: -14, scaleDiffRatio: -0.22 }
    });
    expect(fromMetrics?.reasons.map((r) => r.reasonId)).toEqual([
      "face_too_far",
      "face_yaw_right",
      "face_roll_left"
    ]);
    expect(fromMetrics?.reasons.every((r) => r.jointIndex === null)).toBe(true);
  });

  it("reuses provided evaluation.segResults and deduplicates same (category, jointIndex)", () => {
    const ref = cloneBasePose();
    const user = cloneBasePose();
    user[13] = { x: 0.78, y: 0.28, z: 0, visibility: 1 };
    user[15] = { x: 0.72, y: 0.14, z: 0, visibility: 1 };

    const segResults = new Map([
      [
        "left_upper_arm",
        {
          id: "left_upper_arm",
          group: /** @type {const} */ ("shoulders"),
          score: 50,
          match: false,
          hint: ""
        }
      ],
      [
        "left_forearm",
        {
          id: "left_forearm",
          group: /** @type {const} */ ("elbows"),
          score: 45,
          match: false,
          hint: ""
        }
      ]
    ]);
    const res = computeShotBreakdown({
      score: 76,
      userLandmarks: user,
      refLandmarks: ref,
      evaluation: {
        totalScore: 76,
        groupScores: { shoulders: 50, elbows: 45, torso: 100, head: 100, hips: 100 },
        segResults,
        worstHint: "",
        hintId: "left_arm_down",
        amberZone: "leftArm"
      }
    });
    expect(res?.reasons).toHaveLength(1);
    expect(res?.reasons[0]).toMatchObject({ category: "arms", jointIndex: 13 });
  });
});
