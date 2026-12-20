import { SPEECH_STUCK_MS, VOICE_COOLDOWN_MS } from "../core/constants.js";
import {
  TIMER_HINT_DICTIONARY,
  VOICE_PRIME_TEXT,
  VOICE_PRIME_TEXT_EN,
  resolveVoiceHintText
} from "../core/voiceHintsCatalog.js";
import {
  cancelActiveUtterance,
  clearSpeechWatchdog,
  dispatchSpeechUtterance,
  ensureVoicesChangedListener,
  findVoiceForLang,
  getActiveUtterance,
  resetUtteranceState
} from "./speechUtteranceRunner.js";
import {
  ensureAudioContext,
  playCountdownTick,
  playShutterSound,
  playVoiceFallbackTone
} from "./webAudioService.js";

export { ensureAudioContext, getActiveUtterance, playCountdownTick, playShutterSound };

const GESTURE_UNLOCK_EVENTS = ["mousedown", "mouseup", "click", "touchend", "keydown"];

/** @type {Window | null} */
let unlockInstalledWindow = null;
let lastVoiceTime = 0;
let activeSpeechStartAt = 0;
let ttsRuntimeUnsupported = false;
let speechPaused = false;
/** @type {SpeechSynthesis | null} */
let lastSynthRef = null;
/** @type {(() => void) | null} */
let speechUnavailableHandler = null;

/** @param {SpeechSynthesis} synth */
function syncSynthInstance(synth) {
  if (lastSynthRef === synth) return;
  lastSynthRef = synth;
  ttsRuntimeUnsupported = false;
  speechPaused = false;
  activeSpeechStartAt = 0;
  lastVoiceTime = 0;
  resetUtteranceState();
}

function notifySpeechUnavailable() {
  if (speechUnavailableHandler) {
    speechUnavailableHandler();
  }
}

/**
 * @param {string | null | undefined} hintId
 * @returns {boolean}
 */
function isTimerHint(hintId) {
  return Boolean(hintId) && Object.prototype.hasOwnProperty.call(TIMER_HINT_DICTIONARY, hintId);
}

/** @param {boolean} [suppressFallbackTone] */
function handleSpeechFallback(suppressFallbackTone = false) {
  ttsRuntimeUnsupported = true;
  activeSpeechStartAt = 0;
  resetUtteranceState();
  notifySpeechUnavailable();
  if (!suppressFallbackTone) {
    playVoiceFallbackTone();
  }
}

/**
 * Регистрирует коллбэк уведомления UI о недоступности или отсутствии русского TTS.
 * @param {(() => void) | null} handler
 * @returns {void}
 */
export function setSpeechUnavailableHandler(handler) {
  speechUnavailableHandler = handler;
}

/**
 * Нормализует язык озвучки без учёта регистра: `"en"`/`"EN"` -> `"EN"`, всё остальное -> `"RU"`.
 * @param {import("../core/types.js").HintLang | import("../core/types.js").UiLang | string} [voiceLang]
 * @returns {import("../core/types.js").UiLang}
 */
export function normalizeVoiceLang(voiceLang) {
  return typeof voiceLang === "string" && voiceLang.trim().toUpperCase() === "EN" ? "EN" : "RU";
}

/**
 * Разблокировка мобильного TTS-движка. При `speakTest: true` (внутри клика по кнопке «Голос»)
 * синхронно проигрывает короткую тестовую фразу для разблокировки Android Chrome TTS.
 * @param {{ speakTest?: boolean, voiceLang?: import("../core/types.js").HintLang | import("../core/types.js").UiLang }} [options]
 * @returns {{ supported: boolean, missingRussianVoice: boolean }}
 */
export function primeSpeechSynthesis(options = {}) {
  const speakTest = Boolean(options.speakTest);
  const lang = normalizeVoiceLang(options.voiceLang);
  if (
    typeof window === "undefined" ||
    !("speechSynthesis" in window) ||
    typeof SpeechSynthesisUtterance === "undefined"
  ) {
    if (speakTest) {
      notifySpeechUnavailable();
      playVoiceFallbackTone();
    }
    return { supported: false, missingRussianVoice: false };
  }
  const synth = window.speechSynthesis;
  syncSynthInstance(synth);
  try {
    ensureVoicesChangedListener(synth);
    const { voices, voice } = findVoiceForLang(synth, lang);
    const missingRussianVoice = voices.length > 0 && !voice;
    if (speakTest) {
      if (ttsRuntimeUnsupported || missingRussianVoice) {
        notifySpeechUnavailable();
        playVoiceFallbackTone();
        return { supported: !ttsRuntimeUnsupported, missingRussianVoice };
      }
      dispatchSpeechUtterance(
        synth,
        lang === "EN" ? VOICE_PRIME_TEXT_EN : VOICE_PRIME_TEXT,
        1,
        voice,
        {
          onSettled: () => {
            activeSpeechStartAt = 0;
          },
          onFallback: () => handleSpeechFallback(false)
        },
        lang === "EN" ? "en-US" : "ru-RU"
      );
      return { supported: true, missingRussianVoice: false };
    }
    if (typeof synth.resume === "function") synth.resume();
    return {
      supported: !ttsRuntimeUnsupported,
      missingRussianVoice
    };
  } catch (err) {
    console.warn("SpeechSynthesis prime skipped:", err);
    if (speakTest) {
      handleSpeechFallback();
    }
    return { supported: false, missingRussianVoice: false };
  }
}

