/* global document, window */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatRoleCameraHint, resolveHudStatusLabel } from "../src/core/cameraRoleLogic.js";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import { DEMO_REFERENCE_POSES, IDEA_PACKS } from "../src/core/ideaPacksData.js";
import {
  AVAILABLE_UI_LANGS,
  resolveAvailableUiLang,
  resolveEffectiveVoiceLang
} from "../src/core/legacyMigrationLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { validateCalibrationName } from "../src/core/poseSanitizer.js";
import { PRESET_DEFINITIONS } from "../src/core/presetData.js";
import { SHOT_BREAKDOWN_REASONS_EN } from "../src/core/shotBreakdownLogic.js";
import { resolveVoiceClipUrl } from "../src/core/voicePackLogic.js";
import {
  cancelSpeech,
  getLastVoicePlaybackSource,
  setSpeechPaused,
  setVoicePackIdsForTest,
  speakRussianHint
} from "../src/services/audioVoiceService.js";
import {
  clearShots,
  getState,
  importPosesCollection,
  navigateTo,
  updateSettings
} from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { applyCameraFrameHudAndFeedback } from "../src/ui/cameraFrameHudRunner.js";
import { createFloatingTabBar } from "../src/ui/floatingTabBar.js";
import { buildXraySkeletonSvg, syncGalleryXrayWhisper } from "../src/ui/screens/galleryXrayView.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import { createWelcomeOverlay } from "../src/ui/welcomeOverlay.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();
const CYRILLIC_RE = /[А-Яа-яЁё]/;
const FORBIDDEN_CAMERA_RU_RE =
  /(?:^|[^А-Яа-яЁё])(?:фронт|фронтальн\w*|тыл|тылов\w*)(?=$|[^А-Яа-яЁё])/iu;
const I18N_MODULE = "../src/core/i18n.js";
const I18N_CATALOG_MODULE = "../src/core/i18nCatalogEn.js";
const I18N_DOM_MODULE = "../src/ui/i18nDom.js";

/** @param {any} node @param {(n: any) => boolean} pred @returns {any[]} */
const findAll = (node, pred) => [
  ...(pred(node) ? [node] : []),
  ...(node.children || []).flatMap((c) => findAll(c, pred))
];

/** @param {any} node @returns {string} */
const collectVisibleText = (node) =>
  !node || node.hidden || node.style?.display === "none"
    ? ""
    : [node.textContent || "", ...(node.children || []).map(collectVisibleText)]
        .filter(Boolean)
        .join(" ");

function setupUiDom() {
  installPosesMinimalDom();
  Object.assign(document, {
    documentElement: Object.assign(document.createElement("html"), { lang: "ru" })
  });
  Object.assign(window, {
    matchMedia: vi.fn(() => ({ matches: false })),
    cancelAnimationFrame: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  });
}

afterEach(() => {
  cancelSpeech();
  setVoicePackIdsForTest(null);
  setSpeechPaused(false);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  updateSettings({ ...DEFAULT_SETTINGS });
  clearShots();
  navigateTo("hub");
});

