/* global document */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  buildPosesExportFilename,
  parseImportedPosesJson,
  serializePosesCollection
} from "../src/core/poseTransferLogic.js";
import { normalizeSettings } from "../src/core/settingsLogic.js";
import { VOICE_HINTS_CATALOG, resolveVoiceHintText } from "../src/core/voiceHintsCatalog.js";
import {
  cancelSpeech,
  primeSpeechSynthesis,
  speakRussianHint
} from "../src/services/audioVoiceService.js";
import { getState, updateSettings } from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { createCameraTimerRunner } from "../src/ui/cameraTimerRunner.js";
import { revokePendingPosesExportUrl } from "../src/ui/screens/settingsDataHelpers.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const readRepo = (rel) => readFileSync(resolve(process.cwd(), rel), "utf8");
const findAll = (node, pred) => {
  const out = [];
  if (pred(node)) out.push(node);
  for (const c of node.children || []) out.push(...findAll(c, pred));
  return out;
};
const collectText = (node) =>
  [node.textContent || "", ...(node.children || []).map(collectText)].join(" ");

function installTestDom() {
  installPosesMinimalDom();
  const createdLinks = /** @type {any[]} */ ([]);
  const origCreate = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((tag) => {
    const el = /** @type {any} */ (origCreate(tag));
    if (typeof el.remove !== "function") el.remove = () => {};
    if (tag === "a") createdLinks.push(el);
    return el;
  });
  return { createdLinks };
}

const makeActions = (overrides = {}) => ({
  onOpenPrivacySheet: vi.fn(),
  onOpenLangSheet: vi.fn(),
  onExportPoses: vi.fn(),
  onImportPoses: vi.fn(),
  onApplyCoating: vi.fn(),
  ...overrides
});

describe("QA Wave 5: BUG-15 (EN Voice Hints & Disabled EN UI Language)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cancelSpeech();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    updateSettings({ hintLang: "auto", lang: "RU", timer: 0, voiceHints: false, coating: "opal" });
  });

  it("resolves English phrases for all 64 catalog keys while keeping RU compatibility", () => {
    const keys = Object.keys(VOICE_HINTS_CATALOG);
    expect(keys).toHaveLength(64);
    for (const key of keys) {
      const enText = resolveVoiceHintText(/** @type {any} */ (key), "Русский", "EN");
      expect(enText).toBeTruthy();
      expect(enText).not.toMatch(/[А-Яа-яЁё]/);
      expect(resolveVoiceHintText(/** @type {any} */ (key), "", "RU")).toBe(
        VOICE_HINTS_CATALOG[/** @type {any} */ (key)]
      );
      expect(resolveVoiceHintText(/** @type {any} */ (key))).toBe(
        VOICE_HINTS_CATALOG[/** @type {any} */ (key)]
      );
    }
    expect(resolveVoiceHintText("enter_frame", "Свой текст", "RU")).toBe("Свой текст");
  });

  it("picks en-* voice and sets utterance.lang = en-US for EN, with missing-voices fallback", () => {
    const speak = vi.fn();
    const getVoices = vi.fn(() => [
      { lang: "ru-RU", name: "Russian", localService: true },
      { lang: "en-GB", name: "UK", localService: false },
      { lang: "en-US", name: "US", localService: true }
    ]);
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        /** @param {string} text */
        constructor(text) {
          Object.assign(this, { text, lang: "", rate: 1, pitch: 1, volume: 1, voice: null });
        }
      }
    );
    vi.stubGlobal("window", {
      speechSynthesis: {
        speaking: false,
        pending: false,
        getVoices,
        addEventListener: vi.fn(),
        speak,
        cancel: vi.fn(),
        resume: vi.fn()
      }
    });
    expect(speakRussianHint("Шаг назад", true, 5000, 3200, "step_back", false, "EN")).toEqual({
      ok: true
    });
    expect(speak.mock.calls[0][0].lang).toBe("en-US");
    expect(speak.mock.calls[0][0].voice.lang).toBe("en-US");
    expect(speak.mock.calls[0][0].text).not.toMatch(/[А-Яа-яЁё]/);
    getVoices.mockReturnValue([]);
    cancelSpeech();
    expect(speakRussianHint("Три", true, 9000, 0, "t3", true, "EN")).toEqual({ ok: true });
    expect(speak.mock.calls[1][0].lang).toBe("en-US");
    expect(speak.mock.calls[1][0].voice).toBeNull();
    expect(primeSpeechSynthesis().supported).toBe(true);
  });

  it("wires EN voiceLang through cameraTimerRunner and cameraFrameProcessor", () => {
    expect(readRepo("src/ui/cameraFrameProcessor.js")).toMatch(/speakRussianHint\([\s\S]*hintLang/);
    const speakHint = vi.fn((..._args) => ({ ok: true }));
    const runner = createCameraTimerRunner({
      getTimerSeconds: () => 3,
      isVoiceEnabled: () => true,
      isReady: () => true,
      onComplete: vi.fn(),
      playTick: vi.fn(),
      hapticTick: vi.fn(),
      speakHint,
      getVoiceLang: () => "EN"
    });
    runner.trigger();
    const call = speakHint.mock.calls.at(-1);
    expect(call?.[0]).not.toMatch(/[А-Яа-яЁё]/);
    expect(call?.slice(1)).toEqual([true, expect.any(Number), 0, "t3", true, "EN"]);
    runner.cancel();
  });

  it("disables English option in renderUiLangSheet with aria-disabled and Скоро badge", () => {
    installTestDom();
    const sheetEl = document.createElement("div");
    const onSelectUiLang = vi.fn();
    const sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => "RU",
      onSelectUiLang,
      onImportPosesJson: vi.fn(() => true)
    });
    sheet.open("uiLang");
    const [ruBtn, enBtn] = ["RU", "EN"].map(
      (c) => findAll(sheetEl, (n) => n.dataset?.lang === c)[0]
    );
    expect(ruBtn.disabled).toBe(false);
    expect(enBtn.disabled).toBe(true);
    expect(enBtn.getAttribute("aria-disabled")).toBe("true");
    expect(collectText(enBtn)).toContain("Скоро");
    enBtn.click();
    expect(onSelectUiLang).not.toHaveBeenCalled();
    ruBtn.click();
    expect(onSelectUiLang).toHaveBeenCalledWith("RU");
    sheet.destroy();
  });
});

