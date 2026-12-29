/* global document, localStorage, window */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveCameraNoPoseUiState } from "../src/core/cameraFreeShotLogic.js";
import { ACTIVE_CACHE_NAMES, PRECACHE_URLS, classifyFetchRequest } from "../src/core/pwaLogic.js";
import * as welcomeLogic from "../src/core/welcomeLogic.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioVoiceService from "../src/services/audioVoiceService.js";
import { getState, navigateTo, updateRuntime, updateSettings } from "../src/state/store.js";
import { createAppWelcomeWiring } from "../src/ui/appWelcomeWiring.js";
import { mountCameraFreeShotView } from "../src/ui/screens/cameraFreeShotView.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { createWelcomeOverlay } from "../src/ui/welcomeOverlay.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = resolve(process.cwd());
/** @param {string} rel */
const readRel = (rel) => readFileSync(resolve(ROOT, rel), "utf8");
const flushMicro = async () => {
  for (let i = 0; i < 3; i += 1) await Promise.resolve();
};
const clearTts = () => {
  delete (/** @type {any} */ (window).speechSynthesis);
  delete (/** @type {any} */ (globalThis).SpeechSynthesisUtterance);
};
/** @param {any} n @returns {boolean} */
function hasBadPaint(n) {
  if (!n || typeof n !== "object") return false;
  const st = String(n.getAttribute?.("style") || "");
  if (String(n._text || "").includes("\u2726") || /#34d399/i.test(st)) return true;
  if (Object.values(n.style || {}).some((v) => typeof v === "string" && /#34d399/i.test(v))) {
    return true;
  }
  return (n.children || []).some((/** @type {any} */ c) => hasBadPaint(c));
}
function installFakeAudioCtx() {
  /** @type {unknown[]} */
  const oscs = [];
  const fn = vi.fn;
  class FakeCtx {
    constructor() {
      Object.assign(this, { state: "running", currentTime: 0, destination: {} });
    }
    resume = () => Promise.resolve();
    createOscillator = () => {
      const o = {
        type: "sine",
        frequency: { setValueAtTime: fn() },
        connect: fn(),
        start: fn(),
        stop: fn()
      };
      return (oscs.push(o), o);
    };
    createGain = () => ({
      gain: { setValueAtTime: fn(), exponentialRampToValueAtTime: fn() },
      connect: fn()
    });
  }
  vi.stubGlobal("AudioContext", FakeCtx);
  /** @type {any} */ (window).AudioContext = FakeCtx;
  return oscs;
}
function installFakeTts() {
  const [speak, fn] = [vi.fn(), vi.fn];
  const ru = [{ lang: "ru-RU", name: "RU", localService: true }];
  /** @type {any} */ (window).speechSynthesis = {
    speaking: false,
    pending: false,
    getVoices: () => ru,
    addEventListener: fn(),
    speak,
    cancel: fn(),
    resume: fn()
  };
  /** @type {any} */ (globalThis).SpeechSynthesisUtterance = class {
    /** @param {string} text */
    constructor(text) {
      Object.assign(this, { text, lang: "", rate: 1, voice: null });
    }
  };
  return speak;
}
/** @param {(inst: any) => Promise<void>} [playFn] */
function installStubAudio(playFn) {
  /** @type {any[]} */
  const list = [];
  class StubAudio {
    /** @param {string} [src] */
    constructor(src = "") {
      Object.assign(this, {
        src,
        preload: "",
        currentTime: 0,
        volume: 1,
        onended: null,
        onerror: null
      });
      this.pause = vi.fn();
      this.play = vi.fn(() => (playFn ? playFn(this) : Promise.resolve()));
      list.push(this);
    }
  }
  /** @type {any} */ (window).Audio = StubAudio;
  return list;
}
const resetVoice = () => {
  audioVoiceService.setSpeechPaused(false);
  audioVoiceService.cancelSpeech();
  audioVoiceService.setSpeechUnavailableHandler(null);
  /** @type {any} */ (audioVoiceService).setVoicePackIdsForTest?.(null);
};

describe("Step 1 v1.5 — Frozen Acceptance Cases (AC-401..AC-415)", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    const mm = () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    Object.assign(window, {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      cancelAnimationFrame: vi.fn(),
      matchMedia: mm
    });
    AudioFX.setEnabled(true);
    AudioFX.setSoundProfile("kalimba");
    AudioFX.setShutterSoundId("crystal");
    resetVoice();
  });
  afterEach(() => {
    resetVoice();
    delete (/** @type {any} */ (window).Audio);
    clearTts();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("AC-401: WELCOME_STEP_IDS has 4 compact steps with strict boundary navigation", () => {
    const wl = /** @type {any} */ (welcomeLogic);
    const ids = [
      "v13-welcome-step1",
      "v13-welcome-step2",
      "v13-welcome-step3",
      "v13-welcome-step4"
    ];
    expect([...wl.WELCOME_STEP_IDS]).toEqual(ids);
    expect(wl.resolveWelcomeStepIndex("v13-welcome-step1")).toBe(0);
    expect(wl.resolveWelcomeStepIndex("v13-welcome-step4")).toBe(3);
    expect(wl.getNextWelcomeStep("v13-welcome-step1", -1)).toBeNull();
    expect(wl.getNextWelcomeStep("v13-welcome-step1", 1)).toBe("v13-welcome-step2");
    expect(wl.getNextWelcomeStep("v13-welcome-step4", 1)).toBeNull();
    expect(wl.getNextWelcomeStep("v13-welcome-step4", -1)).toBe("v13-welcome-step3");
  });

  it("AC-402: WELCOME_TOUR_STEP_IDS has 3 tour steps and non-persisting Settings return routes", () => {
    const wl = /** @type {any} */ (welcomeLogic);
    expect([...wl.WELCOME_TOUR_STEP_IDS]).toEqual([
      "v13-tour-tips",
      "v13-tour-audio",
      "v13-tour-xray"
    ]);
    expect(wl.resolveWelcomeStepIndex("v13-tour-tips", "tour")).toBe(0);
    expect(wl.resolveWelcomeStepIndex("v13-tour-audio", "tour")).toBe(1);
    expect(wl.resolveWelcomeStepIndex("v13-tour-xray", "tour")).toBe(2);
    expect(wl.getNextWelcomeStep("v13-tour-tips", -1, "tour")).toBeNull();
    expect(wl.getNextWelcomeStep("v13-tour-tips", 1, "tour")).toBe("v13-tour-audio");
    expect(wl.getNextWelcomeStep("v13-tour-xray", 1, "tour")).toBeNull();
    const res = { targetScreen: null, openSheet: null, activateCamera: false, persistSeen: false };
    expect(wl.resolveWelcomeExitRoute("closeReplay", "tour")).toEqual(res);
    expect(wl.resolveWelcomeExitRoute("skip", "tour")).toEqual(res);
  });

  it("AC-403: COACH_HINT_KEYS.cameraSoloTips uses pozy_hint_camera_solo_v1 and gates on seen value", () => {
    const wl = /** @type {any} */ (welcomeLogic);
    expect(wl.COACH_HINT_KEYS.cameraSoloTips).toBe("pozy_hint_camera_solo_v1");
    expect(wl.shouldShowCoachHint("cameraSoloTips", null)).toBe(true);
    expect(wl.shouldShowCoachHint("cameraSoloTips", "1")).toBe(false);
  });

  it("AC-404: 4-step welcomeOverlay toggles #wb-top-back on steps 2..4 with zero #34D399 and zero sparkle", () => {
    const root = document.createElement("div");
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });
    overlay.open({ mode: "firstRun" });
    const ov = /** @type {any} */ (root.querySelector("#wb-overlay"));
    const bk = /** @type {any} */ (root.querySelector("#wb-top-back"));
    expect(bk && (bk.hidden || bk.style.display === "none")).toBe(true);
    expect(hasBadPaint(ov)).toBe(false);
    for (const s of ["v13-welcome-step2", "v13-welcome-step3", "v13-welcome-step4"]) {
      overlay.goToStep(/** @type {any} */ (s), 1);
      expect(!bk.hidden && bk.style.display !== "none").toBe(true);
      expect(hasBadPaint(ov)).toBe(false);
    }
    bk.click();
    expect(ov.dataset.activeStep).toBe("v13-welcome-step3");
    bk.click();
    expect(ov.dataset.activeStep).toBe("v13-welcome-step2");
    bk.click();
    expect(ov.dataset.activeStep).toBe("v13-welcome-step1");
    expect(bk.hidden || bk.style.display === "none").toBe(true);
    overlay.destroy();
  });

  it("AC-405: tour mode unpauses speech on v13-tour-audio, restores pause on close, and has zero speechSynthesis in welcome UI", () => {
    audioVoiceService.setSpeechPaused(true);
    const root = document.createElement("div");
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });
    overlay.open({ mode: /** @type {any} */ ("tour") });
    for (const p of ["v13-tour-tips", "v13-tour-audio", "v13-tour-xray"]) {
      expect(root.querySelector(`[data-panel="${p}"]`)).toBeTruthy();
    }
    overlay.goToStep(/** @type {any} */ ("v13-tour-audio"), 1);
    expect(audioVoiceService.isSpeechPaused()).toBe(false);
    overlay.close();
    expect(audioVoiceService.isSpeechPaused()).toBe(true);
    overlay.destroy();
    const uiDir = resolve(ROOT, "src/ui");
    const files = readdirSync(uiDir).filter((f) => f.startsWith("welcome") && f.endsWith(".js"));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      expect(readFileSync(resolve(uiDir, f), "utf8")).not.toMatch(
        /speechSynthesis|SpeechSynthesisUtterance/
      );
    }
  });

  it("AC-406: VOICE_PACK_RU_HINTS freezes 65 RU phrases and resolveVoiceClipUrl validates lang, text, availableIds and prototype keys", async () => {
    const [mPath, lPath] = ["../src/core/voicePackManifest.js", "../src/core/voicePackLogic.js"];
    const manifest = /** @type {any} */ (await import(mPath));
    const { resolveVoiceClipUrl: res } = /** @type {any} */ (await import(lPath));
    const call = (/** @type {Record<string, any>} */ o) =>
      res({ hintId: "hold", text: "", lang: "RU", availableIds: ["hold"], ...o });
    expect(Object.isFrozen(manifest.VOICE_PACK_RU_HINTS)).toBe(true);
    expect(Object.keys(manifest.VOICE_PACK_RU_HINTS)).toHaveLength(65);
    expect(manifest.VOICE_PACK_RU_HINTS.voice_prime).toBeTruthy();
    expect(call({})).toBe("./assets/voice/ru/hold.mp3");
    expect(call({ lang: "EN" })).toBeNull();
    expect(call({ text: "Другой текст" })).toBeNull();
    expect(call({ availableIds: [] })).toBeNull();
    expect(call({ hintId: "toString", availableIds: ["toString"] })).toBeNull();
  });

  it("AC-407: speakRussianHint and primeSpeechSynthesis play RU voice pack via window.Audio even without speechSynthesis", () => {
    const avs = /** @type {any} */ (audioVoiceService);
    const unavail = vi.fn();
    avs.setSpeechUnavailableHandler(unavail);
    clearTts();
    const list = installStubAudio();
    avs.setVoicePackIdsForTest(["hold", "voice_prime"]);
    expect(avs.speakRussianHint("", true, 5000, 3200, "hold")).toEqual({ ok: true });
    expect(avs.getLastVoicePlaybackSource()).toBe("pack");
    expect(list[0]?.src).toBe("./assets/voice/ru/hold.mp3");
    expect(avs.primeSpeechSynthesis({ speakTest: true })).toEqual({
      supported: true,
      missingRussianVoice: false
    });
    expect(list[1]?.src).toBe("./assets/voice/ru/voice_prime.mp3");
    expect(unavail).not.toHaveBeenCalled();
  });

  it("AC-408: onerror/reject falls back to TTS or tone (suppressed on timer t3), while NotAllowedError is not blacklisted", async () => {
    const avs = /** @type {any} */ (audioVoiceService);
    const oscs = installFakeAudioCtx();
    const speakSpy = installFakeTts();
    const listA = installStubAudio();
    avs.setVoicePackIdsForTest(["hold", "t3"]);
    avs.speakRussianHint("", true, 20000, 3200, "hold");
    listA[0].onerror?.(new Error("decode"));
    await flushMicro();
    expect(speakSpy).toHaveBeenCalledTimes(1);
    avs.speakRussianHint("", true, 30000, 3200, "hold");
    expect(listA).toHaveLength(1);
    expect(avs.getLastVoicePlaybackSource()).toBe("tts");

    clearTts();
    oscs.length = 0;
    const bad = () =>
      Promise.reject(Object.assign(new Error("bad"), { name: "NotSupportedError" }));
    installStubAudio(bad);
    avs.speakRussianHint("", true, 40000, 3200, "t3", true);
    await flushMicro();
    expect(oscs).toHaveLength(0);

    let first = true;
    const listC = installStubAudio(() => {
      if (!first) return Promise.resolve();
      first = false;
      return Promise.reject(Object.assign(new Error("gesture"), { name: "NotAllowedError" }));
    });
    avs.setVoicePackIdsForTest(["hold"]);
    avs.speakRussianHint("", true, 50000, 3200, "hold", true);
    await flushMicro();
    avs.speakRussianHint("", true, 60000, 3200, "hold", true);
    expect(listC).toHaveLength(2);
    expect(avs.getLastVoicePlaybackSource()).toBe("pack");
  });

  it("AC-409: cancelSpeech and setSpeechPaused pause active clip, reset currentTime, and ignore stale onerror/reject", async () => {
    const avs = /** @type {any} */ (audioVoiceService);
    const oscs = installFakeAudioCtx();
    const unavail = vi.fn();
    avs.setSpeechUnavailableHandler(unavail);
    clearTts();
    /** @type {(e: any) => void} */
    let rej = () => {};
    const list = installStubAudio(
      () =>
        new Promise((_, r) => {
          rej = r;
        })
    );
    avs.setVoicePackIdsForTest(["hold"]);
    avs.speakRussianHint("", true, 70000, 3200, "hold", true);
    list[0].currentTime = 1.4;
    avs.cancelSpeech();
    expect(list[0].pause).toHaveBeenCalled();
    expect(list[0].currentTime).toBe(0);
    list[0].onerror?.(new Error("stale"));
    rej(Object.assign(new Error("stale"), { name: "NotSupportedError" }));
    await flushMicro();
    expect(unavail).not.toHaveBeenCalled();
    expect(oscs).toHaveLength(0);

    const list2 = installStubAudio();
    avs.setVoicePackIdsForTest(["hold"]);
    avs.speakRussianHint("", true, 80000, 3200, "hold", true);
    list2[0].currentTime = 0.8;
    avs.setSpeechPaused(true);
    expect(list2[0].pause).toHaveBeenCalled();
    expect(list2[0].currentTime).toBe(0);
  });

  it("AC-410: classifyFetchRequest routes root/subpath voice MP3s to posematch-voice-v1 and blocks traversal with zero MP3 precache", () => {
    const cf = (/** @type {string} */ url, appOrigin = "https://pozy.app") =>
      classifyFetchRequest({ method: "GET", url, appOrigin });
    const hit = { strategy: "cache-first", cacheName: "posematch-voice-v1" };
    expect(cf("https://pozy.app/assets/voice/ru/hold.mp3")).toEqual(hit);
    expect(
      cf("https://u.github.io/Posematch/assets/voice/ru/hold.mp3", "https://u.github.io")
    ).toEqual(hit);
    expect(cf("https://pozy.app/assets/voice/ru/../a.mp3").strategy).toBe("bypass");
    expect(cf("https://pozy.app/assets/voice/ru/%252e/a.mp3").strategy).toBe("bypass");
    expect(ACTIVE_CACHE_NAMES).toContain("posematch-voice-v1");
    expect(PRECACHE_URLS.some((u) => u.endsWith(".mp3"))).toBe(false);
  });

  it("AC-411: VOICE_PASSPORT locks Nec_24000 mono LUFS parameters, 5 pilot IDs, and incremental missing-clip diff", async () => {
    const pPath = "../scripts/voice-pack-passport.mjs";
    const mod = /** @type {any} */ (await import(pPath));
    expect(mod.VOICE_PASSPORT).toMatchObject({
      voice: "Nec_24000",
      sampleRateHz: 24000,
      channels: 1,
      targetI_LUFS: -16,
      truePeakMax_dBTP: -1.5
    });
    expect(mod.VOICE_PASSPORT.pilotIds).toHaveLength(5);
    expect(mod.computeMissingVoiceClipIds(["hold", "t3", "t2"], ["hold"])).toEqual(["t3", "t2"]);
  });

  it("AC-412: resolveCameraNoPoseUiState keeps viewfinder open without no-pose card across pose and error states", () => {
    const fn = /** @type {any} */ (resolveCameraNoPoseUiState);
    const b = {
      isCameraScreen: true,
      hasPose: false,
      hasCameraError: false,
      isTimerRunning: false
    };
    expect(fn(b)).toEqual({ showDock: false, showNoPoseCard: false, showFreePosePill: true });
    expect(fn({ ...b, hasPose: true })).toEqual({
      showDock: true,
      showNoPoseCard: false,
      showFreePosePill: false
    });
    expect(fn({ ...b, hasCameraError: true })).toEqual({
      showDock: false,
      showNoPoseCard: false,
      showFreePosePill: false
    });
  });

  it("AC-413: #cam-freepose-wrap hides synchronously before first timer tick and disarms cleanly on finish or early exit", () => {
    const root = document.createElement("section");
    root.id = "screen-camera";
    navigateTo("camera");
    getState().activeReference = null;
    updateSettings({ captureMode: "manual", timer: 3 });
    updateRuntime({ cameraReady: true, cameraError: null });
    let hiddenDuring = false;
    let startTick = true;
    /** @type {ReturnType<typeof createCameraScreen> | null} */
    let view = null;
    view = createCameraScreen(root, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: () => {
        hiddenDuring = /** @type {HTMLElement} */ (root.querySelector("#cam-freepose-wrap")).hidden;
        if (startTick) view?.setTimerCountdown(3);
      }
    });
    view.render(getState());
    const wrap = /** @type {HTMLElement} */ (root.querySelector("#cam-freepose-wrap"));
    const btn = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-manual-shutter"));
    expect(wrap.hidden).toBe(false);
    btn.click();
    expect(hiddenDuring).toBe(true);
    expect(wrap.hidden).toBe(true);
    view.setTimerCountdown(null);
    expect(wrap.hidden).toBe(false);
    startTick = false;
    btn.click();
    expect(wrap.hidden).toBe(false);
    view.cleanup();
  });

  it("AC-414: mountCameraFreeShotView wires 3 >=44px Clear Glass actions with 0 blur, 0 sparkle, and safe setActive/cleanup lifecycle", () => {
    const [bottomEl, shutterRowEl] = [document.createElement("div"), document.createElement("div")];
    bottomEl.appendChild(shutterRowEl);
    const [onOpenIdeas, onChoosePose, onUploadPhoto] = [vi.fn(), vi.fn(), vi.fn()];
    const v = /** @type {any} */ (mountCameraFreeShotView)({
      bottomEl,
      shutterRowEl,
      onOpenIdeas,
      onChoosePose,
      onUploadPhoto
    });
    v.sync(true);
    const q = (/** @type {string} */ s) =>
      /** @type {HTMLButtonElement} */ (bottomEl.querySelector(s));
    const [b1, b2, b3] = [
      "#btn-cam-freepose-ideas",
      "#btn-cam-freepose-choose",
      "#btn-cam-freepose-upload"
    ].map(q);
    expect(b1?.querySelector(".pozy-squircle")).toBeTruthy();
    expect(b1?.textContent || "").not.toContain("\u2726");
    [b1, b2, b3].forEach((b) => b.click());
    expect([onOpenIdeas, onChoosePose, onUploadPhoto].map((f) => f.mock.calls.length)).toEqual([
      1, 1, 1
    ]);
    const css = readRel("styles/cameraParity.css");
    expect(css).toMatch(/min-height:\s*44px/);
    expect(css).not.toMatch(/backdrop-filter/i);
    v.setActive(false);
    v.sync(true);
    expect(b1.querySelector(".pozy-squircle")).toBeTruthy();
    v.cleanup();
    v.sync(true);
    expect(b1.querySelector(".pozy-squircle")).toBeTruthy();
    v.cleanup();
  });

  it("AC-415: exiting Step 4 Welcome via camera marks seen, activates camera, and shows open #cam-freepose-wrap with zero .cam-nopose-card", () => {
    localStorage.removeItem("pozy_welcome_seen_v1");
    const [welcomeRoot, appShell, tabBarWrap] = ["div", "main", "div"].map((t) =>
      document.createElement(t)
    );
    const screens = /** @type {any} */ ({});
    ["hub", "ideas", "calibration", "camera", "gallery", "settings"].forEach((n) => {
      screens[n] = document.createElement("section");
    });
    screens.camera.id = "screen-camera";
    navigateTo("camera");
    getState().activeReference = null;
    updateRuntime({ cameraReady: true, cameraError: null });
    const cam = createCameraScreen(screens.camera, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: vi.fn()
    });
    cam.render(getState());
    const onActivateCamera = vi.fn();
    const wiring = createAppWelcomeWiring({
      welcomeRoot,
      appShell,
      tabBarWrap,
      screens,
      mistLoader: null,
      bottomSheet: null,
      getState,
      navigateTo,
      updateSettings,
      onActivateCamera,
      onResumeSettings: vi.fn()
    });
    expect(wiring.maybeOpenOnColdStart({ search: "", hash: "" })).toBe(true);
    /** @type {HTMLButtonElement} */ (welcomeRoot.querySelector("#wb-entry-camera")).click();
    expect(localStorage.getItem("pozy_welcome_seen_v1")).toBe("1");
    expect(getState().currentScreen).toBe("camera");
    expect(onActivateCamera).toHaveBeenCalledTimes(1);
    expect(screens.camera.querySelector(".cam-nopose-card")).toBeNull();
    const wrap = /** @type {HTMLElement | null} */ (
      screens.camera.querySelector("#cam-freepose-wrap")
    );
    expect(wrap && !wrap.hidden).toBe(true);
    cam.cleanup();
    wiring.destroy();
  });
});
