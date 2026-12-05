import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FACE_INFERENCE_INTERVAL_MS, FACE_READY_SCORE_THRESHOLD } from "../src/core/constants.js";
import {
  DEFAULT_FACE_OPTIONS,
  INVALID_FACE_RESULT,
  analyzeFaceExpression,
  createFaceExpressionAnalyzer,
  resolveFaceFrameHint
} from "../src/core/faceExpressionAnalyzer.js";
import { cloneLandmarks } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import { FACE_HINT_DICTIONARY, POSE_HINT_DICTIONARY } from "../src/core/voiceHintsCatalog.js";
import * as audioVoiceService from "../src/services/audioVoiceService.js";
import { createFaceLandmarkerService } from "../src/services/faceLandmarkerService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import { getState, setActiveReference, updateSettings } from "../src/state/store.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";

const BLENDSHAPE_KEYS = (
  "_neutral browDownLeft browDownRight browInnerUp browOuterUpLeft browOuterUpRight cheekPuff " +
  "cheekSquintLeft cheekSquintRight eyeBlinkLeft eyeBlinkRight eyeLookDownLeft eyeLookDownRight " +
  "eyeLookInLeft eyeLookInRight eyeLookOutLeft eyeLookOutRight eyeLookUpLeft eyeLookUpRight " +
  "eyeSquintLeft eyeSquintRight eyeWideLeft eyeWideRight jawForward jawLeft jawOpen jawRight " +
  "mouthClose mouthDimpleLeft mouthDimpleRight mouthFrownLeft mouthFrownRight mouthFunnel " +
  "mouthLeft mouthLowerDownLeft mouthLowerDownRight mouthPressLeft mouthPressRight mouthPucker " +
  "mouthRight mouthRollLower mouthRollUpper mouthShrugLower mouthShrugUpper mouthSmileLeft " +
  "mouthSmileRight mouthStretchLeft mouthStretchRight mouthUpperUpLeft mouthUpperUpRight " +
  "noseSneerLeft noseSneerRight"
).split(" ");

/** @param {Record<string, number>} [overrides] */
function makeBlendshapes(overrides = {}) {
  return BLENDSHAPE_KEYS.map((categoryName) => ({
    categoryName,
    score: overrides[categoryName] ?? 0.02
  }));
}

