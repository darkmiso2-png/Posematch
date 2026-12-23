import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LIGHT_THRESHOLDS,
  analyzeFrameLight,
  createFrameLightAnalyzer,
  resolveEffectiveFrameHint
} from "../src/core/frameLightAnalyzer.js";
import { cloneLandmarks, createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import { LIGHT_HINT_DICTIONARY, POSE_HINT_DICTIONARY } from "../src/core/voiceHintsCatalog.js";
import * as audioVoiceService from "../src/services/audioVoiceService.js";
import {
  DEFAULT_LIGHT_SAMPLE_INTERVAL_MS,
  LIGHT_SAMPLE_SIZE,
  createFrameLightSamplerService
} from "../src/services/frameLightSamplerService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import { getState, setActiveReference, updateSettings } from "../src/state/store.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";

/** @param {number} bg @param {number} torso @param {number} face */
function makeRgba(bg, torso, face, w = 64, h = 64) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const ny = (y + 0.5) / h;
    for (let x = 0; x < w; x += 1) {
      const nx = (x + 0.5) / w;
      let val = bg;
      if (nx >= 0.43 && nx <= 0.57 && ny >= 0.09 && ny <= 0.25) val = face;
      else if (nx >= 0.42 && nx <= 0.58 && ny >= 0.29 && ny <= 0.57) val = torso;
      const i = (y * w + x) * 4;
      rgba[i] = val;
      rgba[i + 1] = val;
      rgba[i + 2] = val;
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}

/** @param {Uint8ClampedArray} rgba */
function makeMockCanvasFactory(rgba) {
  /** @type {Array<{ width: number, height: number, drawCalls: number, readCalls: number }>} */
  const canvases = [];
  const createCanvas = vi.fn(() => {
    const c = {
      width: 0,
      height: 0,
      drawCalls: 0,
      readCalls: 0,
      getContext: vi.fn(() => ({
        drawImage: vi.fn(() => {
          c.drawCalls += 1;
        }),
        getImageData: vi.fn((_x, _y, w, h) => {
          c.readCalls += 1;
          return { data: rgba, width: w, height: h };
        })
      }))
    };
    canvases.push(c);
    return /** @type {any} */ (c);
  });
  return { canvases, createCanvas };
}

function makeOverlayCtx() {
  const n = vi.fn();
  const keys = [
    "clearRect",
    "save",
    "restore",
    "beginPath",
    "moveTo",
    "lineTo",
    "arc",
    "stroke",
    "fill",
    "setLineDash"
  ];
  return Object.fromEntries(keys.map((k) => [k, n]));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("frameLightAnalyzer (2.1 + AI-08 DOM-free core)", () => {
  it("is strictly DOM-free, obeys line budgets, precache list, and < 5ms budget", () => {
    const read = (p) => readFileSync(resolve(process.cwd(), p), "utf8");
    const coreSrc = read("src/core/frameLightAnalyzer.js");
    const svcSrc = read("src/services/frameLightSamplerService.js");
    const testSrc = read("tests/frameLightAnalyzer.test.js");
    expect(coreSrc).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
    expect(coreSrc).not.toMatch(/\.\.\/(ui|services|state)\//);
    expect(coreSrc.split(/\r?\n/).length).toBeLessThanOrEqual(220);
    expect(svcSrc.split(/\r?\n/).length).toBeLessThanOrEqual(140);
    expect(testSrc.split(/\r?\n/).length).toBeLessThanOrEqual(350);
    expect(PRECACHE_URLS).toContain("./src/core/frameLightAnalyzer.js");
    expect(PRECACHE_URLS).toContain("./src/services/frameLightSamplerService.js");
    expect(DEFAULT_LIGHT_THRESHOLDS.faceClipPixelThreshold).toBe(245);

    const [rgba, userLandmarks] = [makeRgba(145, 80, 165), createDefaultSkeleton()];
    // Warm up V8 JIT before measuring steady-state per-frame budget (< 5ms)
    analyzeFrameLight({ rgba, width: 64, height: 64, userLandmarks });
    const t0 = performance.now();
    let res = analyzeFrameLight({ rgba, width: 64, height: 64, userLandmarks });
    for (let i = 0; i < 4; i += 1) {
      res = analyzeFrameLight({ rgba, width: 64, height: 64, userLandmarks });
    }
    expect((performance.now() - t0) / 5).toBeLessThan(5);
    expect(res.valid).toBe(true);
  });

  it("classifies dark, overexposed, backlight, face clipping, low contrast, and balanced frames", () => {
    const lms = createDefaultSkeleton();
    const run = (bg, torso, face) =>
      analyzeFrameLight({
        rgba: makeRgba(bg, torso, face),
        width: 64,
        height: 64,
        userLandmarks: lms
      });

    expect(run(20, 18, 24)).toMatchObject({
      status: "too_dark",
      hintId: "light_too_dark",
      valid: true
    });
    expect(run(240, 235, 245)).toMatchObject({ status: "too_bright", hintId: "light_too_bright" });
    expect(run(225, 52, 58)).toMatchObject({ status: "backlight", hintId: "light_backlight" });

    const clip = run(125, 85, 252);
    expect(clip).toMatchObject({ status: "face_clipping", hintId: "light_face_clipping" });
    expect(clip.metrics.faceClipRatio).toBeGreaterThanOrEqual(0.8);

    const lowC = run(62, 58, 135);
    expect(lowC).toMatchObject({ status: "low_contrast", hintId: "light_low_contrast" });
    expect(lowC.metrics.figureBgContrast).toBeLessThanOrEqual(16);

    expect(run(150, 80, 165)).toMatchObject({ status: "ok", hintId: null, valid: true });
  });

  it("handles missing userLandmarks, hidden face, and degenerate buffers without NaN or throws", () => {
    const noPose = analyzeFrameLight({ rgba: makeRgba(150, 150, 255), width: 64, height: 64 });
    expect(noPose).toMatchObject({
      status: "ok",
      hintId: null,
      valid: true,
      metrics: { hasFace: false, hasTorso: false, faceClipRatio: 0, backgroundLuma: null }
    });
    expect(Number.isFinite(noPose.metrics.globalLuma)).toBe(true);
    expect(analyzeFrameLight({ rgba: makeRgba(18, 18, 18), width: 64, height: 64 })).toMatchObject({
      status: "too_dark",
      hintId: "light_too_dark",
      valid: true
    });

    const hiddenFace = createDefaultSkeleton();
    for (let i = 0; i <= 10; i += 1) hiddenFace[i].visibility = 0;
    const hf = analyzeFrameLight({
      rgba: makeRgba(145, 80, 255),
      width: 64,
      height: 64,
      userLandmarks: hiddenFace
    });
    expect([hf.metrics.hasFace, hf.metrics.faceClipRatio, hf.status]).toEqual([false, 0, "ok"]);

    for (const bad of [
      { rgba: null, width: 64, height: 64 },
      { rgba: new Uint8ClampedArray(0), width: 0, height: 0 },
      { rgba: new Uint8ClampedArray(100), width: 64, height: 64 }
    ]) {
      expect(analyzeFrameLight(/** @type {any} */ (bad))).toMatchObject({
        valid: false,
        status: "ok",
        hintId: null
      });
    }
  });

  it("applies hysteresis in createFrameLightAnalyzer and prioritizes pose errors over lighting", () => {
    const lms = createDefaultSkeleton();
    const dark = makeRgba(18, 18, 20);
    const ok = makeRgba(150, 80, 165);
    const az = createFrameLightAnalyzer({
      enterSamples: 2,
      exitSamples: 2,
      maxTemporalGapMs: 3000
    });
    const step = (rgba, now) =>
      az.analyze({ rgba, width: 64, height: 64, userLandmarks: lms, now }).status;

    expect([step(dark, 100), step(dark, 550), step(ok, 1000), step(ok, 1450)]).toEqual([
      "ok",
      "too_dark",
      "too_dark",
      "ok"
    ]);
    expect([step(dark, 1900), step(dark, 5500)]).toEqual(["ok", "ok"]);
    az.reset();
    expect(az.getStatus()).toBe("ok");

    const backRes = analyzeFrameLight({
      rgba: makeRgba(225, 52, 58),
      width: 64,
      height: 64,
      userLandmarks: lms
    });
    /** @param {import("../src/core/types.js").PoseHintId | ""} id @param {import("../src/core/types.js").CameraTrackingState} state @param {number} [cd] */
    const call = (id, state, cd = 0) =>
      resolveEffectiveFrameHint(
        {
          hint: id ? POSE_HINT_DICTIONARY[id].text : "",
          hintId: id,
          trackingState: state,
          cooldownMs: cd
        },
        backRes
      );
    for (const id of /** @type {const} */ ([
      "enter_frame",
      "level_shoulders",
      "left_arm_up",
      "legs_wider",
      "left_shoulder_back"
    ])) {
      expect(call(id, "in_frame")).toEqual({
        hint: POSE_HINT_DICTIONARY[id].text,
        hintId: id,
        isLightHint: false
      });
    }
    expect(call("hold", "locked")).toEqual({
      hint: LIGHT_HINT_DICTIONARY.light_backlight,
      hintId: "light_backlight",
      isLightHint: true
    });
    expect(call("", "free").isLightHint).toBe(false);
    expect(call("hold", "locked", 900).isLightHint).toBe(false);
  });
});

describe("frameLightSamplerService & cameraFrameProcessor integration", () => {
  it("throttles 64x64 sampling within 450ms, handles errors safely, and disposes canvas", () => {
    expect([LIGHT_SAMPLE_SIZE, DEFAULT_LIGHT_SAMPLE_INTERVAL_MS]).toEqual([64, 450]);
    const mock = makeMockCanvasFactory(makeRgba(18, 18, 20));
    const lms = createDefaultSkeleton();
    const sampler = createFrameLightSamplerService({ createCanvas: mock.createCanvas });
    const video = /** @type {any} */ ({ videoWidth: 720, videoHeight: 1280, readyState: 4 });

    expect(sampler.hasAllocatedCanvas()).toBe(false);
    const s1 = sampler.sample(video, lms, 1000);
    expect(s1).toMatchObject({ sampled: true, analysis: { status: "ok" } });
    expect(sampler.hasAllocatedCanvas()).toBe(true);
    expect(mock.canvases[0]).toMatchObject({ width: 64, height: 64, readCalls: 1 });

    const s2 = sampler.sample(video, lms, 1200);
    const s3 = sampler.sample(video, lms, 1449);
    expect([s2.sampled, s3.sampled, mock.canvases[0].readCalls]).toEqual([false, false, 1]);

    const s4 = sampler.sample(video, lms, 1450);
    expect(s4).toMatchObject({ sampled: true, analysis: { status: "too_dark" } });
    expect(mock.canvases[0].readCalls).toBe(2);

    sampler.dispose();
    expect([sampler.hasAllocatedCanvas(), sampler.getLastAnalysis()]).toEqual([false, null]);
    expect(mock.canvases[0]).toMatchObject({ width: 0, height: 0 });

    const badCtx = {
      drawImage: vi.fn(),
      getImageData: () => {
        throw new Error("SecurityError");
      }
    };
    const broken = createFrameLightSamplerService({
      createCanvas: () => /** @type {any} */ ({ width: 0, height: 0, getContext: () => badCtx })
    });
    const unready = /** @type {any} */ ({ videoWidth: 0, videoHeight: 0, readyState: 0 });
    expect(broken.sample(unready, lms, 100).analysis.valid).toBe(false);
    expect(broken.sample(video, lms, 200).analysis.valid).toBe(false);
  });

  it("wires lighting hints into cameraFrameProcessor without overriding pose errors and cleans up on dispose", () => {
    const st = getState();
    const savedRef = st.activeReference;
    const savedVoice = st.settings.voice;
    const savedCapture = st.settings.captureMode;
    const savedProfile = st.settings.engineProfile;
    setActiveReference(st.presets[0]);
    updateSettings({ voice: true, voiceHints: true, captureMode: "manual" });
    updateSettings({ engineProfile: "advanced" });

    const lms = cloneLandmarks(st.presets[0].landmarks);
    const detectSpy = vi.spyOn(mediapipeService, "detectPosesOnVideo").mockReturnValue([lms]);
    vi.spyOn(mediapipeService, "getWorldLandmarksForPose").mockReturnValue(null);
    const speakSpy = vi.spyOn(audioVoiceService, "speakRussianHint").mockReturnValue({ ok: true });

    const mock = makeMockCanvasFactory(makeRgba(20, 18, 22));
    const sampler = createFrameLightSamplerService({ createCanvas: mock.createCanvas });
    const video = /** @type {any} */ ({
      videoWidth: 480,
      videoHeight: 640,
      readyState: 4,
      currentTime: 1
    });
    const view = /** @type {any} */ ({
      video,
      overlayCanvas: { width: 480, height: 640, getContext: () => makeOverlayCtx() },
      updateHud: vi.fn(),
      notifyMissingRuVoice: vi.fn()
    });
    const proc = createCameraFrameProcessor(view, { lightSamplerService: sampler });
    const hud = () => view.updateHud.mock.calls.at(-1);

    proc.processFrame(16, 1000, true, false);
    expect(hud()).toEqual([expect.any(Number), POSE_HINT_DICTIONARY.hold.text, 0, "locked"]);

    video.currentTime = 2;
    proc.processFrame(16, 1500, true, false);
    expect(hud()).toEqual([expect.any(Number), LIGHT_HINT_DICTIONARY.light_too_dark, 0, "locked"]);
    expect(speakSpy).toHaveBeenCalledWith(
      LIGHT_HINT_DICTIONARY.light_too_dark,
      true,
      1500,
      expect.any(Number),
      "light_too_dark",
      false,
      "RU"
    );

    detectSpy.mockReturnValue([]);
    video.currentTime = 3;
    proc.processFrame(16, 2000, true, false);
    expect(hud()).toEqual([0, POSE_HINT_DICTIONARY.enter_frame.text, 0, "waiting"]);

    proc.clearDetectionState(true);
    expect(sampler.getLastAnalysis()).toBeNull();
    proc.dispose();
    expect([sampler.hasAllocatedCanvas(), mock.canvases[0].width]).toEqual([false, 0]);

    updateSettings({ voice: savedVoice, voiceHints: savedVoice, captureMode: savedCapture });
    updateSettings({ engineProfile: savedProfile });
    if (savedRef) setActiveReference(savedRef);
  });
});