describe("QA Wave 5: BUG-64 (Export / Import Poses without Base64 Truncation)", () => {
  afterEach(() => {
    revokePendingPosesExportUrl();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("strips data: URLs for clipboard while preserving full data in file export & round-trip", () => {
    const lm = createDefaultSkeleton();
    /** @type {any[]} */
    const poses = [
      {
        id: "c1",
        name: "Моя поза",
        source: "custom",
        category: "saved",
        framing: "waist",
        favorite: true,
        isCustom: true,
        bg: "#111",
        imageDataUrl: "data:image/jpeg;base64,HUGE_BASE64",
        photoUrl: "data:image/jpeg;base64,HUGE_BASE64",
        photoPosition: "50% 25%",
        aspect: 0.75,
        landmarks: lm,
        autoLandmarks: lm,
        worldLandmarks: lm
      },
      {
        id: "p1",
        name: "Пресет",
        source: "preset",
        category: "fullbody",
        framing: "full",
        photoUrl: "./assets/images/pose-1.jpg",
        aspect: 0.75,
        landmarks: lm,
        autoLandmarks: lm
      }
    ];

    const light = JSON.parse(serializePosesCollection(poses));
    expect(light.poses[0].photoUrl).toBeUndefined();
    expect(light.poses[0].imageDataUrl).toBeUndefined();
    expect(light.poses[0].worldLandmarks).toHaveLength(33);
    expect(light.poses[1].photoUrl).toBe("./assets/images/pose-1.jpg");
    const fullRaw = serializePosesCollection(poses, { includeDataUrls: true });
    const full = JSON.parse(fullRaw);
    expect(full.poses[0].imageDataUrl).toBe("data:image/jpeg;base64,HUGE_BASE64");
    expect(full.poses[0].photoUrl).toBe("data:image/jpeg;base64,HUGE_BASE64");
    expect(buildPosesExportFilename(new Date("2026-06-15T12:00:00Z"))).toBe(
      "pozy-poses-2026-06-15.json"
    );
    const parsed = parseImportedPosesJson(fullRaw, []);
    expect(parsed?.importedCount).toBe(2);
    expect(parsed?.poses[0].imageDataUrl).toBe("data:image/jpeg;base64,HUGE_BASE64");
    expect(parsed?.poses[0].worldLandmarks).toHaveLength(33);
  });

  it("downloads .json Blob on export with deferred revoke and imports file directly without textarea truncation", () => {
    vi.useFakeTimers();
    const { createdLinks } = installTestDom();
    const createObjectURL = vi.fn(() => "blob:pozy-export");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    const root = document.createElement("section");
    const onExportPoses = vi.fn();
    const screen = createSettingsScreen(root, makeActions({ onExportPoses }));
    screen.render(getState());
    findAll(root, (n) => n.dataset?.action === "export-poses")[0].click();
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const dlLink = createdLinks.find((l) => l.download);
    expect(dlLink?.download).toMatch(/^pozy-poses-.*\.json$/);
    expect(dlLink?.rel).toBe("noopener");
    expect(onExportPoses).toHaveBeenCalledWith(true);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:pozy-export");
    screen.destroy();

    const hugePayload = JSON.stringify({
      app: "Pozy",
      poses: [{ id: "p1", title: "Большая поза", photoUrl: "data:image/png;base64,XYZ" }]
    });
    vi.stubGlobal(
      "FileReader",
      class {
        constructor() {
          this.result = "";
          /** @type {(() => void) | null} */
          this.onload = null;
        }
        readAsText() {
          this.result = hugePayload;
          this.onload?.();
        }
      }
    );

    const sheetEl = document.createElement("div");
    const onImportPosesJson = vi.fn(() => true);
    const sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson
    });
    sheet.open("importPoses");
    const fileInput = findAll(sheetEl, (n) => n.type === "file")[0];
    const ta = findAll(sheetEl, (n) => n.className === "import-textarea")[0];
    expect(fileInput.accept).toBe(".json,application/json");
    fileInput.files = [{ name: "poses.json" }];
    fileInput.dispatchEvent({ type: "change" });
    expect(onImportPosesJson).toHaveBeenCalledWith(hugePayload);
    expect(ta.value).toBe("");
    sheet.destroy();
  });
});

