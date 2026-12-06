import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BLINK_HINT_ID,
  DEFAULT_BLINK_BLUR_OPTIONS,
  IDLE_BLINK_BLUR_RESULT,
  INVALID_SHARPNESS_RESULT,
  SHUTTER_HOLD_STILL_HINT_ID,
  computeLaplacianVariance,
  createBlinkBlurGate,
  extractBlinkMetrics,
  rgbaToLuma
} from "../src/core/blinkBlurGateLogic.js";
import { cloneLandmarks } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import {
  SHUTTER_QUALITY_HINT_DICTIONARY,
  resolveVoiceHintText
} from "../src/core/voiceHintsCatalog.js";
import * as audioVoiceService from "../src/services/audioVoiceService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import {
  BLUR_SAMPLE_SIZE,
  DEFAULT_BLUR_SAMPLE_INTERVAL_MS,
  createShutterQualityGateService
} from "../src/services/shutterQualityGateService.js";
import { getState, setActiveReference, updateSettings } from "../src/state/store.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";

function makeRgbaFrame(w, h, mode = "sharp") {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const roi = x >= w * 0.25 && x <= w * 0.75 && y >= h * 0.15 && y <= h * 0.65;
      const hi = (x + y) % 2 === 0 ? 25 : 230;
      const val =
        mode === "sharp"
          ? ((x >> 1) + (y >> 1)) % 2 === 0
            ? 30
            : 225
          : (mode === "roi_sharp" && roi) || (mode === "roi_blur" && !roi)
            ? hi
            : 128;
      const i = (y * w + x) * 4;
      buf[i] = buf[i + 1] = buf[i + 2] = val;
      buf[i + 3] = 255;
    }
  }
  return buf;
}

function makeCenterLandmarks() {
  const pts = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.4, z: 0, visibility: 0.9 }));
  pts[0] = { x: 0.5, y: 0.28, z: 0, visibility: 0.95 };
  pts[11] = { x: 0.36, y: 0.45, z: 0, visibility: 0.95 };
  pts[12] = { x: 0.64, y: 0.45, z: 0, visibility: 0.95 };
  return pts;
}

function makeMockCanvasFactory(initRgba, throwRead = false) {
  let rgba = initRgba;
  /** @type {any[]} */
  const canvases = [];
  return {
    setRgba: (next) => (rgba = next),
    canvases,
    createCanvas: () => {
      const cvs = {
        width: 0,
        height: 0,
        reads: 0,
        getContext: () => ({
          drawImage: vi.fn(),
          getImageData: () => {
            if (throwRead) throw new Error("SecurityError");
            cvs.reads += 1;
            return { data: rgba, width: BLUR_SAMPLE_SIZE, height: BLUR_SAMPLE_SIZE };
          }
        })
      };
      canvases.push(cvs);
      return /** @type {any} */ (cvs);
    }
  };
}

/** @param {ReturnType<typeof createBlinkBlurGate>} g @param {Partial<import("../src/core/blinkBlurGateLogic.js").BlinkBlurGateInput>} o */
const runG = (g, o) =>
  g.evaluate({
    sharpness: null,
    blendshapes: null,
    score: 90,
    threshold: 85,
    autoEnabled: true,
    isBlockedByState: false,
    dtMs: 33,
    ...o
  });

/** @param {ReturnType<typeof createShutterQualityGateService>} s @param {Record<string, any>} o */
const runS = (s, o) =>
  s.evaluate({
    video: null,
    userLandmarks: null,
    score: 90,
    threshold: 85,
    autoEnabled: true,
    isBlockedByState: false,
    dtMs: 33,
    now: 1000,
    ...o
  });

const pick = (r) => [r.blocked, r.yielded, r.hintId, r.hint];
afterEach(() => vi.restoreAllMocks());

