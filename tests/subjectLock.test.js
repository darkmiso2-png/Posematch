import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { createSubjectLock } from "../src/core/subjectLock.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import { getState, setActiveReference, updateSettings } from "../src/state/store.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";

/**
 * Создаёт синтетический скелет (33 точки), масштабированный и смещённый вокруг (cx, cy).
 * @param {number} cx
 * @param {number} cy
 * @param {number} [scale]
 * @param {{ visibility?: number, hideHips?: boolean }} [opts]
 * @returns {import("../src/core/types.js").JointPoint[]}
 */
function makePerson(cx, cy, scale = 1, opts = {}) {
  const base = createDefaultSkeleton();
  const vis = opts.visibility ?? 1;
  return base.map((pt, idx) => {
    const isLower = idx >= 23;
    return {
      x: cx + (pt.x - 0.5) * scale,
      y: cy + (pt.y - 0.5) * scale,
      z: pt.z ?? 0,
      visibility: opts.hideHips && isLower ? 0 : vis
    };
  });
}

describe("subjectLock (pure DOM-free core)", () => {
  it("handles empty frames and single person without regressions", () => {
    const lock = createSubjectLock();
    expect(lock.select(null, 100)).toBeNull();
    expect(lock.select([], 200)).toBeNull();
    expect(lock.isLocked()).toBe(false);

    const main = makePerson(0.5, 0.5, 1);
    const picked = lock.select([main], 300);
    expect(picked).toBe(main);
    expect(lock.isLocked()).toBe(true);

    const moved = makePerson(0.52, 0.51, 0.98);
    expect(lock.select([moved], 333)).toBe(moved);
  });

  it("picks primary centered person over small edge passerby", () => {
    const lock = createSubjectLock();
    const edgePasserby = makePerson(0.12, 0.55, 0.35);
    const main = makePerson(0.5, 0.5, 0.95);

    const picked = lock.select([edgePasserby, main], 1000);
    expect(picked).toBe(main);
  });

  it("holds lock on main person when small or large passerby enters from edge or crosses frame", () => {
    const lock = createSubjectLock();
    const main = makePerson(0.48, 0.52, 0.85);
    expect(lock.select([main], 1000)).toBe(main);

    const smallPasserby = makePerson(0.86, 0.5, 0.4);
    expect(lock.select([smallPasserby, main], 1033)).toBe(main);

    const largePasserby = makePerson(0.18, 0.5, 1.15);
    const mainSlightMove = makePerson(0.49, 0.52, 0.85);
    expect(lock.select([largePasserby, mainSlightMove], 1066)).toBe(mainSlightMove);

    const crossingPasserby = makePerson(0.82, 0.5, 1.1);
    expect(lock.select([crossingPasserby, mainSlightMove], 1100)).toBe(mainSlightMove);
  });

  it("does not jump to passerby during brief occlusion (< graceMs) and re-acquires main person", () => {
    const lock = createSubjectLock({ graceMs: 1000 });
    const main = makePerson(0.5, 0.5, 0.9);
    expect(lock.select([main], 1000)).toBe(main);

    const passerby = makePerson(0.16, 0.52, 0.85);
    expect(lock.select([passerby], 1400)).toBeNull();
    expect(lock.select([passerby], 1800)).toBeNull();
    expect(lock.isLocked()).toBe(true);

    const mainBack = makePerson(0.51, 0.5, 0.9);
    expect(lock.select([passerby, mainBack], 1950)).toBe(mainBack);
  });

  it("releases lock after graceMs expires and immediately captures new primary subject on that frame", () => {
    const lock = createSubjectLock({ graceMs: 1000 });
    const main = makePerson(0.5, 0.5, 0.9);
    expect(lock.select([main], 1000)).toBe(main);

    // Пропажа на 900 мс — ещё держим память, lastSeenAt не обновляется
    const newcomer = makePerson(0.18, 0.52, 0.95);
    expect(lock.select([newcomer], 1900)).toBeNull();

    // На t=2050 (dt=1050 > 1000) лок снимается и сразу берётся newcomer на этом же кадре
    expect(lock.select([newcomer], 2050)).toBe(newcomer);
    expect(lock.isLocked()).toBe(true);
  });

  it("supports closeup framing without visible hips and avoids NaN on degenerate landmarks", () => {
    const lock = createSubjectLock();
    const closeupMain = makePerson(0.5, 0.55, 1.1, { hideHips: true });
    expect(lock.select([closeupMain], 100)).toBe(closeupMain);

    const closeupMoved = makePerson(0.51, 0.55, 1.1, { hideHips: true });
    expect(lock.select([closeupMoved], 150)).toBe(closeupMoved);

    const broken = createDefaultSkeleton().map(() => ({ x: NaN, y: NaN, visibility: 1 }));
    expect(lock.select([broken], 200)).toBeNull();
  });

  it("resets lock immediately when reset() is called", () => {
    const lock = createSubjectLock({ graceMs: 1000 });
    const main = makePerson(0.5, 0.5, 0.9);
    expect(lock.select([main], 1000)).toBe(main);

    lock.reset();
    expect(lock.isLocked()).toBe(false);

    const other = makePerson(0.2, 0.5, 0.9);
    expect(lock.select([other], 1050)).toBe(other);
  });
});

describe("cameraFrameProcessor Subject Lock integration", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("preserves lock on clearDetectionState(false) and resets on clearDetectionState(true) / resetForSession()", () => {
    const st = getState();
    const savedRef = st.activeReference;
    const savedProfile = st.settings.engineProfile;
    updateSettings({ engineProfile: "advanced" });
    setActiveReference(st.presets[0]);

    const main = makePerson(0.5, 0.5, 0.9);
    const passerby = makePerson(0.15, 0.5, 0.85);

    /** @type {import("../src/core/types.js").JointPoint[][]} */
    let currentCandidates = [main];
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
    const view = /** @type {any} */ ({
      video,
      overlayCanvas,
      updateHud: vi.fn(),
      triggerFlash: vi.fn(),
      notifyMissingRuVoice: vi.fn()
    });

    const processor = createCameraFrameProcessor(view);

    processor.processFrame(16, 1000, true, true);
    expect(processor.getUserLandmarks()).toBe(main);

    // Смена позы в серии (resetLock = false): прохожий не перехватывает лок в пределах graceMs
    processor.clearDetectionState(false);
    video.currentTime = 2;
    currentCandidates = [passerby];
    processor.processFrame(16, 1200, true, true);
    expect(processor.getUserLandmarks()).toBeNull();

    // Смена камеры / ошибка потока (clearDetectionState(true)): лок сбрасывается
    processor.clearDetectionState(true);
    video.currentTime = 3;
    currentCandidates = [passerby];
    processor.processFrame(16, 1250, true, true);
    expect(processor.getUserLandmarks()).toBe(passerby);

    // Выход с экрана (resetForSession): лок сбрасывается
    processor.resetForSession();
    video.currentTime = 4;
    currentCandidates = [main];
    processor.processFrame(16, 1300, true, true);
    expect(processor.getUserLandmarks()).toBe(main);

    updateSettings({ engineProfile: savedProfile });
    if (savedRef) setActiveReference(savedRef);
  });
});
