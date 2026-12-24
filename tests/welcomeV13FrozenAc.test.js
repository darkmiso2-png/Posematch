/* global document, localStorage, window */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COACH_HINT_KEYS,
  WELCOME_AUDIO_LOCK_TOLERANCE_DEG,
  WELCOME_SEEN_KEY,
  WELCOME_STEP_IDS,
  applyWelcomeLimbDrag,
  computeWelcomeAudioGameView,
  computeWelcomeCoverTransform,
  computeWelcomeStep5FrameTransform,
  createWelcomeAudioGameState,
  getNextWelcomeStep,
  resolveWelcomeExitRoute,
  shouldAutoShowWelcome
} from "../src/core/welcomeLogic.js";
import { AudioFX } from "../src/services/audioFx.js";
import {
  hasStartupDeepLink,
  isCoachHintSeen,
  isWelcomeSeen,
  markCoachHintSeen,
  markWelcomeSeen
} from "../src/services/welcomeStorageService.js";
import { mountCameraNoPoseCard } from "../src/ui/screens/cameraNoPoseCard.js";
import { createWelcomeOverlay } from "../src/ui/welcomeOverlay.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = resolve(process.cwd());

/** @param {string} rel */
const readRel = (rel) => readFileSync(resolve(ROOT, rel), "utf8");

/** @param {string} css @param {string} sel */
function readHeightPx(css, sel) {
  const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = css.match(new RegExp(`${escaped}[^{]*\\{[^}]*height:\\s*(\\d+)px`, "i"));
  return m ? Number(m[1]) : 0;
}