describe("blinkBlurGateLogic (AI-04 DOM-free core)", () => {
  it("keeps DOM-free rules, line budgets, catalog entries, and PRECACHE_URLS", () => {
    const read = (p) => readFileSync(resolve(process.cwd(), p), "utf8");
    const core = read("src/core/blinkBlurGateLogic.js");
    const svc = read("src/services/shutterQualityGateService.js");
    const proc = read("src/ui/cameraFrameProcessor.js");
    const testSrc = read("tests/blinkBlurGate.test.js");
    expect(core).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
    expect(core).not.toMatch(/\.\.\/(ui|services|state)\//);
    expect(core.split(/\r?\n/).length).toBeLessThanOrEqual(220);
    expect(svc.split(/\r?\n/).length).toBeLessThanOrEqual(160);
    expect(proc.split(/\r?\n/).length).toBeLessThanOrEqual(350);
    expect(testSrc.split(/\r?\n/).length).toBeLessThanOrEqual(350);
    expect(PRECACHE_URLS).toContain("./src/core/blinkBlurGateLogic.js");
    expect(PRECACHE_URLS).toContain("./src/services/shutterQualityGateService.js");
    expect(SHUTTER_QUALITY_HINT_DICTIONARY[SHUTTER_HOLD_STILL_HINT_ID]).toBe("Не двигайся, снимаю");
    expect(resolveVoiceHintText(SHUTTER_HOLD_STILL_HINT_ID)).toBe("Не двигайся, снимаю");
    expect([BLINK_HINT_ID, BLUR_SAMPLE_SIZE, DEFAULT_BLUR_SAMPLE_INTERVAL_MS]).toEqual([
      "face_open_eyes",
      96,
      130
    ]);
    expect(DEFAULT_BLINK_BLUR_OPTIONS.readyScoreThreshold).toBe(85);
  });

  it("computes Laplacian variance (full & face/torso ROI) and handles degenerate buffers", () => {
    /** @param {string} mode @param {number} w @param {number} h @param {import("../src/core/types.js").JointPoint[] | null} [userLandmarks] */
    const lap = (mode, w, h, userLandmarks = null) =>
      computeLaplacianVariance({
        rgba: makeRgbaFrame(w, h, mode),
        width: w,
        height: h,
        userLandmarks
      });
    const [s, b] = [lap("sharp", 32, 32), lap("blur", 32, 32)];
    expect([s.valid, s.variance > 1000, b.valid, b.variance]).toEqual([true, true, true, 0]);
    const lms = makeCenterLandmarks();
    const [rs, rb] = [lap("roi_sharp", 48, 48, lms), lap("roi_blur", 48, 48, lms)];
    expect([rs.usedRoi, rs.variance > 1000, rb.usedRoi, rb.variance]).toEqual([
      true,
      true,
      true,
      0
    ]);
    expect(rgbaToLuma(null, 8, 8)).toBeNull();
    expect(
      computeLaplacianVariance({ rgba: new Uint8ClampedArray(0), width: 0, height: 0 })
    ).toEqual(INVALID_SHARPNESS_RESULT);
    expect(
      computeLaplacianVariance({ rgba: new Uint8ClampedArray(16), width: 2, height: 2 })
    ).toEqual(INVALID_SHARPNESS_RESULT);
  });

  it("handles blink extraction, missing face/Back-View, immediate release, and yield timeout", () => {
    expect(extractBlinkMetrics(null)).toEqual({
      hasFaceData: false,
      leftBlink: 0,
      rightBlink: 0,
      maxBlink: 0,
      isBlinking: false
    });
    expect(extractBlinkMetrics(/** @type {any} */ ({ eyeBlinkLeft: NaN })).hasFaceData).toBe(false);
    expect(
      extractBlinkMetrics([
        { categoryName: "eyeBlinkLeft", score: 0.82 },
        { categoryName: "eyeBlinkRight", score: 0.1 }
      ]).isBlinking
    ).toBe(true);

    const g = createBlinkBlurGate({ yieldTimeoutMs: 1600, blinkHintDelayMs: 300 });
    const S = { valid: true, variance: 220, sampleCount: 100, usedRoi: false };
    const B = { valid: true, variance: 8, sampleCount: 100, usedRoi: false };
    const O = { eyeBlinkLeft: 0.05, eyeBlinkRight: 0.04 };
    const K = { eyeBlinkLeft: 0.85, eyeBlinkRight: 0.8 };

    const openRes = runG(g, { sharpness: S, blendshapes: O });
    const blink1 = runG(g, { sharpness: S, blendshapes: K, dtMs: 100 });
    const blink2 = runG(g, { sharpness: S, blendshapes: K, dtMs: 250 });
    const openAfter = runG(g, { sharpness: S, blendshapes: O });
    expect(pick(openRes)).toEqual([false, false, null, ""]);
    expect(pick(blink1)).toEqual([true, false, null, ""]);
    expect(pick(blink2)).toEqual([true, false, "face_open_eyes", "Открой глаза"]);
    expect(pick(openAfter)).toEqual([false, false, null, ""]);
    const rNoFace = runG(g, { sharpness: B, dtMs: 100 });
    expect([rNoFace.hasFaceData, rNoFace.blocked, rNoFace.hintId]).toEqual([
      false,
      true,
      "shutter_hold_still"
    ]);
    for (let t = 0; t < 1400; t += 200)
      expect(runG(g, { sharpness: B, dtMs: 200 }).blocked).toBe(true);
    expect(pick(runG(g, { sharpness: B, dtMs: 200 }))).toEqual([false, true, null, ""]);

    expect(runG(g, { sharpness: B, blendshapes: K, score: 84, threshold: 80 })).toEqual(
      IDLE_BLINK_BLUR_RESULT
    );
    expect(runG(g, { sharpness: B, blendshapes: K, score: 95, autoEnabled: false })).toEqual(
      IDLE_BLINK_BLUR_RESULT
    );
  });
});

describe("shutterQualityGateService & cameraFrameProcessor (AI-04)", () => {
  it("lazily allocates 96x96 canvas only at >= 85%, throttles reads, handles errors, and disposes", () => {
    const mock = makeMockCanvasFactory(makeRgbaFrame(96, 96, "blur"));
    const svc = createShutterQualityGateService({ createCanvas: mock.createCanvas });
    const v = /** @type {any} */ ({ videoWidth: 720, videoHeight: 1280, readyState: 4 });
    const lms = makeCenterLandmarks();

    const r0 = runS(svc, { video: v, userLandmarks: lms, score: 84, threshold: 80 });
    expect([r0.blocked, svc.hasAllocatedCanvas(), mock.canvases.length]).toEqual([false, false, 0]);

    const r1 = runS(svc, { video: v, userLandmarks: lms, blendshapes: null, now: 1000 });
    expect([r1.blocked, r1.hintId]).toEqual([true, "shutter_hold_still"]);
    expect([svc.hasAllocatedCanvas(), mock.canvases[0].width, mock.canvases[0].reads]).toEqual([
      true,
      96,
      1
    ]);

    runS(svc, { video: v, userLandmarks: lms, now: 1120 });
    expect(mock.canvases[0].reads).toBe(1);

    mock.setRgba(makeRgbaFrame(96, 96, "sharp"));
    const r2 = runS(svc, { video: v, userLandmarks: lms, now: 1140 });
    expect([r2.blocked, mock.canvases[0].reads, svc.getLastSharpness()?.valid]).toEqual([
      false,
      2,
      true
    ]);

    svc.dispose();
    expect([svc.hasAllocatedCanvas(), svc.getLastSharpness()]).toEqual([false, null]);
    expect([mock.canvases[0].width, mock.canvases[0].height]).toEqual([0, 0]);

    const broken = createShutterQualityGateService({
      createCanvas: makeMockCanvasFactory(null, true).createCanvas
    });
    expect(runS(broken, { video: v, userLandmarks: lms, score: 92, now: 2000 }).blocked).toBe(
      false
    );
  });

  it("gates auto-shutter in cameraFrameProcessor on blink & blur, releases cleanly, and yields after timeout", () => {
    const st = getState();
    const [savedRef, saved] = [st.activeReference, { ...st.settings }];
    setActiveReference(st.presets[0]);
    updateSettings({ captureMode: "auto", threshold: 85, voice: true, parktronic: false });
    updateSettings({ engineProfile: "advanced" });

    const lms = cloneLandmarks(st.presets[0].landmarks);
    vi.spyOn(mediapipeService, "detectPosesOnVideo").mockReturnValue([lms]);
    vi.spyOn(mediapipeService, "getWorldLandmarksForPose").mockReturnValue(null);
    const speakSpy = vi.spyOn(audioVoiceService, "speakRussianHint").mockReturnValue({ ok: true });

    let blink = 0.9;
    const faceSvc = /** @type {import("../src/core/engineTypes.js").FaceLandmarkerService} */ ({
      detectForVideo: () => ({
        blendshapes: [
          { categoryName: "eyeBlinkLeft", score: blink },
          { categoryName: "eyeBlinkRight", score: blink }
        ],
        attempted: true,
        status: "gpu"
      }),
      getStatus: () => "gpu",
      isInitialized: () => true,
      dispose: vi.fn()
    });
    const mock = makeMockCanvasFactory(makeRgbaFrame(96, 96, "sharp"));
    const qGate = createShutterQualityGateService({
      createCanvas: mock.createCanvas,
      gateOptions: { yieldTimeoutMs: 1200, blinkHintDelayMs: 250 }
    });
    const video = /** @type {any} */ ({
      videoWidth: 480,
      videoHeight: 640,
      readyState: 4,
      currentTime: 1
    });
    const ctx = new Proxy({}, { get: () => vi.fn() });
    const view = /** @type {any} */ ({
      video,
      overlayCanvas: { width: 480, height: 640, getContext: () => ctx },
      updateHud: vi.fn(),
      notifyMissingRuVoice: vi.fn()
    });
    const onShot = vi.fn();
    const proc = createCameraFrameProcessor(view, {
      faceLandmarkerService: faceSvc,
      shutterQualityGateService: qGate,
      onAutoShutterTriggered: onShot
    });

    let now = 1000;
    const step = (n, dt = 100) => {
      for (let i = 0; i < n; i += 1)
        proc.processFrame(dt, (now += dt), true, ((video.currentTime += 0.1), false));
    };
    step(10);
    expect(onShot).not.toHaveBeenCalled();

    blink = 0.04;
    step(1, 200);
    expect(onShot).toHaveBeenCalledTimes(1);

    proc.clearDetectionState(true);
    getState().runtime.shutterCooldownMs = getState().runtime.holdMs = 0;
    mock.setRgba(makeRgbaFrame(96, 96, "blur"));
    step(10);
    expect([onShot.mock.calls.length, view.updateHud.mock.calls.at(-1)?.[1]]).toEqual([
      1,
      "Не двигайся, снимаю"
    ]);
    expect(speakSpy).toHaveBeenLastCalledWith(
      "Не двигайся, снимаю",
      true,
      expect.any(Number),
      expect.any(Number),
      "shutter_hold_still",
      false,
      "RU"
    );

    step(5);
    expect(onShot).toHaveBeenCalledTimes(2);
    proc.dispose();
    expect([qGate.hasAllocatedCanvas(), mock.canvases[0].width]).toEqual([false, 0]);
    updateSettings(saved);
    if (savedRef) setActiveReference(savedRef);
  });
});
