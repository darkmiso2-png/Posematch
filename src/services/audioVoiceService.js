import { SPEECH_STUCK_MS, VOICE_COOLDOWN_MS } from "../core/constants.js";
import {
  TIMER_HINT_DICTIONARY,
  VOICE_PRIME_TEXT,
  VOICE_PRIME_TEXT_EN,
  resolveVoiceHintText
} from "../core/voiceHintsCatalog.js";
import { VOICE_PACK_PRIME_ID } from "../core/voicePackManifest.js";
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
  isVoiceClipActive,
  playVoicePackClip,
  resolvePlayableVoiceClipUrl,
  setVoicePackAvailableIdsOverride,
  stopActiveVoiceClip
} from "./voicePackPlayer.js";
import { ensureAudioContext, playVoiceFallbackTone } from "./webAudioService.js";

export { getActiveUtterance };

/**
 * @typedef {"pack" | "tts" | "tone" | "none"} VoicePlaybackSource
 * @typedef {Object} SpeakHintResult
 * @property {boolean} ok
 * @property {"disabled" | "paused" | "unsupported" | "cooldown" | "busy" | "no_russian_voice" | "error"} [reason]
 * @property {"tone"} [fallback]
 */

const GESTURE_UNLOCK_EVENTS = ["mousedown", "mouseup", "click", "touchend", "keydown"];

/** @type {Window | null} */
let unlockInstalledWindow = null;
let lastVoiceTime = -Infinity;
let activeSpeechStartAt = 0;
let ttsRuntimeUnsupported = false;
let speechPaused = false;
let servicePlaybackSeq = 0;
/** @type {VoicePlaybackSource} */
let lastPlaybackSource = "none";
/** @type {SpeechSynthesis | null} */
let lastSynthRef = null;
/** @type {(() => void) | null} */
let speechUnavailableHandler = null;

/** @returns {VoicePlaybackSource} */
export function getLastVoicePlaybackSource() {
  return lastPlaybackSource;
}

/** @param {readonly string[] | null} ids @returns {void} */
export function setVoicePackIdsForTest(ids) {
  lastPlaybackSource = "none";
  lastVoiceTime = -Infinity;
  activeSpeechStartAt = 0;
  ttsRuntimeUnsupported = false;
  setVoicePackAvailableIdsOverride(ids);
}

/** @param {SpeechSynthesis} synth */
function syncSynthInstance(synth) {
  if (lastSynthRef === synth) return;
  lastSynthRef = synth;
  ttsRuntimeUnsupported = false;
  speechPaused = false;
  activeSpeechStartAt = 0;
  lastVoiceTime = -Infinity;
  resetUtteranceState();
}

/** @returns {SpeechSynthesis | null} */
function getSyncedWebSpeechSynth() {
  if (
    typeof window === "undefined" ||
    !("speechSynthesis" in window) ||
    typeof SpeechSynthesisUtterance === "undefined"
  ) {
    return null;
  }
  syncSynthInstance(window.speechSynthesis);
  return window.speechSynthesis;
}

/** @param {string | null | undefined} hintId @returns {boolean} */
const isTimerHint = (hintId) =>
  Boolean(hintId) && Object.prototype.hasOwnProperty.call(TIMER_HINT_DICTIONARY, hintId);

/** @param {boolean} suppressFallbackTone */
function emitToneFallback(suppressFallbackTone) {
  if (speechUnavailableHandler) speechUnavailableHandler();
  if (!suppressFallbackTone) {
    lastPlaybackSource = "tone";
    playVoiceFallbackTone();
  } else {
    lastPlaybackSource = "none";
  }
}

/** @param {boolean} [suppressFallbackTone] */
function handleSpeechFallback(suppressFallbackTone = false) {
  ttsRuntimeUnsupported = true;
  activeSpeechStartAt = 0;
  resetUtteranceState();
  emitToneFallback(suppressFallbackTone);
}

/** @param {SpeechSynthesis} synth @param {string} text @param {number} rate @param {SpeechSynthesisVoice | null} voice @param {import("../core/types.js").UiLang} lang @param {boolean} suppress @param {number} seq */
function startUtterance(synth, text, rate, voice, lang, suppress, seq) {
  lastPlaybackSource = "tts";
  dispatchSpeechUtterance(
    synth,
    text,
    rate,
    voice,
    {
      onSettled: () => {
        if (seq === servicePlaybackSeq) activeSpeechStartAt = 0;
      },
      onFallback: () => handleSpeechFallback(suppress)
    },
    lang === "EN" ? "en-US" : "ru-RU"
  );
}

