/* global document */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  VOICE_MIN_PRESENCE_MS,
  createCameraFramePipeline
} from "../src/core/cameraFramePipeline.js";
import { AUTO_SHUTTER_HOLD_MS } from "../src/core/constants.js";
import {
  ENGINE_PROFILE_SUBTITLE,
  getEngineProfileCapabilities,
  getVideoNumPoses,
  mask3dAnalysisForProfile,
  normalizeEngineProfile
} from "../src/core/engineProfileLogic.js";
import { createDefaultOverlayTransform } from "../src/core/overlayTransformLogic.js";
import { normalizeSettings } from "../src/core/settingsLogic.js";
import * as audioVoiceService from "../src/services/audioVoiceService.js";
import { startCameraStream, stopCameraStream } from "../src/services/cameraService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import { createShutterQualityGateService } from "../src/services/shutterQualityGateService.js";
import { getState, navigateTo, setActiveReference, updateSettings } from "../src/state/store.js";
import { createCameraController } from "../src/ui/cameraController.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const makeRef = () => ({
  ...getState().presets[0],
  id: "ref-qa-ev",
  framing: /** @type {const} */ ("full"),
  aspect: 9 / 16
});
const makeView = (panelState = { open: false }) =>
  /** @type {any} */ (
    new Proxy(
      {
        video: {
          srcObject: null,
          videoWidth: 720,
          videoHeight: 1280,
          readyState: 4,
          currentTime: 1,
          pause: vi.fn(),
          play: vi.fn().mockResolvedValue(undefined)
        },
        overlayCanvas: {
          width: 720,
          height: 1280,
          getContext: () => new Proxy({}, { get: () => vi.fn() })
        },
        updateHud: vi.fn(),
        isDockOpen: () => panelState.open
      },
      { get: (t, k) => (k in t ? t[k] : (t[k] = vi.fn())) }
    )
  );
const okStream = (deviceId = "u1", facingMode = "user", deviceLabel = "") => ({
  ok: true,
  deviceId,
  facingMode,
  deviceLabel,
  error: null,
  errorInfo: null
});
/** @param {any} n @returns {string} */
const allText = (n) => [n.textContent || "", ...(n.children || []).map(allText)].join(" ");
const resetTestEnv = () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  audioVoiceService.setSpeechPaused(false);
  updateSettings(normalizeSettings(null));
};

