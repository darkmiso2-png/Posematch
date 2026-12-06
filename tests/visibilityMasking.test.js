import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createCameraFramePipeline } from "../src/core/cameraFramePipeline.js";
import {
  createDefaultOverlayTransform,
  transformReferenceLandmarks
} from "../src/core/overlayTransformLogic.js";
import { evaluatePose } from "../src/core/poseEvaluator.js";
import {
  apply3dAnalysisToEvaluation,
  isHintAllowedForMask,
  POSE_HINT_DICTIONARY,
  selectTopPriorityHint
} from "../src/core/poseHints.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRESET_DEFINITIONS } from "../src/core/presetData.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import { normalizeSettings } from "../src/core/settingsLogic.js";
import { computeVisibilityMask, isLandmarkVisibleInFrame } from "../src/core/visibilityMasking.js";

/** @param {Record<number, Partial<import("../src/core/types.js").JointPoint>>} patch */
function makePose(patch = {}) {
  const pose = createDefaultSkeleton();
  for (const [idx, p] of Object.entries(patch)) pose[Number(idx)] = { ...pose[Number(idx)], ...p };
  return pose;
}

/** Портрет: ноги/таз/локти скрыты низким visibility или y > 1.0. */
const portraitPatch = () => ({
  13: { visibility: 0.1 },
  14: { visibility: 0.1 },
  15: { y: 1.2, visibility: 0.9 },
  16: { visibility: 0.1 },
  23: { y: 1.1, visibility: 0.9 },
  24: { y: 1.15, visibility: 0.9 },
  25: { visibility: 0.1 },
  26: { visibility: 0.1 },
  27: { y: 1.4, visibility: 0.9 },
  28: { y: 1.4, visibility: 0.9 }
});

/** Нижняя часть у пользователя отсутствует (по умолчанию вместе с тазом). */
const wreckLegs = (/** @type {import("../src/core/types.js").JointPoint[]} */ lms, hips = true) => {
  for (const i of hips ? [23, 24, 25, 26, 27, 28] : [25, 26, 27, 28]) {
    lms[i] = { x: 0.9, y: 0.95, z: 0, visibility: 0 };
  }
  return lms;
};

const LEG_HINTS = ["legs_wider", "legs_narrower", "bend_left_leg", "bend_right_leg"];