/** @param {string} spokenText @param {import("../core/types.js").UiLang} lang @param {boolean} suppress @param {number} rate @param {number} startAt @param {number} seq */
function fallbackFailedClipToTtsOrTone(spokenText, lang, suppress, rate, startAt, seq) {
  if (speechPaused || seq !== servicePlaybackSeq) return;
  const synth = getSyncedWebSpeechSynth();
  if (!synth) return emitToneFallback(suppress);
  try {
    ensureVoicesChangedListener(synth);
    const { voices, voice } = findVoiceForLang(synth, lang);
    if (ttsRuntimeUnsupported || (voices.length > 0 && !voice)) return emitToneFallback(suppress);
    activeSpeechStartAt = startAt;
    startUtterance(synth, spokenText, rate, voice, lang, suppress, seq);
  } catch (err) {
    console.warn("SpeechSynthesis fallback skipped:", err);
    handleSpeechFallback(suppress);
  }
}

/** @param {number} now @param {boolean} immediate @param {SpeechSynthesis | null} synth @returns {boolean} */
function isBusyOrUnstick(now, immediate, synth) {
  const synthBusy = Boolean(synth && (synth.speaking || synth.pending));
  if (!isVoiceClipActive() && !synthBusy) return false;
  if (activeSpeechStartAt === 0) activeSpeechStartAt = now;
  if (!immediate && now - activeSpeechStartAt < SPEECH_STUCK_MS) return true;
  stopActiveVoiceClip();
  clearSpeechWatchdog();
  resetUtteranceState();
  activeSpeechStartAt = 0;
  if (synth && typeof synth.cancel === "function") synth.cancel();
  return false;
}

/** @param {(() => void) | null} handler @returns {void} */
export function setSpeechUnavailableHandler(handler) {
  speechUnavailableHandler = handler;
}

/** @param {import("../core/types.js").HintLang | import("../core/types.js").UiLang | string} [voiceLang] @returns {import("../core/types.js").UiLang} */
export function normalizeVoiceLang(voiceLang) {
  return typeof voiceLang === "string" && voiceLang.trim().toUpperCase() === "EN" ? "EN" : "RU";
}

/** @param {{ speakTest?: boolean, voiceLang?: import("../core/types.js").HintLang | import("../core/types.js").UiLang }} [options] @returns {{ supported: boolean, missingRussianVoice: boolean }} */
export function primeSpeechSynthesis(options = {}) {
  const speakTest = Boolean(options.speakTest);
  const lang = normalizeVoiceLang(options.voiceLang);
  if (typeof window === "undefined") return { supported: false, missingRussianVoice: false };

  const synth = getSyncedWebSpeechSynth();
  const primeClipUrl = resolvePlayableVoiceClipUrl({
    hintId: VOICE_PACK_PRIME_ID,
    text: VOICE_PRIME_TEXT,
    lang
  });

  if (speakTest && primeClipUrl) {
    const mySeq = ++servicePlaybackSeq;
    cancelActiveUtterance();
    const started = playVoicePackClip(primeClipUrl, {
      onSettled: () => {
        if (mySeq === servicePlaybackSeq) activeSpeechStartAt = 0;
      },
      onFallback: () => fallbackFailedClipToTtsOrTone(VOICE_PRIME_TEXT, lang, false, 1, 0, mySeq)
    });
    if (started) {
      lastPlaybackSource = "pack";
      return { supported: true, missingRussianVoice: false };
    }
  }

  if (!synth) {
    if (primeClipUrl) return { supported: true, missingRussianVoice: false };
    if (speakTest) emitToneFallback(false);
    return { supported: false, missingRussianVoice: false };
  }

  try {
    ensureVoicesChangedListener(synth);
    const { voices, voice } = findVoiceForLang(synth, lang);
    const missingRussianVoice = !primeClipUrl && voices.length > 0 && !voice;
    if (speakTest) {
      if (ttsRuntimeUnsupported || missingRussianVoice) {
        emitToneFallback(false);
        return { supported: !ttsRuntimeUnsupported, missingRussianVoice };
      }
      const mySeq = ++servicePlaybackSeq;
      stopActiveVoiceClip();
      const text = lang === "EN" ? VOICE_PRIME_TEXT_EN : VOICE_PRIME_TEXT;
      startUtterance(synth, text, 1, voice, lang, false, mySeq);
      return { supported: true, missingRussianVoice: false };
    }
    if (typeof synth.resume === "function") synth.resume();
    return { supported: Boolean(primeClipUrl) || !ttsRuntimeUnsupported, missingRussianVoice };
  } catch (err) {
    console.warn("SpeechSynthesis prime skipped:", err);
    if (speakTest) handleSpeechFallback();
    return { supported: false, missingRussianVoice: false };
  }
}

