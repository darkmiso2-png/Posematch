import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createPose3dAnalyzer, mirrorWorldLandmarks } from "../src/core/pose3dAnalyzer.js";
import { evaluatePose } from "../src/core/poseEvaluator.js";
import {
  apply3dAnalysisToEvaluation,
  POSE_HINT_DICTIONARY,
  remapHintIdForBackView,
  selectTopPriorityHint
} from "../src/core/poseHints.js";
import { createDefaultSkeleton, getMirroredCopy } from "../src/core/poseMath.js";

/**
 * Создаёт валидный 3D world-скелет (33 точки в метрах относительно таза).
 * @param {Record<number, [number, number, number, number?]>} [overrides]
 */
function makeWorldPose(overrides = {}) {
  const base = createDefaultSkeleton().map((p) => ({ ...p, x: 0, y: 0, z: 0, visibility: 0 }));
  /** @type {Record<number, [number, number, number, number?]>} */
  const defaults = {
    0: [0, -0.58, -0.1, 1],
    7: [0.07, -0.57, 0.0, 1],
    8: [-0.07, -0.57, 0.0, 1],
    11: [0.2, -0.4, 0.0, 1],
    12: [-0.2, -0.4, 0.0, 1],
    13: [0.28, -0.16, 0.0, 1],
    14: [-0.28, -0.16, 0.0, 1],
    15: [0.32, 0.05, -0.02, 1],
    16: [-0.32, 0.05, -0.02, 1],
    23: [0.12, 0.0, 0.0, 1],
    24: [-0.12, 0.0, 0.0, 1],
    25: [0.14, 0.42, 0.0, 1],
    26: [-0.14, 0.42, 0.0, 1],
    27: [0.15, 0.84, 0.0, 1],
    28: [-0.15, 0.84, 0.0, 1]
  };
  for (const [k, v] of Object.entries({ ...defaults, ...overrides })) {
    base[Number(k)] = { x: v[0], y: v[1], z: v[2], visibility: v[3] ?? 1 };
  }
  return base;
}

/** @param {{ backView?: boolean, hideHips?: boolean, faceVis?: number }} [opts] */
function make2dPose(opts = {}) {
  const pts = createDefaultSkeleton();
  if (opts.backView) {
    pts[11].x = 0.41;
    pts[12].x = 0.59;
    pts[23].x = 0.44;
    pts[24].x = 0.56;
  }
  if (opts.hideHips) for (const i of [23, 24, 25, 26, 27, 28]) pts[i].visibility = 0;
  if (typeof opts.faceVis === "number") {
    for (const i of [0, 2, 5, 9, 10]) pts[i].visibility = opts.faceVis;
  }
  return pts;
}

