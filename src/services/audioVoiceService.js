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
 * @typedef {{ ok: boolean, reason?: "disabled" | "paused" | "unsupported" | "cooldown" | "busy" | "no_russian_voice" | "error", fallback?: "tone" }} SpeakHintResult
 */

const GESTURE_UNLOCK_EVENTS = ["mousedown", "mouseup", "click", "touchend", "keydown"];
/** @type {Window | null} */
let unlockInstalledWindow = null;
let lastVoiceTime = -Infinity;
let activeSpeechStartAt = 0;
let servicePlaybackSeq = 0;
let ttsRuntimeUnsupported = false;
let speechPaused = false;
/** @type {VoicePlaybackSource} */
let lastPlaybackSource = "none";
/** @type {SpeechSynthesis | null} */
let lastSynthRef = null;
/** @type {(() => void) | null} */
let speechUnavailableHandler = null;

/** @returns {VoicePlaybackSource} */
export const getLastVoicePlaybackSource = () => lastPlaybackSource;
/** @param {(() => void) | null} handler */
export const setSpeechUnavailableHandler = (handler) => {
  speechUnavailableHandler = handler;
};
/** @param {import("../core/types.js").HintLang | import("../core/types.js").UiLang | string} [voiceLang] @returns {import("../core/types.js").UiLang} */
export const normalizeVoiceLang = (voiceLang) =>
  typeof voiceLang === "string" && voiceLang.trim().toUpperCase() === "EN" ? "EN" : "RU";
/** @returns {boolean} */
export const isSpeechPaused = () => speechPaused;
/** @param {boolean} paused */
export function setSpeechPaused(paused) {
  speechPaused = Boolean(paused);
  if (speechPaused) cancelSpeech();
}

/** @param {boolean} resetPaused */
function resetTimingAndSupport(resetPaused) {
  ttsRuntimeUnsupported = false;
  activeSpeechStartAt = 0;
  lastVoiceTime = -Infinity;
  if (resetPaused) speechPaused = false;
}

/** @param {readonly string[] | null} ids */
export function setVoicePackIdsForTest(ids) {
  lastPlaybackSource = "none";
  resetTimingAndSupport(false);
  setVoicePackAvailableIdsOverride(ids);
}

/** @param {number} now @param {number} ms */
const inCooldown = (now, ms) =>
  Number.isFinite(lastVoiceTime) && now >= lastVoiceTime && now - lastVoiceTime < ms;
/** @param {string | null | undefined} id */
const isTimerHint = (id) =>
  Boolean(id) && Object.prototype.hasOwnProperty.call(TIMER_HINT_DICTIONARY, id);

/** @returns {SpeechSynthesis | null} */
function getSyncedWebSpeechSynth() {
  if (typeof window === "undefined" || typeof SpeechSynthesisUtterance === "undefined") return null;
  try {
    if (!("speechSynthesis" in window) || !window.speechSynthesis) return null;
    const synth = window.speechSynthesis;
    if (lastSynthRef !== synth) {
      lastSynthRef = synth;
      resetTimingAndSupport(true);
      resetUtteranceState();
    }
    return synth;
  } catch {
    return null;
  }
}

/** @param {SpeechSynthesis | null} synth */
function isSynthBusy(synth) {
  try {
    return Boolean(synth && (synth.speaking || synth.pending));
  } catch {
    return false;
  }
}

/** @param {boolean} suppress */
function emitToneFallback(suppress) {
  speechUnavailableHandler?.();
  lastPlaybackSource = suppress ? "none" : "tone";
  if (!suppress) playVoiceFallbackTone();
}

/** @param {boolean} [suppress] */
function handleSpeechFallback(suppress = false) {
  ttsRuntimeUnsupported = true;
  activeSpeechStartAt = 0;
  resetUtteranceState();
  emitToneFallback(suppress);
}

