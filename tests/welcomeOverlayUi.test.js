/* global document, Event, window */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioFX } from "../src/services/audioFx.js";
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

describe("WELCOME-V13 — UI Overlay, Views & CSS (Echelon 2A)", () => {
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
        speak: vi.fn(),
        cancel: vi.fn(),
        getVoices: () => [{ lang: "ru-RU", name: "Russian" }]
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
  });

  afterEach(() => {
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

  it("Step 4 degrades to v13-welcome-offline on photo error and recovers on Retry", () => {
    const root = document.createElement("div");
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step4" });

    const ov = root.querySelector(".welcome-cinema-overlay");
    const heroImg = /** @type {any} */ (root.querySelector("#wb-hero-photo"));
    expect(ov?.getAttribute("data-scene")).toBe("photo");

    heroImg.onerror();
    expect(ov?.getAttribute("data-scene")).toBe("offline");
    expect(
      root.querySelector("#wb-mentor-strip")?.classList.contains("wb-mentor-strip--warn")
    ).toBe(true);
    const retryBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelector("#wb-offline-retry")
    );
    expect(retryBtn?.style.display).not.toBe("none");

    retryBtn?.click();
    expect(ov?.getAttribute("data-scene")).toBe("photo");
    expect(
      root.querySelector("#wb-mentor-strip")?.classList.contains("wb-mentor-strip--warn")
    ).toBe(false);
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

    // Starts muted -> all shutters & top shutter chip disabled
    expect(
      /** @type {HTMLButtonElement} */ (root.querySelector("#wb-s8b-shutter-btn")).disabled
    ).toBe(true);
    expect(root.querySelector("#wb-s8bc-shutter-sec")?.classList.contains("is-muted")).toBe(true);

    // Unmute by selecting Studio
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

    // Coating top capsule cycles opal -> sakura (4-theme order: opal, sakura, champagne, mint)
    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-s8b-coat-btn"))?.click();
    expect(onUpdateSettings).toHaveBeenCalledWith({ coating: "sakura" });

    // Shutter preview triggers flash curtain
    const flash = root.querySelector("#wb-s8b-flash");
    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-s8b-shutter-btn"))?.click();
    expect(flash?.classList.contains("is-flashing")).toBe(true);

    expect(setEnabledSpy).toHaveBeenCalled();
    expect(setProfSpy).toHaveBeenCalled();
    overlay.destroy();
  });

  it("Step 5 starts at 42%, cycles HUD 42%->68%->88% into 0.8s auto-shutter, and honors deterministic matchScore", () => {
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
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step5" });
    flush(0);

    expect(winListeners.get("deviceorientation")?.size ?? 0).toBe(0);
    expect(root.querySelector("#wb-hud-pct")?.textContent).toBe("42%");
    expect(root.querySelector("#wb-hud-state")?.textContent).toBe("Наводим");
    expect(root.querySelector("#wb-step3-wrapper")?.classList.contains("is-locked")).toBe(false);

    // Slider pointerdown unlocks Web Audio
    const slider = /** @type {HTMLInputElement | null} */ (root.querySelector("#wb-match-slider"));
    slider?.dispatchEvent(new Event("pointerdown"));
    expect(unlockSpy).toHaveBeenCalledWith(true);

    // HUD pill cycles 42% -> 68% -> 88% (0.8s hold -> captured)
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
    expect(root.querySelector("#wb-captured-stamp-text")?.textContent).toBe("Снято 88%");
    expect(shutterSpy).toHaveBeenCalledWith(false);

    // Programmatic matchScore snapshot sets .is-locked.is-captured deterministically without shutter audio
    shutterSpy.mockClear();
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step5", matchScore: 88 });
    expect(root.querySelector("#wb-step3-wrapper")?.classList.contains("is-locked")).toBe(true);
    expect(root.querySelector("#wb-step3-wrapper")?.classList.contains("is-captured")).toBe(true);
    expect(shutterSpy).not.toHaveBeenCalled();

    overlay.destroy();
  });

  it("Step 5 degrades cleanly on ph.onerror, recovers on ph.onload, and resets photo layer on Step 4", () => {
    const root = document.createElement("div");
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step5" });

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
      root
        .querySelector("#wb-s3-whisper-text")
        ?.parentElement?.classList.contains("wb-mentor-strip--warn")
    ).toBe(true);

    heroImg.onload();
    expect(ov?.getAttribute("data-scene")).toBe("viewfinder");
    expect(root.querySelector("#wb-hud-state")?.textContent).toBe("Наводим");

    overlay.goToStep("v13-welcome-step4", -1);
    expect(heroImg.classList.contains("is-cam-framed")).toBe(false);
    expect(photoLayer?.style.transform).toBe("");
    expect(heroImg.style.left).toBe("");

    overlay.goToStep("v13-welcome-step5", 1);
    expect(heroImg.classList.contains("is-cam-framed")).toBe(true);
    expect(photoLayer?.style.transform).toContain("translate3d");

    // Mid-hold Step 5 (88%) -> Step 4 -> Step 5 resets cleanly to 42% (never emerald 88% | Наводим)
    const slider = /** @type {HTMLInputElement | null} */ (root.querySelector("#wb-match-slider"));
    if (slider) {
      slider.value = "88";
      slider.dispatchEvent(new Event("input"));
    }
    overlay.goToStep("v13-welcome-step4", -1);
    overlay.goToStep("v13-welcome-step5", 1);
    expect(root.querySelector("#wb-hud-pct")?.textContent).toBe("42%");
    expect(root.querySelector("#wb-hud-state")?.textContent).toBe("Наводим");
    expect(root.querySelector("#wb-step3-wrapper")?.classList.contains("is-locked")).toBe(false);

    overlay.destroy();
  });

  it("Step 7 Variant A supports aim 2/4, locked 4/4, toggles, speechSynthesis, and resetProximityGate", () => {
    const root = document.createElement("div");
    const resetSpy = vi.spyOn(AudioFX, "resetProximityGate");
    const speakSpy = /** @type {ReturnType<typeof vi.fn>} */ (window.speechSynthesis.speak);
    const cancelSpy = /** @type {ReturnType<typeof vi.fn>} */ (window.speechSynthesis.cancel);
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });

    // Aim preset 2/4 -> 0 .is-locked
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step7", audioAim: true });
    expect(root.querySelector("#panel-step5")?.classList.contains("is-locked")).toBe(false);
    expect(root.querySelector("#panel-step5")?.classList.contains("is-hint")).toBe(true);
    expect(root.querySelector("#wb-s5-stage-pill")?.textContent).toContain("3 / 4");

    // Voice pill speaks ru-RU; turning off voice cancels speechSynthesis
    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-voice-pill"))?.click();
    expect(speakSpy).toHaveBeenCalled();
    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-toggle-voice"))?.click();
    expect(cancelSpy).toHaveBeenCalled();

    // Locked preset 4/4 -> .is-locked
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step7" });
    expect(root.querySelector("#panel-step5")?.classList.contains("is-locked")).toBe(true);
    expect(root.querySelector("#wb-s5-stage-pill")?.textContent).toContain("4 / 4");

    // Reroll resets back to 1/4 fresh
    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-audio-reroll-2d"))?.click();
    expect(root.querySelector("#panel-step5")?.classList.contains("is-locked")).toBe(false);
    expect(root.querySelector("#wb-s5-stage-pill")?.textContent).toContain("1 / 4");
    expect(resetSpy).toHaveBeenCalled();

    overlay.destroy();
  });

  it("Step 8 X-Ray syncs 3 joints with chips and triggers scanline without toasts", () => {
    const root = document.createElement("div");
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step8" });

    expect(root.querySelectorAll(".wb-xray-joint-hit").length).toBe(3);
    /** @type {HTMLButtonElement | null} */ (root.querySelector('[data-xray-pt="knee"]'))?.click();
    expect(root.querySelector("#wb-xray-mentor-text")?.textContent).toContain("Левое колено");

    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-xray-rescan-btn"))?.click();
    expect(root.querySelector("#wb-xray-scanline")?.classList.contains("is-scanning")).toBe(true);
    expect(root.querySelector(".is-locked")).toBeNull();
    overlay.destroy();
  });

  it("Step 9 rotates 3-card fan, routes 'surprise', and adapts cleanly for Replay mode", () => {
    const root = document.createElement("div");
    const onExit = vi.fn();
    const overlay = createWelcomeOverlay(root, { onExit });
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step9" });

    // Skip hidden on Step 9 firstRun
    expect(/** @type {HTMLButtonElement} */ (root.querySelector("#wb-skip-btn")).hidden).toBe(true);

    // Fan click rotates slots
    const cards = Array.from(root.querySelectorAll(".wb-s9a-card"));
    const before = cards.map((c) => c.getAttribute("data-s9a-slot"));
    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-s9a-fan-btn"))?.click();
    const after = cards.map((c) => c.getAttribute("data-s9a-slot"));
    expect(before).toEqual(["left", "center", "right"]);
    expect(after).toEqual(["center", "right", "left"]);

    // Surprise CTA exits with ("surprise", "firstRun") and closes overlay first
    /** @type {HTMLButtonElement | null} */ (root.querySelector("#wb-s8-bubble-surprise"))?.click();
    expect(overlay.isOpen()).toBe(false);
    expect(onExit).toHaveBeenCalledWith("surprise", "firstRun");

    // Replay mode hides fan & surprise, promotes primary card to Pearl -> closeReplay
    onExit.mockClear();
    overlay.open({ mode: "replay", initialStep: "v13-welcome-step9" });
    expect(/** @type {HTMLButtonElement} */ (root.querySelector("#wb-s9a-fan-btn")).hidden).toBe(
      true
    );
    expect(
      /** @type {HTMLButtonElement} */ (root.querySelector("#wb-s8-bubble-surprise")).hidden
    ).toBe(true);
    const primaryCard = root.querySelector("#wb-entry-ideas");
    expect(primaryCard?.classList.contains("wb-entry-card--pearl")).toBe(true);
    expect(root.querySelector("#wb-skip-btn")?.textContent).toContain("Закрыть");

    /** @type {HTMLButtonElement | null} */ (primaryCard)?.click();
    expect(onExit).toHaveBeenCalledWith("closeReplay", "replay");
    overlay.destroy();
  });

  it("static hygiene: 0 emerald in JS & non-trainer CSS, 0 @ts-ignore, 0 middots, 0 filter in @keyframes", () => {
    const jsFiles = [
      "src/ui/welcomeOverlay.js",
      "src/ui/welcomeStageHelpers.js",
      "src/ui/welcomeIntroViews.js",
      "src/ui/welcomeStyleView.js",
      "src/ui/welcomeTrainerView.js",
      "src/ui/welcomeExploreViews.js",
      "src/ui/welcomeAudioGameView.js",
      "src/ui/welcomeFinishView.js"
    ];
    for (const f of jsFiles) {
      const code = readRel(f);
      expect(code, `${f} emerald`).not.toMatch(/#34d399|52,\s*211,\s*153/i);
      expect(code, `${f} ts-ignore`).not.toMatch(/@ts-ignore/);
      expect(code, `${f} middot`).not.toContain("·");
      expect(code, `${f} forbidden cam terms`).not.toMatch(/фронт|тыл/i);
    }

    const cssFiles = [
      "styles/welcomeOverlay.css",
      "styles/welcomeTrainers.css",
      "styles/welcomeAudioGame.css",
      "styles/welcomeExplore.css",
      "styles/welcomeStyle.css",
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
