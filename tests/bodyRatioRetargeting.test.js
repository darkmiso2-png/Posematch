import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createBodyRatioRetargeter,
  createBodyRatioState
} from "../src/core/bodyRatioRetargeting.js";
import { createCameraFramePipeline } from "../src/core/cameraFramePipeline.js";
import { BONE_CONNECTIONS } from "../src/core/constants.js";
import { createDefaultOverlayTransform } from "../src/core/overlayTransformLogic.js";
import { evaluatePose } from "../src/core/poseEvaluator.js";
import { createDefaultSkeleton, getMirroredCopy, midpoint } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import { normalizeSettings } from "../src/core/settingsLogic.js";
import { computeVisibilityMask } from "../src/core/visibilityMasking.js";

/**
 * @param {import("../src/core/types.js").JointPoint[]} base
 * @param {{ sh?: number, hips?: number, torso?: number, head?: number, arm?: number, forearm?: number, thigh?: number, shin?: number }} s
 * @param {number} [aspectScale]
 */
function buildProportionalUser(base, s, aspectScale = 1) {
  const out = base.map((p) => ({ ...p }));
  const bHipMid = midpoint(base[23], base[24]);
  const bShMid = midpoint(base[11], base[12]);
  const move = (i, parent, bp, f) => {
    out[i].x = parent.x + ((base[i].x - bp.x) * f) / aspectScale;
    out[i].y = parent.y + (base[i].y - bp.y) * f;
  };
  move(23, bHipMid, bHipMid, s.hips ?? 1);
  move(24, bHipMid, bHipMid, s.hips ?? 1);
  const uShMid = {
    x: bHipMid.x + ((bShMid.x - bHipMid.x) * (s.torso ?? 1)) / aspectScale,
    y: bHipMid.y + (bShMid.y - bHipMid.y) * (s.torso ?? 1)
  };
  move(11, uShMid, bShMid, s.sh ?? 1);
  move(12, uShMid, bShMid, s.sh ?? 1);
  move(0, uShMid, bShMid, s.head ?? 1);
  /** @type {readonly [number, number, number | undefined][]} */
  const limbs = [
    [11, 13, s.arm],
    [13, 15, s.forearm],
    [12, 14, s.arm],
    [14, 16, s.forearm],
    [23, 25, s.thigh],
    [25, 27, s.shin],
    [24, 26, s.thigh],
    [26, 28, s.shin]
  ];
  for (const [p, c, k] of limbs) move(c, out[p], base[p], k ?? 1);
  return out;
}

/** @param {import("../src/core/types.js").JointPoint[]} lms @param {number} a @param {number} b @param {number} aspect */
const boneVec = (lms, a, b, aspect) => {
  const dx = (lms[b].x - lms[a].x) * aspect;
  const dy = lms[b].y - lms[a].y;
  return { len: Math.hypot(dx, dy), ang: Math.atan2(dy, dx) };
};

/** @param {import("../src/core/types.js").JointPoint[]} lms */
const expectAllFinite = (lms) => {
  for (const p of lms) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
};

/**
 * @param {import("../src/core/types.js").JointPoint[] | null} refLandmarks
 * @param {import("../src/core/types.js").JointPoint[] | null} userLandmarks
 * @param {Partial<import("../src/core/engineTypes.js").RetargetInput>} [extra]
 */
const retargetOnce = (refLandmarks, userLandmarks, extra = {}) =>
  createBodyRatioRetargeter({ emaAlpha: 1 }).retarget({
    refLandmarks,
    userLandmarks,
    refAspect: 1,
    videoAspect: 1,
    ...extra
  });

const makeRef = (lms, id = "ref-a") =>
  /** @type {import("../src/core/types.js").PoseReference} */ ({
    id,
    name: id,
    source: "preset",
    category: "fullbody",
    framing: "full",
    imageDataUrl: "",
    aspect: 1,
    landmarks: lms,
    autoLandmarks: lms,
    autoDetected: true,
    createdAt: 1000
  });

