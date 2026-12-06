import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cloneLandmarks, createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import {
  DEFAULT_PREROTATE_HYSTERESIS_DEG,
  angularDistanceDeg,
  createPreRotateAngleState,
  normalizePreRotateAngle,
  selectPreRotateAngle,
  unrotateVideoPoses
} from "../src/core/videoPreRotateLogic.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import { createVideoPreRotateService } from "../src/services/videoPreRotateService.js";
import { getState, setActiveReference, updateSettings } from "../src/state/store.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";

/** @param {import("../src/core/types.js").JointPoint[]} pts @param {0 | 90 | 180 | 270} angle @param {boolean} [norm] */
function rotateForward(pts, angle, norm = true) {
  const s = norm ? 1 : 0;
  return pts.map((p) => {
    if (angle === 90) return { ...p, x: s - p.y, y: p.x };
    if (angle === 180) return { ...p, x: s - p.x, y: s - p.y };
    if (angle === 270) return { ...p, x: p.y, y: s - p.x };
    return { ...p };
  });
}

/** @param {number} cx @param {number} cy @param {number} [scale] */
function makePerson(cx, cy, scale = 1) {
  return createDefaultSkeleton().map((pt, idx) => ({
    x: cx + (pt.x - 0.5) * scale,
    y: cy + (pt.y - 0.5) * scale,
    z: (idx - 16) * 0.01,
    visibility: 0.92
  }));
}

function createCanvasTracker() {
  /** @type {Array<{ width: number, height: number, videoWidth?: number, videoHeight?: number, readyState?: number, drawCalls: number }>} */
  const canvases = [];
  const noop = vi.fn();
  const createCanvas = vi.fn(() => {
    const ctx = {
      save: noop,
      restore: noop,
      translate: noop,
      rotate: noop,
      drawImage: vi.fn(() => {
        c.drawCalls += 1;
      })
    };
    const c = { width: 0, height: 0, drawCalls: 0, getContext: vi.fn(() => ctx) };
    canvases.push(c);
    return /** @type {any} */ (c);
  });
  return { canvases, createCanvas };
}

