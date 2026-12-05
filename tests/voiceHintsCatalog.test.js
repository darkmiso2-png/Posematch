import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POSE_HINT_DICTIONARY as REEXPORTED_POSE_HINTS } from "../src/core/poseHints.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import {
  FACE_HINT_DICTIONARY,
  LIGHT_HINT_DICTIONARY,
  PHOTOBOMBER_HINT_DICTIONARY,
  POSE_HINT_DICTIONARY,
  SHUTTER_QUALITY_HINT_DICTIONARY,
  TIMER_HINT_DICTIONARY,
  VOICE_HINTS_CATALOG,
  VOICE_PRIME_TEXT,
  resolveVoiceHintText
} from "../src/core/voiceHintsCatalog.js";
import { cancelSpeech, speakRussianHint } from "../src/services/audioVoiceService.js";

describe("voiceHintsCatalog: pure DOM-free catalog and hintId resolution", () => {
  afterEach(() => {
    cancelSpeech();
    vi.unstubAllGlobals();
  });

  it("is strictly DOM-free and keeps 37 pose hints + 3 timer + 5 light keys + prime phrase", () => {
    const source = readFileSync(resolve(process.cwd(), "src/core/voiceHintsCatalog.js"), "utf8");
    expect(source).not.toMatch(/\b(document|window|navigator|localStorage)\b/);

    expect(POSE_HINT_DICTIONARY).toBe(REEXPORTED_POSE_HINTS);
    expect(Object.keys(POSE_HINT_DICTIONARY)).toHaveLength(37);
    expect(TIMER_HINT_DICTIONARY).toEqual({ t3: "Три", t2: "Два", t1: "Один" });
    expect(Object.keys(LIGHT_HINT_DICTIONARY)).toHaveLength(5);
    expect(Object.keys(PHOTOBOMBER_HINT_DICTIONARY)).toHaveLength(1);
    expect(Object.keys(FACE_HINT_DICTIONARY)).toHaveLength(4);
    expect(Object.keys(SHUTTER_QUALITY_HINT_DICTIONARY)).toHaveLength(1);
    expect(Object.keys(VOICE_HINTS_CATALOG)).toHaveLength(51);
    expect(Object.isFrozen(POSE_HINT_DICTIONARY)).toBe(true);
    expect(Object.isFrozen(TIMER_HINT_DICTIONARY)).toBe(true);
    expect(Object.isFrozen(LIGHT_HINT_DICTIONARY)).toBe(true);
    expect(Object.isFrozen(FACE_HINT_DICTIONARY)).toBe(true);
    expect(Object.isFrozen(SHUTTER_QUALITY_HINT_DICTIONARY)).toBe(true);
    expect(Object.isFrozen(VOICE_HINTS_CATALOG)).toBe(true);
    expect(VOICE_PRIME_TEXT).toBe("Голос включён");

    for (const [id, entry] of Object.entries(POSE_HINT_DICTIONARY)) {
      expect(VOICE_HINTS_CATALOG[/** @type {keyof typeof VOICE_HINTS_CATALOG} */ (id)]).toBe(
        entry.text
      );
      expect(entry.text).not.toMatch(/встаньте|выровняйте|поправьте|наклоните|удерживайте/i);
    }
    for (const [id, text] of Object.entries({
      ...LIGHT_HINT_DICTIONARY,
      ...FACE_HINT_DICTIONARY,
      ...SHUTTER_QUALITY_HINT_DICTIONARY
    })) {
      expect(VOICE_HINTS_CATALOG[/** @type {keyof typeof VOICE_HINTS_CATALOG} */ (id)]).toBe(text);
      expect(text).not.toMatch(/встаньте|добавьте|смените|расслабьте|откройте|фронт|тыл/i);
    }
  });

  it("resolves fallbackText first, then catalog by hintId, and rejects prototype keys", () => {
    expect(resolveVoiceHintText("enter_frame", "Включи минимум 2 сегмента в калибровке")).toBe(
      "Включи минимум 2 сегмента в калибровке"
    );
    expect(resolveVoiceHintText("step_back", "")).toBe("Шаг назад");
    expect(resolveVoiceHintText("left_shoulder_back", "")).toBe("Разверни левое плечо назад");
    expect(resolveVoiceHintText("straighten_posture", "")).toBe("Выпрями спину и шею");
    expect(resolveVoiceHintText("light_too_dark", "")).toBe("Темно, добавь света");
    expect(resolveVoiceHintText("light_backlight", "")).toBe("Контровой свет, встань к свету");
    expect(resolveVoiceHintText("light_face_clipping", "")).toBe("Пересвет на лице, чуть в тень");
    expect(resolveVoiceHintText("light_low_contrast", "")).toBe("Сливаешься с фоном, смени фон");
    expect(resolveVoiceHintText("face_relax_brows", "")).toBe("Расслабь брови");
    expect(resolveVoiceHintText("face_relax_jaw", "")).toBe("Расслабь лицо и губы");
    expect(resolveVoiceHintText("face_soft_smile", "")).toBe("Чуть мягче, добавь улыбку");
    expect(resolveVoiceHintText("face_open_eyes", "")).toBe("Открой глаза");
    expect(resolveVoiceHintText("shutter_hold_still", "")).toBe("Не двигайся, снимаю");
    expect(resolveVoiceHintText("t3")).toBe("Три");
    expect(resolveVoiceHintText("t2", "")).toBe("Два");
    expect(resolveVoiceHintText("t1", "")).toBe("Один");
    expect(resolveVoiceHintText("", "")).toBe("");
    expect(resolveVoiceHintText(null, "")).toBe("");
    expect(
      resolveVoiceHintText(/** @type {import("../src/core/types.js").VoiceHintId} */ ("toString"))
    ).toBe("");
    expect(
      resolveVoiceHintText(
        /** @type {import("../src/core/types.js").VoiceHintId} */ ("constructor")
      )
    ).toBe("");
  });

  it("resolves catalog text inside speakRussianHint when text is empty and hintId is given", () => {
    const speak = vi.fn();
    const synth = {
      speaking: false,
      pending: false,
      getVoices: () => [{ lang: "ru-RU", name: "Russian", localService: true }],
      addEventListener: vi.fn(),
      speak,
      cancel: vi.fn(),
      resume: vi.fn()
    };
    class FakeUtterance {
      /** @param {string} text */
      constructor(text) {
        this.text = text;
        this.lang = "";
        this.rate = 1;
        this.pitch = 1;
        this.volume = 1;
        /** @type {unknown} */
        this.voice = null;
        /** @type {(() => void) | null} */
        this.onstart = null;
        /** @type {(() => void) | null} */
        this.onend = null;
        /** @type {((ev: { error?: string }) => void) | null} */
        this.onerror = null;
      }
    }
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
    vi.stubGlobal("window", { speechSynthesis: synth });

    expect(speakRussianHint("", true, 5000, 3200, "step_back")).toEqual({ ok: true });
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0][0].text).toBe("Шаг назад");

    expect(speakRussianHint("", true, 9000, 3200, "")).toEqual({
      ok: false,
      reason: "disabled"
    });
  });

  it("includes voiceHintsCatalog.js and speechUtteranceRunner.js in PRECACHE_URLS", () => {
    expect(PRECACHE_URLS).toContain("./src/core/voiceHintsCatalog.js");
    expect(PRECACHE_URLS).toContain("./src/services/speechUtteranceRunner.js");
  });
});