function makeOverlayCtx() {
  const n = vi.fn();
  const keys = "clearRect save restore beginPath moveTo lineTo arc stroke fill setLineDash".split(
    " "
  );
  return Object.fromEntries(keys.map((k) => [k, n]));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("faceExpressionAnalyzer (2.3 + AI-11 DOM-free core)", () => {
  it("obeys DOM-free rules, line budgets, and PRECACHE_URLS registration", () => {
    const read = (p) => readFileSync(resolve(process.cwd(), p), "utf8");
    const coreSrc = read("src/core/faceExpressionAnalyzer.js");
    const svcSrc = read("src/services/faceLandmarkerService.js");
    const procSrc = read("src/ui/cameraFrameProcessor.js");
    const testSrc = read("tests/faceExpression.test.js");
    expect(coreSrc).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
    expect(coreSrc).not.toMatch(/\.\.\/(ui|services|state)\//);
    expect(coreSrc.split(/\r?\n/).length).toBeLessThanOrEqual(190);
    expect(svcSrc.split(/\r?\n/).length).toBeLessThanOrEqual(200);
    expect(procSrc.split(/\r?\n/).length).toBeLessThanOrEqual(350);
    expect(testSrc.split(/\r?\n/).length).toBeLessThanOrEqual(350);
    expect(PRECACHE_URLS).toContain("./src/core/faceExpressionAnalyzer.js");
    expect(PRECACHE_URLS).toContain("./src/services/faceLandmarkerService.js");
    expect([FACE_READY_SCORE_THRESHOLD, FACE_INFERENCE_INTERVAL_MS]).toEqual([85, 180]);
    expect(DEFAULT_FACE_OPTIONS.readyScoreThreshold).toBe(85);
    expect(makeBlendshapes()).toHaveLength(52);
  });

  it("classifies 52 blendshapes, avoids forcing smiles, and respects serious/dramatic references", () => {
    expect(analyzeFaceExpression({ blendshapes: makeBlendshapes() })).toMatchObject({
      status: "ok",
      hintId: null,
      hint: "",
      valid: true
    });

    const frown = makeBlendshapes({
      browDownLeft: 0.72,
      browDownRight: 0.68,
      noseSneerLeft: 0.3,
      noseSneerRight: 0.3
    });
    expect(analyzeFaceExpression({ blendshapes: frown })).toMatchObject({
      status: "tense_brows",
      hintId: "face_relax_brows",
      hint: FACE_HINT_DICTIONARY.face_relax_brows,
      valid: true
    });

    const jaw = makeBlendshapes({ mouthPressLeft: 0.7, mouthPressRight: 0.66 });
    expect(analyzeFaceExpression({ blendshapes: jaw })).toMatchObject({
      status: "tense_jaw",
      hintId: "face_relax_jaw"
    });

    const closed = makeBlendshapes({ eyeBlinkLeft: 0.85, eyeBlinkRight: 0.82 });
    expect(analyzeFaceExpression({ blendshapes: closed })).toMatchObject({
      status: "closed_eyes",
      hintId: "face_open_eyes"
    });
    expect(
      analyzeFaceExpression({
        blendshapes: makeBlendshapes({ eyeBlinkLeft: 0.9, eyeBlinkRight: 0.05 })
      })
    ).toMatchObject({ status: "ok", hintId: null });

    // Серьёзный/драматичный референс: не навязываем улыбку и не правим хмурые брови/зажатость
    expect(analyzeFaceExpression({ blendshapes: frown, refMood: "serious" })).toMatchObject({
      status: "ok",
      hintId: null
    });
    expect(analyzeFaceExpression({ blendshapes: jaw, refMood: "dramatic" })).toMatchObject({
      status: "ok",
      hintId: null
    });
    expect(
      analyzeFaceExpression({
        blendshapes: frown,
        refBlendshapes: makeBlendshapes({ browDownLeft: 0.65, browDownRight: 0.6 })
      })
    ).toMatchObject({ status: "ok", hintId: null });

    // Референс с улыбкой: подсказываем мягкую улыбку, если лицо совсем без улыбки
    const smileRef = makeBlendshapes({ mouthSmileLeft: 0.7, mouthSmileRight: 0.72 });
    expect(
      analyzeFaceExpression({ blendshapes: makeBlendshapes(), refBlendshapes: smileRef })
    ).toMatchObject({ status: "missing_smile", hintId: "face_soft_smile" });
    expect(
      analyzeFaceExpression({
        blendshapes: makeBlendshapes({ mouthSmileLeft: 0.55, mouthSmileRight: 0.52 }),
        refBlendshapes: smileRef
      })
    ).toMatchObject({ status: "ok", hintId: null });
  });

  it("handles empty/malformed blendshapes, hysteresis, throttling, and priority rules", () => {
    for (const bad of [null, undefined, [], [{ categoryName: "", score: 0.9 }], { bad: NaN }]) {
      expect(analyzeFaceExpression({ blendshapes: /** @type {any} */ (bad) })).toEqual(
        INVALID_FACE_RESULT
      );
    }

    const az = createFaceExpressionAnalyzer({ enterSamples: 2, exitSamples: 2 });
    expect(az.shouldRunInference({ score: 84.9, now: 1000 })).toBe(false);
    expect(az.shouldRunInference({ score: 85, now: 1000, isBlocked: true })).toBe(false);
    expect(az.shouldRunInference({ score: 85, now: 1000 })).toBe(true);
    az.markInferenceRun(1000);
    expect(az.shouldRunInference({ score: 92, now: 1179 })).toBe(false);
    expect(az.shouldRunInference({ score: 92, now: 1180 })).toBe(true);

    const frown = makeBlendshapes({ browDownLeft: 0.7, browDownRight: 0.7 });
    const ok = makeBlendshapes();
    expect(az.analyze({ blendshapes: frown, now: 1000 }).hintId).toBeNull();
    expect(az.analyze({ blendshapes: frown, now: 1200 }).hintId).toBe("face_relax_brows");
    expect(az.analyze({ blendshapes: ok, now: 1400 }).hintId).toBe("face_relax_brows");
    expect(az.analyze({ blendshapes: ok, now: 1600 }).hintId).toBeNull();

    const faceRes = analyzeFaceExpression({ blendshapes: frown });
    const checkHint = (
      hint,
      hintId,
      isLightHint,
      state = /** @type {import("../src/core/types.js").CameraTrackingState} */ ("locked")
    ) => resolveFaceFrameHint({ hint, hintId, isLightHint }, faceRes, 92, state, 0);
    expect(
      checkHint(POSE_HINT_DICTIONARY.left_arm_up.text, "left_arm_up", false, "in_frame").isFaceHint
    ).toBe(false);
    expect(checkHint("Подожди, сзади идут", "photobomber_wait", false).isFaceHint).toBe(false);
    expect(checkHint("Темно, добавь света", "light_too_dark", true).isFaceHint).toBe(false);
    expect(checkHint(POSE_HINT_DICTIONARY.hold.text, "hold", false)).toEqual({
      hint: FACE_HINT_DICTIONARY.face_relax_brows,
      hintId: "face_relax_brows",
      isLightHint: false,
      isFaceHint: true
    });
  });
});

describe("faceLandmarkerService & cameraFrameProcessor integration", () => {
  it("initializes lazily, falls back GPU -> CPU -> error, guards dispose race, and closes instance", async () => {
    const closeMock = vi.fn();
    const detectMock = vi.fn(() => ({
      faceBlendshapes: [{ categories: makeBlendshapes({ browDownLeft: 0.8, browDownRight: 0.8 }) }]
    }));
    const getVisionFileset = vi.fn().mockResolvedValue({ wasm: true });
    const createFromOptions = vi
      .fn()
      .mockRejectedValueOnce(new Error("GPU unavailable"))
      .mockResolvedValueOnce({ detectForVideo: detectMock, close: closeMock });

    const svc = createFaceLandmarkerService({
      getVisionFileset,
      createFromOptions: /** @type {any} */ (createFromOptions)
    });
    expect([svc.getStatus(), svc.isInitialized(), getVisionFileset.mock.calls.length]).toEqual([
      "idle",
      false,
      0
    ]);

    const video = /** @type {any} */ ({ videoWidth: 480, videoHeight: 640, readyState: 4 });
    expect(svc.detectForVideo(video, 100)).toMatchObject({
      attempted: false,
      blendshapes: null,
      status: "loading"
    });

    await vi.waitFor(() => expect(svc.isInitialized()).toBe(true));
    expect(svc.getStatus()).toBe("cpu");
    expect(createFromOptions).toHaveBeenLastCalledWith(
      { wasm: true },
      expect.objectContaining({ runningMode: "VIDEO", outputFaceBlendshapes: true })
    );

    const second = svc.detectForVideo(video, 100);
    expect(second.attempted).toBe(true);
    expect(second.blendshapes).toHaveLength(52);
    expect(detectMock).toHaveBeenCalledWith(video, 100);
    svc.detectForVideo(video, 100);
    expect(detectMock).toHaveBeenLastCalledWith(video, 101);

    svc.dispose();
    expect([closeMock.mock.calls.length, svc.isInitialized(), svc.getStatus()]).toEqual([
      1,
      false,
      "idle"
    ]);

    // Гонка: dispose() во время загрузки -> поздно созданный инстанс закрывается сразу
    /** @type {(v: any) => void} */
    let resolveLate = () => {};
    const lateClose = vi.fn();
    const racingCreate = vi.fn(() => new Promise((r) => (resolveLate = r)));
    const racingSvc = createFaceLandmarkerService({
      getVisionFileset,
      createFromOptions: /** @type {any} */ (racingCreate)
    });
    racingSvc.detectForVideo(video, 50);
    await vi.waitFor(() => expect(racingCreate).toHaveBeenCalledTimes(1));
    racingSvc.dispose();
    resolveLate({ detectForVideo: vi.fn(), close: lateClose });
    await vi.waitFor(() => expect(lateClose).toHaveBeenCalledTimes(1));
    expect(racingSvc.isInitialized()).toBe(false);

    // Полный отказ инициализации -> безопасный fallback без throw
    const brokenSvc = createFaceLandmarkerService({
      getVisionFileset: () => Promise.reject(new Error("CDN offline"))
    });
    brokenSvc.detectForVideo(video, 10);
    await vi.waitFor(() => expect(brokenSvc.getStatus()).toBe("error"));
    expect(brokenSvc.detectForVideo(video, 200)).toMatchObject({
      blendshapes: null,
      attempted: false,
      status: "error"
    });
  });

  it("gates inference at < 85%, throttles at >= 85%, emits AI-11 hint, and disposes cleanly", () => {
    const st = getState();
    const savedRef = st.activeReference;
    const savedVoice = st.settings.voice;
    const savedCapture = st.settings.captureMode;
    setActiveReference(st.presets[0]);
    updateSettings({ voice: true, voiceHints: true, captureMode: "manual" });

    const matchPose = cloneLandmarks(st.presets[0].landmarks);
    const mismatchPose = cloneLandmarks(st.presets[0].landmarks);
    mismatchPose[15] = { ...mismatchPose[15], x: 0.9, y: 0.1 };
    mismatchPose[16] = { ...mismatchPose[16], x: 0.1, y: 0.1 };

    let currentPose = mismatchPose;
    vi.spyOn(mediapipeService, "detectPosesOnVideo").mockImplementation(() => [currentPose]);
    vi.spyOn(mediapipeService, "getWorldLandmarksForPose").mockReturnValue(null);
    const speakSpy = vi.spyOn(audioVoiceService, "speakRussianHint").mockReturnValue({ ok: true });

    const faceDetectSpy = vi.fn(() => ({
      blendshapes: makeBlendshapes({ browDownLeft: 0.78, browDownRight: 0.75 }),
      attempted: true,
      status: /** @type {const} */ ("gpu")
    }));
    const faceDisposeSpy = vi.fn();
    const mockFaceSvc = /** @type {import("../src/core/engineTypes.js").FaceLandmarkerService} */ ({
      detectForVideo: faceDetectSpy,
      getStatus: () => "gpu",
      isInitialized: () => true,
      dispose: faceDisposeSpy
    });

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
    const proc = createCameraFrameProcessor(view, { faceLandmarkerService: mockFaceSvc });

    // При score < 85% Face Landmarker не вызывается никогда
    proc.processFrame(16, 1000, true, false);
    expect(proc.getLastScore()).toBeLessThan(85);
    expect(faceDetectSpy).not.toHaveBeenCalled();

    // При score >= 85% запускается с троттлингом 180 мс и гистерезисом enterSamples = 2
    currentPose = matchPose;
    video.currentTime = 2;
    proc.processFrame(16, 1200, true, false);
    expect(proc.getLastScore()).toBeGreaterThanOrEqual(85);
    expect(faceDetectSpy).toHaveBeenCalledTimes(1);

    // Повторный кадр внутри окна троттлинга (< 180 мс) не дёргает модель
    video.currentTime = 3;
    proc.processFrame(16, 1300, true, false);
    expect(faceDetectSpy).toHaveBeenCalledTimes(1);

    // После окна >= 180 мс второй сэмпл подтверждает хмурость -> подсказка AI-11
    video.currentTime = 4;
    proc.processFrame(16, 1400, true, false);
    expect(faceDetectSpy).toHaveBeenCalledTimes(2);
    expect(view.updateHud.mock.calls.at(-1)).toEqual([
      expect.any(Number),
      FACE_HINT_DICTIONARY.face_relax_brows,
      0,
      "locked"
    ]);
    expect(speakSpy).toHaveBeenCalledWith(
      FACE_HINT_DICTIONARY.face_relax_brows,
      true,
      1400,
      expect.any(Number),
      "face_relax_brows"
    );

    proc.dispose();
    expect(faceDisposeSpy).toHaveBeenCalledTimes(1);

    updateSettings({ voice: savedVoice, voiceHints: savedVoice, captureMode: savedCapture });
    if (savedRef) setActiveReference(savedRef);
  });
});