function makeMockCtx() {
  const n = vi.fn();
  return {
    clearRect: n,
    save: n,
    restore: n,
    beginPath: n,
    moveTo: n,
    lineTo: n,
    arc: n,
    stroke: n,
    fill: n,
    setLineDash: n
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("videoPreRotateLogic (2.6 DOM-free core)", () => {
  it("is strictly DOM-free, within line budgets, and registered in PRECACHE_URLS", () => {
    const logicSrc = readFileSync(
      resolve(process.cwd(), "src/core/videoPreRotateLogic.js"),
      "utf8"
    );
    const serviceSrc = readFileSync(
      resolve(process.cwd(), "src/services/videoPreRotateService.js"),
      "utf8"
    );
    const testSrc = readFileSync(resolve(process.cwd(), "tests/videoPreRotate.test.js"), "utf8");
    expect(logicSrc).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
    expect(logicSrc).not.toMatch(/\.\.\/(ui|services|state)\//);
    expect(logicSrc.split(/\r?\n/).length).toBeLessThanOrEqual(180);
    expect(serviceSrc.split(/\r?\n/).length).toBeLessThanOrEqual(160);
    expect(testSrc.split(/\r?\n/).length).toBeLessThanOrEqual(350);
    expect(PRECACHE_URLS).toContain("./src/core/videoPreRotateLogic.js");
    expect(PRECACHE_URLS).toContain("./src/services/videoPreRotateService.js");
  });

  it("normalizes angles, computes angular distance, and falls back to 0° on null/NaN", () => {
    expect(DEFAULT_PREROTATE_HYSTERESIS_DEG).toBe(10);
    expect([
      normalizePreRotateAngle(90),
      normalizePreRotateAngle(-90),
      normalizePreRotateAngle(NaN)
    ]).toEqual([90, 270, 0]);
    expect([angularDistanceDeg(175, -175), angularDistanceDeg(NaN, 90)]).toEqual([10, 0]);
    expect([
      selectPreRotateAngle(null, 90),
      selectPreRotateAngle(undefined, 180),
      selectPreRotateAngle(NaN, 270),
      selectPreRotateAngle(Infinity, 90)
    ]).toEqual([0, 0, 0, 0]);
  });

  it("applies hysteresis around ±45°/±135° boundaries and supports invertRoll for front camera", () => {
    const state = createPreRotateAngleState({ hysteresisDeg: 10 });
    expect(state.getAngle()).toBe(0);
    expect([state.update(43), state.update(47), state.update(54)]).toEqual([0, 0, 0]);
    expect([
      state.update(58),
      state.update(47),
      state.update(43),
      state.update(133),
      state.update(137)
    ]).toEqual([90, 90, 90, 90, 90]);
    expect([state.update(150), state.update(-176), state.update(34)]).toEqual([180, 180, 0]);
    state.reset();
    expect(state.getAngle()).toBe(0);
    expect([
      selectPreRotateAngle(90, 0, { invertRoll: true }),
      selectPreRotateAngle(-90, 0, { invertRoll: true }),
      selectPreRotateAngle(180, 0, { invertRoll: true })
    ]).toEqual([270, 90, 180]);
  });

  it("unrotates multi-pose arrays (numPoses = 3) and worldLandmarks for 90°/180°/270° and keeps fast path on 0°", () => {
    const origPoses = [
      makePerson(0.5, 0.5, 0.9),
      makePerson(0.22, 0.55, 0.45),
      makePerson(0.8, 0.48, 0.4)
    ];
    const worlds = [
      [{ x: 0.21, y: -0.42, z: -0.11, visibility: 0.95 }],
      [{ x: -0.15, y: 0.3, z: 0.04, visibility: 0.77 }],
      [{ x: 0.05, y: -0.12, z: 0.02, visibility: 0.63 }]
    ];
    const fast = unrotateVideoPoses(
      origPoses,
      0,
      (p) => worlds[origPoses.indexOf(/** @type {any} */ (p))] ?? null
    );
    expect(fast.poses).toBe(origPoses);
    expect(fast.resolveWorldLandmarks(origPoses[1])).toBe(worlds[1]);

    for (const angle of /** @type {const} */ ([90, 180, 270])) {
      const rotPoses = origPoses.map((p) => rotateForward(p, angle, true));
      const rotWorlds = worlds.map((w) => rotateForward(w, angle, false));
      const snapshot = rotPoses.map((p) => cloneLandmarks(p));
      const res = unrotateVideoPoses(
        rotPoses,
        angle,
        (pose) => rotWorlds[rotPoses.indexOf(/** @type {any} */ (pose))] ?? null
      );

      expect(rotPoses).toEqual(snapshot);
      expect(res.poses).toHaveLength(3);
      for (const [idx, orig] of origPoses.entries()) {
        const restored = res.poses[idx];
        for (let j = 0; j < orig.length; j += 1) {
          expect(restored[j].x).toBeCloseTo(orig[j].x, 6);
          expect(restored[j].y).toBeCloseTo(orig[j].y, 6);
          expect(restored[j].z).toBeCloseTo(orig[j].z ?? 0, 6);
          expect(restored[j].visibility).toBeCloseTo(orig[j].visibility ?? 1, 6);
          expect(
            restored[j].x >= 0 && restored[j].x <= 1 && restored[j].y >= 0 && restored[j].y <= 1
          ).toBe(true);
        }
        const rw = res.resolveWorldLandmarks(restored);
        expect(rw?.[0].x).toBeCloseTo(worlds[idx][0].x, 6);
        expect(rw?.[0].y).toBeCloseTo(worlds[idx][0].y, 6);
        expect(rw?.[0].z).toBeCloseTo(worlds[idx][0].z, 6);
      }
      expect(res.resolveWorldLandmarks(null)).toBeNull();
    }
    expect(unrotateVideoPoses([], 90, null).poses).toEqual([]);
  });
});

describe("videoPreRotateService & cameraFrameProcessor integration", () => {
  it("uses fast path on 0°, reuses offscreen canvas on 90°/180°/270°, and zeros canvas on dispose()", () => {
    const tracker = createCanvasTracker();
    let onOrientation =
      /** @type {((r: { angleDeg: number, isLevel: boolean, hasData: boolean }) => void) | null} */ (
        null
      );
    let active = false;
    const service = createVideoPreRotateService({
      createCanvas: tracker.createCanvas,
      createOrientation: ({ onChange }) => {
        onOrientation = onChange;
        return {
          start: () => {
            active = true;
          },
          stop: () => {
            active = false;
          },
          isActive: () => active
        };
      }
    });

    const video = /** @type {any} */ ({ videoWidth: 720, videoHeight: 1280, readyState: 4 });
    expect(service.prepareFrame(video, { facingMode: "environment" })).toEqual({
      source: video,
      angleDeg: 0,
      rotated: false
    });
    expect(tracker.createCanvas).not.toHaveBeenCalled();

    service.setRollDeg(47);
    expect(service.prepareFrame(video, { facingMode: "environment" }).rotated).toBe(false);
    expect(tracker.createCanvas).not.toHaveBeenCalled();

    onOrientation?.({ angleDeg: 90, isLevel: false, hasData: true });
    const p90a = service.prepareFrame(video, { facingMode: "environment" });
    expect(p90a).toMatchObject({ angleDeg: 90, rotated: true });
    expect(tracker.createCanvas).toHaveBeenCalledTimes(1);
    expect(tracker.canvases[0]).toMatchObject({
      width: 1280,
      height: 720,
      videoWidth: 1280,
      videoHeight: 720,
      readyState: 4
    });

    expect(service.prepareFrame(video, { facingMode: "environment" }).source).toBe(p90a.source);
    expect(tracker.canvases[0].drawCalls).toBe(2);

    service.setRollDeg(0);
    expect(service.prepareFrame(video, { facingMode: "environment" })).toEqual({
      source: video,
      angleDeg: 0,
      rotated: false
    });
    expect(tracker.canvases[0].drawCalls).toBe(2);

    service.dispose();
    expect([active, service.getAngleDeg(), service.hasAllocatedCanvas()]).toEqual([
      false,
      0,
      false
    ]);
    expect(tracker.canvases[0]).toMatchObject({
      width: 0,
      height: 0,
      videoWidth: 0,
      readyState: 0
    });
  });

  it("handles missing 2d context or zero video dimensions safely without throwing", () => {
    const noCtx = createVideoPreRotateService({
      autoStartOrientation: false,
      createCanvas: () => /** @type {any} */ ({ width: 10, height: 10, getContext: () => null })
    });
    const video = /** @type {any} */ ({ videoWidth: 640, videoHeight: 480, readyState: 4 });
    expect(noCtx.prepareFrame(video, { rollDeg: 90 })).toEqual({
      source: video,
      angleDeg: 0,
      rotated: false
    });
    expect(noCtx.hasAllocatedCanvas()).toBe(false);
    const zero = /** @type {any} */ ({ videoWidth: 0, videoHeight: 0, readyState: 0 });
    expect(noCtx.prepareFrame(zero, { rollDeg: 90 })).toEqual({
      source: zero,
      angleDeg: 0,
      rotated: false
    });
  });

  it("integrates with cameraFrameProcessor, Subject Lock (3 poses), worldLandmarks and mirrorFrontCamera", () => {
    const st = getState();
    const [savedRef, savedProfile] = [st.activeReference, st.settings.engineProfile];
    updateSettings({ engineProfile: "advanced" });
    setActiveReference(st.presets[0]);
    const tracker = createCanvasTracker();
    const preRotateService = createVideoPreRotateService({
      autoStartOrientation: false,
      createCanvas: tracker.createCanvas
    });
    preRotateService.setRollDeg(90);

    const main = makePerson(0.5, 0.5, 0.9);
    const worldMain = [{ x: 0.2, y: -0.35, z: -0.08, visibility: 0.95 }];
    const rotMain = rotateForward(main, 270, true);
    const rotWorld = rotateForward(worldMain, 270, false);
    const detectSpy = vi
      .spyOn(mediapipeService, "detectPosesOnVideo")
      .mockReturnValue([
        rotateForward(makePerson(0.14, 0.52, 0.4), 270, true),
        rotMain,
        rotateForward(makePerson(0.86, 0.52, 0.4), 270, true)
      ]);
    vi.spyOn(mediapipeService, "getWorldLandmarksForPose").mockImplementation((pose) =>
      pose === rotMain ? rotWorld : null
    );

    const video = /** @type {any} */ ({
      videoWidth: 480,
      videoHeight: 640,
      readyState: 4,
      currentTime: 1
    });
    const view = /** @type {any} */ ({
      video,
      overlayCanvas: { width: 480, height: 640, getContext: () => makeMockCtx() },
      updateHud: vi.fn()
    });
    const processor = createCameraFrameProcessor(view, {
      getFacingMode: () => "user",
      preRotateService
    });

    processor.processFrame(16, 1000, true, true);
    expect(detectSpy).toHaveBeenCalledWith(tracker.canvases[0], expect.any(Number));
    expect(preRotateService.getAngleDeg()).toBe(270);
    expect(processor.getUserLandmarks()?.[0].x).toBeCloseTo(main[0].x, 5);
    expect(processor.getUserLandmarks()?.[0].y).toBeCloseTo(main[0].y, 5);
    expect(processor.getUserWorldLandmarks()?.[0].x).toBeCloseTo(worldMain[0].x, 5);

    video.currentTime = 2;
    processor.processFrame(16, 1033, true, false);
    expect(processor.getUserLandmarks()?.[0].x).toBeCloseTo(main[0].x, 5);

    processor.clearDetectionState(true);
    expect(preRotateService.getAngleDeg()).toBe(0);
    processor.resetForSession();
    expect(preRotateService.hasAllocatedCanvas()).toBe(false);
    expect(tracker.canvases[0].width).toBe(0);
    updateSettings({ engineProfile: savedProfile });
    if (savedRef) setActiveReference(savedRef);
  });
});
