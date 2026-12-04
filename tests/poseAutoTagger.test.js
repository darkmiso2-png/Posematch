import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCameraFramePipeline } from "../src/core/cameraFramePipeline.js";
import { EDITABLE_JOINTS, FRAMING_LABELS } from "../src/core/constants.js";
import { detectBlackBorderCrop, remapCroppedLandmarks } from "../src/core/imageBorderCropLogic.js";
import {
  OVERLAY_SCALE_MAX,
  OVERLAY_SCALE_MIN,
  createDefaultOverlayTransform
} from "../src/core/overlayTransformLogic.js";
import { computeTargetPointsPx, createSmoothingState } from "../src/core/poseAlignment.js";
import {
  TARGET_PORTRAIT_ASPECT,
  adaptLandmarksToAspect,
  autoTagPose
} from "../src/core/poseAutoTagger.js";
import { buildFullPose, cloneLandmarks, createDefaultSkeleton } from "../src/core/poseMath.js";
import { parseImportedPosesJson } from "../src/core/poseTransferLogic.js";
import { PRESET_DEFINITIONS } from "../src/core/presetData.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import { normalizeSettings } from "../src/core/settingsLogic.js";
import { computeVisibilityMask } from "../src/core/visibilityMasking.js";
import { prepareBorderCroppedSource } from "../src/services/imagePreprocessService.js";
import {
  deleteSavedCalibration,
  getState,
  importSharedPose,
  openCalibrationDraft
} from "../src/state/store.js";
import { enrichPoseWithAutoTags } from "../src/state/storeHelpers.js";

const mockForVisionTasks = vi.fn();
const mockCreateFromOptions = vi.fn();
vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { forVisionTasks: (...a) => mockForVisionTasks(...a) },
  PoseLandmarker: { createFromOptions: (...a) => mockCreateFromOptions(...a) }
}));

/** @param {number} w @param {number} h @param {{ top?: number, bottom?: number, left?: number, right?: number }} [b] */
function makeRgba(w, h, b = {}) {
  const { top = 0, bottom = 0, left = 0, right = 0 } = b;
  const buf = new Uint8ClampedArray(w * h * 4).fill(8);
  for (let i = 3; i < buf.length; i += 4) buf[i] = 255;
  for (let y = top; y < h - bottom; y += 1) {
    for (let x = left; x < w - right; x += 1) {
      const i = (y * w + x) * 4;
      buf[i] = (190 + ((x + y) % 35)) % 255;
      buf[i + 1] = 150;
      buf[i + 2] = 210;
    }
  }
  return buf;
}

/** @param {Uint8ClampedArray} rgba @param {number} w @param {number} h */
function installCanvasMock(rgba, w, h) {
  /** @type {Array<{ width: number, height: number }>} */
  const canvases = [];
  const ctx = new Proxy(
    { getImageData: () => ({ data: rgba, width: w, height: h }) },
    { get: (t, k) => (k in t ? t[/** @type {keyof typeof t} */ (k)] : () => {}) }
  );
  vi.stubGlobal("document", {
    createElement: (tag) => {
      if (tag !== "canvas") return {};
      const c = { width: 0, height: 0, getContext: () => ctx };
      canvases.push(c);
      return c;
    }
  });
  return canvases;
}

/** @param {import("../src/core/types.js").JointPoint[]} lms @param {number} a @param {number} b @param {number} asp */
const boneVec = (lms, a, b, asp) => ({
  len: Math.hypot((lms[b].x - lms[a].x) * asp, lms[b].y - lms[a].y),
  ang: Math.atan2(lms[b].y - lms[a].y, (lms[b].x - lms[a].x) * asp)
});

/** @param {Partial<import("../src/core/types.js").PoseReference>} [ov] @returns {import("../src/core/types.js").PoseReference} */
const makeRef = (ov = {}) => {
  const lms = createDefaultSkeleton();
  return {
    ...getState().presets[0],
    id: "t",
    source: "upload",
    category: "saved",
    framing: undefined,
    framingLabel: undefined,
    photoPosition: undefined,
    aspect: 0.75,
    landmarks: lms,
    autoLandmarks: lms,
    ...ov
  };
};