describe("Step 2 Echelon 2B — Frozen Acceptance Cases (AC-508..AC-518)", () => {
  it("AC-508: unlocks EN in AVAILABLE_UI_LANGS and resolves RU/EN safely", () => {
    expect(AVAILABLE_UI_LANGS.has("EN")).toBe(true);
    expect(resolveAvailableUiLang("EN")).toBe("EN");
    expect(resolveAvailableUiLang("en")).toBe("EN");
    expect(resolveAvailableUiLang("DE")).toBe("RU");
    expect(resolveAvailableUiLang(null)).toBe("RU");
  });

  it("AC-509: resolves effective voice lang independently and keeps RU pack gate strict", () => {
    expect(resolveEffectiveVoiceLang({ lang: "EN", hintLang: "auto" })).toBe("EN");
    expect(resolveEffectiveVoiceLang({ lang: "EN", hintLang: "RU" })).toBe("RU");
    expect(resolveEffectiveVoiceLang({ lang: "RU", hintLang: "auto" })).toBe("RU");
    expect(resolveVoiceClipUrl({ hintId: "hold", lang: "EN", availableIds: ["hold"] })).toBeNull();
  });

  it("AC-510: renderUiLangSheet unlocks EN without Soon badge and calls onSelectUiLang('EN')", () => {
    setupUiDom();
    const sheetEl = document.createElement("div");
    const onSelectUiLang = vi.fn();
    const sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => "RU",
      onSelectUiLang,
      onImportPosesJson: vi.fn(() => true)
    });
    sheet.open("uiLang");
    const enBtn = findAll(sheetEl, (n) => n.dataset?.lang === "EN")[0];
    expect(enBtn).toBeTruthy();
    expect(enBtn.disabled).toBe(false);
    expect(collectVisibleText(enBtn)).not.toMatch(/Скоро|Soon/i);
    enBtn.click();
    expect(onSelectUiLang).toHaveBeenCalledWith("EN");
  });

  it("AC-511: live RU <-> EN updates document.lang, Settings screen, and Tab Bar without reload", async () => {
    setupUiDom();
    const i18nDom = await import(I18N_DOM_MODULE);
    const screens = {
      hub: document.createElement("section"),
      ideas: document.createElement("section"),
      calibration: document.createElement("section"),
      camera: document.createElement("section"),
      gallery: document.createElement("section"),
      settings: document.createElement("section")
    };
    const tabWrap = document.createElement("div");
    const settingsView = createSettingsScreen(screens.settings, {
      onOpenPrivacySheet: vi.fn(),
      onOpenLangSheet: vi.fn(),
      onExportPoses: vi.fn(),
      onImportPoses: vi.fn(),
      onApplyCoating: vi.fn()
    });
    const tabBar = createFloatingTabBar({ container: tabWrap, onNavigate: vi.fn() });

    updateSettings({ lang: "EN" });
    i18nDom.syncDocumentLang("EN", screens);
    settingsView.render(getState());
    tabBar.render(getState());
    expect(document.documentElement.lang).toBe("en");
    const h1 = findAll(screens.settings, (n) => n.tagName === "H1")[0];
    expect(h1?.textContent).toBe("Settings");
    const enTabs = collectVisibleText(tabWrap);
    for (const lbl of ["Poses", "Ideas", "Shoot", "Gallery", "Settings"])
      expect(enTabs).toContain(lbl);
    expect(enTabs).not.toMatch(CYRILLIC_RE);

    updateSettings({ lang: "RU" });
    i18nDom.syncDocumentLang("RU", screens);
    settingsView.render(getState());
    tabBar.render(getState());
    expect(document.documentElement.lang).toBe("ru");
    expect(h1?.textContent).toBe("Настройки");
    const ruTabs = collectVisibleText(tabWrap);
    for (const lbl of ["Позы", "Идеи", "Снять", "Галерея", "Настройки"])
      expect(ruTabs).toContain(lbl);
    settingsView.destroy();
    tabBar.destroy();
  });

  it("AC-512: restores single-row .set-voice-subrow layout and .seg-track--hint width 138px <= 345 lines", () => {
    setupUiDom();
    const root = document.createElement("section");
    const view = createSettingsScreen(root, {
      onOpenPrivacySheet: vi.fn(),
      onOpenLangSheet: vi.fn(),
      onExportPoses: vi.fn(),
      onImportPoses: vi.fn()
    });
    updateSettings({ voiceHints: true });
    view.render(getState());
    const subrow = findAll(root, (n) => n.classList?.contains?.("set-voice-subrow"))[0];
    expect(subrow).toBeTruthy();
    expect(subrow.classList.contains("set-voice-subrow--stack")).toBe(false);
    expect(subrow.classList.contains("set-row--stack")).toBe(false);
    const css = readFileSync(resolve(ROOT, "styles/settings.css"), "utf8");
    expect(css).toMatch(/\.seg-track--hint\b[^}]*width:\s*138px/s);
    expect(css).toMatch(/\.set-voice-subrow\.is-disabled\b/);
    expect(css.split(/\r?\n/).length).toBeLessThanOrEqual(345);
    view.destroy();
  });

  it("AC-513: ID-based EN localization covers 6 presets, 26 packs, 115 poses, 3 demos without mutating data", async () => {
    const cat = await import(I18N_CATALOG_MODULE);
    const origPresets = PRESET_DEFINITIONS.map((p) => p.name);
    const origPacks = IDEA_PACKS.map((p) => p.title);
    const origDemos = DEMO_REFERENCE_POSES.map((p) => p.name);
    expect(PRESET_DEFINITIONS.length).toBe(6);
    for (const p of PRESET_DEFINITIONS) {
      const en = cat.getLocalizedPoseName(p, "EN");
      expect(en).toBeTruthy();
      expect(en).not.toMatch(CYRILLIC_RE);
    }
    expect(IDEA_PACKS.length).toBe(26);
    let poseCount = 0;
    for (const pack of IDEA_PACKS) {
      const tEn = cat.getLocalizedPackTitle(pack, "EN");
      const dEn = cat.getLocalizedPackDescription(pack, "EN");
      expect(tEn && dEn).toBeTruthy();
      expect(tEn).not.toMatch(CYRILLIC_RE);
      expect(dEn).not.toMatch(CYRILLIC_RE);
      for (const pose of pack.poses) {
        poseCount += 1;
        const pEn = cat.getLocalizedPoseName(pose, "EN");
        expect(pEn).toBeTruthy();
        expect(pEn).not.toMatch(CYRILLIC_RE);
      }
    }
    expect(poseCount).toBe(115);
    expect(DEMO_REFERENCE_POSES.length).toBe(3);
    for (const d of DEMO_REFERENCE_POSES) {
      expect(cat.getLocalizedPoseName(d, "EN")).not.toMatch(CYRILLIC_RE);
    }
    expect(PRESET_DEFINITIONS.map((p) => p.name)).toEqual(origPresets);
    expect(IDEA_PACKS.map((p) => p.title)).toEqual(origPacks);
    expect(DEMO_REFERENCE_POSES.map((p) => p.name)).toEqual(origDemos);
  });

  it("AC-514: decouples Camera EN HUD from offline RU voice pack when lang=EN & hintLang=RU", () => {
    /** @type {string[]} */
    const playedSrcs = [];
    class FakeAudio {
      /** @param {string} src */
      constructor(src) {
        Object.assign(this, { src, paused: true, ended: false, preload: "auto" });
        playedSrcs.push(src);
      }
      play() {
        this.paused = false;
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
      addEventListener() {}
      removeEventListener() {}
    }
    vi.stubGlobal("window", { Audio: FakeAudio });
    vi.stubGlobal("Audio", FakeAudio);
    setVoicePackIdsForTest(["left_arm_up"]);
    setSpeechPaused(false);

    const resolveHud = /** @type {(t: string, l?: string) => string} */ (resolveHudStatusLabel);
    const formatRole = /** @type {(h: string, r: string, t: string, l?: string) => string} */ (
      formatRoleCameraHint
    );
    expect(resolveHud("hint", "EN")).toBe("Almost!");
    expect(resolveHud("lock", "EN")).toBe("Ready!");
    expect(resolveHud("search", "EN")).toBe("Aiming");
    const friendEn = formatRole("Raise your left arm", "friend", "in_frame", "EN");
    expect(friendEn).toContain("Tell model:");
    expect(friendEn).not.toMatch(CYRILLIC_RE);

    updateSettings({
      lang: "EN",
      hintLang: "RU",
      voice: true,
      voiceHints: true,
      shootingRole: "solo",
      parktronic: false
    });
    navigateTo("camera");
    const st = getState();
    const cameraView = /** @type {any} */ ({
      updateHud: vi.fn(),
      isDockOpen: () => false,
      isFocusMode: () => false
    });
    const { speechBlocked, activeSpeech } = applyCameraFrameHudAndFeedback({
      cameraView,
      feedback: /** @type {any} */ ({ applyFrameFeedback: vi.fn() }),
      state: st,
      decision: {
        score: 78,
        trackingState: "in_frame",
        hasVoicePresence: true,
        shouldPingProximity: false
      },
      resolvedHint: { hint: "Подними левую руку выше", hintId: "left_arm_up", isPitchHint: false },
      shouldSpeakHint: true,
      gazeVoiceHint: null,
      anchorDrift: null,
      gateBlocked: false,
      suppressFeedback: false
    });
    expect(speechBlocked).toBe(false);
    const hudHintArg = cameraView.updateHud.mock.calls[0]?.[1] || "";
    expect(hudHintArg).toBeTruthy();
    expect(hudHintArg).not.toMatch(CYRILLIC_RE);
    expect(activeSpeech?.id).toBe("left_arm_up");

    const voiceLang = resolveEffectiveVoiceLang({
      lang: st.settings.lang,
      hintLang: st.settings.hintLang
    });
    expect(voiceLang).toBe("RU");
    const speakRes = speakRussianHint(
      activeSpeech?.text || "",
      true,
      5000,
      3200,
      activeSpeech?.id || "",
      false,
      voiceLang
    );
    expect(speakRes.ok).toBe(true);
    expect(playedSrcs[0]).toBe("./assets/voice/ru/left_arm_up.mp3");
    expect(getLastVoicePlaybackSource()).toBe("pack");
  });

  it("AC-515: Gallery X-Ray [2.10] localizes whisper & joint aria-labels in EN and hides at score >= 96", () => {
    setupUiDom();
    const dom = {
      xrayWhisper: document.createElement("button"),
      xrayWhisperPozy: document.createElement("span"),
      xrayWhisperText: document.createElement("span"),
      xrayWhisperStep: document.createElement("span"),
      xrayWhisperStepCount: document.createElement("span")
    };
    const shot78 = /** @type {any} */ ({
      id: "shot-78",
      score: 78,
      trackingMode: "skeleton",
      breakdown: {
        version: 1,
        reasons: [{ reasonId: "left_arm_lower", category: "arms", jointIndex: 13, lossWeight: 24 }]
      }
    });
    expect(
      syncGalleryXrayWhisper(dom, { shot: shot78, visible: true, focusedIdx: 0, lang: "EN" })
    ).toBe(true);
    expect(dom.xrayWhisperText.textContent).toBe(SHOT_BREAKDOWN_REASONS_EN.left_arm_lower);
    expect(dom.xrayWhisper.getAttribute("aria-label") || "").not.toMatch(CYRILLIC_RE);

    const buildXray = /** @type {(...args: any[]) => SVGSVGElement} */ (buildXraySkeletonSvg);
    const svg = buildXray(
      createDefaultSkeleton(),
      "hint",
      shot78.breakdown.reasons,
      0,
      0.75,
      vi.fn(),
      "EN"
    );
    const hit = findAll(svg, (n) => n.getAttribute?.("data-joint-idx") === "13")[0];
    expect(hit?.getAttribute("aria-label")).toBe(SHOT_BREAKDOWN_REASONS_EN.left_arm_lower);

    expect(
      syncGalleryXrayWhisper(dom, {
        shot: { ...shot78, score: 96 },
        visible: true,
        focusedIdx: 0,
        lang: "EN"
      })
    ).toBe(false);
    expect(dom.xrayWhisper.hidden).toBe(true);
  });

  it("AC-516: 4-step Welcome and 3-step Tour render 0 Cyrillic in EN and speak EN in audio game", () => {
    setupUiDom();
    const speak = vi.fn();
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        /** @param {string} text */
        constructor(text) {
          Object.assign(this, { text, lang: "", rate: 1, pitch: 1, volume: 1, voice: null });
        }
      }
    );
    Object.assign(window, {
      speechSynthesis: {
        speaking: false,
        pending: false,
        getVoices: () => [{ lang: "en-US", name: "English", localService: true }],
        addEventListener: vi.fn(),
        speak,
        cancel: vi.fn(),
        resume: vi.fn()
      }
    });

    const container = document.createElement("div");
    const overlay = createWelcomeOverlay(
      container,
      /** @type {any} */ ({ onExit: vi.fn(), getLang: () => "EN" })
    );
    overlay.open({ mode: "firstRun" });
    for (const id of /** @type {const} */ ([
      "v13-welcome-step1",
      "v13-welcome-step2",
      "v13-welcome-step3",
      "v13-welcome-step4"
    ])) {
      overlay.goToStep(id, 1);
      expect(collectVisibleText(findAll(container, (n) => n.dataset?.panel === id)[0])).not.toMatch(
        CYRILLIC_RE
      );
    }
    overlay.open({ mode: "tour" });
    for (const id of /** @type {const} */ (["v13-tour-tips", "v13-tour-audio", "v13-tour-xray"])) {
      overlay.goToStep(id, 1);
      expect(collectVisibleText(findAll(container, (n) => n.dataset?.panel === id)[0])).not.toMatch(
        CYRILLIC_RE
      );
    }
    overlay.goToStep("v13-tour-audio", -1);
    findAll(container, (n) => n.id === "wb-voice-pill")[0]?.click();
    expect(speak).toHaveBeenCalled();
    expect(speak.mock.calls[0]?.[0]?.lang).toBe("en-US");
    expect(speak.mock.calls[0]?.[0]?.text || "").not.toMatch(CYRILLIC_RE);
    overlay.destroy();
  });

  it("AC-517: handles empty calibration name and JSON import limits via structured codes in EN", () => {
    setupUiDom();
    const validateName = /** @type {(raw: string, lang?: string) => any} */ (
      validateCalibrationName
    );
    const emptyRes = validateName("   ", "EN");
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.code).toBe("empty_name");
    expect(emptyRes.error).not.toMatch(CYRILLIC_RE);

    const poses = Array.from({ length: 201 }, (_, i) => ({
      id: `p-${i}`,
      title: `Pose ${i}`,
      framing: "full",
      landmarks: createDefaultSkeleton()
    }));
    const overLimit = /** @type {any} */ (
      importPosesCollection(JSON.stringify({ app: "Pozy", poses }))
    );
    expect(overLimit.ok).toBe(false);
    expect(overLimit.reason).toBe("limit");

    const sheetEl = document.createElement("div");
    const sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => "EN",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: vi.fn(
        () => /** @type {any} */ ({ ok: false, reason: "limit", error: "Too many poses" })
      )
    });
    sheet.open("importPoses");
    const textarea = findAll(sheetEl, (n) => n.tagName === "TEXTAREA")[0];
    const form = findAll(sheetEl, (n) => n.tagName === "FORM")[0];
    textarea.value = '{"app":"Pozy","poses":[]}';
    textarea.dispatchEvent({ type: "input" });
    form.dispatchEvent({ type: "submit", preventDefault: vi.fn() });
    expect(collectVisibleText(sheetEl)).not.toMatch(CYRILLIC_RE);
  });

  it("AC-518: i18n dictionaries enforce RU/EN parity, 0 Cyrillic in EN, 0 forbidden camera words & 0 middots", async () => {
    const mod = await import(I18N_MODULE);
    const entries = mod.getAllI18nEntries();
    expect(entries.length).toBeGreaterThan(50);
    for (const [key, pair] of entries) {
      expect(pair.ru, `missing RU for ${key}`).toBeTruthy();
      expect(pair.en, `missing EN for ${key}`).toBeTruthy();
      expect(pair.en, `Cyrillic in EN for ${key}`).not.toMatch(CYRILLIC_RE);
      expect(pair.ru, `Forbidden camera word in RU for ${key}`).not.toMatch(FORBIDDEN_CAMERA_RU_RE);
      expect(pair.ru, `Middot in RU for ${key}`).not.toContain("·");
      expect(pair.en, `Middot in EN for ${key}`).not.toContain("·");
    }
  });
});