describe("pose3dAnalyzer: DOM-free purity, shoulder yaw, limbs, and posture", () => {
  it("keeps src/core/pose3dAnalyzer.js strictly DOM-free", () => {
    const src = readFileSync(resolve(process.cwd(), "src/core/pose3dAnalyzer.js"), "utf8");
    expect(src).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
  });

  it("detects 3D shoulder rotation in depth after stable frames and mirrors refWorldLandmarks", () => {
    const analyzer = createPose3dAnalyzer({ hintEnterFrames: 3, hintExitFrames: 2 });
    const u2d = make2dPose();
    const rw = makeWorldPose();
    const uw = makeWorldPose({ 11: [0.17, -0.4, 0.16, 1], 12: [-0.17, -0.4, -0.22, 1] });

    expect(
      analyzer.analyze({
        userLandmarks: u2d,
        userWorldLandmarks: uw,
        refWorldLandmarks: rw,
        now: 100
      }).hintId
    ).toBeNull();
    expect(
      analyzer.analyze({
        userLandmarks: u2d,
        userWorldLandmarks: uw,
        refWorldLandmarks: rw,
        now: 133
      }).hintId
    ).toBeNull();
    const f3 = analyzer.analyze({
      userLandmarks: u2d,
      userWorldLandmarks: uw,
      refWorldLandmarks: rw,
      now: 166
    });
    expect(f3.hintId).toBe("right_shoulder_back");
    expect(f3.shoulderYawDiffDeg).toBeGreaterThan(20);
    expect(f3.scorePenalty).toBeGreaterThanOrEqual(6);

    analyzer.reset();
    const tiltedRef = makeWorldPose({ 11: [0.17, -0.4, 0.16, 1], 12: [-0.17, -0.4, -0.22, 1] });
    const mirroredRw = mirrorWorldLandmarks(tiltedRef);
    expect(mirroredRw?.[11].z).toBeCloseTo(-0.22, 5);
    expect(mirroredRw?.[12].x).toBeCloseTo(-0.17, 5);
    const aligned = analyzer.analyze({
      userLandmarks: u2d,
      userWorldLandmarks: makeWorldPose({ 11: [0.17, -0.4, -0.22, 1], 12: [-0.17, -0.4, 0.16, 1] }),
      refWorldLandmarks: tiltedRef,
      effectiveMirrorRef: true,
      now: 200
    });
    expect(Math.abs(aligned.shoulderYawDiffDeg)).toBeLessThan(5);
  });

  it("detects elbow and knee Z-depth offsets with framing filter (closeup/waist/full)", () => {
    const a = createPose3dAnalyzer({ hintEnterFrames: 2, hintExitFrames: 2 });
    const u2d = make2dPose();
    const rw = makeWorldPose();
    const elbowBack = makeWorldPose({ 13: [0.28, -0.16, 0.24, 1] });

    a.analyze({
      userLandmarks: u2d,
      userWorldLandmarks: elbowBack,
      refWorldLandmarks: rw,
      framing: "waist",
      now: 100
    });
    expect(
      a.analyze({
        userLandmarks: u2d,
        userWorldLandmarks: elbowBack,
        refWorldLandmarks: rw,
        framing: "waist",
        now: 133
      }).hintId
    ).toBe("left_elbow_closer");

    a.reset();
    a.analyze({
      userLandmarks: u2d,
      userWorldLandmarks: elbowBack,
      refWorldLandmarks: rw,
      framing: "closeup",
      now: 200
    });
    expect(
      a.analyze({
        userLandmarks: u2d,
        userWorldLandmarks: elbowBack,
        refWorldLandmarks: rw,
        framing: "closeup",
        now: 233
      }).hintId
    ).toBeNull();

    a.reset();
    const kneeFwd = makeWorldPose({ 26: [-0.14, 0.42, -0.22, 1] });
    a.analyze({
      userLandmarks: u2d,
      userWorldLandmarks: kneeFwd,
      refWorldLandmarks: rw,
      framing: "full",
      now: 300
    });
    expect(
      a.analyze({
        userLandmarks: u2d,
        userWorldLandmarks: kneeFwd,
        refWorldLandmarks: rw,
        framing: "full",
        now: 333
      }).hintId
    ).toBe("right_knee_back");
  });

  it("detects slouching even without refWorldLandmarks and works on partial waist-up frame", () => {
    const a = createPose3dAnalyzer({ hintEnterFrames: 2, hintExitFrames: 2 });
    const waist2d = make2dPose({ hideHips: true });
    const slouchW = makeWorldPose({
      7: [0.07, -0.46, -0.14, 1],
      8: [-0.07, -0.46, -0.14, 1],
      0: [0, -0.47, -0.24, 1]
    });
    for (const i of [23, 24, 25, 26, 27, 28]) slouchW[i].visibility = 0;

    a.analyze({
      userLandmarks: waist2d,
      userWorldLandmarks: slouchW,
      refWorldLandmarks: null,
      framing: "waist",
      now: 100
    });
    const res = a.analyze({
      userLandmarks: waist2d,
      userWorldLandmarks: slouchW,
      refWorldLandmarks: null,
      framing: "waist",
      now: 133
    });
    expect(res.slouchDetected).toBe(true);
    expect(res.hintId).toBe("straighten_posture");
    expect(res.scorePenalty).toBe(0);
  });
});

