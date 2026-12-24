/* global document, localStorage, window */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { WELCOME_COACH_HINT_COPY } from "../src/core/welcomeContentData.js";
import { COACH_HINT_KEYS } from "../src/core/welcomeLogic.js";
import { AudioFX } from "../src/services/audioFx.js";
import { Haptics } from "../src/services/hapticsService.js";
import { getState } from "../src/state/store.js";
import { renderIdeaPoseDetailSheet } from "../src/ui/ideasPoseDetailView.js";
import { renderIdeaSurpriseSheet } from "../src/ui/ideasSurpriseSheetView.js";
import { mountCameraNoPoseCard } from "../src/ui/screens/cameraNoPoseCard.js";
import { createGalleryScreen } from "../src/ui/screens/galleryScreen.js";
import { createAboutPozyCard } from "../src/ui/screens/settingsAboutCard.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import {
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

describe("WELCOME-V13 Layer 2 — Coach Hints (posePills, surpriseSwipe, galleryXray)", () => {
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

    // Path 1: canXray=false never shows or dismisses; cleanup preserves unseen; Разбор dismisses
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
    /** @type {HTMLButtonElement} */ (root1.querySelector("#gal-btn-skeleton")).click();
    expect(slot1.hidden).toBe(true);
    g1.cleanup();

    // Path 2: % click (#gal-meta-score) when canXray=true dismisses & persists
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

    // Path 3: Hold-to-X-Ray on #gal-stage dismisses & persists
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

describe("WELCOME-V13 Settings Replay & cameraNoPoseCard (AC-13)", () => {
  beforeEach(() => setupTestDom());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders sibling replay-welcome button (>= 44px), preserves 5-tap Diagnostics & 0 toasts", () => {
    vi.useFakeTimers();
    const onReplayWelcome = vi.fn();
    const onToast = vi.fn();
    const root = document.createElement("section");
    const screen = createSettingsScreen(root, {
      onOpenPrivacySheet: vi.fn(),
      onOpenLangSheet: vi.fn(),
      onExportPoses: vi.fn(),
      onImportPoses: vi.fn(),
      onToast,
      onReplayWelcome
    });
    screen.render({ ...getState(), currentScreen: "settings" });

    const wrap = root.querySelector(".pozy-about-wrap");
    const aboutCard = /** @type {HTMLButtonElement | null} */ (
      root.querySelector(".pozy-settings-card")
    );
    const replayBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelector('[data-action="replay-welcome"]')
    );
    expect(wrap).toBeTruthy();
    expect(replayBtn?.textContent).toBe("Повторить знакомство с Пози");
    expect(aboutCard?.querySelector("button")).toBeNull();
    expect(replayBtn?.parentElement).toBe(wrap);

    const dropletSpy = vi.spyOn(AudioFX, "opticalDroplet").mockImplementation(() => {});
    const tapSpy = vi.spyOn(Haptics, "tap").mockImplementation(() => {});
    replayBtn?.click();
    expect(onReplayWelcome).toHaveBeenCalledTimes(1);
    expect(dropletSpy).toHaveBeenCalledWith(true);
    expect(tapSpy).toHaveBeenCalledTimes(1);

    const diagWrap = /** @type {HTMLElement} */ (root.querySelector(".set-diagnostics-wrap"));
    expect(diagWrap.hidden).toBe(true);
    for (let i = 0; i < 5; i += 1) aboutCard?.click();
    expect(diagWrap.hidden).toBe(false);
    expect(onToast).not.toHaveBeenCalled();

    const cardsCss = readRel("styles/settingsCards.css");
    expect(readPropPx(cardsCss, ".pozy-replay-btn", "min-height")).toBeGreaterThanOrEqual(44);
    expect(cardsCss).not.toMatch(EMERALD_RE);
    expect(cardsCss).not.toMatch(/transition\s*:[^;]*\ball\b/i);

    const standalone = createAboutPozyCard({ onReplayWelcome });
    expect(standalone.el.classList.contains("pozy-about-wrap")).toBe(true);
    standalone.destroy();
    screen.destroy();
  });

  it("verifies cameraNoPoseCard AC-13 copy, upload icon, >= 44px heights & all 4 callbacks", () => {
    const cbs = {
      onOpenIdeas: vi.fn(),
      onChoosePose: vi.fn(),
      onUploadPhoto: vi.fn(),
      onDismissNoPose: vi.fn()
    };
    const view = mountCameraNoPoseCard(cbs);
    expect(view.card.getAttribute("aria-label")).toBe("Выбери позу для кадра");
    expect(view.card.querySelector(".cam-nopose-title")?.textContent).toBe("Выбери позу для кадра");
    view.sync({ show: true, isCameraScreen: true });
    expect(view.stage.hidden).toBe(false);

    view.btnIdeas.click();
    view.btnChoose.click();
    view.btnUpload.click();
    view.btnDismiss.click();
    expect(cbs.onOpenIdeas).toHaveBeenCalledTimes(1);
    expect(cbs.onChoosePose).toHaveBeenCalledTimes(1);
    expect(cbs.onUploadPhoto).toHaveBeenCalledTimes(1);
    expect(cbs.onDismissNoPose).toHaveBeenCalledTimes(1);

    const src = readRel("src/ui/screens/cameraNoPoseCard.js");
    expect(src).toMatch(/btnUpload\.append\(createUiIcon\("upload"/);
    expect(src).not.toMatch(/btnUpload\.append\(createUiIcon\("gallery"/);
    expect(
      readPropPx(readRel("styles/cameraNoPose.css"), ".cam-nopose-btn-mid,")
    ).toBeGreaterThanOrEqual(44);
    expect(
      readPropPx(readRel("styles/cameraParity.css"), ".cam-nopose-dismiss")
    ).toBeGreaterThanOrEqual(44);
    view.cleanup();
  });
});
