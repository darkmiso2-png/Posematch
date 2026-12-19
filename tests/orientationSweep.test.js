import { afterEach, describe, expect, it, vi } from "vitest";
import { EDITABLE_JOINTS } from "../src/core/constants.js";
import {
  applyShadowBoostToRgba,
  buildShadowBoostLut,
  scoreSweepCandidate,
  selectBestSweepCandidate,
  unrotateLandmarks,
  unrotateWorldLandmarks
} from "../src/core/orientationSweepLogic.js";
import { cloneLandmarks, createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import {
  buildRotatedPreprocessedCanvas,
  runOrientationSweepFallback
} from "../src/services/imagePreprocessService.js";

const mockForVisionTasks = vi.fn();
const mockCreateFromOptions = vi.fn();

vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: {
    forVisionTasks: (...args) => mockForVisionTasks(...args)
  },
  PoseLandmarker: {
    createFromOptions: (...args) => mockCreateFromOptions(...args)
  }
}));

/**
 * Прямой поворот [0..1] по часовой стрелке для имитации детекции на повёрнутом холсте.
 * @param {import("../src/core/types.js").JointPoint[]} lms
 * @param {0 | 90 | 180 | 270} angle
 */
function rotateForward(lms, angle) {
  return lms.map((p) => {
    if (angle === 90) return { ...p, x: 1 - p.y, y: p.x };
    if (angle === 180) return { ...p, x: 1 - p.x, y: 1 - p.y };
    if (angle === 270) return { ...p, x: p.y, y: 1 - p.x };
    return { ...p };
  });
}

/**
 * Создаёт анатомически сломанный скелет (короткий торс и перекрещённые плечи/таз).
 * @param {number} [visibility]
 */
function createBrokenPose(visibility = 0.99) {
  const pose = createDefaultSkeleton();
  for (const idx of EDITABLE_JOINTS) pose[idx].visibility = visibility;
  pose[11] = { x: 0.7, y: 0.5, z: 0, visibility };
  pose[12] = { x: 0.3, y: 0.5, z: 0, visibility };
  pose[23] = { x: 0.3, y: 0.52, z: 0, visibility };
  pose[24] = { x: 0.7, y: 0.52, z: 0, visibility };
  return pose;
}