/** @param {SpeechSynthesis} synth @param {string} text @param {number} rate @param {SpeechSynthesisVoice | null} voice @param {import("../core/types.js").UiLang} lang @param {boolean} suppress @param {number} seq */
function startUtterance(synth, text, rate, voice, lang, suppress, seq) {
  dispatchSpeechUtterance(
    synth,
    text,
    rate,
    voice,
    {
      onSettled: () => seq === servicePlaybackSeq && (activeSpeechStartAt = 0),
      onFallback: () => seq === servicePlaybackSeq && handleSpeechFallback(suppress)
    },
    lang === "EN" ? "en-US" : "ru-RU"
  );
  if (seq === servicePlaybackSeq && getActiveUtterance() !== null) lastPlaybackSource = "tts";
}

/** @param {{ spokenText: string, lang: import("../core/types.js").UiLang, suppress: boolean, rate: number, startAt: number, seq: number, ignorePaused?: boolean }} p */
function fallbackFailedClip(p) {
  if ((!p.ignorePaused && speechPaused) || p.seq !== servicePlaybackSeq) return;
  const synth = getSyncedWebSpeechSynth();
  if (!synth) return emitToneFallback(p.suppress);
  try {
    ensureVoicesChangedListener(synth);
    const { voices, voice } = findVoiceForLang(synth, p.lang);
    if (ttsRuntimeUnsupported || (voices.length > 0 && !voice)) return emitToneFallback(p.suppress);
    activeSpeechStartAt = p.startAt;
    startUtterance(synth, p.spokenText, p.rate, voice, p.lang, p.suppress, p.seq);
  } catch (err) {
    console.warn("SpeechSynthesis fallback skipped:", err);
    handleSpeechFallback(p.suppress);
  }
}

/** @param {{ clipUrl: string, spokenText: string, lang: import("../core/types.js").UiLang, suppress: boolean, rate: number, startAt: number, ignorePaused?: boolean }} p */
function launchVoicePackClip(p) {
  const seq = ++servicePlaybackSeq;
  cancelActiveUtterance();
  const started = playVoicePackClip(p.clipUrl, {
    onSettled: () => seq === servicePlaybackSeq && (activeSpeechStartAt = 0),
    onFallback: () => fallbackFailedClip({ ...p, seq })
  });
  if (started && seq === servicePlaybackSeq && isVoiceClipActive()) {
    activeSpeechStartAt = p.startAt;
    lastPlaybackSource = "pack";
  }
  return started;
}

/** @param {number} now @param {boolean} immediate @param {SpeechSynthesis | null} synth */
function isBusyOrUnstick(now, immediate, synth) {
  if (!isVoiceClipActive() && !isSynthBusy(synth)) return false;
  if (activeSpeechStartAt === 0 || now < activeSpeechStartAt) activeSpeechStartAt = now;
  if (!immediate && now - activeSpeechStartAt < SPEECH_STUCK_MS) return true;
  stopActiveVoiceClip();
  cancelActiveUtterance();
  activeSpeechStartAt = 0;
  return false;
}

