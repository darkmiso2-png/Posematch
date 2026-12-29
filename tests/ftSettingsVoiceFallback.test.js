/* global document, localStorage */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import {
  AVAILABLE_UI_LANGS,
  normalizeLegacyAssetPhotoUrl,
  resolveAvailableUiLang,
  resolveEffectiveVoiceLang
} from "../src/core/legacyMigrationLogic.js";
import { MY_PACKS_STORAGE_KEY } from "../src/core/myPacksLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { parseImportedPosesJson } from "../src/core/poseTransferLogic.js";
import {
  normalizeSettings,
  resolveEffectiveVoiceLang as reexportedVoiceLang
} from "../src/core/settingsLogic.js";
import { resolveVoiceHintText } from "../src/core/voiceHintsCatalog.js";
import {
  cancelSpeech,
  normalizeVoiceLang,
  speakRussianHint
} from "../src/services/audioVoiceService.js";
import { loadMyPacks } from "../src/services/myPacksService.js";
import { loadSavedCalibrations, loadSettings } from "../src/services/storageService.js";
import { updateSettings } from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { createCameraTimerRunner } from "../src/ui/cameraTimerRunner.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const SETTINGS_KEY = "posematch_settings_v1";
const CALIBRATIONS_KEY = "posematch_calibrations_v1";

function createMockStorage() {
  /** @type {Map<string, string>} */
  const map = new Map();
  return {
    /** @param {string} k */
    getItem: (k) => (map.has(k) ? /** @type {string} */ (map.get(k)) : null),
    /** @param {string} k @param {string} v */
    setItem: (k, v) => map.set(k, v),
    /** @param {string} k */
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    key: () => null,
    get length() {
      return map.size;
    }
  };
}

/**
 * @param {any} node
 * @param {(n: any) => boolean} pred
 * @returns {any[]}
 */
function findAll(node, pred) {
  const out = [];
  if (pred(node)) out.push(node);
  for (const child of node.children || []) {
    out.push(...findAll(child, pred));
  }
  return out;
}

/** @param {Array<{ lang: string, name: string, localService: boolean }>} [voices] */
function installFakeSpeechEnv(
  voices = [
    { lang: "en-US", name: "English US", localService: true },
    { lang: "ru-RU", name: "Russian RU", localService: true }
  ]
) {
  const speak = vi.fn();
  const getVoices = vi.fn(() => voices);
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
  return { speak };
}