/**
 * Разблокировка AudioContext и SpeechSynthesis по пользовательскому жесту (без pointerdown).
 * @returns {void}
 */
export function installAudioUnlockListener() {
  if (typeof window === "undefined" || unlockInstalledWindow === window) return;
  unlockInstalledWindow = window;
  let fired = false;
  const onGesture = () => {
    if (fired) return;
    fired = true;
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      for (const ev of GESTURE_UNLOCK_EVENTS) {
        window.removeEventListener(ev, onGesture, { capture: true });
      }
    }
    ensureAudioContext();
    primeSpeechSynthesis();
  };
  for (const ev of GESTURE_UNLOCK_EVENTS) {
    window.addEventListener(ev, onGesture, { once: true, capture: true, passive: true });
  }
}

/**
 * @param {number} now
 * @param {number} intervalMs
 * @param {boolean} [suppressFallbackTone]
 * @returns {SpeakHintResult}
 */
function runFallbackToneWithCooldown(now, intervalMs, suppressFallbackTone = false) {
  notifySpeechUnavailable();
  if (suppressFallbackTone) {
    return { ok: false, reason: "unsupported" };
  }
  if (now - lastVoiceTime < intervalMs) {
    return { ok: false, reason: "cooldown" };
  }
  lastVoiceTime = now;
  playVoiceFallbackTone();
  return { ok: true, fallback: "tone" };
}

/**
 * @typedef {Object} SpeakHintResult
 * @property {boolean} ok
 * @property {"disabled" | "paused" | "unsupported" | "cooldown" | "busy" | "no_russian_voice" | "error"} [reason]
 * @property {"tone"} [fallback]
 */

/**
 * Ставит TTS на паузу или снимает с паузы; при постановке на паузу мгновенно отменяет речь.
 * @param {boolean} paused
 * @returns {void}
 */
export function setSpeechPaused(paused) {
  if (paused) {
    speechPaused = true;
    cancelSpeech();
  } else {
    speechPaused = false;
  }
}

/** @returns {boolean} */
export function isSpeechPaused() {
  return speechPaused;
}

/**
 * Голосовая подсказка на русском или английском языке: без пустых/перекрывающихся cancel(),
 * с watchdog 1500 мс и Web Audio fallback при недоступном TTS.
 * @param {string} text
 * @param {boolean} enabled
 * @param {number} now
 * @param {number} [intervalMs]
 * @param {import("../core/voiceHintsCatalog.js").AnyVoiceHintId | ""} [hintId]
 * @param {boolean} [immediate]
 * @param {import("../core/types.js").HintLang | import("../core/types.js").UiLang} [voiceLang]
 * @returns {SpeakHintResult}
 */
export function speakRussianHint(
  text,
  enabled,
  now,
  intervalMs = VOICE_COOLDOWN_MS,
  hintId = "",
  immediate = false,
  voiceLang = "RU"
) {
  const lang = normalizeVoiceLang(voiceLang);
  const spokenText = resolveVoiceHintText(hintId, text, lang);
  if (!enabled || !spokenText) return { ok: false, reason: "disabled" };
  if (speechPaused) return { ok: false, reason: "paused" };
  if (typeof window === "undefined") return { ok: false, reason: "unsupported" };

  const effInterval = immediate ? 0 : intervalMs;
  const suppressFallbackTone = isTimerHint(hintId);
  if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
    return runFallbackToneWithCooldown(now, effInterval, suppressFallbackTone);
  }

  const synth = window.speechSynthesis;
  syncSynthInstance(synth);
  try {
    ensureVoicesChangedListener(synth);
    const { voices, voice } = findVoiceForLang(synth, lang);
    if (ttsRuntimeUnsupported || (voices.length > 0 && !voice)) {
      return runFallbackToneWithCooldown(now, effInterval, suppressFallbackTone);
    }

    if (!immediate && now - lastVoiceTime < intervalMs) {
      return { ok: false, reason: "cooldown" };
    }

    if (synth.speaking || synth.pending) {
      if (activeSpeechStartAt === 0) activeSpeechStartAt = now;
      if (!immediate && now - activeSpeechStartAt < SPEECH_STUCK_MS) {
        return { ok: false, reason: "busy" };
      }
      clearSpeechWatchdog();
      activeSpeechStartAt = 0;
      if (typeof synth.cancel === "function") synth.cancel();
    }

    lastVoiceTime = now;
    activeSpeechStartAt = now;
    dispatchSpeechUtterance(
      synth,
      spokenText,
      1.05,
      voice,
      {
        onSettled: () => {
          activeSpeechStartAt = 0;
        },
        onFallback: () => handleSpeechFallback(suppressFallbackTone)
      },
      lang === "EN" ? "en-US" : "ru-RU"
    );
    return { ok: true };
  } catch (err) {
    console.warn("SpeechSynthesis skipped:", err);
    handleSpeechFallback(suppressFallbackTone);
    return suppressFallbackTone ? { ok: false, reason: "error" } : { ok: true, fallback: "tone" };
  }
}

/**
 * Остановка текущей речи и очистка watchdog-таймера.
 * @returns {void}
 */
export function cancelSpeech() {
  activeSpeechStartAt = 0;
  cancelActiveUtterance();
}
