import { afterEach, describe, expect, it, vi } from "vitest";
import { createAnatomyValidator } from "../src/core/anatomyValidator.js";
import { cloneLandmarks, createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import { getState, setActiveReference } from "../src/state/store.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";

/**
 * Создаёт клон эталонного скелета с опциональными точечными правками.
 * @param {Record<number, Partial<import("../src/core/types.js").JointPoint>>} [overrides]
 * @returns {import("../src/core/types.js").JointPoint[]}
 */
function makePose(overrides = {}) {
  const pts = cloneLandmarks(createDefaultSkeleton());
  for (const [idxStr, patch] of Object.entries(overrides)) {
    const idx = Number(idxStr);
    pts[idx] = { ...pts[idx], ...patch };
  }
  return pts;
}

describe("anatomyValidator (pure DOM-free core)", () => {
  it("accepts a valid full-body pose and preserves original reference when nothing is masked", () => {
    const validator = createAnatomyValidator();
    const pose = makePose();
    const res = validator.validate(pose, 100, 4 / 3);

    expect(res.valid).toBe(true);
    expect(res.reasons).toEqual([]);
    expect(res.ghostJointsMasked).toEqual([]);
    expect(res.recovered).toBe(false);
    expect(res.landmarks).toBe(pose);
    expect(validator.filter(makePose(), 133, 4 / 3)).not.toBeNull();
  });

  it("supports partial framing (portrait / waist-up) without rejecting invisible lower body", () => {
    const validator = createAnatomyValidator();
    const waistUp = makePose({
      23: { visibility: 0 },
      24: { visibility: 0 },
      25: { visibility: 0 },
      26: { visibility: 0 },
      27: { visibility: 0 },
      28: { visibility: 0 }
    });
    const res = validator.validate(waistUp, 100, 3 / 4);
    expect(res.valid).toBe(true);
    expect(res.reasons).toEqual([]);
    expect(res.landmarks).not.toBeNull();
  });

  it("suppresses ghost limbs (broken kinematic chain and low-confidence out-of-frame endpoint) without mutating input", () => {
    const validator = createAnatomyValidator();
    const pose = makePose({
      13: { visibility: 0.1 }, // локоть скрыт -> кисть 15 призрачная
      15: { x: 0.9, y: 0.2, visibility: 0.9 },
      24: { visibility: 0.85 },
      26: { visibility: 0.5 },
      28: { x: 1.25, y: 1.2, visibility: 0.42 } // низкая достоверность за краем кадра
    });
    const origWristVis = pose[15].visibility;
    const origAnkleVis = pose[28].visibility;

    const res = validator.validate(pose, 100, 1);
    expect(res.valid).toBe(true);
    expect(res.ghostJointsMasked).toEqual(expect.arrayContaining([15, 28]));
    expect(res.landmarks).not.toBe(pose);
    expect(res.landmarks?.[15].visibility).toBe(0);
    expect(res.landmarks?.[28].visibility).toBe(0);
    expect(pose[15].visibility).toBe(origWristVis);
    expect(pose[28].visibility).toBe(origAnkleVis);
  });

  it("rejects null, empty, short arrays, NaN/Infinity and zero-length torso safely", () => {
    const validator = createAnatomyValidator();

    expect(validator.validate(null, 100).reasons).toEqual(["invalid_input"]);
    expect(validator.validate(undefined, 100).reasons).toEqual(["invalid_input"]);
    expect(validator.validate([], 100).reasons).toEqual(["invalid_input"]);
    expect(validator.validate(makePose().slice(0, 20), 100).reasons).toEqual(["invalid_input"]);

    const nanPose = makePose({ 11: { x: Number.NaN } });
    expect(validator.validate(nanPose, 100).reasons).toEqual(["non_finite_coords"]);

    const infPose = makePose({ 14: { visibility: Number.POSITIVE_INFINITY } });
    expect(validator.validate(infPose, 100).reasons).toEqual(["non_finite_coords"]);

    const collapsedTorso = makePose({
      11: { x: 0.5, y: 0.5 },
      12: { x: 0.5, y: 0.5 },
      23: { x: 0.5, y: 0.5 },
      24: { x: 0.5, y: 0.5 }
    });
    const collapsedRes = validator.validate(collapsedTorso, 100);
    expect(collapsedRes.valid).toBe(false);
    expect(collapsedRes.reasons).toEqual(["degenerate_scale"]);
  });

  it("rejects anomalous joint angles (hyper-folded elbow/knee and twisted bowtie torso)", () => {
    const validator = createAnatomyValidator();

    const foldedArm = makePose({
      11: { x: 0.6, y: 0.3 },
      13: { x: 0.6, y: 0.45 },
      15: { x: 0.602, y: 0.31 }
    });
    const foldedRes = validator.validate(foldedArm, 100, 1);
    expect(foldedRes.valid).toBe(false);
    expect(foldedRes.reasons).toContain("anomalous_angle");

    const bowtieTorso = makePose({
      11: { x: 0.6, y: 0.3 },
      12: { x: 0.4, y: 0.3 },
      23: { x: 0.43, y: 0.56 },
      24: { x: 0.57, y: 0.56 }
    });
    const bowtieRes = validator.validate(bowtieTorso, 200, 1);
    expect(bowtieRes.valid).toBe(false);
    expect(bowtieRes.reasons).toContain("anomalous_angle");
  });

  it("rejects implausible static bone proportions and sudden frame-to-frame bone jumps", () => {
    const validator = createAnatomyValidator();

    const giantArm = makePose({
      13: { x: 0.9, y: 0.45 },
      15: { x: 1.5, y: 0.65 }
    });
    const propRes = validator.validate(giantArm, 100, 1);
    expect(propRes.valid).toBe(false);
    expect(propRes.reasons).toContain("implausible_proportion");

    const normal = makePose();
    expect(validator.validate(normal, 100, 1).valid).toBe(true);

    // Отношение предплечья остаётся в статических границах, но резко прыгает > 2.4x за 1 кадр
    const shortForearm = makePose({ 15: { x: 0.665, y: 0.46 } });
    expect(validator.validate(shortForearm, 133, 1).reasons).toContain("bone_length_jump");
  });

  it("rejects sudden L/R limb swaps and joint teleportation across consecutive frames", () => {
    const validator = createAnatomyValidator();
    const base = makePose();
    expect(validator.validate(base, 1000, 1).valid).toBe(true);

    // Переброс левой и правой руки местами за один кадр (локти + кисти)
    const swappedArms = makePose({
      13: { x: base[14].x, y: base[14].y },
      14: { x: base[13].x, y: base[13].y },
      15: { x: base[16].x, y: base[16].y },
      16: { x: base[15].x, y: base[15].y }
    });
    const swapRes = validator.validate(swappedArms, 1033, 1);
    expect(swapRes.valid).toBe(false);
    expect(swapRes.reasons).toContain("lr_swap");

    // Телепортация правой кисти вверх (статически валидно, но резкий скачок относительно торса)
    const teleported = makePose({
      14: { x: 0.38, y: 0.18 },
      16: { x: 0.36, y: 0.06 }
    });
    const teleRes = validator.validate(teleported, 1066, 1);
    expect(teleRes.valid).toBe(false);
    expect(teleRes.reasons).toContain("joint_teleport");
  });

  it("recovers cleanly after explicit reset(), temporal gap > maxTemporalGapMs, or steady movement streak", () => {
    const validator = createAnatomyValidator({ maxTemporalGapMs: 600, recoveryStreak: 3 });

    expect(validator.validate(makePose(), 1000, 1).valid).toBe(true);

    // Сдвинутый человек / новая поднятая поза (вызывает телепорт от кадра на t=1000)
    const shiftedPose = makePose({
      13: { x: 0.62, y: 0.18 },
      15: { x: 0.64, y: 0.06 },
      14: { x: 0.38, y: 0.18 },
      16: { x: 0.36, y: 0.06 }
    });

    // 1. Первые 2 кадра нового движения ещё блокируются, но 3-й устойчивый кадр разблокирует
    expect(validator.validate(shiftedPose, 1033, 1).valid).toBe(false);
    expect(validator.validate(shiftedPose, 1066, 1).valid).toBe(false);
    const streakRes = validator.validate(shiftedPose, 1100, 1);
    expect(streakRes.valid).toBe(true);
    expect(streakRes.recovered).toBe(true);

    // 2. Пауза > maxTemporalGapMs автоматически сбрасывает старый якорь
    const backToNormal = makePose();
    const afterPause = validator.validate(backToNormal, 2000, 1);
    expect(afterPause.valid).toBe(true);
    expect(afterPause.recovered).toBe(false);

    // 3. Явный reset() немедленно принимает новый субъект
    validator.reset();
    const immediateNew = validator.validate(shiftedPose, 2033, 1);
    expect(immediateNew.valid).toBe(true);
  });
});

describe("cameraFrameProcessor Anatomy Validator integration & PRECACHE_URLS", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("drops impossible skeletons before evaluatePose and resets validator on clearDetectionState(true) / resetForSession()", () => {
    const st = getState();
    const savedRef = st.activeReference;
    setActiveReference(st.presets[0]);

    const validPose = makePose();
    const brokenAnglePose = makePose({
      11: { x: 0.6, y: 0.3 },
      13: { x: 0.6, y: 0.45 },
      15: { x: 0.601, y: 0.305 }
    });

    /** @type {import("../src/core/types.js").JointPoint[][]} */
    let currentCandidates = [validPose];
    vi.spyOn(mediapipeService, "detectPosesOnVideo").mockImplementation(() => currentCandidates);

    const ctx = {
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      arc: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      setLineDash: vi.fn()
    };
    const video = { videoWidth: 640, videoHeight: 480, readyState: 4, currentTime: 1 };
    const overlayCanvas = { width: 640, height: 480, getContext: () => ctx };
    const updateHud = vi.fn();
    const view = /** @type {any} */ ({
      video,
      overlayCanvas,
      updateHud,
      triggerFlash: vi.fn(),
      notifyMissingRuVoice: vi.fn()
    });

    const processor = createCameraFrameProcessor(view);

    processor.processFrame(16, 1000, true, true);
    expect(processor.getUserLandmarks()).toBe(validPose);

    // Анатомически невозможный кадр отбрасывается до evaluatePose
    video.currentTime = 2;
    currentCandidates = [brokenAnglePose];
    processor.processFrame(16, 1033, true, true);
    expect(processor.getUserLandmarks()).toBeNull();
    expect(processor.getLastScore()).toBe(0);
    expect(updateHud).toHaveBeenLastCalledWith(0, "Встань в кадр", 0, "waiting");

    // Резкая смена позы после сброса должна приниматься сразу
    processor.clearDetectionState(true);
    const nextValid = makePose({
      15: { x: 0.92, y: 0.38 },
      13: { x: 0.78, y: 0.34 }
    });
    video.currentTime = 3;
    currentCandidates = [nextValid];
    processor.processFrame(16, 1066, true, true);
    expect(processor.getUserLandmarks()).toBe(nextValid);

    processor.resetForSession();
    video.currentTime = 4;
    currentCandidates = [validPose];
    processor.processFrame(16, 1100, true, true);
    expect(processor.getUserLandmarks()).toBe(validPose);

    if (savedRef) setActiveReference(savedRef);
  });

  it("includes anatomyValidator.js in PRECACHE_URLS", () => {
    expect(PRECACHE_URLS).toContain("./src/core/anatomyValidator.js");
  });
});
