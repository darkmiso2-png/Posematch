/* global localStorage */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import { loadSavedCalibrations, saveCalibrationsList } from "../src/services/storageService.js";
import { getState, setActiveReference, updateSettings } from "../src/state/store.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";

function createMemoryStorage() {
  /** @type {Map<string, string>} */
  const map = new Map();
  return /** @type {Storage} */ ({
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => (map.has(k) ? /** @type {string} */ (map.get(k)) : null),
    key: (i) => Array.from(map.keys())[i] ?? null,
    removeItem: (k) => {
      map.delete(k);
    },
    setItem: (k, v) => {
      map.set(k, String(v));
    }
  });
}

function makeWorldPose() {
  const base = createDefaultSkeleton().map((p) => ({ ...p, x: 0, y: 0, z: 0, visibility: 0 }));
  /** @type {Record<number, [number, number, number, number]>} */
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
  for (const [idxStr, vals] of Object.entries(defaults)) {
    base[Number(idxStr)] = { x: vals[0], y: vals[1], z: vals[2], visibility: vals[3] };
  }
  return base;
}

describe("AI-02 & Back-View cameraFrameProcessor, storageService, and PRECACHE_URLS integration", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("persists optional worldLandmarks without [0..1] clamping and keeps backward compatibility without it", () => {
    vi.stubGlobal("localStorage", createMemoryStorage());
    const world = makeWorldPose();
    world[11] = { x: 0.21, y: -0.42, z: -0.12, visibility: 1 };

    const withWorld = /** @type {import("../src/core/types.js").PoseReference} */ ({
      id: "with-3d",
      name: "Поза с 3D",
      source: "upload",
      category: "saved",
      imageDataUrl: "data:image/jpeg;base64,AA==",
      aspect: 0.75,
      landmarks: createDefaultSkeleton(),
      autoLandmarks: createDefaultSkeleton(),
      worldLandmarks: world,
      autoDetected: true,
      createdAt: 1000
    });
    const legacyNoWorld = /** @type {import("../src/core/types.js").PoseReference} */ ({
      ...withWorld,
      id: "legacy-2d",
      name: "Старая поза",
      worldLandmarks: undefined
    });

    expect(saveCalibrationsList([withWorld, legacyNoWorld]).ok).toBe(true);
    const loaded = loadSavedCalibrations();
    expect(loaded).toHaveLength(2);
    expect(loaded[0].worldLandmarks?.[11]).toEqual({ x: 0.21, y: -0.42, z: -0.12, visibility: 1 });
    expect(loaded[1].worldLandmarks).toBeUndefined();
    expect(localStorage.length).toBeGreaterThan(0);
  });

  it("propagates Back-View hint flip in cameraFrameProcessor HUD and resets hysteresis on clearDetectionState/resetForSession", () => {
    const st = getState();
    const savedRef = st.activeReference;
    const savedThreshold = st.settings.threshold;
    updateSettings({ threshold: 95, mirrorRef: false });

    const ref2d = createDefaultSkeleton().map((p) => ({ ...p, x: 1 - p.x }));
    ref2d[0] = { x: 0.68, y: 0.17, z: 0, visibility: 1 };
    ref2d[25] = { x: 0.28, y: 0.7, z: 0, visibility: 1 };
    ref2d[26] = { x: 0.72, y: 0.7, z: 0, visibility: 1 };
    ref2d[27] = { x: 0.22, y: 0.88, z: 0, visibility: 1 };
    ref2d[28] = { x: 0.78, y: 0.88, z: 0, visibility: 1 };
    const customRef = /** @type {import("../src/core/types.js").PoseReference} */ ({
      ...st.presets[0],
      id: "ai02-test-ref",
      landmarks: ref2d,
      autoLandmarks: ref2d,
      worldLandmarks: makeWorldPose()
    });
    setActiveReference(customRef);

    const backUser = createDefaultSkeleton().map((p) => ({ ...p, x: 1 - p.x }));
    backUser[0].visibility = 0.5;
    for (const i of [2, 5, 9, 10]) backUser[i].visibility = 0.1;

    vi.spyOn(mediapipeService, "detectPosesOnVideo").mockImplementation(() => [backUser]);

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
    for (let i = 1; i <= 4; i += 1) {
      video.currentTime = i;
      processor.processFrame(16, 1000 + i * 33, true, true);
    }
    expect(updateHud).toHaveBeenLastCalledWith(
      expect.any(Number),
      "Наклони голову вправо",
      0,
      "in_frame"
    );

    // Сброс при смене камеры / обрыве потока очищает Back-View
    processor.clearDetectionState(true);
    expect(processor.getUserWorldLandmarks()).toBeNull();
    video.currentTime = 5;
    processor.processFrame(16, 1200, true, true);
    expect(updateHud).toHaveBeenLastCalledWith(
      expect.any(Number),
      "Наклони голову влево",
      0,
      "in_frame"
    );

    processor.resetForSession();
    updateSettings({ threshold: savedThreshold });
    if (savedRef) setActiveReference(savedRef);
  });

  it("includes pose3dAnalyzer.js in PRECACHE_URLS", () => {
    expect(PRECACHE_URLS).toContain("./src/core/pose3dAnalyzer.js");
  });
});
