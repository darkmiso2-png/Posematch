/* global document, localStorage, window */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { WELCOME_COACH_HINT_COPY } from "../src/core/welcomeContentData.js";
import { COACH_HINT_KEYS } from "../src/core/welcomeLogic.js";
import { AudioFX } from "../src/services/audioFx.js";
import {
  cancelSpeech,
  isSpeechPaused,
  setSpeechPaused
} from "../src/services/audioVoiceService.js";
import { Haptics } from "../src/services/hapticsService.js";
import { getState, navigateTo, updateSettings } from "../src/state/store.js";
import { installAppLifecycleListeners } from "../src/ui/appLifecycleWiring.js";
import { createAppWelcomeWiring } from "../src/ui/appWelcomeWiring.js";
import { createWelcomeOverlay } from "../src/ui/welcomeOverlay.js";
import { renderIdeaPoseDetailSheet } from "../src/ui/ideasPoseDetailView.js";
import { renderIdeaSurpriseSheet } from "../src/ui/ideasSurpriseSheetView.js";
import { createGalleryScreen } from "../src/ui/screens/galleryScreen.js";
import { createAboutPozyCard } from "../src/ui/screens/settingsAboutCard.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import {
  createCameraSoloTipsCoachHint,
  createGalleryXrayCoachHint,
  mountPosePillsCoachHint,
  mountSurpriseSwipeCoachHint
} from "../src/ui/welcomeCoachHints.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = resolve(process.cwd());
const EMERALD_RE = new RegExp("#34" + "d399|52,\\s*211,\\s*153", "i");
/** @param {string} rel */
const readRel = (rel) => readFileSync(resolve(ROOT, rel), "utf8");

/** @param {string} css @param {string} sel @param {string} [prop] */
function readPropPx(css, sel, prop = "height") {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = css.match(new RegExp(`${esc}[^{]*\\{[^}]*${prop}:\\s*(\\d+)px`, "i"));
  return m ? Number(m[1]) : 0;
}

/** @param {string} id @param {Partial<import("../src/core/types.js").CapturedShot>} [patch] */
const makeShot = (id, patch = {}) => ({
  id,
  referenceId: "pose-stand",
  referenceName: "Стоя прямо",
  imageUrl: `blob:https://pozy.local/${id}`,
  score: 73,
  userLandmarks: createDefaultSkeleton(),
  refLandmarks: createDefaultSkeleton(),
  createdAt: 1712345678901,
  ...patch
});

/** @param {string} id @param {string} name */
function makePose(id, name) {
  const skel = createDefaultSkeleton();
  return /** @type {import("../src/core/types.js").PoseReference} */ ({
    id,
    name,
    source: "preset",
    category: "fullbody",
    framing: "full",
    photoUrl: "./assets/images/pose-stand-straight.jpg",
    imageDataUrl: "",
    aspect: 0.75,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1700000000000
  });
}

function setupTestDom() {
  installPosesMinimalDom();
  Object.assign(window, {
    setTimeout: (...args) => globalThis.setTimeout(.../** @type {[any, any]} */ (args)),
    clearTimeout: (id) => globalThis.clearTimeout(id),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    matchMedia: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
  });
  const baseCreateEl = document.createElement.bind(document);
  /** @type {any} */ (document).body = baseCreateEl("body");
}

