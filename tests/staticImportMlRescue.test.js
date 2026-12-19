import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LR_SWAP_PAIRS } from "../src/core/constants.js";
import {
  mergeFlipTtaLandmarks,
  mergeFlipTtaWorldLandmarks,
  shouldRunFlipTta,
  unflipLandmarks,
  unflipWorldLandmarks
} from "../src/core/flipTtaLogic.js";
import {
  computePoseBboxMetrics,
  isClumpedPose,
  isPoseValidForStaticImage,
  scoreSweepCandidate,
  selectBestSweepCandidate
} from "../src/core/orientationSweepLogic.js";
import { cloneLandmarks, createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  ALPHA_RESCUE_BG,
  buildHorizontallyFlippedCanvas,
  buildPreprocessedPaddedCanvas,
  buildRotatedPreprocessedCanvas,
  prepareBorderCroppedSource,
  releaseCanvas
} from "../src/services/imagePreprocessService.js";

const mockForVisionTasks = vi.fn();
const mockCreateFromOptions = vi.fn();
vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { forVisionTasks: (...a) => mockForVisionTasks(...a) },
  PoseLandmarker: { createFromOptions: (...a) => mockCreateFromOptions(...a) }
}));

/** @template T */
const deferred = () => {
  /** @type {(v: T) => void} */
  let resolve = () => {};
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

/** @param {import("../src/core/types.js").JointPoint[]} lms @param {number} sx @param {number} sy */
const scalePose = (lms, sx, sy) =>
  lms.map((p) => ({ ...p, x: 0.5 + (p.x - 0.5) * sx, y: 0.5 + (p.y - 0.5) * sy }));

/** @param {import("../src/core/types.js").JointPoint[]} lms @param {0 | 90 | 180 | 270} angle */
const rotateForward = (lms, angle) =>
  lms.map((p) => {
    if (angle === 90) return { ...p, x: 1 - p.y, y: p.x };
    if (angle === 180) return { ...p, x: 1 - p.x, y: 1 - p.y };
    if (angle === 270) return { ...p, x: p.y, y: 1 - p.x };
    return { ...p };
  });

/** @param {Array<{ width: number, height: number }>} cs */
const allZero = (cs) => cs.every((c) => c.width === 0 && c.height === 0);

/** @param {0 | 90 | 180 | 270} angleDeg @param {import("../src/core/types.js").JointPoint[]} landmarks */
const cand = (angleDeg, landmarks) => ({ angleDeg, shadowBoosted: false, landmarks });

/** @param {{ probeRgba?: (w: number, h: number) => Uint8ClampedArray, throwOnDraw?: boolean }} [cfg] */
function installCanvasRecorder(cfg = {}) {
  /** @type {Array<{ width: number, height: number, fills: string[], transforms: string[], flipped: boolean }>} */
  const canvases = [];
  let getImageDataCount = 0;
  vi.stubGlobal("document", {
    createElement: (tag) => {
      if (tag !== "canvas") return {};
      const rec = {
        width: 0,
        height: 0,
        fills: /** @type {string[]} */ ([]),
        transforms: /** @type {string[]} */ ([]),
        flipped: false
      };
      const ctx = {
        fillStyle: "",
        filter: "",
        fillRect: () => rec.fills.push(ctx.fillStyle),
        save: () => {},
        restore: () => {},
        translate: (/** @type {number} */ x, /** @type {number} */ y) =>
          rec.transforms.push(`T(${x},${y})`),
        rotate: (/** @type {number} */ r) => rec.transforms.push(`R(${r.toFixed(2)})`),
        scale: (/** @type {number} */ x, /** @type {number} */ y) => {
          rec.transforms.push(`S(${x},${y})`);
          if (x === -1 && y === 1) rec.flipped = true;
        },
        drawImage: () => {
          if (cfg.throwOnDraw) throw new Error("drawImage fail");
        },
        getImageData: (_x, _y, w, h) => {
          getImageDataCount += 1;
          if (cfg.probeRgba) return { data: cfg.probeRgba(w, h) };
          const data = new Uint8ClampedArray(w * h * 4).fill(180);
          for (let i = 3; i < data.length; i += 4) data[i] = 255;
          return { data };
        },
        putImageData: () => {}
      };
      const canvas = Object.assign(rec, { getContext: () => ctx });
      canvases.push(canvas);
      return canvas;
    }
  });
  return { canvases, getImageDataCount: () => getImageDataCount };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Wave A ML Rescue architecture, DOM-free & line budgets", () => {
  it("keeps core modules DOM-free, no @ts-ignore and all worker-ml files within strict budgets", () => {
    for (const rel of ["src/core/orientationSweepLogic.js", "src/core/flipTtaLogic.js"]) {
      const src = readFileSync(resolve(process.cwd(), rel), "utf8");
      expect(src).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
      expect(src).not.toMatch(/\.\.\/(ui|services|state)\//);
    }
    /** @type {readonly [string, number][]} */
    const limits = [
      ["src/core/orientationSweepLogic.js", 310],
      ["src/core/flipTtaLogic.js", 190],
      ["src/services/imagePreprocessService.js", 310],
      ["src/services/mediapipeImageService.js", 280],
      ["src/services/mediapipeService.js", 350],
      ["tests/staticImportMlRescue.test.js", 400]
    ];
    for (const [rel, max] of limits) {
      const src = readFileSync(resolve(process.cwd(), rel), "utf8");
      expect(src.trimEnd().split("\n").length).toBeLessThanOrEqual(max);
      if (rel.startsWith("src/")) expect(src).not.toContain("@ts-ignore");
    }
  });
});

describe("BUG-69: aspect-aware anti-clump & multiplicative sweep scoring", () => {
  it("flags micro-clumps and collapsed torso/arm clumps, keeps narrow & wide 960x536 poses", () => {
    const base = createDefaultSkeleton();
    const micro = scalePose(base, 0.36, 0.36).map((p) => ({ ...p, visibility: 0.99 }));
    expect(computePoseBboxMetrics(micro, 0.75)).toMatchObject({
      isMicroClump: true,
      isClumped: true
    });
    expect(isPoseValidForStaticImage(micro, 0.75)).toBe(false);

    const col = scalePose(base, 0.72, 0.56);
    const pts = [
      11, 0.44, 0.46, 12, 0.56, 0.46, 13, 0.43, 0.48, 14, 0.57, 0.48, 15, 0.44, 0.5, 16, 0.56, 0.5,
      23, 0.46, 0.52, 24, 0.54, 0.52
    ];
    for (let k = 0; k < pts.length; k += 3)
      col[pts[k]] = { x: pts[k + 1], y: pts[k + 2], z: 0, visibility: 0.95 };
    const m = computePoseBboxMetrics(col, 0.75);
    expect(m.bboxArea < 0.2 && m.maxSpan >= 0.35 && m.hasCollapsedSegments).toBe(true);
    expect(isPoseValidForStaticImage(col, 0.75)).toBe(false);

    const narrow = scalePose(base, 0.45, 1.0);
    const wide = scalePose(base, 0.45, 0.98);
    expect(computePoseBboxMetrics(narrow, 0.75).bboxArea).toBeLessThan(0.15);
    expect(isClumpedPose(narrow, 0.75)).toBe(false);
    expect(isPoseValidForStaticImage(narrow, 0.75)).toBe(true);
    expect(isClumpedPose(wide, 960 / 536)).toBe(false);
    expect(isPoseValidForStaticImage(wide, 960 / 536)).toBe(true);
  });

  it("scores 90/180/270 valid poses strictly higher than 0deg clumps and rescues 90deg via sweep", async () => {
    const valid = createDefaultSkeleton().map((p) => ({ ...p, visibility: 0.78 }));
    const clump = scalePose(createDefaultSkeleton(), 0.35, 0.35).map((p) => ({
      ...p,
      visibility: 0.99
    }));
    for (const angle of /** @type {const} */ ([90, 180, 270])) {
      const best = selectBestSweepCandidate(
        [cand(0, clump), cand(angle, rotateForward(valid, angle))],
        0.75
      );
      expect([best?.angleDeg, best?.anatomyValid]).toEqual([angle, true]);
    }
    const sm = scoreSweepCandidate(cand(0, scalePose(valid, 0.5, 0.95)), 0.75);
    const lg = scoreSweepCandidate(cand(0, valid), 0.75);
    expect((lg?.score ?? 0) > (sm?.score ?? 0)).toBe(true);

    vi.resetModules();
    const { canvases } = installCanvasRecorder();
    const full = createDefaultSkeleton();
    const rot90 = rotateForward(full, 90);
    const lite = {
      setOptions: vi.fn().mockResolvedValue(undefined),
      detect: vi.fn(() => ({ landmarks: [clump] })),
      detectForVideo: vi.fn()
    };
    const heavy = vi.fn((s) => ({
      landmarks: [s?.width === 640 && s?.height === 480 ? rot90 : clump],
      worldLandmarks: []
    }));
    mockForVisionTasks.mockReset().mockResolvedValue({ wasm: true });
    mockCreateFromOptions
      .mockReset()
      .mockImplementation(async (_v, o) => (o.runningMode === "VIDEO" ? lite : { detect: heavy }));
    const mp = await import("../src/services/mediapipeService.js");
    await mp.initPoseLandmarker(() => {});
    const rescued = await mp.detectPoseOnImage(
      /** @type {any} */ ({ naturalWidth: 480, naturalHeight: 640 })
    );
    expect([isClumpedPose(rescued, 0.75), allZero(canvases)]).toEqual([false, true]);
    expect(rescued?.[0].x).toBeCloseTo(full[0].x, 5);
    expect(rescued?.[0].y).toBeCloseTo(full[0].y, 5);
  });
});

describe("AI-44: #9E9E9E alpha-canvas rescue & canvas cleanup", () => {
  it("composites transparent PNG/WebP onto #9E9E9E before border detection with 1 getImageData and 0x0 cleanup", () => {
    const { canvases, getImageDataCount } = installCanvasRecorder({
      probeRgba: (w, h) => {
        const buf = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y += 1) {
          for (let x = 0; x < w; x += 1) {
            const idx = (y * w + x) * 4;
            const on = x > w * 0.25 && x < w * 0.75 && y > h * 0.2 && y < h * 0.8;
            buf[idx] = buf[idx + 1] = buf[idx + 2] = on ? 15 : 0;
            buf[idx + 3] = on ? 255 : 0;
          }
        }
        return buf;
      }
    });
    const img = /** @type {any} */ ({ naturalWidth: 600, naturalHeight: 800 });
    const prep = prepareBorderCroppedSource(img);
    expect([getImageDataCount(), prep.source !== img, prep.crop === null]).toEqual([1, true, true]);
    expect([canvases[0].width, canvases[1].fills.includes(ALPHA_RESCUE_BG)]).toEqual([0, true]);
    prep.cleanup();
    expect(allZero(canvases)).toBe(true);
  });

  it("uses #9E9E9E in padded, rotated and flipped canvases and releases 0x0 on throw", () => {
    const img = /** @type {any} */ ({ naturalWidth: 300, naturalHeight: 400 });
    const rec = installCanvasRecorder();
    const pad = buildPreprocessedPaddedCanvas(img);
    const rot = buildRotatedPreprocessedCanvas(img, 90);
    const flp = buildHorizontallyFlippedCanvas(img);
    expect(rec.canvases.slice(0, 3).every((c) => c.fills.includes(ALPHA_RESCUE_BG))).toBe(true);
    expect(rec.canvases[2].transforms).toEqual(["T(300,0)", "S(-1,1)"]);
    [pad?.canvas, rot, flp].forEach(releaseCanvas);
    expect(allZero(rec.canvases)).toBe(true);
    const errRec = installCanvasRecorder({ throwOnDraw: true });
    expect(buildPreprocessedPaddedCanvas(img)).toBeNull();
    expect(buildRotatedPreprocessedCanvas(img, 180)).toBeNull();
    expect(buildHorizontallyFlippedCanvas(img)).toBeNull();
    expect(allZero(errRec.canvases)).toBe(true);
  });
});

