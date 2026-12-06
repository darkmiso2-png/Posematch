import { SPEECH_STUCK_MS, VOICE_COOLDOWN_MS } from "../core/constants.js";
import { resolveVoiceHintText, VOICE_PRIME_TEXT } from "../core/voiceHintsCatalog.js";
import { AudioFX } from "./audioFx.js";
import {
  cancelActiveUtterance,
  clearSpeechWatchdog,
  dispatchSpeechUtterance,
  ensureVoicesChangedListener,
  findRussianVoice,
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

let unlockInstalled = false;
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

function handleSpeechFallback() {
  ttsRuntimeUnsupported = true;
  activeSpeechStartAt = 0;
  resetUtteranceState();
  notifySpeechUnavailable();
  playVoiceFallbackTone();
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
 * Разблокировка мобильного TTS-движка. При `speakTest: true` (внутри клика по кнопке «Голос»)
 * синхронно проигрывает короткую русскую фразу `"Голос включён"` для разблокировки Android Chrome TTS.
 * @param {{ speakTest?: boolean }} [options]
 * @returns {{ supported: boolean, missingRussianVoice: boolean }}
 */
export function primeSpeechSynthesis(options = {}) {
  const speakTest = Boolean(options.speakTest);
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
    const { voices, ruVoice } = findRussianVoice(synth);
    const missingRussianVoice = voices.length > 0 && !ruVoice;
    if (speakTest) {
      if (ttsRuntimeUnsupported || missingRussianVoice) {
        notifySpeechUnavailable();
        playVoiceFallbackTone();
        return { supported: !ttsRuntimeUnsupported, missingRussianVoice };
      }
      dispatchSpeechUtterance(synth, VOICE_PRIME_TEXT, 1, ruVoice, {
        onSettled: () => {
          activeSpeechStartAt = 0;
        },
        onFallback: handleSpeechFallback
      });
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
  if (unlockInstalled || typeof window === "undefined") return;
  unlockInstalled = true;
  const onGesture = () => {
    ensureAudioContext();
    AudioFX.unlock(true);
    primeSpeechSynthesis();
  };
  for (const ev of GESTURE_UNLOCK_EVENTS) {
    window.addEventListener(ev, onGesture, { once: true, capture: true, passive: true });
  }
}

/**
 * @param {number} now
 * @param {number} intervalMs
 * @returns {SpeakHintResult}
 */
function runFallbackToneWithCooldown(now, intervalMs) {
  notifySpeechUnavailable();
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
 * Голосовая подсказка на русском языке: без пустых/перекрывающихся cancel(),
 * с watchdog 1500 мс и Web Audio fallback при недоступном TTS.
 * @param {string} text
 * @param {boolean} enabled
 * @param {number} now
 * @param {number} [intervalMs]
 * @param {import("../core/voiceHintsCatalog.js").AnyVoiceHintId | ""} [hintId]
 * @param {boolean} [immediate]
 * @returns {SpeakHintResult}
 */
export function speakRussianHint(
  text,
  enabled,
  now,
  intervalMs = VOICE_COOLDOWN_MS,
  hintId = "",
  immediate = false
) {
  const spokenText = resolveVoiceHintText(hintId, text);
  if (!enabled || !spokenText) return { ok: false, reason: "disabled" };
  if (speechPaused) return { ok: false, reason: "paused" };
  if (typeof window === "undefined") return { ok: false, reason: "unsupported" };

  const effInterval = immediate ? 0 : intervalMs;
  if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
    return runFallbackToneWithCooldown(now, effInterval);
  }

  const synth = window.speechSynthesis;
  syncSynthInstance(synth);
  try {
    ensureVoicesChangedListener(synth);
    const { voices, ruVoice } = findRussianVoice(synth);
    if (ttsRuntimeUnsupported || (voices.length > 0 && !ruVoice)) {
      return runFallbackToneWithCooldown(now, effInterval);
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
    dispatchSpeechUtterance(synth, spokenText, 1.05, ruVoice, {
      onSettled: () => {
        activeSpeechStartAt = 0;
      },
      onFallback: handleSpeechFallback
    });
    return { ok: true };
  } catch (err) {
    console.warn("SpeechSynthesis skipped:", err);
    handleSpeechFallback();
    return { ok: true, fallback: "tone" };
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