/** @param {{ speakTest?: boolean, voiceLang?: import("../core/types.js").HintLang | import("../core/types.js").UiLang }} [options] @returns {{ supported: boolean, missingRussianVoice: boolean }} */
export function primeSpeechSynthesis(options = {}) {
  const speakTest = Boolean(options.speakTest);
  const lang = normalizeVoiceLang(options.voiceLang);
  if (typeof window === "undefined") return { supported: false, missingRussianVoice: false };

  const primeClipUrl = resolvePlayableVoiceClipUrl({
    hintId: VOICE_PACK_PRIME_ID,
    text: VOICE_PRIME_TEXT,
    lang
  });
  let packAvailable = Boolean(primeClipUrl);
  if (speakTest && primeClipUrl) {
    activeSpeechStartAt = 0;
    if (
      launchVoicePackClip({
        clipUrl: primeClipUrl,
        spokenText: VOICE_PRIME_TEXT,
        lang,
        suppress: false,
        rate: 1,
        startAt: 0,
        ignorePaused: true
      })
    ) {
      return { supported: true, missingRussianVoice: false };
    }
    packAvailable = false;
  }

  const synth = getSyncedWebSpeechSynth();
  if (!synth) {
    if (packAvailable) return { supported: true, missingRussianVoice: false };
    if (speakTest) emitToneFallback(false);
    return { supported: false, missingRussianVoice: false };
  }

  try {
    ensureVoicesChangedListener(synth);
    const { voices, voice } = findVoiceForLang(synth, lang);
    const missingRussianVoice = !packAvailable && voices.length > 0 && !voice;
    if (speakTest) {
      if (ttsRuntimeUnsupported || missingRussianVoice) {
        emitToneFallback(false);
        return { supported: !ttsRuntimeUnsupported, missingRussianVoice };
      }
      const seq = ++servicePlaybackSeq;
      activeSpeechStartAt = 0;
      stopActiveVoiceClip();
      const text = lang === "EN" ? VOICE_PRIME_TEXT_EN : VOICE_PRIME_TEXT;
      startUtterance(synth, text, 1, voice, lang, false, seq);
      return { supported: true, missingRussianVoice: false };
    }
    if (typeof synth.resume === "function") synth.resume();
    return { supported: packAvailable || !ttsRuntimeUnsupported, missingRussianVoice };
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

/** @param {number} now @param {number} intervalMs @param {boolean} [suppress] @param {boolean} [immediate] @param {"unsupported" | "error"} [suppressReason] @returns {SpeakHintResult} */
function runFallbackToneWithCooldown(
  now,
  intervalMs,
  suppress = false,
  immediate = false,
  suppressReason = "unsupported"
) {
  if (isBusyOrUnstick(now, immediate, null)) return { ok: false, reason: "busy" };
  if (!suppress && !immediate && inCooldown(now, intervalMs))
    return { ok: false, reason: "cooldown" };
  speechUnavailableHandler?.();
  if (suppress) {
    lastPlaybackSource = "none";
    return { ok: false, reason: suppressReason };
  }
  lastVoiceTime = now;
  lastPlaybackSource = "tone";
  playVoiceFallbackTone();
  return { ok: true, fallback: "tone" };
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
  const effInterval = immediate ? 0 : intervalMs;
  const suppress = isTimerHint(hintId);
  const clipUrl = resolvePlayableVoiceClipUrl({ hintId, text, lang });
  const synth = getSyncedWebSpeechSynth();
  if (clipUrl) {
    if (!immediate && inCooldown(now, intervalMs)) return { ok: false, reason: "cooldown" };
    if (isBusyOrUnstick(now, immediate, synth)) return { ok: false, reason: "busy" };
    if (launchVoicePackClip({ clipUrl, spokenText, lang, suppress, rate: 1.05, startAt: now })) {
      lastVoiceTime = now;
      return { ok: true };
    }
  }
  if (!synth) return runFallbackToneWithCooldown(now, effInterval, suppress, immediate);
  try {
    ensureVoicesChangedListener(synth);
    const { voices, voice } = findVoiceForLang(synth, lang);
    if (ttsRuntimeUnsupported || (voices.length > 0 && !voice)) {
      return runFallbackToneWithCooldown(now, effInterval, suppress, immediate);
    }
    if (!immediate && inCooldown(now, intervalMs)) return { ok: false, reason: "cooldown" };
    if (isBusyOrUnstick(now, immediate, synth)) return { ok: false, reason: "busy" };
    const seq = ++servicePlaybackSeq;
    stopActiveVoiceClip();
    startUtterance(synth, spokenText, 1.05, voice, lang, suppress, seq);
    lastVoiceTime = now;
    if (seq === servicePlaybackSeq && getActiveUtterance() !== null) activeSpeechStartAt = now;
    return { ok: true };
  } catch (err) {
    console.warn("SpeechSynthesis skipped:", err);
    ttsRuntimeUnsupported = true;
    if (!isVoiceClipActive()) activeSpeechStartAt = 0;
    resetUtteranceState();
    return runFallbackToneWithCooldown(now, effInterval, suppress, immediate, "error");
  }
}
/** @returns {void} */
export function cancelSpeech() {
  servicePlaybackSeq += 1;
  activeSpeechStartAt = 0;
  stopActiveVoiceClip();
  cancelActiveUtterance();
}