describe("AI-43: Flip TTA math, consensus merge, queue serialization & VIDEO isolation", () => {
  it("unflips 2D (1-x) and 3D (-x) with LR_SWAP_PAIRS as an involution without mutating input", () => {
    const pose = createDefaultSkeleton().map((p, i) => ({
      ...p,
      x: Math.min(0.95, Math.max(0.05, p.x + (i % 3) * 0.01)),
      z: (i - 10) * 0.02,
      visibility: 0.4 + (i % 6) * 0.1
    }));
    const snap = cloneLandmarks(pose);
    const uf = unflipLandmarks(pose);
    expect(pose).toEqual(snap);
    expect(uf[0].x).toBeCloseTo(1 - pose[0].x, 6);
    for (const [a, b] of LR_SWAP_PAIRS) {
      expect(uf[a].x).toBeCloseTo(1 - pose[b].x, 6);
      expect(uf[b].x).toBeCloseTo(1 - pose[a].x, 6);
    }
    const rt = unflipLandmarks(uf);
    for (let i = 0; i < pose.length; i += 1) expect(rt[i].x).toBeCloseTo(pose[i].x, 6);
    const world = Array.from({ length: 33 }, (_, i) => ({
      x: (i - 16) * 0.03,
      y: -0.2,
      z: 0.05,
      visibility: 0.9
    }));
    const uw = unflipWorldLandmarks(world);
    expect(uw?.[11].x).toBeCloseTo(-world[12].x, 6);
    expect(uw?.[12].x).toBeCloseTo(-world[11].x, 6);
    expect(unflipWorldLandmarks(uw)?.[11].x).toBeCloseTo(world[11].x, 6);
  });

  it("evaluates shouldRunFlipTta and merges with visibility weights, outlier guard (>0.25) and AI-34 fallback", () => {
    const crisp = createDefaultSkeleton();
    const lowVis = cloneLandmarks(crisp);
    lowVis[13].visibility = 0.55;
    lowVis[15].visibility = 0.5;
    expect(shouldRunFlipTta(crisp, { aspect: 0.75 })).toBe(false);
    expect(shouldRunFlipTta(crisp, { force: true, aspect: 0.75 })).toBe(true);
    expect(shouldRunFlipTta(lowVis, { aspect: 0.75 })).toBe(true);

    const [orig, flipped] = [cloneLandmarks(crisp), cloneLandmarks(crisp)];
    orig[13] = { x: 0.64, y: 0.43, z: -0.1, visibility: 0.9 };
    flipped[13] = { x: 0.73, y: 0.43, z: -0.2, visibility: 0.45 };
    orig[14] = { x: 0.34, y: 0.43, z: 0, visibility: 0.9 };
    flipped[14] = { x: 0.42, y: 0.43, z: 0, visibility: 0.1 };
    orig[15] = { x: 0.68, y: 0.56, z: 0, visibility: 0.92 };
    flipped[15] = { x: 0.3, y: 0.56, z: 0, visibility: 0.45 };

    const res = mergeFlipTtaLandmarks(orig, flipped, 0.75);
    expect([res.source, res.anatomyValid, res.outlierJoints.includes(15)]).toEqual([
      "merged",
      true,
      true
    ]);
    expect(res.landmarks?.[13].x).toBeCloseTo((0.64 * 0.9 + 0.73 * 0.45) / 1.35, 5);
    expect(res.landmarks?.[14].x).toBeCloseTo(0.34, 5);
    expect(res.landmarks?.[15].x).toBeCloseTo(0.68, 5);

    const wOrig = Array.from({ length: 33 }, () => ({ x: 0.2, y: 0.1, z: -0.1, visibility: 0.9 }));
    const wFlip = Array.from({ length: 33 }, () => ({
      x: 0.35,
      y: 0.1,
      z: -0.1,
      visibility: 0.45
    }));
    wFlip[15] = { x: -0.25, y: 0.1, z: 0.1, visibility: 0.4 };
    const wMerged = mergeFlipTtaWorldLandmarks(wOrig, wFlip, res.outlierJoints);
    expect(wMerged?.[13].x).toBeCloseTo((0.2 * 0.9 + 0.35 * 0.45) / 1.35, 5);
    expect(wMerged?.[15].x).toBeCloseTo(0.2, 5);
    expect(mergeFlipTtaLandmarks(scalePose(crisp, 0.3, 0.3), crisp, 0.75)).toMatchObject({
      source: "flipped",
      anatomyValid: true
    });
  });

  it("loads Heavy outside mediapipeOpQueue, serializes Heavy+FlipTTA inside queue, runs 0 Flip TTA in VIDEO & preserves vi.spyOn", async () => {
    vi.resetModules();
    const { canvases } = installCanvasRecorder();
    const heavyGate = deferred();
    const setOpts = /** @type {Array<Record<string, unknown>>} */ ([]);
    let busyDuringDetect = false;
    const base = createDefaultSkeleton();
    const origHeavy = cloneLandmarks(base);
    origHeavy[13] = { x: 0.64, y: 0.43, z: 0, visibility: 0.8 };
    const flpIn = unflipLandmarks(
      cloneLandmarks(base).map((p, i) =>
        i === 13 ? { x: 0.72, y: 0.43, z: 0, visibility: 0.8 } : p
      )
    );
    const lite = {
      detectForVideo: vi.fn(() => ({ landmarks: [base] })),
      detect: vi.fn(),
      setOptions: vi.fn(async (o) => setOpts.push(o))
    };
    /** @type {any} */
    let mpRef = null;
    const video = /** @type {any} */ ({ readyState: 4, videoWidth: 720, videoHeight: 1280 });
    const heavyDetect = vi.fn((src) => {
      if (mpRef && mpRef.detectPosesOnVideo(video, 500).length === 0) busyDuringDetect = true;
      return { landmarks: [src?.flipped ? flpIn : origHeavy], worldLandmarks: [] };
    });
    mockForVisionTasks.mockReset().mockResolvedValue({ wasm: true });
    mockCreateFromOptions
      .mockReset()
      .mockImplementation(async (_v, o) => (o.runningMode === "VIDEO" ? lite : heavyGate.promise));

    const mp = await import("../src/services/mediapipeService.js");
    mpRef = mp;
    await mp.initPoseLandmarker(() => {});
    const img = /** @type {any} */ ({ naturalWidth: 480, naturalHeight: 640 });
    const pImg = mp.detectPoseOnImage(img, { forceHeavy: true, enableFlipTta: true });
    await Promise.resolve();
    await Promise.resolve();
    expect(mp.detectPosesOnVideo(video, 100)).toHaveLength(1);
    await mp.setVideoEngineProfile("advanced");
    expect(setOpts.some((o) => o.numPoses === 3)).toBe(true);

    heavyGate.resolve({ detect: heavyDetect });
    const detected = await pImg;
    expect([heavyDetect.mock.calls.length, busyDuringDetect, allZero(canvases)]).toEqual([
      2,
      true,
      true
    ]);
    expect(detected?.[13].x).toBeCloseTo(0.68, 4);
    const beforeVideo = canvases.length;
    expect([mp.detectPosesOnVideo(video, 900).length, canvases.length]).toEqual([1, beforeVideo]);

    heavyDetect.mockClear();
    expect(
      await mp.detectPoseOnImage(img, { forceHeavy: true, enableFlipTta: false })
    ).toHaveLength(33);
    expect(heavyDetect).toHaveBeenCalledTimes(1);
    const spy = vi.spyOn(mp, "detectPoseOnImage").mockResolvedValueOnce(null);
    expect([await mp.detectPoseOnImage(img), spy.mock.calls.length]).toEqual([null, 1]);
  });
});