describe("visibilityMasking: isLandmarkVisibleInFrame & options", () => {
  it("checks threshold, finite coords and frame bounds (with optional margin)", () => {
    expect(isLandmarkVisibleInFrame({ x: 0.5, y: 0.5 })).toBe(true);
    expect(isLandmarkVisibleInFrame({ x: 0.5, y: 0.5, visibility: 0.35 })).toBe(true);
    expect(isLandmarkVisibleInFrame({ x: 0.5, y: 0.5, visibility: 0.34 })).toBe(false);
    expect(isLandmarkVisibleInFrame({ x: 0.5, y: 1.01, visibility: 1 })).toBe(false);
    expect(isLandmarkVisibleInFrame({ x: 0.5, y: 1.01, visibility: 1 }, 0.35, 0.05)).toBe(true);
    expect(isLandmarkVisibleInFrame({ x: Number.NaN, y: 0.5 })).toBe(false);
    expect(isLandmarkVisibleInFrame({ x: 0.5, y: 0.5, visibility: Number.NaN })).toBe(false);
    expect(isLandmarkVisibleInFrame(null)).toBe(false);
  });

  it("is DOM-free, precached and within the 250-line budget", () => {
    for (const file of ["visibilityMasking.js", "engineTypes.js"]) {
      const src = readFileSync(resolve(process.cwd(), "src/core", file), "utf8");
      expect(src).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
      expect(src).not.toMatch(/\.\.\/(ui|services|state)\//);
      expect(PRECACHE_URLS).toContain(`./src/core/${file}`);
    }
    const file = resolve(process.cwd(), "src/core/visibilityMasking.js");
    expect(readFileSync(file, "utf8").split("\n").length).toBeLessThanOrEqual(250);
  });
});

describe("visibilityMasking: full body (no regression)", () => {
  it("activates all 14 segments with equal weights and matches the baseline score", () => {
    const ref = createDefaultSkeleton();
    const mask = computeVisibilityMask(ref);
    expect(mask.detectedZone).toBe("full");
    expect(mask.effectiveFraming).toBe("full");
    expect(mask.activeJointCount).toBe(13);
    expect(mask.activeSegmentCount).toBe(14);
    expect(Object.values(mask.segmentWeights).every((w) => Math.abs(w - 1 / 14) < 1e-9)).toBe(true);

    const user = makePose({ 13: { x: 0.8, y: 0.2 }, 15: { x: 0.9, y: 0.1 } });
    const ev = evaluatePose(user, ref, 1, 1);
    const scores = [...ev.segResults.values()].map((s) => s.score);
    expect(scores).toHaveLength(14);
    expect(ev.totalScore).toBe(Math.round(scores.reduce((a, b) => a + b, 0) / scores.length));
    expect(evaluatePose(user, ref, 1, 1, "full", 80, mask).totalScore).toBe(ev.totalScore);
    expect(evaluatePose(ref, ref, 1, 1).totalScore).toBe(100);
  });
});

describe("visibilityMasking: portrait reference", () => {
  it("masks hidden legs/elbows (low visibility or y > 1.0) and scores the upper body >= 90%", () => {
    const ref = makePose(portraitPatch());
    const mask = computeVisibilityMask(ref, { framing: "full" });
    expect(mask.detectedZone).toBe("closeup");
    expect(mask.effectiveFraming).toBe("closeup");
    expect([...mask.activeSegments].sort()).toEqual(["head_neck", "shoulder_line"]);
    expect(mask.activeGroups.hips).toBe(false);
    expect(mask.activeGroups.elbows).toBe(false);
    expect(Object.values(mask.segmentWeights)).toEqual([0.5, 0.5]);

    const user = wreckLegs(createDefaultSkeleton());
    const ev = evaluatePose(user, ref, 1, 1, "full", 80);
    expect(ev.totalScore).toBeGreaterThanOrEqual(90);
    expect(ev.hintId).toBe("hold");
    for (const id of ["left_thigh", "right_thigh", "left_shin", "right_shin", "left_forearm"]) {
      expect(ev.segResults.has(id)).toBe(false);
    }
  });

  it("never asks to fix legs or arms when the head is tilted", () => {
    const ref = makePose(portraitPatch());
    const user = wreckLegs(makePose({ 0: { x: 0.2 } }));
    const ev = evaluatePose(user, ref, 1, 1, "full", 80);
    expect(ev.totalScore).toBeLessThan(80);
    const group = POSE_HINT_DICTIONARY[ev.hintId].group;
    expect(["legs", "arms"]).not.toContain(group);
    expect(LEG_HINTS).not.toContain(ev.hintId);
  });

  it("handles the built-in closeup preset", () => {
    const preset = PRESET_DEFINITIONS.find((p) => p.id === "closeup-portrait");
    expect(preset).toBeDefined();
    const lms = preset?.landmarks ?? [];
    const mask = computeVisibilityMask(lms, { framing: "closeup" });
    expect(mask.detectedZone).toBe("closeup");
    expect(evaluatePose(lms, lms, 1, 1, "closeup").totalScore).toBe(100);
  });
});

describe("visibilityMasking: waist-up reference", () => {
  it("auto-detects waist from hidden knees/ankles and keeps arms + torso", () => {
    const ref = makePose({
      25: { visibility: 0.1 },
      26: { y: 1.3, visibility: 0.9 },
      27: { y: 1.5, visibility: 0.9 },
      28: { visibility: 0 }
    });
    const mask = computeVisibilityMask(ref, { framing: "full" });
    expect(mask.detectedZone).toBe("waist");
    expect(mask.effectiveFraming).toBe("waist");
    expect(mask.activeGroups).toMatchObject({ shoulders: true, elbows: true, torso: true });
    expect(mask.activeGroups.hips).toBe(false);
    const sum = Object.values(mask.segmentWeights).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 9);

    const user = wreckLegs(createDefaultSkeleton(), false);
    expect(evaluatePose(user, ref, 1, 1, "full", 80).totalScore).toBeGreaterThanOrEqual(90);
  });

  it("excludes visible legs for framing waist and hints only about arms/torso", () => {
    const chair = PRESET_DEFINITIONS.find((p) => p.id === "chair-sit");
    const ref = chair?.landmarks ?? [];
    const mask = computeVisibilityMask(ref, { framing: "waist" });
    expect(mask.detectedZone).toBe("waist");
    expect(mask.activeGroups.hips).toBe(false);

    const cloneWrecked = () =>
      wreckLegs(
        ref.map((p) => ({ ...p })),
        false
      );
    expect(evaluatePose(cloneWrecked(), ref, 1, 1, "waist", 80).totalScore).toBeGreaterThanOrEqual(
      90
    );
    const bad = cloneWrecked();
    bad[13] = { x: 0.5, y: 0.05, z: 0, visibility: 1 };
    bad[15] = { x: 0.55, y: 0.02, z: 0, visibility: 1 };
    const ev = evaluatePose(bad, ref, 1, 1, "waist", 95);
    expect(ev.totalScore).toBeLessThan(95);
    expect(POSE_HINT_DICTIONARY[ev.hintId].group).not.toBe("legs");
    expect(ev.segResults.has("left_thigh")).toBe(false);
  });
});

