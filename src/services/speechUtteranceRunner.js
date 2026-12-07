import { SPEECH_WATCHDOG_MS } from "../core/constants.js";

let speechSeq = 0;
/** @type {SpeechSynthesisUtterance | null} */
let activeUtterance = null;
/** @type {WeakSet<object>} */
const voicesSubscribedSynths = new WeakSet();
/** @type {ReturnType<typeof setTimeout> | null} */
let watchdogTimerId = null;

/**
 * Очищает активный watchdog-таймер SpeechSynthesis.
 * @returns {void}
 */
export function clearSpeechWatchdog() {
  if (watchdogTimerId !== null) {
    clearTimeout(watchdogTimerId);
    watchdogTimerId = null;
  }
}

/**
 * Сбрасывает удержание активного SpeechSynthesisUtterance и его watchdog.
 * @returns {void}
 */
export function resetUtteranceState() {
  activeUtterance = null;
  clearSpeechWatchdog();
}

/**
 * Возвращает активный экземпляр SpeechSynthesisUtterance (удерживаемый от GC до завершения).
 * @returns {SpeechSynthesisUtterance | null}
 */
export function getActiveUtterance() {
  return activeUtterance;
}

/**
 * Поиск голоса для выбранного языка (`"RU"` -> `ru-RU`/`ru*`, `"EN"` -> `en-US`/`en*`).
 * @param {SpeechSynthesis} synth
 * @param {import("../core/types.js").UiLang} [voiceLang]
 * @returns {{ voices: SpeechSynthesisVoice[], voice: SpeechSynthesisVoice | null }}
 */
export function findVoiceForLang(synth, voiceLang = "RU") {
  const voices = typeof synth.getVoices === "function" ? synth.getVoices() : [];
  const normalizedLang =
    typeof voiceLang === "string" && voiceLang.trim().toUpperCase() === "EN" ? "EN" : "RU";
  const prefix = normalizedLang === "EN" ? "en" : "ru";
  const preferred = normalizedLang === "EN" ? "en-us" : "ru-ru";
  const matching = voices.filter((v) => {
    const lang = v.lang ? v.lang.trim().toLowerCase().replace("_", "-") : "";
    return lang === prefix || lang.startsWith(`${prefix}-`);
  });
  matching.sort((a, b) => {
    const aNorm = (a.lang || "").trim().toLowerCase().replace("_", "-");
    const bNorm = (b.lang || "").trim().toLowerCase().replace("_", "-");
    const aScore = (aNorm === preferred ? 2 : 0) + (a.localService ? 1 : 0);
    const bScore = (bNorm === preferred ? 2 : 0) + (b.localService ? 1 : 0);
    return bScore - aScore;
  });
  return { voices, voice: matching[0] || null };
}

/**
 * Подписывается однократно на `voiceschanged` для конкретного экземпляра `SpeechSynthesis`.
 * @param {SpeechSynthesis} synth
 * @returns {void}
 */
export function ensureVoicesChangedListener(synth) {
  if (voicesSubscribedSynths.has(synth)) return;
  if (typeof synth.addEventListener !== "function") return;
  voicesSubscribedSynths.add(synth);
  synth.addEventListener(
    "voiceschanged",
    () => {
      findVoiceForLang(synth, "RU");
    },
    { once: true }
  );
}

/**
 * Синхронно запускает реплику через SpeechSynthesis с защитой от GC,
 * явными параметрами и watchdog 1500 мс.
 * @param {SpeechSynthesis} synth
 * @param {string} text
 * @param {number} rate
 * @param {SpeechSynthesisVoice | null} voice
 * @param {{ onSettled?: () => void, onFallback: () => void }} callbacks
 * @param {string} [defaultLang]
 * @returns {void}
 */
export function dispatchSpeechUtterance(
  synth,
  text,
  rate,
  voice,
  callbacks,
  defaultLang = "ru-RU"
) {
  const seq = ++speechSeq;
  clearSpeechWatchdog();

  const utt = new SpeechSynthesisUtterance(text);
  utt.volume = 1;
  utt.rate = rate;
  utt.pitch = 1;
  const voiceLangTag = voice?.lang && voice.lang.trim() ? voice.lang.trim().replace(/_/g, "-") : "";
  utt.lang = voiceLangTag || defaultLang;
  if (voice) utt.voice = voice;
  activeUtterance = utt;

  utt.onstart = () => {
    if (seq !== speechSeq) return;
    clearSpeechWatchdog();
  };
  utt.onend = () => {
    if (seq !== speechSeq) return;
    resetUtteranceState();
    callbacks.onSettled?.();
  };
  utt.onerror = (ev) => {
    if (seq !== speechSeq) return;
    resetUtteranceState();
    callbacks.onSettled?.();
    const errCode = ev && "error" in ev ? String(ev.error || "") : "";
    if (errCode === "canceled" || errCode === "interrupted") return;
    callbacks.onFallback();
  };

  watchdogTimerId = setTimeout(() => {
    watchdogTimerId = null;
    if (seq !== speechSeq) return;
    try {
      if (typeof synth.cancel === "function") synth.cancel();
    } catch {
      /* ignore cancel errors on unsupported engines */
    }
    resetUtteranceState();
    callbacks.onFallback();
  }, SPEECH_WATCHDOG_MS);

  if (typeof synth.resume === "function") synth.resume();
  synth.speak(utt);
}

/**
 * Останавливает текущую речь, сбрасывает sequence token и очищает watchdog.
 * @returns {void}
 */
export function cancelActiveUtterance() {
  speechSeq += 1;
  resetUtteranceState();
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      if (typeof window.speechSynthesis?.cancel === "function") {
        window.speechSynthesis.cancel();
      }
    } catch {
      /* ignore */
    }
  }
}
