/* global document, Event, window */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioVoiceService from "../src/services/audioVoiceService.js";
import { createWelcomeOverlay } from "../src/ui/welcomeOverlay.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = resolve(process.cwd());
/** @param {string} rel */
const readRel = (rel) => readFileSync(resolve(ROOT, rel), "utf8");

/** @param {any} node @param {string[]} out */
function collectDefIds(node, out) {
  if (!node || typeof node !== "object") return;
  if (node.tagName === "DEFS") {
    const walkDefs = (/** @type {any} */ n) => {
      for (const c of n.children || []) {
        const id = c.getAttribute?.("id") || c.id;
        if (id) out.push(id);
        walkDefs(c);
      }
    };
    walkDefs(node);
    return;
  }
  for (const c of node.children || []) collectDefIds(c, out);
}

describe("WELCOME-V13-COMPACT — 4-Step Overlay, 3-Step Tour & CSS", () => {
  /** @type {Map<string, Set<Function>>} */
  let winListeners;

  beforeEach(() => {
    installPosesMinimalDom();
    winListeners = new Map();
    Object.assign(window, {
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
      addEventListener: vi.fn((ev, fn) => {
        if (!winListeners.has(ev)) winListeners.set(ev, new Set());
        winListeners.get(ev)?.add(fn);
      }),
      removeEventListener: vi.fn((ev, fn) => {
        winListeners.get(ev)?.delete(fn);
      }),
      cancelAnimationFrame: vi.fn(),
      matchMedia: () => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
      }),
      speechSynthesis: {
        speaking: false,
        pending: false,
        speak: vi.fn(),
        cancel: vi.fn(),
        resume: vi.fn(),
        addEventListener: vi.fn(),
        getVoices: () => [{ lang: "ru-RU", name: "Russian", localService: true }]
      }
    });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class MockUtterance {
        /** @param {string} text */
        constructor(text) {
          this.text = text;
          this.lang = "";
          this.rate = 1;
          this.pitch = 1;
          this.voice = null;
        }
      }
    );
    vi.stubGlobal("DeviceOrientationEvent", class MockDoe {});
    AudioFX.setEnabled(true);
    AudioFX.setSoundProfile("kalimba");
    AudioFX.setShutterSoundId("crystal");
    audioVoiceService.setSpeechPaused(false);
    audioVoiceService.cancelSpeech();
  });

  afterEach(() => {
    audioVoiceService.setSpeechPaused(false);
    audioVoiceService.cancelSpeech();
    AudioFX.engine.ctx = null;
    AudioFX.setEnabled(true);
    AudioFX.setSoundProfile("kalimba");
    AudioFX.setShutterSoundId("crystal");
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("lifecycle open -> close -> reopen -> destroy has 0 duplicate SVG <defs> IDs and detaches preload images", () => {
    /** @type {any[]} */
    const createdImgs = [];
    vi.stubGlobal(
      "Image",
      class MockImg {
        constructor() {
          this.onload = null;
          this.onerror = null;
          this.src = "";
          createdImgs.push(this);
        }
      }
    );
    const root = document.createElement("div");
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });

    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step3" });
    expect(createdImgs.length).toBe(2);
    /** @type {string[]} */
    const ids1 = [];
    collectDefIds(root, ids1);
    expect(ids1.length).toBeGreaterThan(0);
    expect(new Set(ids1).size).toBe(ids1.length);

    overlay.close();
    expect(overlay.isOpen()).toBe(false);
    expect(createdImgs.every((img) => img.onload === null && img.onerror === null)).toBe(true);
    expect(winListeners.get("keydown")?.size ?? 0).toBe(0);
    expect(winListeners.get("resize")?.size ?? 0).toBe(0);

    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step3" });
    /** @type {string[]} */
    const ids2 = [];
    collectDefIds(root, ids2);
    expect(new Set(ids2).size).toBe(ids2.length);
    for (const id of ids2) expect(ids1).not.toContain(id);

    overlay.destroy();
    expect(overlay.isOpen()).toBe(false);
  });

  it("Step 1 renders 3-photo fan, cycles Pozy quotes without nested buttons, and advances to Step 2", () => {
    const root = document.createElement("div");
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });
    overlay.open({ mode: "firstRun" });

    expect(root.querySelector("#wb-stories")?.getAttribute("aria-valuemax")).toBe("4");
    expect(root.querySelectorAll(".wb-s1-card")).toHaveLength(3);
    const pozyBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelector("#wb-speech-bubble")
    );
    expect(pozyBtn?.querySelector("button")).toBeNull();
    const firstQuote = root.querySelector("#wb-speech-greeting")?.textContent;
    pozyBtn?.click();
    expect(root.querySelector("#wb-speech-greeting")?.textContent).not.toBe(firstQuote);

    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-s1-next"))?.click();
    expect(root.querySelector("#wb-overlay")?.getAttribute("data-active-step")).toBe(
      "v13-welcome-step2"
    );
    overlay.destroy();
  });

  it("Step 3 unmute calls AudioFX.setEnabled(true), setSoundProfile, onUpdateSettings BEFORE previewSoundProfile", () => {
    const root = document.createElement("div");
    /** @type {string[]} */
    const order = [];
    const setEnabledSpy = vi.spyOn(AudioFX, "setEnabled").mockImplementation((v) => {
      order.push(`setEnabled:${v}`);
      AudioFX.audioFxEnabled = Boolean(v);
    });
    const setProfSpy = vi.spyOn(AudioFX, "setSoundProfile").mockImplementation((p) => {
      order.push(`setSoundProfile:${p}`);
      AudioFX.soundProfile = p;
    });
    vi.spyOn(AudioFX.engine, "withContext").mockImplementation((_g, _fn) => {
      order.push("previewWithContext");
    });
    const onUpdateSettings = vi.fn((patch) => {
      order.push(`onUpdateSettings:${JSON.stringify(patch)}`);
    });

    const overlay = createWelcomeOverlay(root, {
      onExit: vi.fn(),
      getSettings: () => ({
        coating: "opal",
        audioFxEnabled: false,
        soundProfile: "kalimba",
        shutterSoundId: "crystal"
      }),
      onUpdateSettings
    });
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step3" });

    expect(
      /** @type {HTMLButtonElement} */ (root.querySelector("#wb-s8b-shutter-btn")).disabled
    ).toBe(true);
    expect(root.querySelector("#wb-s8bc-shutter-sec")?.classList.contains("is-muted")).toBe(true);

    /** @type {HTMLButtonElement | null} */ (
      root.querySelector('[data-style-profile="studio"]')
    )?.click();

    expect(order).toEqual([
      "setEnabled:true",
      "setSoundProfile:studio",
      'onUpdateSettings:{"audioFxEnabled":true,"soundProfile":"studio"}',
      "previewWithContext"
    ]);
    expect(
      /** @type {HTMLButtonElement} */ (root.querySelector("#wb-s8b-shutter-btn")).disabled
    ).toBe(false);

    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-s8b-coat-btn"))?.click();
    expect(onUpdateSettings).toHaveBeenCalledWith({ coating: "sakura" });

    const flash = root.querySelector("#wb-s8b-flash");
    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-s8b-shutter-btn"))?.click();
    expect(flash?.classList.contains("is-flashing")).toBe(true);

    expect(setEnabledSpy).toHaveBeenCalled();
    expect(setProfSpy).toHaveBeenCalled();
    overlay.destroy();
  });

  it("Step 2 starts at 42%, toggles Contour | Silhouette, cycles HUD 42%->68%->88% into 0.8s auto-shutter, and honors deterministic matchScore", () => {
    /** @type {Map<number, (ts: number) => void>} */
    const rafQueue = new Map();
    let seq = 0;
    const reqRaf = vi.fn((cb) => {
      const id = (seq += 1);
      rafQueue.set(id, cb);
      return id;
    });
    const canRaf = vi.fn((id) => rafQueue.delete(id));
    window.requestAnimationFrame = reqRaf;
    window.cancelAnimationFrame = canRaf;
    const flush = (/** @type {number} */ ts) => {
      const list = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of list) cb(ts);
    };

    const unlockSpy = vi.spyOn(AudioFX, "unlock");
    const shutterSpy = vi.spyOn(AudioFX, "shutter");
    const root = document.createElement("div");
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step2" });
    flush(0);

    expect(winListeners.get("deviceorientation")?.size ?? 0).toBe(0);
    expect(root.querySelector("#wb-hud-pct")?.textContent).toBe("42%");
    expect(root.querySelector("#wb-hud-state")?.textContent).toBe("Наводим");
    expect(root.querySelector("#wb-step3-wrapper")?.classList.contains("is-locked")).toBe(false);

    // Toggle Silhouette mode -> updates scene with 0 emerald
    /** @type {HTMLButtonElement | null} */ (
      root.querySelector('[data-s2-style="silhouette"]')
    )?.click();
    expect(root.querySelector("#wb-overlay")?.getAttribute("data-scene")).toBe("silhouette");
    /** @type {HTMLButtonElement | null} */ (
      root.querySelector('[data-s2-style="contour"]')
    )?.click();
    expect(root.querySelector("#wb-overlay")?.getAttribute("data-scene")).toBe("viewfinder");

    const slider = /** @type {HTMLInputElement | null} */ (root.querySelector("#wb-match-slider"));
    slider?.dispatchEvent(new Event("pointerdown"));
    expect(unlockSpy).toHaveBeenCalledWith(true);

    const hudBtn = /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-hud-pill"));
    hudBtn?.click();
    expect(root.querySelector("#wb-hud-pct")?.textContent).toBe("68%");
    expect(root.querySelector("#wb-hud-state")?.textContent).toBe("Почти!");
    expect(root.querySelector("#wb-step3-wrapper")?.classList.contains("is-hint")).toBe(true);

    hudBtn?.click();
    expect(root.querySelector("#wb-hud-pct")?.textContent).toBe("88%");
    expect(root.querySelector("#wb-hud-state")?.textContent).toBe("Замри");
    expect(root.querySelector("#wb-step3-wrapper")?.classList.contains("is-holding")).toBe(true);
    flush(100);
    flush(900);
    expect(root.querySelector("#wb-step3-wrapper")?.classList.contains("is-captured")).toBe(true);
    expect(root.querySelector("#wb-hud-state")?.textContent).toBe("Готово!");
    expect(shutterSpy).toHaveBeenCalledWith(false);

    shutterSpy.mockClear();
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step2", matchScore: 88 });
    expect(root.querySelector("#wb-step3-wrapper")?.classList.contains("is-locked")).toBe(true);
    expect(root.querySelector("#wb-step3-wrapper")?.classList.contains("is-captured")).toBe(true);
    expect(shutterSpy).not.toHaveBeenCalled();

    overlay.destroy();
  });

  it("Step 2 degrades cleanly on ph.onerror, recovers via #wb-offline-retry or ph.onload, and resets photo layer on Step 1", () => {
    const root = document.createElement("div");
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step2" });

    const ov = root.querySelector(".welcome-cinema-overlay");
    const photoLayer = /** @type {HTMLElement | null} */ (
      root.querySelector("#wb-photo-cam-layer")
    );
    const heroImg = /** @type {any} */ (root.querySelector("#wb-hero-photo"));
    expect(ov?.getAttribute("data-scene")).toBe("viewfinder");
    expect(heroImg.classList.contains("is-cam-framed")).toBe(true);
    expect(photoLayer?.style.transform).toContain("translate3d");

    heroImg.onerror();
    expect(ov?.getAttribute("data-scene")).toBe("offline");
    expect(root.querySelector("#wb-hud-state")?.textContent).toBe("Офлайн");
    expect(
      root.querySelector("#wb-mentor-strip")?.classList.contains("wb-mentor-strip--warn")
    ).toBe(true);
    const retryBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelector("#wb-offline-retry")
    );
    expect(retryBtn?.style.display).not.toBe("none");

    retryBtn?.click();
    expect(ov?.getAttribute("data-scene")).toBe("viewfinder");
    expect(root.querySelector("#wb-hud-state")?.textContent).toBe("Наводим");

    overlay.goToStep("v13-welcome-step1", -1);
    expect(heroImg.classList.contains("is-cam-framed")).toBe(false);
    expect(photoLayer?.style.transform).toBe("");
    expect(heroImg.style.left).toBe("");

    overlay.goToStep("v13-welcome-step2", 1);
    expect(heroImg.classList.contains("is-cam-framed")).toBe(true);
    expect(photoLayer?.style.transform).toContain("translate3d");

    const slider = /** @type {HTMLInputElement | null} */ (root.querySelector("#wb-match-slider"));
    if (slider) {
      slider.value = "88";
      slider.dispatchEvent(new Event("input"));
    }
    overlay.goToStep("v13-welcome-step1", -1);
    overlay.goToStep("v13-welcome-step2", 1);
    expect(root.querySelector("#wb-hud-pct")?.textContent).toBe("42%");
    expect(root.querySelector("#wb-hud-state")?.textContent).toBe("Наводим");
    expect(root.querySelector("#wb-step3-wrapper")?.classList.contains("is-locked")).toBe(false);

    overlay.destroy();
  });

  it("Tour mode (3 steps) supports aim 2/4, locked 4/4, audioVoiceService speech + double pauseTransient preservation, and X-Ray", () => {
    const root = document.createElement("div");
    const onExit = vi.fn();
    const resetSpy = vi.spyOn(AudioFX, "resetProximityGate");
    const speakSpy = /** @type {ReturnType<typeof vi.fn>} */ (window.speechSynthesis.speak);
    const cancelSpy = /** @type {ReturnType<typeof vi.fn>} */ (window.speechSynthesis.cancel);
    audioVoiceService.setSpeechPaused(true);

    const overlay = createWelcomeOverlay(root, { onExit });

    // Aim preset 2/4 -> 0 .is-locked, unpauses speech
    overlay.open({ mode: "tour", initialStep: "v13-tour-audio", audioAim: true });
    expect(root.querySelector("#wb-stories")?.getAttribute("aria-valuemax")).toBe("3");
    expect(audioVoiceService.isSpeechPaused()).toBe(false);
    expect(root.querySelector("#panel-step5")?.classList.contains("is-locked")).toBe(false);
    expect(root.querySelector("#panel-step5")?.classList.contains("is-hint")).toBe(true);
    expect(root.querySelector("#wb-s5-stage-pill")?.textContent).toContain("3 / 4");

    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-voice-pill"))?.click();
    expect(speakSpy).toHaveBeenCalled();
    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-toggle-voice"))?.click();
    expect(cancelSpy).toHaveBeenCalled();

    // Double pauseTransient() must NOT clobber original paused=true state!
    overlay.pauseTransient();
    overlay.pauseTransient();
    expect(audioVoiceService.isSpeechPaused()).toBe(true);

    // Locked preset 4/4 -> .is-locked
    overlay.open({ mode: "tour", initialStep: "v13-tour-audio" });
    expect(root.querySelector("#panel-step5")?.classList.contains("is-locked")).toBe(true);
    expect(root.querySelector("#wb-s5-stage-pill")?.textContent).toContain("4 / 4");

    // Reroll resets back to 1/4 fresh
    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-audio-reroll-2d"))?.click();
    expect(root.querySelector("#panel-step5")?.classList.contains("is-locked")).toBe(false);
    expect(root.querySelector("#wb-s5-stage-pill")?.textContent).toContain("1 / 4");
    expect(resetSpy).toHaveBeenCalled();

    // Advance to v13-tour-xray, test joints + rescan, and finish tour -> closeReplay in tour mode
    overlay.goToStep("v13-tour-xray", 1);
    expect(audioVoiceService.isSpeechPaused()).toBe(true);
    expect(root.querySelectorAll(".wb-xray-joint-hit").length).toBe(3);
    /** @type {HTMLButtonElement | null} */ (root.querySelector('[data-xray-pt="knee"]'))?.click();
    expect(root.querySelector("#wb-xray-mentor-text")?.textContent).toContain("Левое колено");
    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-xray-rescan-btn"))?.click();
    expect(root.querySelector("#wb-xray-scanline")?.classList.contains("is-scanning")).toBe(true);

    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-s6-xray-next"))?.click();
    expect(onExit).toHaveBeenCalledWith("closeReplay", "tour");
    expect(audioVoiceService.isSpeechPaused()).toBe(true);
    overlay.destroy();
  });

  it("Step 4 renders 4 clean entries with 0 sparkles, routes 'surprise'/'camera', and adapts cleanly for Replay mode", () => {
    const root = document.createElement("div");
    const onExit = vi.fn();
    const overlay = createWelcomeOverlay(root, { onExit });
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step4" });

    expect(/** @type {HTMLButtonElement} */ (root.querySelector("#wb-skip-btn")).hidden).toBe(true);
    expect(/** @type {HTMLButtonElement} */ (root.querySelector("#wb-top-back")).hidden).toBe(
      false
    );
    expect(root.textContent || "").not.toContain("\u2726");

    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-s8-bubble-surprise"))?.click();
    expect(overlay.isOpen()).toBe(false);
    expect(onExit).toHaveBeenCalledWith("surprise", "firstRun");

    onExit.mockClear();
    overlay.open({ mode: "replay", initialStep: "v13-welcome-step4" });
    expect(root.querySelector("#wb-skip-btn")?.textContent).toContain("Закрыть");
    const primaryBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelector("#wb-s8-bubble-surprise")
    );
    expect(primaryBtn?.textContent).toContain("Вернуться в Настройки");
    primaryBtn?.click();
    expect(onExit).toHaveBeenCalledWith("closeReplay", "replay");
    overlay.destroy();
  });

  it("static hygiene: 0 emerald in JS & non-trainer CSS, 0 @ts-ignore, 0 middots, 0 filter in @keyframes, 0 direct speechSynthesis", () => {
    const jsFiles = [
      "src/ui/welcomeOverlay.js",
      "src/ui/welcomeStageHelpers.js",
      "src/ui/welcomeIntroViews.js",
      "src/ui/welcomeStyleView.js",
      "src/ui/welcomeHeadphonesSvg.js",
      "src/ui/welcomeTrainerView.js",
      "src/ui/welcomeExploreViews.js",
      "src/ui/welcomeAudioGameView.js",
      "src/ui/welcomeFinishView.js",
      "src/ui/welcomeDomHelpers.js",
      "src/ui/welcomeCoachHints.js"
    ];
    for (const f of jsFiles) {
      const code = readRel(f);
      expect(code, `${f} emerald`).not.toMatch(/#34d399|52,\s*211,\s*153/i);
      expect(code, `${f} ts-ignore`).not.toMatch(/@ts-ignore/);
      expect(code, `${f} middot`).not.toContain("·");
      expect(code, `${f} forbidden cam terms`).not.toMatch(/фронт|тыл/i);
      expect(code, `${f} speechSynthesis`).not.toMatch(/speechSynthesis|SpeechSynthesisUtterance/);
    }

    const cssFiles = [
      "styles/welcomeOverlay.css",
      "styles/welcomeShellFan.css",
      "styles/welcomeTrainers.css",
      "styles/welcomeAudioGame.css",
      "styles/welcomeExplore.css",
      "styles/welcomeStyle.css",
      "styles/welcomeStyleLenses.css",
      "styles/welcomeFinishAndHints.css"
    ];
    for (const f of cssFiles) {
      const css = readRel(f);
      if (f !== "styles/welcomeTrainers.css") {
        expect(css, `${f} emerald`).not.toMatch(/#34d399|52,\s*211,\s*153/i);
      }
      for (const m of css.matchAll(/@keyframes\s+[^{]+\{[\s\S]*?\n\}/g)) {
        expect(m[0], `${f} filter in @keyframes`).not.toMatch(/\bfilter\s*:/i);
      }
    }
    const trainersCss = readRel("styles/welcomeTrainers.css");
    expect(trainersCss).toContain(".wb-step3-stage .wb-mentor-strip.wb-s5-mentor");
    expect(trainersCss).toContain(".wb-step3-stage .wb-tr-box.wb-mentor-strip--warn");
  });
});