/** @returns {void} */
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

/** @param {number} now @param {number} intervalMs @param {boolean} [suppress] @returns {SpeakHintResult} */
function runFallbackToneWithCooldown(now, intervalMs, suppress = false) {
  if (speechUnavailableHandler) speechUnavailableHandler();
  if (suppress) return { ok: false, reason: "unsupported" };
  if (now - lastVoiceTime < intervalMs) return { ok: false, reason: "cooldown" };
  lastVoiceTime = now;
  lastPlaybackSource = "tone";
  playVoiceFallbackTone();
  return { ok: true, fallback: "tone" };
}

/** @param {boolean} paused @returns {void} */
export function setSpeechPaused(paused) {
  speechPaused = Boolean(paused);
  if (speechPaused) cancelSpeech();
}

/** @returns {boolean} */
export function isSpeechPaused() {
  return speechPaused;
}

/** @param {string} text @param {boolean} enabled @param {number} now @param {number} [intervalMs] @param {import("../core/voiceHintsCatalog.js").AnyVoiceHintId | ""} [hintId] @param {boolean} [immediate] @param {import("../core/types.js").HintLang | import("../core/types.js").UiLang} [voiceLang] @returns {SpeakHintResult} */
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

  const synth = getSyncedWebSpeechSynth();
  const effInterval = immediate ? 0 : intervalMs;
  const suppress = isTimerHint(hintId);
  const clipUrl = resolvePlayableVoiceClipUrl({ hintId, text, lang });

  if (clipUrl) {
    if (!immediate && now - lastVoiceTime < intervalMs) return { ok: false, reason: "cooldown" };
    if (isBusyOrUnstick(now, immediate, synth)) return { ok: false, reason: "busy" };
    const mySeq = ++servicePlaybackSeq;
    const started = playVoicePackClip(clipUrl, {
      onSettled: () => {
        if (mySeq === servicePlaybackSeq) activeSpeechStartAt = 0;
      },
      onFallback: () => fallbackFailedClipToTtsOrTone(spokenText, lang, suppress, 1.05, now, mySeq)
    });
    if (started) {
      lastVoiceTime = now;
      activeSpeechStartAt = now;
      lastPlaybackSource = "pack";
      return { ok: true };
    }
  }

  if (!synth) return runFallbackToneWithCooldown(now, effInterval, suppress);

  try {
    ensureVoicesChangedListener(synth);
    const { voices, voice } = findVoiceForLang(synth, lang);
    if (ttsRuntimeUnsupported || (voices.length > 0 && !voice)) {
      return runFallbackToneWithCooldown(now, effInterval, suppress);
    }
    if (!immediate && now - lastVoiceTime < intervalMs) return { ok: false, reason: "cooldown" };
    if (isBusyOrUnstick(now, immediate, synth)) return { ok: false, reason: "busy" };
    const mySeq = ++servicePlaybackSeq;
    lastVoiceTime = now;
    activeSpeechStartAt = now;
    startUtterance(synth, spokenText, 1.05, voice, lang, suppress, mySeq);
    return { ok: true };
  } catch (err) {
    console.warn("SpeechSynthesis skipped:", err);
    handleSpeechFallback(suppress);
    return suppress ? { ok: false, reason: "error" } : { ok: true, fallback: "tone" };
  }
}

/** @returns {void} */
export function cancelSpeech() {
  servicePlaybackSeq += 1;
  activeSpeechStartAt = 0;
  stopActiveVoiceClip();
  cancelActiveUtterance();
}