describe("BUG-68: Engine profiles (basic vs advanced) & Settings UI", () => {
  afterEach(resetTestEnv);

  it("keeps engineProfileLogic DOM-free and enforces basic vs advanced capability matrix", () => {
    const src = readFileSync(resolve(process.cwd(), "src/core/engineProfileLogic.js"), "utf8");
    expect(src).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
    expect([normalizeEngineProfile(undefined), normalizeEngineProfile("advanced")]).toEqual([
      "basic",
      "advanced"
    ]);
    expect([getVideoNumPoses("basic"), getVideoNumPoses("advanced")]).toEqual([1, 3]);
    const b = getEngineProfileCapabilities("basic");
    const a = getEngineProfileCapabilities("advanced");
    const adv = /** @type {const} */ ([
      "useSubjectLock",
      "use3dScoring",
      "usePhotobomberGate",
      "useLightAnalyzer",
      "useFaceLandmarker",
      "useBlinkBlurGate"
    ]);
    expect([
      b.videoNumPoses,
      a.videoNumPoses,
      b.useAnatomyValidator,
      b.useVisibilityMask,
      b.useBodyRatioRetargeting,
      b.useBackView
    ]).toEqual([1, 3, true, true, true, true]);
    expect(adv.every((k) => !b[k] && a[k])).toBe(true);
    const raw3d = {
      isBackView: true,
      hasWorldData: true,
      hasRefWorldData: true,
      hintId: /** @type {const} */ ("left_shoulder_back"),
      shoulderYawDiffDeg: 25,
      slouchDetected: true,
      scorePenalty: 8
    };
    expect(mask3dAnalysisForProfile(raw3d, "basic")).toEqual({
      ...raw3d,
      hintId: null,
      scorePenalty: 0
    });
    expect(mask3dAnalysisForProfile(raw3d, "advanced")).toEqual(raw3d);
  });

  it("skips pixel sampling/FaceLandmarker/AI-25 in basic mode and switches cleanly to advanced", async () => {
    const savedRef = getState().activeReference;
    setActiveReference(makeRef());
    updateSettings({ engineProfile: "basic", captureMode: "auto", threshold: 85, voice: false });
    const primary = makeRef().landmarks;
    const passerby = primary.map((p) => ({ ...p, x: Math.min(0.95, p.x + 0.3) }));
    vi.spyOn(mediapipeService, "detectPosesOnVideo").mockImplementation(() => [primary, passerby]);
    vi.spyOn(mediapipeService, "getWorldLandmarksForPose").mockReturnValue(null);

    const lightSample = vi.fn(() => ({
      analysis: {
        status: "too_dark",
        rawStatus: "too_dark",
        hintId: "light_too_dark",
        valid: true,
        metrics: {}
      },
      sampled: true,
      sampledAt: 1000
    }));
    const lightDispose = vi.fn();
    const faceDetect = vi.fn(() => ({
      blendshapes: [{ categoryName: "eyeBlinkLeft", score: 0.9 }],
      attempted: true,
      status: /** @type {const} */ ("gpu")
    }));
    const faceDispose = vi.fn();
    const qGate = createShutterQualityGateService({ createCanvas: () => null });
    const qEvalSpy = vi.spyOn(qGate, "evaluate");
    const onShot = vi.fn();
    const view = makeView();
    const proc = createCameraFrameProcessor(view, {
      onAutoShutterTriggered: onShot,
      lightSamplerService: /** @type {any} */ ({
        sample: lightSample,
        reset: vi.fn(),
        dispose: lightDispose
      }),
      faceLandmarkerService: /** @type {any} */ ({
        detectForVideo: faceDetect,
        dispose: faceDispose
      }),
      shutterQualityGateService: qGate
    });
    let now = 1000;
    for (let i = 0; i < 10; i += 1) {
      view.video.currentTime += 0.1;
      proc.processFrame(100, (now += 100), true, false);
    }
    expect(lightSample).not.toHaveBeenCalled();
    expect(faceDetect).not.toHaveBeenCalled();
    expect(qEvalSpy).not.toHaveBeenCalled();
    expect(onShot).toHaveBeenCalledTimes(1);

    updateSettings({ engineProfile: "advanced" });
    getState().runtime.shutterCooldownMs = 0;
    getState().runtime.holdMs = AUTO_SHUTTER_HOLD_MS;
    await mediapipeService.setVideoEngineProfile("advanced");
    expect(mediapipeService.getVideoEngineNumPoses()).toBe(3);
    view.video.currentTime += 0.1;
    proc.processFrame(100, (now += 100), true, false);
    expect(faceDispose).toHaveBeenCalledTimes(1);
    expect(lightDispose).toHaveBeenCalledTimes(1);
    expect(lightSample).toHaveBeenCalled();
    expect(onShot).toHaveBeenCalledTimes(1);

    await mediapipeService.setVideoEngineProfile("basic");
    expect(mediapipeService.getVideoEngineNumPoses()).toBe(1);
    proc.dispose();
    if (savedRef) setActiveReference(savedRef);
  });

  it("renders engine profile switcher in Settings and clears activeDeviceId on defaultCamera change", () => {
    installPosesMinimalDom();
    const root = document.createElement("section");
    updateSettings({ engineProfile: "basic", defaultCamera: "front", activeDeviceId: "front-1" });
    const screen = createSettingsScreen(root, /** @type {any} */ ({}));
    screen.render(getState());
    expect([allText(root), allText(root), allText(root)]).toEqual([
      expect.stringContaining("Базовый"),
      expect.stringContaining("Продвинутый"),
      expect.stringContaining("Базовый: лёгкий и быстрый — бережёт заряд телефона")
    ]);
    const btns = /** @type {any[]} */ (Array.from(root.querySelectorAll("button")));
    btns.find((b) => b.dataset?.value === "advanced")?.click();
    screen.render(getState());
    expect(allText(root)).toContain(ENGINE_PROFILE_SUBTITLE);
    btns.find((b) => b.dataset?.value === "rear")?.click();
    expect([
      getState().settings.engineProfile,
      getState().settings.defaultCamera,
      getState().settings.activeDeviceId
    ]).toEqual(["advanced", "rear", ""]);
    screen.destroy();
  });
});