describe("visibilityMasking: arbitrary partial visibility & mirroring", () => {
  const partialRef = () =>
    makePose({
      14: { x: 1.08 },
      16: { x: 1.1 },
      23: { visibility: 0.1 },
      24: { visibility: 0.1 },
      25: { visibility: 0.1 },
      26: { visibility: 0.1 },
      27: { visibility: 0.1 },
      28: { visibility: 0.1 }
    });

  it("keeps only the visible arm, filters hints for masked parts and flips with mirrorRef", () => {
    const mask = computeVisibilityMask(partialRef());
    expect(mask.detectedZone).toBe("partial");
    expect([...mask.activeJoints].sort((a, b) => a - b)).toEqual([0, 11, 12, 13, 15]);
    expect(
      selectTopPriorityHint(["right_arm_up", "legs_wider", "bend_left_arm"], "full", mask)?.id
    ).toBe("bend_left_arm");
    expect(isHintAllowedForMask("bend_right_leg", "full", mask)).toBe(false);
    expect(isHintAllowedForMask("step_back", "full", mask)).toBe(true);

    const mirrored = computeVisibilityMask(transformReferenceLandmarks(partialRef(), true));
    expect(mirrored.activeJoints.has(14)).toBe(true);
    expect(mirrored.activeJoints.has(13)).toBe(false);
    expect(selectTopPriorityHint(["left_arm_up", "right_arm_up"], "full", mirrored)?.id).toBe(
      "right_arm_up"
    );
  });

  it("drops a 3D hint (and its score penalty) for a masked limb", () => {
    const mask = computeVisibilityMask(partialRef());
    const ev = {
      totalScore: 90,
      groupScores: { shoulders: 90, elbows: 90, torso: null, head: 90, hips: null },
      segResults: new Map(),
      worstHint: "Замри",
      hintId: /** @type {const} */ ("hold"),
      amberZone: null
    };
    const analysis = {
      isBackView: false,
      hasWorldData: true,
      hasRefWorldData: true,
      hintId: /** @type {const} */ ("right_elbow_closer"),
      shoulderYawDiffDeg: 0,
      slouchDetected: false,
      scorePenalty: 10
    };
    const plain = apply3dAnalysisToEvaluation(ev, analysis, "full", 95);
    expect(plain.hintId).toBe("right_elbow_closer");
    expect(plain.totalScore).toBe(80);
    const masked = apply3dAnalysisToEvaluation(ev, analysis, "full", 95, mask);
    expect(masked.hintId).toBe("almost");
    expect(masked.totalScore).toBe(90);
  });
});