/** Мок document.createElement("canvas") с отслеживанием созданных холстов. */
function installCanvasDomMock() {
  /** @type {Array<{ width: number, height: number, angleTag?: number, shadowTag?: boolean }>} */
  const createdCanvases = [];
  const getImageDataCalls = [];
  const putImageDataCalls = [];

  vi.stubGlobal("document", {
    createElement: (tag) => {
      if (tag !== "canvas") return {};
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({
          fillStyle: "",
          filter: "",
          fillRect: () => {},
          save: () => {},
          restore: () => {},
          translate: () => {},
          rotate: () => {},
          scale: () => {},
          drawImage: () => {},
          getImageData: (_x, _y, w, h) => {
            getImageDataCalls.push({ w, h });
            const data = new Uint8ClampedArray(w * h * 4).fill(32);
            for (let i = 3; i < data.length; i += 4) data[i] = 255;
            return { data };
          },
          putImageData: (imgData) => {
            putImageDataCalls.push(imgData);
          }
        })
      };
      createdCanvases.push(canvas);
      return canvas;
    }
  });

  return { createdCanvases, getImageDataCalls, putImageDataCalls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("orientationSweepLogic (AI-33)", () => {
  it("reverses 0/90/180/270 rotations back to [0..1] while preserving z and visibility", () => {
    const original = createDefaultSkeleton().map((pt, idx) => ({
      ...pt,
      z: (idx - 16) * 0.01,
      visibility: idx % 2 === 0 ? 0.92 : 0.61
    }));
    const snapshot = cloneLandmarks(original);

    for (const angle of /** @type {const} */ ([0, 90, 180, 270])) {
      const rotated = rotateForward(original, angle);
      const restored = unrotateLandmarks(rotated, angle);
      expect(restored).toHaveLength(original.length);
      for (let i = 0; i < original.length; i++) {
        expect(restored[i].x).toBeCloseTo(original[i].x, 6);
        expect(restored[i].y).toBeCloseTo(original[i].y, 6);
        expect(restored[i].z).toBeCloseTo(original[i].z ?? 0, 6);
        expect(restored[i].visibility).toBeCloseTo(original[i].visibility ?? 1, 6);
      }
    }
    expect(original).toEqual(snapshot);

    const world = [{ x: 0.25, y: -0.4, z: -0.15, visibility: 0.88 }];
    const worldRot90 = [{ x: 0.4, y: 0.25, z: -0.15, visibility: 0.88 }];
    const worldRestored = unrotateWorldLandmarks(worldRot90, 90);
    expect(worldRestored?.[0].x).toBeCloseTo(world[0].x, 6);
    expect(worldRestored?.[0].y).toBeCloseTo(world[0].y, 6);
    expect(worldRestored?.[0].z).toBeCloseTo(-0.15, 6);
  });

  it("clamps non-finite and out-of-range coords safely", () => {
    const out = unrotateLandmarks([{ x: Number.NaN, y: 1.4, z: Number.NaN, visibility: 1.8 }], 0);
    expect(out[0]).toEqual({ x: 0.5, y: 1, z: 0, visibility: 1 });
  });

  it("prioritizes anatomically valid skeleton and highest visibility", () => {
    const brokenAtZero = createBrokenPose(0.99);
    const validMid = createDefaultSkeleton().map((p) => ({ ...p, visibility: 0.6 }));
    const validHigh = createDefaultSkeleton().map((p) => ({ ...p, visibility: 0.94 }));

    const best = selectBestSweepCandidate(
      [
        { angleDeg: 0, shadowBoosted: false, landmarks: brokenAtZero },
        { angleDeg: 90, shadowBoosted: false, landmarks: rotateForward(validMid, 90) },
        { angleDeg: 270, shadowBoosted: true, landmarks: rotateForward(validHigh, 270) }
      ],
      3 / 4
    );

    expect(best?.anatomyValid).toBe(true);
    expect(best?.angleDeg).toBe(270);
    expect(best?.landmarks[0].x).toBeCloseTo(validHigh[0].x, 6);
    expect(best?.landmarks[0].y).toBeCloseTo(validHigh[0].y, 6);
    expect(scoreSweepCandidate({ angleDeg: 0, shadowBoosted: false, landmarks: [] })).toBeNull();
    expect(selectBestSweepCandidate([])).toBeNull();
  });

  it("applies Shadow Boost without NaN, preserves alpha, and clamps RGB to [0..255]", () => {
    const lut = buildShadowBoostLut();
    expect(lut).toHaveLength(256);
    expect(lut[20]).toBeGreaterThan(50);
    expect(lut[255]).toBe(255);

    const rgba = [12, 64, 250, 123, Number.NaN, -15, 999, 0];
    applyShadowBoostToRgba(rgba);
    expect(rgba[0]).toBeGreaterThan(12);
    expect(rgba[1]).toBeGreaterThan(64);
    expect(rgba[3]).toBe(123);
    expect(rgba[4]).toBe(lut[0]);
    expect(rgba[5]).toBe(lut[0]);
    expect(rgba[6]).toBe(lut[255]);
    expect(rgba[7]).toBe(0);
    expect(rgba.every((v) => Number.isFinite(v) && v >= 0 && v <= 255)).toBe(true);
  });
});

describe("imagePreprocessService & mediapipeService AI-33 integration", () => {
  it("swaps canvas dimensions for 90/270 rotations and releases canvases on throw or empty sweep", () => {
    const { createdCanvases, getImageDataCalls, putImageDataCalls } = installCanvasDomMock();
    const img = /** @type {any} */ ({ naturalWidth: 400, naturalHeight: 800 });

    const c90 = buildRotatedPreprocessedCanvas(img, 90, { shadowBoost: true });
    expect(c90?.width).toBe(800);
    expect(c90?.height).toBe(400);
    expect(getImageDataCalls).toHaveLength(1);
    expect(putImageDataCalls).toHaveLength(1);

    expect(() =>
      runOrientationSweepFallback(img, () => {
        throw new Error("detect crash");
      })
    ).toThrow("detect crash");
    expect(createdCanvases.slice(1).every((c) => c.width === 0 && c.height === 0)).toBe(true);

    const empty = runOrientationSweepFallback(img, () => ({ landmarks: [] }));
    expect(empty).toBeNull();
    expect(createdCanvases.slice(1).every((c) => c.width === 0 && c.height === 0)).toBe(true);
  });

  it("skips Orientation Sweep and Shadow Boost on fast path when Lite succeeds with valid pose", async () => {
    vi.resetModules();
    const { createdCanvases } = installCanvasDomMock();
    const validPose = createDefaultSkeleton();
    const liteDetect = vi.fn().mockReturnValue({ landmarks: [validPose], worldLandmarks: [] });
    const liteInst = {
      setOptions: vi.fn().mockResolvedValue(undefined),
      detect: liteDetect,
      detectForVideo: vi.fn()
    };

    mockForVisionTasks.mockReset().mockResolvedValue({ wasm: true });
    mockCreateFromOptions.mockReset().mockResolvedValue(liteInst);

    const mp = await import("../src/services/mediapipeService.js");
    await mp.initPoseLandmarker(() => {});
    const img = /** @type {any} */ ({ naturalWidth: 480, naturalHeight: 640 });
    const res = await mp.detectPoseOnImage(img);

    expect(res).not.toBeNull();
    expect(res?.[0].x).toBeCloseTo(validPose[0].x, 6);
    expect(mockCreateFromOptions).toHaveBeenCalledTimes(1);
    expect(liteDetect).toHaveBeenCalledWith(img);
    expect(createdCanvases.every((c) => c.width === 0 && c.height === 0)).toBe(true);
  });

  it("falls back lazily to Orientation Sweep + Shadow Boost, unrotates 90deg pose and returns null when empty", async () => {
    vi.resetModules();
    const { createdCanvases, getImageDataCalls } = installCanvasDomMock();
    const validPose = createDefaultSkeleton();
    const validWorld = [{ x: 0.1, y: -0.2, z: -0.05, visibility: 0.9 }];
    const rotated90 = rotateForward(validPose, 90);
    const rotatedWorld90 = [{ x: 0.2, y: 0.1, z: -0.05, visibility: 0.9 }];

    const liteInst = {
      setOptions: vi.fn().mockResolvedValue(undefined),
      detect: vi.fn().mockReturnValue({ landmarks: [createBrokenPose(0.9)] }),
      detectForVideo: vi.fn()
    };
    const heavyDetect = vi.fn((source) => {
      // 90° холст для фото 480x640 имеет размеры 640x480
      if (source && source.width === 640 && source.height === 480) {
        return { landmarks: [rotated90], worldLandmarks: [rotatedWorld90] };
      }
      return { landmarks: [] };
    });

    mockForVisionTasks.mockReset().mockResolvedValue({ wasm: true });
    mockCreateFromOptions.mockReset().mockImplementation(async (_v, opts) => {
      if (opts.runningMode === "VIDEO") return liteInst;
      return { detect: heavyDetect };
    });

    const mp = await import("../src/services/mediapipeService.js");
    await mp.initPoseLandmarker(() => {});
    const img = /** @type {any} */ ({ naturalWidth: 480, naturalHeight: 640 });
    const recovered = await mp.detectPoseOnImage(img);

    expect(recovered).not.toBeNull();
    expect(recovered?.[0].x).toBeCloseTo(validPose[0].x, 6);
    expect(recovered?.[0].y).toBeCloseTo(validPose[0].y, 6);
    expect(getImageDataCalls.length).toBeGreaterThanOrEqual(1);
    const world = mp.getWorldLandmarksForPose(recovered);
    expect(world?.[0].x).toBeCloseTo(validWorld[0].x, 6);
    expect(world?.[0].y).toBeCloseTo(validWorld[0].y, 6);
    expect(createdCanvases.every((c) => c.width === 0 && c.height === 0)).toBe(true);

    // Вырожденный случай: ни базовая цепь, ни sweep ничего не находят -> null без утечек
    liteInst.detect.mockReturnValue({ landmarks: [] });
    heavyDetect.mockReturnValue({ landmarks: [] });
    const nothing = await mp.detectPoseOnImage(img);
    expect(nothing).toBeNull();
    expect(createdCanvases.every((c) => c.width === 0 && c.height === 0)).toBe(true);
  });

  it("registers AI-33 modules in PRECACHE_URLS", () => {
    expect(PRECACHE_URLS).toContain("./src/core/orientationSweepLogic.js");
    expect(PRECACHE_URLS).toContain("./src/services/imagePreprocessService.js");
  });
});