describe("QA Wave 5: BUG-39, BUG-67, BUG-38, BUG-33 (Themes, Lenses, Diagnostics, Shield)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installTestDom();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("defaults to opal, uses 2-layer lens CSS & keeps zero #34D399 on shield", () => {
    expect(DEFAULT_SETTINGS.coating).toBe("opal");
    expect(normalizeSettings({}).coating).toBe("opal");
    expect(normalizeSettings({ coating: "bad" }).coating).toBe("opal");

    const [tokensCss, settingsCss, cardsCss, controlsCss, sheetCss] = [
      "styles/tokens.css",
      "styles/settings.css",
      "styles/settingsCards.css",
      "styles/controls.css",
      "styles/sheet.css"
    ].map(readRepo);
    expect(tokensCss).toMatch(/:root\s*\{[^}]*--coat-c1:\s*#c7d2fe/is);
    for (const t of ["sakura", "opal", "mint"])
      expect(tokensCss).toContain(`[data-coating="${t}"]`);
    expect(cardsCss).toContain(".coating-lens-core::after");
    expect(cardsCss).toContain(".coating-card.opal::before");
    expect(cardsCss).toContain(".pozy-settings-card.opal::before");
    expect(settingsCss).toContain(".set-card.opal::before");
    expect(controlsCss).toMatch(/\.switch\.is-on\s*\{[^}]*var\(--coat-rim-1\)/s);
    [tokensCss, settingsCss, cardsCss, controlsCss, sheetCss].forEach((css) =>
      expect(css).not.toMatch(/#34d399|52,\s*211,\s*153/i)
    );
    expect(settingsCss).toMatch(/\.privacy-badge-ic\s*\{[^}]*color:\s*#ffffff/i);
    expect(sheetCss).toMatch(/\.shield-box--glass\s*\{[^}]*color:\s*#ffffff/i);

    const root = document.createElement("section");
    const screen = createSettingsScreen(root, makeActions());
    screen.render(getState());
    const coatingCard = findAll(root, (n) => n.className?.includes("coating-card"))[0];
    expect(coatingCard.className).toContain("opal");
    expect(findAll(coatingCard, (n) => n.className === "coating-lens-core")).toHaveLength(3);
    screen.destroy();
  });

  it("hides ДИАГНОСТИКА by default and toggles on 5 rapid taps within 2s on Pozy v1.3 with 0 toasts", () => {
    const root = document.createElement("section");
    const onToast = vi.fn();
    const screen = createSettingsScreen(root, makeActions({ onToast }));
    screen.render(getState());
    const diagWrap = findAll(root, (n) => n.className === "set-diagnostics-wrap")[0];
    const aboutCard = findAll(root, (n) => n.className?.includes("pozy-settings-card"))[0];

    expect(diagWrap.hidden).toBe(true);
    expect(diagWrap.getAttribute("aria-hidden")).toBe("true");
    expect(findAll(diagWrap, (n) => n.dataset?.action === "copy-diagnostics")).toHaveLength(1);
    for (let i = 0; i < 4; i += 1) aboutCard.click();
    expect(diagWrap.hidden).toBe(true);
    vi.advanceTimersByTime(2500);
    for (let i = 0; i < 4; i += 1) aboutCard.click();
    expect(diagWrap.hidden).toBe(true);
    aboutCard.click();
    expect(diagWrap.hidden).toBe(false);
    expect(diagWrap.getAttribute("aria-hidden")).toBe("false");
    for (let i = 0; i < 5; i += 1) aboutCard.click();
    expect(diagWrap.hidden).toBe(true);
    expect(onToast).not.toHaveBeenCalled();
    screen.destroy();
  });
});