describe("pose3dAnalyzer: Back-View, mirror/camera invariance, priority, and edge cases", () => {
  it("detects Back-View with hysteresis, supports 2D fallback, and is invariant to mirrorCamera / cameraFacing", () => {
    const a = createPose3dAnalyzer({ backViewEnterFrames: 3, backViewExitFrames: 3 });
    const back2d = make2dPose({ backView: true, faceVis: 0.1 });
    const backW = makeWorldPose({
      0: [0, -0.58, 0.1, 0.2],
      7: [-0.07, -0.57, 0.0, 0.9],
      8: [0.07, -0.57, 0.0, 0.9],
      11: [-0.2, -0.4, 0.0, 1],
      12: [0.2, -0.4, 0.0, 1]
    });

    expect(
      a.analyze({ userLandmarks: make2dPose(), userWorldLandmarks: makeWorldPose(), now: 100 })
        .isBackView
    ).toBe(false);
    expect(
      a.analyze({
        userLandmarks: back2d,
        userWorldLandmarks: backW,
        mirrorCamera: true,
        cameraFacing: "front",
        now: 133
      }).isBackView
    ).toBe(false);
    expect(
      a.analyze({
        userLandmarks: back2d,
        userWorldLandmarks: backW,
        mirrorCamera: false,
        cameraFacing: "rear",
        now: 166
      }).isBackView
    ).toBe(false);
    expect(
      a.analyze({
        userLandmarks: back2d,
        userWorldLandmarks: backW,
        mirrorCamera: false,
        cameraFacing: "rear",
        now: 200
      }).isBackView
    ).toBe(true);
    expect(
      a.analyze({
        userLandmarks: back2d,
        userWorldLandmarks: backW,
        mirrorCamera: true,
        cameraFacing: "front",
        now: 233
      }).isBackView
    ).toBe(true);

    a.reset();
    a.analyze({ userLandmarks: back2d, userWorldLandmarks: null, now: 300 });
    a.analyze({ userLandmarks: back2d, userWorldLandmarks: null, now: 333 });
    expect(
      a.analyze({ userLandmarks: back2d, userWorldLandmarks: null, now: 366 }).isBackView
    ).toBe(true);
  });

  it("remaps directional L/R hints in Back-View while preserving limb hints and 2D>3D>almost priority", () => {
    expect(remapHintIdForBackView("move_left", true)).toBe("move_right");
    expect(remapHintIdForBackView("turn_right", true)).toBe("turn_left");
    expect(remapHintIdForBackView("tilt_head_left", true)).toBe("tilt_head_right");
    expect(remapHintIdForBackView("left_arm_up", true)).toBe("left_arm_up");
    expect(remapHintIdForBackView("move_left", false)).toBe("move_left");

    const ref = createDefaultSkeleton();
    const evHold = evaluatePose(ref, ref, 1, 1, "full", 80);
    const refined = apply3dAnalysisToEvaluation(
      { ...evHold, totalScore: 84 },
      {
        isBackView: true,
        hasWorldData: true,
        hasRefWorldData: true,
        hintId: "left_shoulder_closer",
        shoulderYawDiffDeg: 25,
        slouchDetected: false,
        scorePenalty: 8
      },
      "full",
      80
    );
    expect(refined.totalScore).toBe(76);
    expect(refined.hintId).toBe("left_shoulder_closer");
    expect(refined.worstHint).toBe(POSE_HINT_DICTIONARY.left_shoulder_closer.text);

    const userBadArm = getMirroredCopy(ref);
    userBadArm[13] = { x: 0.75, y: 0.12, z: 0, visibility: 1 };
    userBadArm[15] = { x: 0.8, y: 0.04, z: 0, visibility: 1 };
    const ev2d = evaluatePose(userBadArm, ref, 1, 1, "full", 95);
    const merged = apply3dAnalysisToEvaluation(
      ev2d,
      {
        isBackView: false,
        hasWorldData: true,
        hasRefWorldData: true,
        hintId: "straighten_posture",
        shoulderYawDiffDeg: 0,
        slouchDetected: true,
        scorePenalty: 0
      },
      "full",
      95
    );
    expect(POSE_HINT_DICTIONARY[merged.hintId].priority).toBeLessThan(5);
    expect(selectTopPriorityHint(["almost", "straighten_posture"], "full")?.id).toBe(
      "straighten_posture"
    );
  });

  it("handles empty/broken arrays, NaN/Infinity, refId switch, and temporal gap resets safely", () => {
    const a = createPose3dAnalyzer({
      backViewEnterFrames: 2,
      hintEnterFrames: 2,
      maxTemporalGapMs: 500
    });
    expect(a.analyze({ userLandmarks: null, now: 100 }).hasWorldData).toBe(false);
    expect(a.analyze({ userLandmarks: [], now: 133 }).hasWorldData).toBe(false);
    const nanW = makeWorldPose({ 11: [Number.NaN, -0.4, 0, 1] });
    expect(
      a.analyze({ userLandmarks: make2dPose(), userWorldLandmarks: nanW, now: 166 }).hasWorldData
    ).toBe(false);

    const back2d = make2dPose({ backView: true, faceVis: 0.1 });
    a.analyze({ userLandmarks: back2d, refId: "pose-a", now: 200 });
    expect(a.analyze({ userLandmarks: back2d, refId: "pose-a", now: 233 }).isBackView).toBe(true);
    expect(a.analyze({ userLandmarks: make2dPose(), refId: "pose-b", now: 266 }).isBackView).toBe(
      false
    );

    a.analyze({ userLandmarks: back2d, refId: "pose-b", now: 300 });
    expect(a.analyze({ userLandmarks: back2d, refId: "pose-b", now: 333 }).isBackView).toBe(true);
    expect(a.analyze({ userLandmarks: make2dPose(), refId: "pose-b", now: 1000 }).isBackView).toBe(
      false
    );
  });
});