describe("bodyRatioRetargeting: architecture, DOM-free & budgets", () => {
  it("is strictly DOM-free, precached and within file line budgets", () => {
    const modSrc = readFileSync(resolve(process.cwd(), "src/core/bodyRatioRetargeting.js"), "utf8");
    expect(modSrc).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
    expect(modSrc).not.toMatch(/\.\.\/(ui|services|state)\//);
    expect(modSrc.split("\n").length).toBeLessThanOrEqual(250);
    expect(PRECACHE_URLS).toContain("./src/core/bodyRatioRetargeting.js");
    const pipeSrc = readFileSync(resolve(process.cwd(), "src/core/cameraFramePipeline.js"), "utf8");
    expect(pipeSrc.split("\n").length).toBeLessThanOrEqual(350);
    const init = createBodyRatioState();
    expect(init).toMatchObject({ initialized: false, anchor: "none" });
    expect(init.ratios.upperArm).toBe(1);
  });
});

describe("bodyRatioRetargeting: kinematic adaptation & angle preservation", () => {
  it("adapts bone lengths to user proportions and keeps bone angles", () => {
    const ref = createDefaultSkeleton();
    const refSnap = ref.map((p) => ({ ...p }));
    const user = buildProportionalUser(
      ref,
      { sh: 1.35, hips: 0.9, torso: 1, head: 1.2, arm: 1.35, forearm: 1.25, thigh: 1.3, shin: 1.2 },
      2
    );
    const res = retargetOnce(ref, user, { videoAspect: 2, refId: "stand" });
    expect(res.applied).toBe(true);
    expect(res.anchor).toBe("hips");
    expect(res.ratios.shoulders).toBeCloseTo(1.35, 3);
    expect(res.ratios.upperArm).toBeCloseTo(1.35, 3);
    expect(res.ratios.forearm).toBeCloseTo(1.25, 3);
    expect(res.ratios.thigh).toBeCloseTo(1.3, 3);
    expect(res.ratios.shin).toBeCloseTo(1.2, 3);
    expect(ref).toEqual(refSnap);
    for (const b of BONE_CONNECTIONS) {
      if (b.id === "left_torso" || b.id === "right_torso") continue;
      expect(
        Math.abs(boneVec(ref, b.a, b.b, 1).ang - boneVec(res.landmarks, b.a, b.b, 1).ang)
      ).toBeLessThan(1e-5);
    }
    const origSp = boneVec([midpoint(ref[23], ref[24]), midpoint(ref[11], ref[12])], 0, 1, 1).ang;
    const adaptSp = boneVec(
      [
        midpoint(res.landmarks[23], res.landmarks[24]),
        midpoint(res.landmarks[11], res.landmarks[12])
      ],
      0,
      1,
      1
    ).ang;
    expect(Math.abs(origSp - adaptSp)).toBeLessThan(1e-5);
    expect(boneVec(res.landmarks, 11, 13, 1).len).toBeCloseTo(
      boneVec(ref, 11, 13, 1).len * 1.35,
      4
    );
    expect(evaluatePose(user, res.landmarks, 2, 1).totalScore).toBe(100);
  });

  it("clamps extreme outlier ratios to [minRatio, maxRatio]", () => {
    const ref = createDefaultSkeleton();
    const res = retargetOnce(ref, buildProportionalUser(ref, { arm: 4, hips: 0.1 }));
    expect(res.ratios.upperArm).toBe(1.55);
    expect(res.ratios.hips).toBe(0.65);
  });
});

describe("bodyRatioRetargeting: portrait & waist-up anchor switching", () => {
  it("switches root anchor to shoulders on portrait frames and skips hidden segments without NaN", () => {
    const ref = createDefaultSkeleton();
    for (const i of [13, 14, 15, 16, 23, 24, 25, 26, 27, 28])
      ref[i] = { x: 0.5, y: 1.25, z: 0, visibility: 0.1 };
    const user = buildProportionalUser(createDefaultSkeleton(), { sh: 1, head: 1.4 });
    for (const i of [23, 24, 25, 26, 27, 28]) user[i].visibility = 0;
    const mask = computeVisibilityMask(ref, { framing: "closeup" });
    const res = retargetOnce(ref, user, { visibilityMask: mask, refId: "portrait" });
    expect(res.applied).toBe(true);
    expect(res.anchor).toBe("shoulders");
    expect(res.ratios.headNeck).toBeCloseTo(1.4, 3);
    expectAllFinite(res.landmarks);
    expect(evaluatePose(user, res.landmarks, 1, 1, "closeup", 80, mask).totalScore).toBe(100);
  });

  it("adapts upper body in waist-up frames when knees/ankles are out of view", () => {
    const ref = createDefaultSkeleton();
    for (const i of [25, 26, 27, 28]) ref[i] = { x: 0.5, y: 1.35, z: 0, visibility: 0.1 };
    const user = buildProportionalUser(createDefaultSkeleton(), { arm: 1.3, forearm: 1.2 });
    for (const i of [25, 26, 27, 28]) user[i].visibility = 0;
    const mask = computeVisibilityMask(ref, { framing: "waist" });
    const res = retargetOnce(ref, user, { visibilityMask: mask, refId: "waist" });
    expect(res.applied).toBe(true);
    expect(res.anchor).toBe("hips");
    expect(res.ratios.upperArm).toBeCloseTo(1.3, 3);
    expectAllFinite(res.landmarks);
    expect(evaluatePose(user, res.landmarks, 1, 1, "waist", 80, mask).totalScore).toBe(100);
  });
});

describe("bodyRatioRetargeting: EMA smoothing, state resets & pipeline integration", () => {
  it("smooths ratio updates with EMA and resets cleanly on pose switch or person loss", () => {
    const ref = createDefaultSkeleton();
    const user = buildProportionalUser(ref, { arm: 1.5 });
    const rt = createBodyRatioRetargeter({ emaAlpha: 0.2 });
    const args = { refLandmarks: ref, userLandmarks: user, refAspect: 1, videoAspect: 1 };
    expect(rt.retarget({ ...args, refId: "p1" }).ratios.upperArm).toBeCloseTo(1.1, 5);
    expect(rt.retarget({ ...args, refId: "p1" }).ratios.upperArm).toBeCloseTo(1.18, 5);
    expect(rt.retarget({ ...args, userLandmarks: ref, refId: "p2" }).ratios.upperArm).toBeCloseTo(
      1,
      5
    );
    rt.retarget({ ...args, refId: "p2" });
    const lost = rt.retarget({ ...args, userLandmarks: null, refId: "p2" });
    expect(lost.applied).toBe(false);
    expect(rt.getState().initialized).toBe(false);
    expect(rt.getState().ratios.upperArm).toBe(1);
  });

  it("integrates into cameraFramePipeline without regressing waiting/detected/reset states", () => {
    const pipeline = createCameraFramePipeline();
    const refLms = createDefaultSkeleton();
    const wideUser = buildProportionalUser(refLms, { sh: 1.4, arm: 1.35 });
    const base = {
      ref: makeRef(refLms, "pipe-ref"),
      userWorldLandmarks: null,
      videoAspect: 1,
      mirrorCamera: false,
      dtMs: 33,
      streamReady: true,
      isTimerRunning: false,
      settings: {
        ...normalizeSettings(null),
        mirrorRef: false,
        captureMode: /** @type {const} */ ("manual")
      },
      overlayTransform: createDefaultOverlayTransform(),
      runtime: {
        mpStatus: /** @type {const} */ ("gpu"),
        mpMessage: "",
        cameraReady: true,
        cameraError: null,
        isRecordingPose: false,
        countdownSec: 0,
        holdMs: 0,
        shutterCooldownMs: 0
      }
    };
    const d1 = pipeline.evaluateFrame({ ...base, userLandmarks: wideUser, timestamp: 100 });
    const d1Span = boneVec(d1.refLms || [], 11, 12, 1).len;
    const origSpan = boneVec(refLms, 11, 12, 1).len;
    expect(d1.mode).toBe("detected");
    expect(d1Span).toBeGreaterThan(origSpan);
    const d2 = pipeline.evaluateFrame({ ...base, userLandmarks: wideUser, timestamp: 133 });
    expect(boneVec(d2.refLms || [], 11, 12, 1).len).toBeGreaterThan(d1Span);
    const wait = pipeline.evaluateFrame({ ...base, userLandmarks: null, timestamp: 166 });
    expect(wait.mode).toBe("waiting");
    expect(boneVec(wait.refLms || [], 11, 12, 1).len).toBeCloseTo(origSpan, 5);
  });
});

describe("bodyRatioRetargeting: degenerate inputs & mirror invariance", () => {
  it("falls back safely to original refLandmarks on degenerate/zero-length/NaN inputs", () => {
    const ref = createDefaultSkeleton();
    const zeroSh = ref.map((p) => ({ ...p }));
    zeroSh[11] = { ...zeroSh[12] };
    zeroSh[23].visibility = 0;
    zeroSh[24].visibility = 0;
    expect(retargetOnce(ref, zeroSh).applied).toBe(false);

    const collapsed = ref.map((p) => ({ ...p }));
    collapsed[11] = { ...collapsed[12] };
    collapsed[23] = { ...collapsed[12] };
    collapsed[24] = { ...collapsed[12] };
    expect(retargetOnce(ref, collapsed).applied).toBe(false);

    const nanRes = retargetOnce(
      ref,
      ref.map((p) => ({ ...p, x: Number.NaN }))
    );
    expect(nanRes.applied).toBe(false);
    expect(nanRes.landmarks).toBe(ref);
    expect(retargetOnce(ref, ref, { refAspect: 0, videoAspect: -1 }).applied).toBe(false);

    const noForearm = buildProportionalUser(ref, { arm: 1.3 });
    noForearm[15] = { ...noForearm[13] };
    noForearm[16] = { ...noForearm[14] };
    const partial = retargetOnce(ref, noForearm);
    expect(partial.applied).toBe(true);
    expect(partial.ratios.upperArm).toBeCloseTo(1.3, 3);
    expectAllFinite(partial.landmarks);
  });

  it("is invariant to mirrorRef and mirrorCamera transformations", () => {
    const ref = createDefaultSkeleton();
    const user = buildProportionalUser(ref, { sh: 1.25, arm: 1.3, thigh: 1.2 });
    const d = retargetOnce(ref, user);
    const mRef = retargetOnce(getMirroredCopy(ref), user);
    const both = retargetOnce(getMirroredCopy(ref), getMirroredCopy(user));
    for (const k of /** @type {(keyof typeof d.ratios)[]} */ (Object.keys(d.ratios))) {
      expect(mRef.ratios[k]).toBeCloseTo(d.ratios[k], 9);
      expect(both.ratios[k]).toBeCloseTo(d.ratios[k], 9);
    }
    const expMir = getMirroredCopy(d.landmarks);
    for (let i = 0; i < expMir.length; i += 1) {
      expect(mRef.landmarks[i].x).toBeCloseTo(expMir[i].x, 5);
      expect(mRef.landmarks[i].y).toBeCloseTo(expMir[i].y, 5);
    }
  });
});