describe("FT-16, FT-20 & Rule 7: Settings Lang Fallback, Timer Voice & .jpg -> .webp", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMockStorage());
  });

  afterEach(() => {
    cancelSpeech();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    updateSettings({ ...DEFAULT_SETTINGS });
  });

  it("legacyMigrationLogic: resolves available UI/voice langs and migrates local asset paths", () => {
    expect(AVAILABLE_UI_LANGS.has("RU")).toBe(true);
    expect(AVAILABLE_UI_LANGS.has("EN")).toBe(true);
    expect(reexportedVoiceLang).toBe(resolveEffectiveVoiceLang);

    expect(resolveAvailableUiLang("RU")).toBe("RU");
    expect(resolveAvailableUiLang(" ru ")).toBe("RU");
    expect(resolveAvailableUiLang("EN")).toBe("EN");
    expect(resolveAvailableUiLang("en")).toBe("EN");
    expect(resolveAvailableUiLang("FR")).toBe("RU");
    expect(resolveAvailableUiLang("")).toBe("RU");
    expect(resolveAvailableUiLang(null)).toBe("RU");

    expect(resolveEffectiveVoiceLang({ lang: "EN", hintLang: "auto" })).toBe("EN");
    expect(resolveEffectiveVoiceLang({ lang: "RU", hintLang: "en" })).toBe("EN");
    expect(resolveEffectiveVoiceLang({ lang: "RU", hintLang: "EN" })).toBe("EN");
    expect(resolveEffectiveVoiceLang({ lang: "EN", hintLang: "ru" })).toBe("RU");
    expect(resolveEffectiveVoiceLang(null)).toBe("RU");

    expect(normalizeLegacyAssetPhotoUrl("./assets/images/pose-1.jpg")).toBe(
      "./assets/images/pose-1.webp"
    );
    expect(normalizeLegacyAssetPhotoUrl("/assets/images/pose-2.jpeg")).toBe(
      "/assets/images/pose-2.webp"
    );
    expect(normalizeLegacyAssetPhotoUrl("assets/images/POSE-3.JPG")).toBe(
      "assets/images/POSE-3.webp"
    );
    expect(normalizeLegacyAssetPhotoUrl("assets/images/sub/POSE-4.JPEG?v=2#top")).toBe(
      "assets/images/sub/POSE-4.webp?v=2#top"
    );
    expect(normalizeLegacyAssetPhotoUrl("blob:https://app/123")).toBe("blob:https://app/123");
    expect(normalizeLegacyAssetPhotoUrl("data:image/jpeg;base64,AAA")).toBe(
      "data:image/jpeg;base64,AAA"
    );
    expect(normalizeLegacyAssetPhotoUrl("http://example.com/assets/images/a.jpg")).toBe(
      "http://example.com/assets/images/a.jpg"
    );
    expect(normalizeLegacyAssetPhotoUrl("https://example.com/assets/images/a.jpg")).toBe(
      "https://example.com/assets/images/a.jpg"
    );
    expect(normalizeLegacyAssetPhotoUrl("//cdn.example.com/assets/images/a.jpg")).toBe(
      "//cdn.example.com/assets/images/a.jpg"
    );
    expect(normalizeLegacyAssetPhotoUrl("")).toBe("");
    expect(normalizeLegacyAssetPhotoUrl(null)).toBeNull();
  });

  it("FT-16: hydrates EN/en/uiLang localStorage consistently, falls back unsupported langs to RU, and survives broken JSON", () => {
    for (const payload of [{ lang: "EN" }, { lang: "en" }, { uiLang: "en", hintLang: "en" }]) {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(payload));
      const first = loadSettings();
      expect(first.lang).toBe("EN");
      if ("hintLang" in payload) expect(first.hintLang).toBe("EN");
      const persisted = JSON.parse(/** @type {string} */ (localStorage.getItem(SETTINGS_KEY)));
      expect(persisted.lang).toBe("EN");
      expect(persisted.uiLang).toBeUndefined();
      expect(loadSettings().lang).toBe("EN");
    }

    expect(normalizeSettings({ uiLang: "en", hintLang: "AUTO" })).toMatchObject({
      lang: "EN",
      hintLang: "auto"
    });
    expect(normalizeSettings({ lang: "DE", hintLang: "AUTO" })).toMatchObject({
      lang: "RU",
      hintLang: "auto"
    });

    for (const bad of ["{broken", "", "null", "[1,2]"]) {
      localStorage.setItem(SETTINGS_KEY, bad);
      expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    }

    installPosesMinimalDom();
    const sheetEl = document.createElement("div");
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ lang: "EN" }));
    const hydrated = loadSettings();
    const sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => hydrated.lang,
      onSelectUiLang: vi.fn(),
      onImportPosesJson: vi.fn(() => true)
    });
    sheet.open("uiLang");
    const ruBtn = findAll(sheetEl, (n) => n.dataset?.lang === "RU")[0];
    const enBtn = findAll(sheetEl, (n) => n.dataset?.lang === "EN")[0];
    expect(ruBtn.getAttribute("aria-checked")).toBe("false");
    expect(enBtn.getAttribute("aria-checked")).toBe("true");
    expect(enBtn.disabled).toBe(false);
    sheet.destroy();
  });

  it("FT-20: speaks 3-2-1 following effective voiceLang (EN when lang=EN + hintLang=auto, RU when hintLang=RU)", () => {
    vi.useFakeTimers();
    expect(normalizeVoiceLang("en")).toBe("EN");
    expect(normalizeVoiceLang("EN")).toBe("EN");
    expect(normalizeVoiceLang("ru")).toBe("RU");
    expect(normalizeVoiceLang("auto")).toBe("RU");

    expect(resolveVoiceHintText("t3", "Three", "RU")).toBe("Три");
    expect(resolveVoiceHintText("t2", "Two", /** @type {any} */ ("ru"))).toBe("Два");
    expect(resolveVoiceHintText("t1", "One", /** @type {any} */ ("auto"))).toBe("Один");
    expect(resolveVoiceHintText("enter_frame", "Свой текст", "RU")).toBe("Свой текст");

    const { speak } = installFakeSpeechEnv();
    updateSettings({ lang: "EN", hintLang: "RU", voice: true, voiceHints: true, timer: 3 });

    const runnerRu = createCameraTimerRunner({
      getTimerSeconds: () => 3,
      isVoiceEnabled: () => true,
      isReady: () => true,
      onComplete: vi.fn(),
      playTick: vi.fn(),
      hapticTick: vi.fn()
    });
    runnerRu.trigger();
    vi.advanceTimersByTime(1000);
    vi.advanceTimersByTime(1000);
    runnerRu.cancel();

    expect(speak).toHaveBeenCalledTimes(3);
    expect(speak.mock.calls.map((c) => c[0].text)).toEqual(["Три", "Два", "Один"]);
    expect(
      speak.mock.calls.every((c) => c[0].lang === "ru-RU" && c[0].voice?.lang === "ru-RU")
    ).toBe(true);

    speak.mockClear();
    cancelSpeech();
    updateSettings({ hintLang: "EN" });
    const runnerEn = createCameraTimerRunner({
      getTimerSeconds: () => 3,
      isVoiceEnabled: () => true,
      isReady: () => true,
      onComplete: vi.fn(),
      playTick: vi.fn(),
      hapticTick: vi.fn()
    });
    runnerEn.trigger();
    vi.advanceTimersByTime(1000);
    vi.advanceTimersByTime(1000);
    runnerEn.cancel();

    expect(speak).toHaveBeenCalledTimes(3);
    expect(speak.mock.calls.map((c) => c[0].text)).toEqual(["Three", "Two", "One"]);
    expect(
      speak.mock.calls.every((c) => c[0].lang === "en-US" && c[0].voice?.lang === "en-US")
    ).toBe(true);

    expect(
      speakRussianHint("Шаг назад", true, 5000, 0, "step_back", true, /** @type {any} */ ("en"))
    ).toEqual({
      ok: true
    });
  });

  it("Rule 7: migrates legacy .jpg/.jpeg covers in loadSavedCalibrations, loadMyPacks and pose import", () => {
    const lm = createDefaultSkeleton();
    localStorage.setItem(
      CALIBRATIONS_KEY,
      JSON.stringify([
        {
          id: "cal-1",
          name: "Поза 1",
          imageDataUrl: "data:image/png;base64,AAA",
          photoUrl: "./assets/images/pose-1.jpg",
          landmarks: lm,
          createdAt: 1000
        },
        {
          id: "cal-2",
          name: "Поза 2",
          imageDataUrl: "data:image/jpeg;base64,BBB",
          photoUrl: "https://cdn.example.com/assets/images/pose-2.jpg",
          landmarks: lm,
          createdAt: 2000
        }
      ])
    );

    const cals = loadSavedCalibrations();
    expect(cals.map((c) => c.photoUrl)).toEqual(["./assets/images/pose-1.webp", undefined]);
    expect(cals[1].imageDataUrl).toBe("data:image/jpeg;base64,BBB");
    const storedCals = JSON.parse(/** @type {string} */ (localStorage.getItem(CALIBRATIONS_KEY)));
    expect(storedCals[0].photoUrl).toBe("./assets/images/pose-1.webp");
    expect(storedCals[1].photoUrl).toBeUndefined();

    localStorage.setItem(
      MY_PACKS_STORAGE_KEY,
      JSON.stringify([
        {
          id: "custom-1",
          source: "custom",
          title: "Легаси сет",
          coverPhotoUrl: "/assets/images/pose-2.jpeg",
          poses: [
            {
              id: "p-1",
              name: "Стойка",
              photoUrl: "assets/images/POSE-3.JPG",
              landmarks: lm
            }
          ],
          createdAt: 1000
        }
      ])
    );

    const packs = loadMyPacks();
    expect(packs[0].coverPhotoUrl).toBe("/assets/images/pose-2.webp");
    expect(packs[0].poses[0].photoUrl).toBe("assets/images/POSE-3.webp");
    const storedPacks = JSON.parse(
      /** @type {string} */ (localStorage.getItem(MY_PACKS_STORAGE_KEY))
    );
    expect(storedPacks[0].coverPhotoUrl).toBe("/assets/images/pose-2.webp");
    expect(storedPacks[0].poses[0].photoUrl).toBe("assets/images/POSE-3.webp");

    const imported = parseImportedPosesJson(
      JSON.stringify({
        app: "Pozy",
        poses: [{ id: "imp-1", title: "Импорт", photoUrl: "./assets/images/pose-1.JPEG" }]
      }),
      []
    );
    expect(imported?.poses[0].photoUrl).toBe("./assets/images/pose-1.webp");
  });

  it("Rule 7: does not trigger extra localStorage.setItem when calibration has empty photoUrl", () => {
    const lm = createDefaultSkeleton();
    localStorage.setItem(
      CALIBRATIONS_KEY,
      JSON.stringify([
        {
          id: "cal-empty-photo",
          name: "Без фото",
          imageDataUrl: "data:image/png;base64,AAA",
          photoUrl: "",
          landmarks: lm,
          createdAt: 1000
        }
      ])
    );
    const setItemSpy = vi.spyOn(localStorage, "setItem");
    const cals = loadSavedCalibrations();
    expect(cals).toHaveLength(1);
    expect(cals[0].photoUrl).toBeUndefined();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("FT-20: normalizes Android underscore voice lang (ru_RU -> ru-RU) on utterance", () => {
    const { speak } = installFakeSpeechEnv([
      { lang: "ru_RU", name: "Android RU", localService: true }
    ]);
    const res = speakRussianHint("Три", true, 5000, 0, "t3", true, "RU");
    expect(res).toEqual({ ok: true });
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0][0].lang).toBe("ru-RU");
  });
});