describe("WELCOME-V13-COMPACT Layer 2 — 4 Coach Hints (posePills, surpriseSwipe, galleryXray, cameraSoloTips)", () => {
  beforeEach(() => setupTestDom());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("mounts posePills & surpriseSwipe hints with chip Pozy, 0 emerald, and self-dismiss persistence", () => {
    const host = document.createElement("div");
    const dismissSpy = vi.spyOn(AudioFX, "softDismiss").mockImplementation(() => {});
    const tickSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});

    const h1 = mountPosePillsCoachHint(host, "RU");
    expect(h1?.el.classList.contains("wb-coach-hint")).toBe(true);
    expect(h1?.el.getAttribute("data-coach-hint")).toBe("posePills");
    expect(h1?.el.querySelector(".pozy-squircle--chip")).toBeTruthy();
    expect(h1?.el.textContent).toContain(WELCOME_COACH_HINT_COPY.posePills.ru);
    expect(host.innerHTML).not.toMatch(EMERALD_RE);

    h1?.el.click();
    expect(dismissSpy).toHaveBeenCalledTimes(1);
    expect(tickSpy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(COACH_HINT_KEYS.posePills)).toBe("1");
    expect(host.querySelector(".wb-coach-hint")).toBeNull();
    expect(mountPosePillsCoachHint(host, "RU")).toBeNull();

    const h2 = mountSurpriseSwipeCoachHint(host, "EN");
    expect(h2?.el.textContent).toContain(WELCOME_COACH_HINT_COPY.surpriseSwipe.en);
    h2?.el.click();
    expect(localStorage.getItem(COACH_HINT_KEYS.surpriseSwipe)).toBe("1");
    expect(mountSurpriseSwipeCoachHint(host, "EN")).toBeNull();
  });

  it("controls cameraSoloTips hint slot with RU/EN sync, 0 emerald, 0 blur, and pozy_hint_camera_solo_v1 persistence", () => {
    const slot = document.createElement("div");
    const hint = createCameraSoloTipsCoachHint(slot, "RU");
    expect(slot.hidden).toBe(true);

    hint.sync({ show: false, lang: "RU" });
    expect(slot.hidden).toBe(true);

    hint.sync({ show: true, lang: "RU" });
    expect(slot.hidden).toBe(false);
    const btn = /** @type {HTMLButtonElement | null} */ (
      slot.querySelector('[data-coach-hint="cameraSoloTips"]')
    );
    expect(btn).toBeTruthy();
    expect(btn?.querySelector(".pozy-squircle--chip")).toBeTruthy();
    expect(btn?.textContent).toContain(WELCOME_COACH_HINT_COPY.cameraSoloTips.ru);
    expect(slot.innerHTML).not.toMatch(EMERALD_RE);

    hint.sync({ show: true, lang: "EN" });
    expect(btn?.textContent).toContain(WELCOME_COACH_HINT_COPY.cameraSoloTips.en);

    btn?.click();
    expect(localStorage.getItem(COACH_HINT_KEYS.cameraSoloTips)).toBe("1");
    expect(slot.hidden).toBe(true);
    hint.sync({ show: true, lang: "RU" });
    expect(slot.hidden).toBe(true);

    const hintsCss = readRel("styles/welcomeFinishAndHints.css");
    expect(hintsCss).not.toMatch(/backdrop-filter:\s*blur/i);
    expect(hintsCss).not.toMatch(EMERALD_RE);
    hint.destroy();
  });

  it("integrates posePills hint in ideasPoseDetailView with delegated chip click & cleanup", () => {
    const pack = IDEA_PACKS[0];
    const pose = pack.poses[0];
    /** @type {Array<() => void>} */
    const cleanups = [];
    const panel = document.createElement("div");
    const makeCtx = () =>
      /** @type {any} */ ({
        uiLang: "RU",
        close: vi.fn(),
        registerCleanup: (fn) => cleanups.push(fn)
      });
    renderIdeaPoseDetailSheet(
      panel,
      { packId: pack.id, poseId: pose.id },
      makeCtx(),
      /** @type {any} */ ({ getState }),
      vi.fn()
    );

    expect(panel.querySelector('[data-coach-hint="posePills"]')).toBeTruthy();
    const coachRow = /** @type {HTMLElement} */ (panel.querySelector(".idea-cond-row"));
    const firstChip = /** @type {HTMLElement} */ (coachRow.querySelector(".idea-cond-chip"));

    coachRow.dispatchEvent(/** @type {any} */ ({ type: "click", target: coachRow }));
    expect(localStorage.getItem(COACH_HINT_KEYS.posePills)).toBeNull();

    coachRow.dispatchEvent(/** @type {any} */ ({ type: "click", target: firstChip }));
    expect(localStorage.getItem(COACH_HINT_KEYS.posePills)).toBe("1");
    expect(panel.querySelector('[data-coach-hint="posePills"]')).toBeNull();

    cleanups.forEach((fn) => fn());
    expect(coachRow.removeEventListener).toHaveBeenCalledWith("click", expect.any(Function));

    const panel2 = document.createElement("div");
    renderIdeaPoseDetailSheet(
      panel2,
      { packId: pack.id, poseId: pose.id },
      makeCtx(),
      /** @type {any} */ ({ getState }),
      vi.fn()
    );
    expect(panel2.querySelector('[data-coach-hint="posePills"]')).toBeNull();
  });

  it("integrates surpriseSwipe hint in ideasSurpriseSheetView: cleanup preserves unseen, advance dismisses", () => {
    vi.useFakeTimers();
    const openSurprise = () => {
      /** @type {Array<() => void>} */
      const cleanups = [];
      const panel = document.createElement("div");
      renderIdeaSurpriseSheet(
        panel,
        {},
        /** @type {any} */ ({
          uiLang: "RU",
          close: vi.fn(),
          registerCleanup: (fn) => cleanups.push(fn)
        }),
        /** @type {any} */ ({ getState }),
        vi.fn()
      );
      return { panel, cleanup: () => cleanups.forEach((fn) => fn()) };
    };

    const s1 = openSurprise();
    expect(s1.panel.querySelector('[data-coach-hint="surpriseSwipe"]')).toBeTruthy();
    s1.cleanup();
    expect(s1.panel.querySelector('[data-coach-hint="surpriseSwipe"]')).toBeNull();
    expect(localStorage.getItem(COACH_HINT_KEYS.surpriseSwipe)).toBeNull();

    const s2 = openSurprise();
    expect(s2.panel.querySelector('[data-coach-hint="surpriseSwipe"]')).toBeTruthy();
    /** @type {HTMLButtonElement | null} */ (
      s2.panel.querySelector(".surprise-reroll-btn")
    )?.click();
    vi.advanceTimersByTime(200);
    expect(localStorage.getItem(COACH_HINT_KEYS.surpriseSwipe)).toBe("1");
    expect(s2.panel.querySelector('[data-coach-hint="surpriseSwipe"]')).toBeNull();
    s2.cleanup();
  });

  it("controls galleryXray hint via WeakMap in galleryScreenBindings (canXray guard, 3 dismiss paths, cleanup)", () => {
    vi.useFakeTimers();
    const slot = document.createElement("div");
    const standalone = createGalleryXrayCoachHint(slot);
    expect(slot.hidden).toBe(true);
    standalone.sync({ canXray: false, xrayActive: false });
    expect(slot.hidden).toBe(true);
    standalone.sync({ canXray: true, xrayActive: false });
    expect(slot.hidden).toBe(false);
    standalone.sync({ canXray: true, xrayActive: true });
    expect(slot.hidden).toBe(true);
    standalone.destroy();

    const pose = makePose("pose-stand", "Стоя прямо");
    const unrecShot = makeShot("s-zero", { score: 0 });
    const xrayShot = makeShot("s-ok", { score: 73 });
    const st = getState();

    const root1 = document.createElement("section");
    const g1 = createGalleryScreen(root1);
    const renderShots = (g, shots, selectedShotId) =>
      g.render({ ...st, presets: [pose], shots, selectedShotId });
    renderShots(g1, [unrecShot, xrayShot], unrecShot.id);
    const slot1 = /** @type {HTMLElement} */ (root1.querySelector("#gal-xray-coach-hint"));
    expect(slot1.hidden).toBe(true);
    /** @type {HTMLButtonElement} */ (root1.querySelector("#gal-meta-score")).click();
    /** @type {HTMLButtonElement} */ (root1.querySelector("#gal-btn-skeleton")).click();
    expect(localStorage.getItem(COACH_HINT_KEYS.galleryXray)).toBeNull();

    renderShots(g1, [unrecShot, xrayShot], xrayShot.id);
    expect(slot1.hidden).toBe(false);
    g1.cleanup();
    expect(slot1.hidden).toBe(true);
    expect(slot1.children).toHaveLength(0);
    expect(localStorage.getItem(COACH_HINT_KEYS.galleryXray)).toBeNull();

    renderShots(g1, [unrecShot, xrayShot], xrayShot.id);
    expect(slot1.hidden).toBe(false);
    /** @type {HTMLButtonElement} */ (root1.querySelector("#gal-btn-skeleton")).click();
    expect(localStorage.getItem(COACH_HINT_KEYS.galleryXray)).toBe("1");
    expect(slot1.hidden).toBe(true);
    g1.cleanup();

    localStorage.removeItem(COACH_HINT_KEYS.galleryXray);
    const root2 = document.createElement("section");
    const g2 = createGalleryScreen(root2);
    renderShots(g2, [xrayShot], xrayShot.id);
    /** @type {HTMLButtonElement} */ (root2.querySelector("#gal-meta-score")).click();
    expect(localStorage.getItem(COACH_HINT_KEYS.galleryXray)).toBe("1");
    expect(/** @type {HTMLElement} */ (root2.querySelector("#gal-xray-coach-hint")).hidden).toBe(
      true
    );
    g2.cleanup();

    localStorage.removeItem(COACH_HINT_KEYS.galleryXray);
    const root3 = document.createElement("section");
    const g3 = createGalleryScreen(root3);
    renderShots(g3, [xrayShot], xrayShot.id);
    const stage3 = /** @type {HTMLElement} */ (root3.querySelector("#gal-stage"));
    stage3.dispatchEvent(
      /** @type {any} */ ({
        type: "pointerdown",
        pointerId: 1,
        pointerType: "touch",
        clientX: 100,
        clientY: 100,
        button: 0
      })
    );
    vi.advanceTimersByTime(220);
    expect(localStorage.getItem(COACH_HINT_KEYS.galleryXray)).toBe("1");
    expect(/** @type {HTMLElement} */ (root3.querySelector("#gal-xray-coach-hint")).hidden).toBe(
      true
    );
    g3.cleanup();
  });
});