describe("visibilityMasking: degenerate input", () => {
  const oneSeg = makePose(
    Object.fromEntries(
      [0, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].map((i) => [i, { visibility: 0 }])
    )
  );
  /** @type {[string, import("../src/core/types.js").JointPoint[] | null][]} */
  const cases = [
    ["low visibility everywhere", createDefaultSkeleton().map((p) => ({ ...p, visibility: 0.1 }))],
    ["all points below the frame", createDefaultSkeleton().map((p) => ({ ...p, y: 1.5 }))],
    ["NaN coordinates", createDefaultSkeleton().map((p) => ({ ...p, x: Number.NaN }))],
    ["only one segment", oneSeg],
    ["empty array", []],
    ["null", null]
  ];

  it.each(cases)("falls back safely without NaN: %s", (_name, ref) => {
    const mask = computeVisibilityMask(ref);
    expect(mask.isValid).toBe(false);
    expect(mask.detectedZone).toBe("none");
    expect(mask.segmentWeights).toEqual({});
    const ev = evaluatePose(createDefaultSkeleton(), /** @type {any} */ (ref), 1, 1);
    expect(ev.totalScore).toBe(0);
    expect(ev.hintId).toBe("enter_frame");
    expect(ev.amberZone).toBeNull();
  });

  it("sanitizes invalid options", () => {
    const skel = createDefaultSkeleton();
    const bad = { visibilityThreshold: Number.NaN, boundsMargin: -5, minActiveSegments: Infinity };
    expect(computeVisibilityMask(skel, bad).isValid).toBe(true);
    expect(computeVisibilityMask(skel, { minActiveSegments: 20 }).isValid).toBe(false);
    expect(computeVisibilityMask(skel, { minActiveSegments: 0 }).isValid).toBe(true);
  });
});

describe("visibilityMasking: cameraFramePipeline + AI-02 + camera mirroring", () => {
  const knee = /^(left|right)_knee_(closer|back)$/;
  const makeWorld = (kneeZ = 0) =>
    createDefaultSkeleton().map((p, i) => ({
      x: p.x - 0.5,
      y: p.y - 0.5,
      z: i === 25 || i === 26 ? kneeZ : 0,
      visibility: 1
    }));

  /** @param {import("../src/core/types.js").JointPoint[]} refLandmarks @param {boolean} mirrorCamera */
  function runFrames(refLandmarks, mirrorCamera) {
    const pipeline = createCameraFramePipeline();
    const ref = /** @type {import("../src/core/types.js").PoseReference} */ ({
      id: "vm-ref",
      name: "vm",
      source: "preset",
      category: "fullbody",
      framing: "full",
      imageDataUrl: "",
      aspect: 1,
      landmarks: refLandmarks,
      autoLandmarks: refLandmarks,
      worldLandmarks: makeWorld(0),
      autoDetected: true,
      createdAt: 1
    });
    /** @type {ReturnType<typeof pipeline.evaluateFrame> | null} */
    let res = null;
    for (let i = 0; i < 4; i += 1) {
      res = pipeline.evaluateFrame({
        ref,
        userLandmarks: createDefaultSkeleton(),
        userWorldLandmarks: makeWorld(0.3),
        videoAspect: 1,
        mirrorCamera,
        dtMs: 33,
        timestamp: 1000 + i * 33,
        streamReady: true,
        isTimerRunning: false,
        settings: normalizeSettings({
          threshold: 99,
          captureMode: "manual",
          engineProfile: "advanced"
        }),
        overlayTransform: createDefaultOverlayTransform(),
        runtime: {
          mpStatus: "gpu",
          mpMessage: "",
          cameraReady: true,
          cameraError: null,
          isRecordingPose: false,
          countdownSec: 0,
          holdMs: 0,
          shutterCooldownMs: 0
        }
      });
    }
    return /** @type {NonNullable<typeof res>} */ (res);
  }

  it.each([true, false])("applies the mask to 3D hints and penalty (mirrorCamera=%s)", (mirror) => {
    const full = runFrames(createDefaultSkeleton(), mirror);
    expect(full.hintId).toMatch(knee);
    expect(full.score).toBeLessThan(99);

    const portrait = runFrames(makePose(portraitPatch()), mirror);
    expect(portrait.hintId).toBe("hold");
    expect(portrait.hintId).not.toMatch(knee);
    expect(portrait.score).toBe(100);
    expect(portrait.trackingState).toBe("locked");
  });
});