describe("BUG-14: Default camera is front (user) & syncs on defaultCamera change", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    navigateTo("camera");
  });
  afterEach(() => {
    stopCameraStream();
    vi.useRealTimers();
    resetTestEnv();
  });

  it("defaults startCameraStream to user and reads settings.defaultCamera in cameraController", async () => {
    const track = {
      stop: vi.fn(),
      label: "Front",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      getSettings: () => ({ deviceId: "f1", facingMode: "user" })
    };
    const getUserMedia = vi
      .fn()
      .mockResolvedValue({ getTracks: () => [track], getVideoTracks: () => [track] });
    vi.stubGlobal("window", { isSecureContext: true });
    vi.stubGlobal("navigator", {
      mediaDevices: { getUserMedia, enumerateDevices: vi.fn().mockResolvedValue([]) }
    });
    const p = startCameraStream(makeView().video);
    await vi.advanceTimersByTimeAsync(250);
    await p;
    expect(getUserMedia.mock.calls[0][0].video.facingMode).toEqual({ exact: "user" });

    updateSettings({ defaultCamera: "front", activeDeviceId: "rear-back-id" });
    const startStream = vi.fn().mockResolvedValue(okStream("u1", "user", "Передняя"));
    const ctrl = createCameraController(makeView(), {
      listDevices: vi.fn().mockResolvedValue([
        { deviceId: "u1", label: "Передняя" },
        { deviceId: "r1", label: "Задняя" }
      ]),
      startStream,
      stopStream: vi.fn()
    });
    ctrl.activate();
    await vi.waitFor(() => expect(startStream).toHaveBeenCalledTimes(1));
    expect([startStream.mock.calls[0][1], startStream.mock.calls[0][3]]).toEqual(["", "user"]);
    updateSettings({ defaultCamera: "rear" });
    ctrl.syncSettings(getState().settings);
    await vi.waitFor(() => expect(startStream).toHaveBeenCalledTimes(2));
    expect(startStream.mock.calls[1][3]).toBe("environment");
    ctrl.deactivate();
  });
});

describe("BUG-44: Voice presence debounce (>=400ms) & instant cancel/pause on panel or deactivate", () => {
  afterEach(resetTestEnv);

  it("requires >= 400ms continuous live pose presence before speaking and resets on loss", () => {
    const pipeline = createCameraFramePipeline();
    const ref = makeRef();
    const mismatch = ref.landmarks.map((p) => ({ ...p }));
    mismatch[15] = { ...mismatch[15], x: 0.9, y: 0.1 };
    const base = {
      ref,
      userWorldLandmarks: null,
      videoAspect: ref.aspect,
      mirrorCamera: false,
      dtMs: 100,
      streamReady: true,
      isTimerRunning: false,
      settings: { ...normalizeSettings(null), threshold: 95, voice: true, voiceHints: true },
      overlayTransform: createDefaultOverlayTransform(),
      runtime: { ...getState().runtime, cameraReady: true, cameraError: null }
    };
    const speakAt = (/** @type {number} */ ts, userLandmarks = mismatch) =>
      pipeline.evaluateFrame({ ...base, userLandmarks, timestamp: ts }).shouldSpeak;
    expect(VOICE_MIN_PRESENCE_MS).toBeGreaterThanOrEqual(350);
    expect([speakAt(1000), speakAt(1300), speakAt(1400)]).toEqual([false, false, true]);
    expect(speakAt(1500, /** @type {any} */ (null))).toBe(false);
    expect([speakAt(1600), speakAt(1900), speakAt(2000)]).toEqual([false, false, true]);
  });

  it("cancels speechSynthesis immediately and pauses TTS when camera panel opens or camera deactivates", async () => {
    const cancel = vi.fn();
    const synth = {
      speaking: false,
      pending: false,
      getVoices: () => [{ lang: "ru-RU", localService: true }],
      addEventListener: vi.fn(),
      speak: vi.fn(() => void (synth.speaking = true)),
      cancel,
      resume: vi.fn()
    };
    vi.stubGlobal("SpeechSynthesisUtterance", vi.fn());
    vi.stubGlobal("window", { speechSynthesis: synth });
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});

    navigateTo("camera");
    updateSettings({ voice: true, voiceHints: true });
    expect(audioVoiceService.speakRussianHint("Руку выше", true, 5000)).toEqual({ ok: true });

    const panelState = { open: false };
    const view = makeView(panelState);
    const listeners = /** @type {Record<string, Function[]>} */ ({});
    view.overlayCanvas.parentElement = {
      querySelector: () => (panelState.open ? {} : null),
      addEventListener: (ev, fn) => void (listeners[ev] = listeners[ev] || []).push(fn),
      removeEventListener: vi.fn()
    };
    const ctrl = createCameraController(view, {
      listDevices: vi.fn().mockResolvedValue([]),
      startStream: vi.fn().mockResolvedValue(okStream()),
      stopStream: vi.fn()
    });
    ctrl.activate();
    expect(audioVoiceService.isSpeechPaused()).toBe(false);
    panelState.open = true;
    listeners.click?.forEach((fn) => fn());
    expect(cancel).toHaveBeenCalled();
    expect(audioVoiceService.isSpeechPaused()).toBe(true);
    expect(audioVoiceService.speakRussianHint("Руку выше", true, 9000).reason).toBe("paused");
    panelState.open = false;
    listeners.click?.forEach((fn) => fn());
    expect(audioVoiceService.isSpeechPaused()).toBe(false);
    cancel.mockClear();
    ctrl.deactivate();
    expect(cancel).toHaveBeenCalled();
    expect(audioVoiceService.isSpeechPaused()).toBe(true);
  });
});