describe("WELCOME-V13 — Frozen Acceptance Cases (AC-1..AC-15)", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    Object.assign(window, {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      cancelAnimationFrame: vi.fn(),
      matchMedia: () => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
      }),
      speechSynthesis: { speak: vi.fn(), cancel: vi.fn() }
    });
    AudioFX.setEnabled(true);
    AudioFX.setSoundProfile("kalimba");
    AudioFX.setShutterSoundId("crystal");
  });

  afterEach(() => {
    AudioFX.setEnabled(true);
    AudioFX.setSoundProfile("kalimba");
    AudioFX.setShutterSoundId("crystal");
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("AC-1: cold start shows Welcome before camera when unseen and no startup deep-link", () => {
    expect(shouldAutoShowWelcome({ seenValue: null, hasStartupImport: false })).toBe(true);
    expect(shouldAutoShowWelcome({ seenValue: undefined, hasStartupImport: false })).toBe(true);
  });

  it("AC-2: seen Welcome or incoming QR/Share deep-link skips auto-showing Welcome", () => {
    expect(shouldAutoShowWelcome({ seenValue: "1", hasStartupImport: false })).toBe(false);
    expect(shouldAutoShowWelcome({ seenValue: null, hasStartupImport: true })).toBe(false);
  });

  it("AC-3: skip, ideas, and surprise exit routes from firstRun open Ideas/ideaSurprise without camera", () => {
    expect(resolveWelcomeExitRoute("skip", "firstRun")).toEqual({
      targetScreen: "ideas",
      openSheet: null,
      activateCamera: false,
      persistSeen: true
    });
    expect(resolveWelcomeExitRoute("ideas", "firstRun")).toEqual({
      targetScreen: "ideas",
      openSheet: null,
      activateCamera: false,
      persistSeen: true
    });
    expect(resolveWelcomeExitRoute("surprise", "firstRun")).toEqual({
      targetScreen: "ideas",
      openSheet: "ideaSurprise",
      activateCamera: false,
      persistSeen: true
    });
  });

  it("AC-4: upload exit route navigates to hub and opens uploadPhoto without camera", () => {
    expect(resolveWelcomeExitRoute("upload", "firstRun")).toEqual({
      targetScreen: "hub",
      openSheet: "uploadPhoto",
      activateCamera: false,
      persistSeen: true
    });
  });

  it("AC-5: camera exit route activates camera and marks Welcome as seen", () => {
    expect(resolveWelcomeExitRoute("camera", "firstRun")).toEqual({
      targetScreen: "camera",
      openSheet: null,
      activateCamera: true,
      persistSeen: true
    });
  });

  it("AC-6: closeReplay and skip in replay mode keep current screen without camera or persistence", () => {
    const expected = {
      targetScreen: null,
      openSheet: null,
      activateCamera: false,
      persistSeen: false
    };
    expect(resolveWelcomeExitRoute("closeReplay", "replay")).toEqual(expected);
    expect(resolveWelcomeExitRoute("skip", "replay")).toEqual(expected);
  });

  it("AC-7: WELCOME_STEP_IDS has 9 Arc A steps and getNextWelcomeStep respects boundaries", () => {
    expect(WELCOME_STEP_IDS).toEqual([
      "v13-welcome-step1",
      "v13-welcome-step2",
      "v13-welcome-step3",
      "v13-welcome-step4",
      "v13-welcome-step5",
      "v13-welcome-step6",
      "v13-welcome-step7",
      "v13-welcome-step8",
      "v13-welcome-step9"
    ]);
    expect(getNextWelcomeStep("v13-welcome-step1", -1)).toBeNull();
    expect(getNextWelcomeStep("v13-welcome-step9", 1)).toBeNull();
    let cur = /** @type {import("../src/core/welcomeLogic.js").WelcomeStepId | null} */ (
      WELCOME_STEP_IDS[0]
    );
    const walked = [cur];
    while (cur) {
      cur = getNextWelcomeStep(cur, 1);
      if (cur) walked.push(cur);
    }
    expect(walked).toEqual([...WELCOME_STEP_IDS]);
  });

  it("AC-8: computeWelcomeStep5FrameTransform classifies lock, hint, search, and NaN/null safely", () => {
    const locked = computeWelcomeStep5FrameTransform({
      score: 88,
      stageW: 390,
      stageH: 844,
      imgW: 600,
      imgH: 800
    });
    expect(locked.score).toBeGreaterThanOrEqual(85);
    expect(locked.tier).toBe("lock");
    expect(locked.dx).toBe(0);
    expect(locked.rollDeg).toBe(0);
    expect(locked.camScale).toBe(1);

    const hint = computeWelcomeStep5FrameTransform({
      score: 68,
      stageW: 390,
      stageH: 844,
      imgW: 600,
      imgH: 800
    });
    expect(hint.score).toBeGreaterThanOrEqual(45);
    expect(hint.score).toBeLessThan(85);
    expect(hint.tier).toBe("hint");

    const search = computeWelcomeStep5FrameTransform({
      score: 42,
      stageW: 390,
      stageH: 844,
      imgW: 600,
      imgH: 800
    });
    expect(search.score).toBeLessThan(45);
    expect(search.tier).toBe("search");

    const fallback = computeWelcomeStep5FrameTransform({
      score: Number.NaN,
      stageW: null,
      stageH: 0
    });
    expect(fallback.score).toBe(42);
    expect(fallback.tier).toBe("search");
    expect(Number.isFinite(fallback.rollDeg)).toBe(true);
    expect(Number.isFinite(fallback.pitchDotTop)).toBe(true);
  });

  it("AC-9: Step 7 Variant A ignores premature drag of inactive limb legL before armR locks", () => {
    const init = createWelcomeAudioGameState();
    const afterInvalid = applyWelcomeLimbDrag(init, "legL", 0);
    const view = computeWelcomeAudioGameView(afterInvalid);
    expect(view.activePart).toBe("armR");
    expect(view.doneCount).toBe(0);
    expect(view.allLocked).toBe(false);
    expect(view.tier).not.toBe("lock");
  });

  it("AC-10: Step 7 Variant A locks 4 limbs sequentially within 14 deg tolerance and reaches lock only on 4/4", () => {
    expect(WELCOME_AUDIO_LOCK_TOLERANCE_DEG).toBe(14);
    let st = createWelcomeAudioGameState();
    st = applyWelcomeLimbDrag(st, "armR", 0);
    st = applyWelcomeLimbDrag(st, "armL", 0);
    st = applyWelcomeLimbDrag(st, "legL", 0);
    const afterThree = computeWelcomeAudioGameView(st);
    expect(afterThree.doneCount).toBe(3);
    expect(afterThree.allLocked).toBe(false);
    expect(afterThree.tier).toBe("hint");

    st = applyWelcomeLimbDrag(st, "legR", 0);
    const afterFour = computeWelcomeAudioGameView(st);
    expect(afterFour.doneCount).toBe(4);
    expect(afterFour.allLocked).toBe(true);
    expect(afterFour.tier).toBe("lock");
    expect(afterFour.score).toBe(100);
  });

  it("AC-11: computeWelcomeCoverTransform preserves SE headroom with zero gaps and handles degenerate inputs", () => {
    const valid = computeWelcomeCoverTransform({
      stageW: 347,
      stageH: 317,
      imgW: 600,
      imgH: 800,
      anchorY: 0.28
    });
    expect(valid.imgW).toBeCloseTo(347, 1);
    expect(valid.imgTop).toBeLessThanOrEqual(0);
    expect(valid.imgTop).toBeGreaterThanOrEqual(317 - valid.imgH);

    const deg = computeWelcomeCoverTransform({
      stageW: 0,
      stageH: 0,
      imgW: Number.NaN,
      imgH: 0
    });
    expect(Number.isFinite(deg.scale)).toBe(true);
    expect(Number.isFinite(deg.imgW)).toBe(true);
    expect(Number.isFinite(deg.imgH)).toBe(true);
    expect(Number.isFinite(deg.imgLeft)).toBe(true);
    expect(Number.isFinite(deg.imgTop)).toBe(true);
  });

  it("AC-12: welcomeStorageService guards throwing localStorage and detects QR/Share deep-links", () => {
    expect(isWelcomeSeen()).toBe(false);
    expect(markWelcomeSeen()).toBe(true);
    expect(localStorage.getItem(WELCOME_SEEN_KEY)).toBe("1");
    expect(isWelcomeSeen()).toBe(true);

    expect(isCoachHintSeen("posePills")).toBe(false);
    expect(markCoachHintSeen("posePills")).toBe(true);
    expect(localStorage.getItem(COACH_HINT_KEYS.posePills)).toBe("1");
    expect(isCoachHintSeen("posePills")).toBe(true);

    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      }
    });
    expect(() => isWelcomeSeen()).not.toThrow();
    expect(isWelcomeSeen()).toBe(false);
    expect(markWelcomeSeen()).toBe(false);
    expect(isCoachHintSeen("galleryXray")).toBe(false);
    expect(markCoachHintSeen("galleryXray")).toBe(false);

    expect(
      hasStartupDeepLink({
        href: "https://pozy.app/#pose=v1.AAECAw",
        search: "",
        hash: "#pose=v1.AAECAw"
      })
    ).toBe(true);
    expect(
      hasStartupDeepLink({
        href: "https://pozy.app/?share-target=1",
        search: "?share-target=1",
        hash: ""
      })
    ).toBe(true);
    expect(
      hasStartupDeepLink({
        href: "https://pozy.app/?share-error=mime",
        search: "?share-error=mime",
        hash: ""
      })
    ).toBe(true);
    expect(hasStartupDeepLink({ href: "https://pozy.app/", search: "", hash: "" })).toBe(false);
  });

  it("AC-13: cameraNoPoseCard updates copy, aria-label, upload icon, and >= 44px button heights", () => {
    const view = mountCameraNoPoseCard({
      onChoosePose: vi.fn(),
      onUploadPhoto: vi.fn(),
      onOpenIdeas: vi.fn(),
      onDismissNoPose: vi.fn()
    });
    expect(view.card.getAttribute("aria-label")).toBe("Выбери позу для кадра");
    const titleEl = view.card.querySelector(".cam-nopose-title");
    expect(titleEl?.textContent).toBe("Выбери позу для кадра");

    const src = readRel("src/ui/screens/cameraNoPoseCard.js");
    expect(src).toMatch(/btnUpload\.append\(createUiIcon\("upload"/);
    expect(src).not.toMatch(/btnUpload\.append\(createUiIcon\("gallery"/);

    const noPoseCss = readRel("styles/cameraNoPose.css");
    const parityCss = readRel("styles/cameraParity.css");
    expect(readHeightPx(noPoseCss, ".cam-nopose-btn-mid,")).toBeGreaterThanOrEqual(44);
    expect(readHeightPx(parityCss, ".cam-nopose-dismiss")).toBeGreaterThanOrEqual(44);
    view.cleanup();
  });

  it("AC-14: welcomeOverlay lifecycle open->close->reopen->destroy and 0 #34D399 on non-lock steps", () => {
    const root = document.createElement("div");
    const resetSpy = vi.spyOn(AudioFX, "resetProximityGate");
    const cancelSpy = /** @type {ReturnType<typeof vi.fn>} */ (window.speechSynthesis.cancel);
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });

    overlay.open({ mode: "firstRun" });
    expect(overlay.isOpen()).toBe(true);

    const nonLockSteps = /** @type {const} */ ([
      "v13-welcome-step1",
      "v13-welcome-step2",
      "v13-welcome-step3",
      "v13-welcome-step4",
      "v13-welcome-step6",
      "v13-welcome-step8",
      "v13-welcome-step9"
    ]);
    for (const stepId of nonLockSteps) {
      overlay.goToStep(stepId, 1);
      const ov = root.querySelector(".welcome-cinema-overlay");
      expect(ov?.getAttribute("data-active-step")).toBe(stepId);
      expect(root.querySelector(".is-locked")).toBeNull();
      expect(root.innerHTML).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    }

    overlay.close();
    expect(overlay.isOpen()).toBe(false);
    expect(resetSpy).toHaveBeenCalled();
    expect(cancelSpy).toHaveBeenCalled();

    overlay.open({ mode: "replay", initialStep: "v13-welcome-step9" });
    expect(overlay.isOpen()).toBe(true);
    expect(root.querySelector(".is-locked")).toBeNull();

    for (const cssFile of [
      "styles/welcomeOverlay.css",
      "styles/welcomeAudioGame.css",
      "styles/welcomeExplore.css",
      "styles/welcomeStyle.css",
      "styles/welcomeFinishAndHints.css"
    ]) {
      expect(readRel(cssFile)).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    }

    overlay.destroy();
    expect(overlay.isOpen()).toBe(false);
  });

  it("AC-15: Step 3 Pozy headphones mount inside .pozy-squircle-body, persist settings live, and mute shutters", () => {
    const root = document.createElement("div");
    const onUpdateSettings = vi.fn();
    const overlay = createWelcomeOverlay(root, {
      onExit: vi.fn(),
      getSettings: () => ({
        coating: "mint",
        audioFxEnabled: true,
        soundProfile: "studio",
        shutterSoundId: "leica"
      }),
      onUpdateSettings
    });

    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step3" });

    const mintBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelector('[data-style-coat="mint"]')
    );
    const studioBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelector('[data-style-profile="studio"]')
    );
    const leicaBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelector('[data-style-shutter="leica"]')
    );
    expect(mintBtn?.getAttribute("aria-checked")).toBe("true");
    expect(studioBtn?.getAttribute("aria-checked")).toBe("true");
    expect(leicaBtn?.getAttribute("aria-checked")).toBe("true");

    const headphones = root.querySelector("#wb-pozy-headphones");
    expect(headphones).toBeTruthy();
    expect(headphones?.parentElement?.classList.contains("pozy-squircle-body")).toBe(true);

    const mascotWrap = root.querySelector("#wb-mascot-step3-style");
    const mascotBtn = /** @type {HTMLButtonElement | null} */ (
      mascotWrap?.querySelector(".pozy-squircle--lg") ?? null
    );
    const flashCurtain = root.querySelector("#wb-s8b-flash");
    expect(mascotBtn).toBeTruthy();
    const prevEmotion = mascotBtn?.dataset.emotion;
    mascotBtn?.click();
    expect(mascotBtn?.dataset.emotion).not.toBe(prevEmotion);
    expect(flashCurtain?.classList.contains("is-flashing")).toBe(false);

    /** @type {HTMLButtonElement | null} */ (
      root.querySelector('[data-style-coat="sakura"]')
    )?.click();
    expect(onUpdateSettings).toHaveBeenCalledWith({ coating: "sakura" });

    /** @type {HTMLButtonElement | null} */ (
      root.querySelector('[data-style-profile="kalimba"]')
    )?.click();
    expect(onUpdateSettings).toHaveBeenCalledWith({
      audioFxEnabled: true,
      soundProfile: "kalimba"
    });

    /** @type {HTMLButtonElement | null} */ (
      root.querySelector('[data-style-shutter="drop"]')
    )?.click();
    expect(onUpdateSettings).toHaveBeenCalledWith({ shutterSoundId: "drop" });

    /** @type {HTMLButtonElement | null} */ (
      root.querySelector('[data-style-profile="mute"]')
    )?.click();
    expect(onUpdateSettings).toHaveBeenCalledWith({ audioFxEnabled: false });

    for (const id of ["crystal", "leica", "silk", "drop"]) {
      const btn = /** @type {HTMLButtonElement | null} */ (
        root.querySelector(`[data-style-shutter="${id}"]`)
      );
      expect(btn).toBeTruthy();
      expect(btn?.disabled).toBe(true);
    }
    const topShutterChip = /** @type {HTMLButtonElement | null} */ (
      root.querySelector("#wb-s8b-shutter-btn")
    );
    expect(topShutterChip?.disabled).toBe(true);

    overlay.destroy();
  });
});