describe("WELCOME-V13-COMPACT Settings Replay, Voluntary Tour & appWelcomeWiring.openTour", () => {
  beforeEach(() => setupTestDom());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders sibling replay-welcome and open-pozy-tour buttons (>= 44px), preserves 5-tap Diagnostics & 0 toasts", () => {
    vi.useFakeTimers();
    const onReplayWelcome = vi.fn();
    const onOpenTour = vi.fn();
    const onToast = vi.fn();
    const root = document.createElement("section");
    const screen = createSettingsScreen(root, {
      onOpenPrivacySheet: vi.fn(),
      onOpenLangSheet: vi.fn(),
      onExportPoses: vi.fn(),
      onImportPoses: vi.fn(),
      onToast,
      onReplayWelcome,
      onOpenTour
    });
    screen.render({ ...getState(), currentScreen: "settings" });

    const wrap = root.querySelector(".pozy-about-wrap");
    const aboutCard = /** @type {HTMLButtonElement | null} */ (
      root.querySelector(".pozy-settings-card")
    );
    const replayBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelector('[data-action="replay-welcome"]')
    );
    const tourBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelector('[data-action="open-pozy-tour"]')
    );
    expect(wrap).toBeTruthy();
    expect(replayBtn?.textContent).toBe("Повторить знакомство с Пози");
    expect(tourBtn?.textContent).toBe("Советы, голос и X-Ray (тур)");
    expect(aboutCard?.querySelector("button")).toBeNull();
    expect(replayBtn?.parentElement).toBe(wrap);
    expect(tourBtn?.parentElement).toBe(wrap);

    const dropletSpy = vi.spyOn(AudioFX, "opticalDroplet").mockImplementation(() => {});
    const tapSpy = vi.spyOn(Haptics, "tap").mockImplementation(() => {});
    replayBtn?.click();
    expect(onReplayWelcome).toHaveBeenCalledTimes(1);
    tourBtn?.click();
    expect(onOpenTour).toHaveBeenCalledTimes(1);
    expect(dropletSpy).toHaveBeenCalledTimes(2);
    expect(tapSpy).toHaveBeenCalledTimes(2);

    const diagWrap = /** @type {HTMLElement} */ (root.querySelector(".set-diagnostics-wrap"));
    expect(diagWrap.hidden).toBe(true);
    for (let i = 0; i < 5; i += 1) aboutCard?.click();
    expect(diagWrap.hidden).toBe(false);
    expect(onToast).not.toHaveBeenCalled();

    const cardsCss = readRel("styles/settingsCards.css");
    expect(readPropPx(cardsCss, ".pozy-replay-btn", "min-height")).toBeGreaterThanOrEqual(44);
    expect(cardsCss).not.toMatch(EMERALD_RE);
    expect(cardsCss).not.toMatch(/transition\s*:[^;]*\ball\b/i);

    const standalone = createAboutPozyCard({ onReplayWelcome, onOpenTour });
    expect(standalone.el.classList.contains("pozy-about-wrap")).toBe(true);
    standalone.destroy();
    screen.destroy();
  });

  it("opens 3-step voluntary tour via appWelcomeWiring.openTour and resumes Settings without camera or seen persistence", () => {
    localStorage.removeItem("pozy_welcome_seen_v1");
    const [welcomeRoot, appShell] = [document.createElement("div"), document.createElement("main")];
    const onActivateCamera = vi.fn();
    const onResumeSettings = vi.fn();
    const wiring = createAppWelcomeWiring({
      welcomeRoot,
      appShell,
      tabBarWrap: null,
      screens: /** @type {any} */ ({}),
      mistLoader: null,
      bottomSheet: null,
      getState,
      navigateTo,
      updateSettings,
      onActivateCamera,
      onResumeSettings
    });
    expect(wiring.openTour()).toBe(true);
    expect(welcomeRoot.querySelector("#wb-overlay")?.getAttribute("data-active-step")).toBe(
      "v13-tour-tips"
    );
    /** @type {HTMLButtonElement | null} */ (welcomeRoot.querySelector("#wb-skip-btn"))?.click();
    expect(wiring.isOpen()).toBe(false);
    expect(localStorage.getItem("pozy_welcome_seen_v1")).toBeNull();
    expect(onActivateCamera).not.toHaveBeenCalled();
    expect(onResumeSettings).toHaveBeenCalledTimes(1);
    wiring.destroy();
  });

  it("resumes tour audio speech after tab hide/return visibilitychange while restoring initial pause on close", () => {
    /** @type {Set<() => void>} */
    const visListeners = new Set();
    /** @type {any} */ (document).hidden = false;
    document.addEventListener = vi.fn((ev, fn) => {
      if (ev === "visibilitychange" && typeof fn === "function") visListeners.add(fn);
    });
    document.removeEventListener = vi.fn((ev, fn) => {
      if (ev === "visibilitychange" && typeof fn === "function") visListeners.delete(fn);
    });
    const speak = vi.fn();
    /** @type {any} */ (window).speechSynthesis = {
      speaking: false,
      pending: false,
      getVoices: () => [{ lang: "ru-RU", name: "RU", localService: true }],
      addEventListener: vi.fn(),
      speak,
      cancel: vi.fn(),
      resume: vi.fn()
    };
    /** @type {any} */ (globalThis).SpeechSynthesisUtterance = class {
      /** @param {string} text */
      constructor(text) {
        Object.assign(this, { text, lang: "", rate: 1, voice: null });
      }
    };
    Object.assign(window, { addEventListener: vi.fn(), removeEventListener: vi.fn() });

    setSpeechPaused(true);
    const root = document.createElement("div");
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });
    installAppLifecycleListeners({
      getState,
      isWelcomeOpen: () => overlay.isOpen(),
      pauseWelcome: () => overlay.pauseTransient(),
      destroyWelcome: () => overlay.destroy(),
      hideMistImmediate: vi.fn(),
      activateCamera: vi.fn(),
      deactivateCamera: vi.fn(),
      cleanupImportFlow: vi.fn(),
      disposeFaceImageLandmarker: vi.fn(),
      clearShots: vi.fn(),
      clearCutoutMemoryCache: vi.fn(),
      clearGhostSilhouetteCache: vi.fn()
    });
    overlay.open({ mode: "tour" });
    overlay.goToStep("v13-tour-audio", 1);

    const pill = /** @type {HTMLButtonElement} */ (root.querySelector("#wb-voice-pill"));
    pill.click();
    expect(speak).toHaveBeenCalledTimes(1);

    /** @type {any} */ (document).hidden = true;
    for (const fn of visListeners) fn();
    expect(isSpeechPaused()).toBe(true);

    /** @type {any} */ (document).hidden = false;
    for (const fn of visListeners) fn();
    expect(isSpeechPaused()).toBe(false);
    pill.click();
    expect(speak).toHaveBeenCalledTimes(2);

    overlay.close();
    expect(isSpeechPaused()).toBe(true);
    setSpeechPaused(false);
    cancelSpeech();
    delete (/** @type {any} */ (window).speechSynthesis);
    delete (/** @type {any} */ (globalThis).SpeechSynthesisUtterance);
  });
});