/** @param {import("../src/core/types.js").PoseReference} ref */
const evalWideFrame = (ref) =>
  createCameraFramePipeline().evaluateFrame({
    ref,
    userLandmarks: createDefaultSkeleton(),
    userWorldLandmarks: null,
    videoAspect: TARGET_PORTRAIT_ASPECT,
    mirrorCamera: false,
    dtMs: 33,
    timestamp: 1000,
    streamReady: true,
    isTimerRunning: false,
    overlayTransform: createDefaultOverlayTransform(),
    settings: { ...normalizeSettings(null), mirrorRef: false, captureMode: "manual" },
    runtime: { ...getState().runtime, mpStatus: "gpu", cameraReady: true }
  });

afterEach(() => vi.unstubAllGlobals());

describe("AI-37 + AI-03 + AI-35: architecture, DOM-free & budgets", () => {
  it("keeps core modules DOM-free, precached and within strict line budgets", () => {
    for (const file of ["imageBorderCropLogic.js", "poseAutoTagger.js"]) {
      const src = readFileSync(resolve(process.cwd(), "src/core", file), "utf8");
      expect(src).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
      expect(src).not.toMatch(/\.\.\/(ui|services|state)\//);
      expect(PRECACHE_URLS).toContain(`./src/core/${file}`);
    }
    const lines = (/** @type {string} */ p) =>
      readFileSync(resolve(process.cwd(), p), "utf8").split("\n").length;
    expect(lines("src/core/poseAutoTagger.js")).toBeLessThanOrEqual(240);
    expect(lines("src/services/mediapipeService.js")).toBeLessThanOrEqual(350);
    expect(lines("src/core/cameraFramePipeline.js")).toBeLessThanOrEqual(350);
  });
});

describe("AI-35: black border auto-crop & landmark remapping", () => {
  it("detects letterbox/pillarbox borders and remaps landmarks accurately", () => {
    const lb = detectBlackBorderCrop(makeRgba(100, 100, { top: 20, bottom: 20 }), 100, 100);
    expect(lb).toMatchObject({ hasBorders: true, sx: 0, sy: 20, sw: 100, sh: 60 });
    expect([lb.normY, lb.normH]).toEqual([expect.closeTo(0.2, 6), expect.closeTo(0.6, 6)]);
    expect(
      detectBlackBorderCrop(makeRgba(100, 100, { left: 15, right: 15 }), 100, 100)
    ).toMatchObject({ hasBorders: true, sx: 15, sy: 0, sw: 70, sh: 100 });
    const raw = createDefaultSkeleton(),
      snap = cloneLandmarks(raw),
      mapped = remapCroppedLandmarks(raw, lb);
    expect(raw).toEqual(snap);
    expect([mapped[0].x, mapped[0].y, mapped[28].y]).toEqual([
      expect.closeTo(raw[0].x, 6),
      expect.closeTo(0.2 + raw[0].y * 0.6, 6),
      expect.closeTo(0.2 + raw[28].y * 0.6, 6)
    ]);
  });

  it("skips borderless frames and falls back safely on all-black/tiny frames", () => {
    const clean = makeRgba(100, 100);
    expect(detectBlackBorderCrop(clean, 100, 100).hasBorders).toBe(false);
    const allBlack = new Uint8ClampedArray(100 * 100 * 4).fill(0);
    for (let i = 3; i < allBlack.length; i += 4) allBlack[i] = 255;
    const blackRes = detectBlackBorderCrop(allBlack, 100, 100);
    expect(blackRes).toMatchObject({ hasBorders: false, sw: 100, sh: 100 });
    expect(Number.isFinite(blackRes.normW)).toBe(true);
    expect(detectBlackBorderCrop(null, 0, 0).hasBorders).toBe(false);
    expect(detectBlackBorderCrop(new Uint8ClampedArray(12), 2, 2).hasBorders).toBe(false);
    const canvases = installCanvasMock(clean, 100, 100);
    const img = /** @type {any} */ ({ naturalWidth: 100, naturalHeight: 100 });
    const prep = prepareBorderCroppedSource(img);
    expect([
      prep.source === img,
      prep.crop === null,
      canvases.every((c) => c.width === 0 && c.height === 0)
    ]).toEqual([true, true, true]);
  });

  it("integrates border crop into detectPoseOnImage, remaps landmarks and releases canvases", async () => {
    vi.resetModules();
    const canvases = installCanvasMock(makeRgba(128, 160, { top: 32, bottom: 32 }), 128, 160);
    const croppedPose = createDefaultSkeleton();
    const liteDetect = vi.fn().mockReturnValue({
      landmarks: [croppedPose],
      worldLandmarks: [[{ x: 0.1, y: -0.2, z: -0.05, visibility: 0.9 }]]
    });
    mockForVisionTasks.mockReset().mockResolvedValue({ wasm: true });
    mockCreateFromOptions.mockReset().mockResolvedValue({
      setOptions: vi.fn().mockResolvedValue(undefined),
      detect: liteDetect,
      detectForVideo: vi.fn()
    });
    const mp = await import("../src/services/mediapipeService.js");
    await mp.initPoseLandmarker(() => {});
    const img = /** @type {any} */ ({ naturalWidth: 400, naturalHeight: 500 });
    const detected = await mp.detectPoseOnImage(img);
    expect(liteDetect).toHaveBeenCalledTimes(1);
    expect(liteDetect.mock.calls[0][0]).not.toBe(img);
    expect(detected?.[0].y).toBeCloseTo(0.2 + croppedPose[0].y * 0.6, 5);
    expect(mp.getWorldLandmarksForPose(detected)?.[0].z).toBeCloseTo(-0.05, 5);
    expect(canvases.every((c) => c.width === 0 && c.height === 0)).toBe(true);
  });
});

describe("AI-03: pose auto-tagging by 33 landmarks", () => {
  it("detects framing (full, waist, closeup/portrait) for presets and synthetic skeletons", () => {
    const full = autoTagPose(createDefaultSkeleton(), { width: 900, height: 1600 });
    expect(full).toMatchObject({
      framing: "full",
      framingTag: "full",
      framingLabel: FRAMING_LABELS.full,
      stance: "standing",
      viewAngle: "front",
      isValid: true
    });
    expect(full.tags).toEqual(["full", "standing", "front"]);
    const waist = createDefaultSkeleton();
    for (const i of [25, 26, 27, 28]) waist[i].visibility = 0;
    expect(autoTagPose(waist).framing).toBe("waist");
    const portrait = buildFullPose({ 0: [0.5, 0.28, 1], 11: [0.34, 0.62, 1], 12: [0.66, 0.62, 1] });
    expect(autoTagPose(portrait)).toMatchObject({ framing: "closeup", framingTag: "portrait" });
    expect(autoTagPose(portrait).tags).toContain("portrait");
    const chair = PRESET_DEFINITIONS.find((p) => p.id === "chair-sit");
    const closeup = PRESET_DEFINITIONS.find((p) => p.id === "closeup-portrait");
    expect(autoTagPose(chair?.landmarks)).toMatchObject({ framing: "waist", stance: "sitting" });
    expect(autoTagPose(closeup?.landmarks).framing).toBe("closeup");
  });

  it("detects profile/back viewAngles and handles degenerate/empty landmarks safely", () => {
    const pPts = {
      0: [0.51, 0.16],
      11: [0.5, 0.3],
      12: [0.53, 0.31],
      23: [0.5, 0.56],
      24: [0.53, 0.56]
    };
    expect(autoTagPose(buildFullPose(/** @type {any} */ (pPts))).viewAngle).toBe("profile");
    const back = createDefaultSkeleton();
    [back[11].x, back[12].x, back[0].visibility] = [0.38, 0.62, 0.1];
    expect(autoTagPose(back).viewAngle).toBe("back");
    const nanSkel = createDefaultSkeleton().map((p) => ({ ...p, x: Number.NaN }));
    for (const bad of [null, undefined, [], nanSkel]) {
      expect(autoTagPose(/** @type {any} */ (bad))).toMatchObject({
        isValid: false,
        framing: "full"
      });
    }
  });
});

describe("AI-37: AspectFramingAdapter (16:9 / 1:1 -> 9:16) & pipeline integration", () => {
  it("preserves bone angles without stretching on 16:9 and 1:1 and centers off-center poses", () => {
    const offCenter = createDefaultSkeleton().map((p) => ({ ...p, x: Math.min(1, p.x + 0.18) }));
    const wide = adaptLandmarksToAspect(offCenter, 16 / 9, TARGET_PORTRAIT_ASPECT);
    expect(wide.applied).toBe(true);
    expect(wide.fitScale).toBeGreaterThanOrEqual(OVERLAY_SCALE_MIN);
    expect(wide.fitScale).toBeLessThanOrEqual(OVERLAY_SCALE_MAX);
    expect(wide.recommendedTransform.scale).toBeCloseTo(wide.fitScale, 2);
    expect(wide.photoPosition).not.toBe("50% 50%");
    const tgt = TARGET_PORTRAIT_ASPECT;
    for (const [a, b] of [
      [11, 23],
      [11, 13]
    ]) {
      expect(boneVec(wide.landmarks, a, b, tgt).ang).toBeCloseTo(
        boneVec(offCenter, a, b, 16 / 9).ang,
        4
      );
    }
    expect(
      boneVec(wide.landmarks, 11, 13, tgt).len / boneVec(wide.landmarks, 11, 23, tgt).len
    ).toBeCloseTo(
      boneVec(offCenter, 11, 13, 16 / 9).len / boneVec(offCenter, 11, 23, 16 / 9).len,
      4
    );
    const sq = adaptLandmarksToAspect(createDefaultSkeleton(), 1, tgt);
    expect(sq.applied).toBe(true);
    expect(boneVec(sq.landmarks, 12, 14, tgt).ang).toBeCloseTo(
      boneVec(createDefaultSkeleton(), 12, 14, 1).ang,
      4
    );
    expect(adaptLandmarksToAspect(createDefaultSkeleton(), tgt).applied).toBe(false);
    expect(adaptLandmarksToAspect([], 16 / 9).applied).toBe(false);
  });

  it("clips extreme wide limbs for VisibilityMask without NaN and integrates into pipeline & alignment", () => {
    const wideArms = createDefaultSkeleton();
    for (const [i, x] of [
      [13, 0.9],
      [15, 0.98],
      [14, 0.1],
      [16, 0.02]
    ]) {
      wideArms[i] = { x, y: 0.32, z: 0, visibility: 1 };
    }
    const adapted = adaptLandmarksToAspect(wideArms, 16 / 9, TARGET_PORTRAIT_ASPECT);
    expect(adapted.clippedJoints).toEqual(expect.arrayContaining([15, 16]));
    const mask = computeVisibilityMask(adapted.landmarks);
    expect([mask.isValid, mask.activeJoints.has(15), mask.activeJoints.has(16)]).toEqual([
      true,
      false,
      false
    ]);
    const res = evalWideFrame(
      makeRef({ aspect: 16 / 9, landmarks: wideArms, autoLandmarks: wideArms })
    );
    expect([
      res.mode,
      Number.isFinite(res.score),
      res.evaluation?.segResults.has("left_forearm")
    ]).toEqual(["detected", true, false]);
    const pts = computeTargetPointsPx(
      wideArms,
      null,
      360,
      640,
      16 / 9,
      false,
      createSmoothingState()
    );
    for (const idx of EDITABLE_JOINTS) expect(Number.isFinite(pts[idx].x)).toBe(true);
  });

  it("auto-fills framing and photoPosition on pose import without overwriting manual framing", () => {
    const storeMap = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (k) => storeMap.get(k) ?? null,
      setItem: (k, v) => storeMap.set(k, String(v)),
      removeItem: (k) => storeMap.delete(k)
    });
    const portrait = buildFullPose({ 0: [0.5, 0.25, 1], 11: [0.3, 0.55, 1], 12: [0.7, 0.55, 1] });
    openCalibrationDraft(makeRef({ framing: "full", aspect: 16 / 9, landmarks: portrait }));
    expect(getState().draftCalibration).toMatchObject({
      framing: "closeup",
      framingLabel: FRAMING_LABELS.closeup
    });
    expect(
      enrichPoseWithAutoTags(makeRef({ source: "custom", framing: "full", landmarks: portrait }))
        .framing
    ).toBe("full");
    const json = JSON.stringify({
      app: "Pozy",
      poses: [{ id: "imp-1", title: "Imp", landmarks: portrait }]
    });
    expect(parseImportedPosesJson(json, [])?.poses[0].framing).toBe("closeup");
    const impRes = importSharedPose(
      makeRef({ id: "qr-auto-1", source: "custom", aspect: 1, landmarks: portrait })
    );
    expect(impRes.ok).toBe(true);
    if (impRes.ok) {
      expect(impRes.pose.framing).toBe("closeup");
      deleteSavedCalibration(impRes.pose.id);
    }
  });
});
