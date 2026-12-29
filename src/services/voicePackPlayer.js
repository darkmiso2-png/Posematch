/**
 * Плеер офлайн-аудиопака `[1.6]` строго поверх `new window.Audio(clipUrl)` (`0` сетевых вызовов в `src/`).
 * Защищён монотонным токеном `clipSeq` от поздних `onerror`/reject после отмены и не блокирует
 * клип на сессию при `NotAllowedError` (блокировка автоплея до жеста пользователя).
 */

import { resolveVoiceClipUrl } from "../core/voicePackLogic.js";
import { AVAILABLE_VOICE_PACK_RU_IDS } from "../core/voicePackManifest.js";

let clipSeq = 0;
/** @type {HTMLAudioElement | null} */
let activeAudio = null;
/** @type {Set<string>} */
const failedUrls = new Set();
/** @type {readonly string[] | null} */
let availableIdsOverride = null;

/**
 * Проверяет, вызвана ли ошибка воспроизведения политикой автоплея браузера (`NotAllowedError`).
 * @param {unknown} err
 * @returns {boolean}
 */
function isNotAllowedAutoplayError(err) {
  if (!err || typeof err !== "object") return false;
  const name = "name" in err ? String(err.name || "") : "";
  return name === "NotAllowedError";
}

/**
 * Возвращает `true`, если сейчас воспроизводится или ожидает старта клип аудиопака.
 * @returns {boolean}
 */
export function isVoiceClipActive() {
  return activeAudio !== null;
}

/**
 * Проверяет, помечен ли URL клипа как битый/недоступный в текущей сессии.
 * @param {string} clipUrl
 * @returns {boolean}
 */
export function isVoiceClipUrlFailed(clipUrl) {
  return failedUrls.has(clipUrl);
}

/**
 * Немедленно останавливает активный `<audio>`-клип, инкрементирует `clipSeq`,
 * сбрасывает `currentTime = 0` и отвязывает обработчики событий.
 * @returns {void}
 */
export function stopActiveVoiceClip() {
  clipSeq += 1;
  const audio = activeAudio;
  activeAudio = null;
  if (!audio) return;
  audio.onended = null;
  audio.onerror = null;
  try {
    audio.pause();
  } catch {
    /* ignore pause errors on detached media elements */
  }
  try {
    audio.currentTime = 0;
  } catch {
    /* ignore seek errors when metadata is not loaded yet */
  }
}

/**
 * Полный сброс состояния плеера и сессионного списка битых URL (`failedUrls`).
 * @returns {void}
 */
export function resetVoicePackPlayerState() {
  stopActiveVoiceClip();
  failedUrls.clear();
}

/**
 * Устанавливает тестовое переопределение списка доступных RU-клипов (`null` — сброс к манифесту)
 * и очищает состояние плеера.
 * @param {readonly string[] | null} ids
 * @returns {void}
 */
export function setVoicePackAvailableIdsOverride(ids) {
  availableIdsOverride = Array.isArray(ids) ? Object.freeze([...ids]) : null;
  resetVoicePackPlayerState();
}

/**
 * Разрешает готовый к воспроизведению локальный URL клипа (при наличии `window.Audio` и отсутствии в `failedUrls`).
 * @param {{ hintId?: string | null, text?: string | null, lang?: string | null }} input
 * @returns {string | null}
 */
export function resolvePlayableVoiceClipUrl(input) {
  if (typeof window === "undefined" || typeof window.Audio !== "function") return null;
  const availableIds =
    availableIdsOverride !== null ? availableIdsOverride : AVAILABLE_VOICE_PACK_RU_IDS;
  const clipUrl = resolveVoiceClipUrl({ ...input, availableIds });
  if (!clipUrl || failedUrls.has(clipUrl)) return null;
  return clipUrl;
}

/**
 * Запускает локальный клип через `new window.Audio(clipUrl)`.
 * Возвращает `false` синхронно, если `window.Audio` недоступен или URL уже в `failedUrls`.
 * @param {string} clipUrl
 * @param {{ onSettled?: () => void, onFallback?: (err?: unknown) => void }} [callbacks]
 * @returns {boolean}
 */
export function playVoicePackClip(clipUrl, callbacks = {}) {
  if (!clipUrl || failedUrls.has(clipUrl)) return false;
  if (typeof window === "undefined" || typeof window.Audio !== "function") return false;

  stopActiveVoiceClip();
  const seq = ++clipSeq;

  /** @type {HTMLAudioElement} */
  let audio;
  try {
    audio = new window.Audio(clipUrl);
  } catch (err) {
    if (!isNotAllowedAutoplayError(err)) {
      failedUrls.add(clipUrl);
    }
    return false;
  }

  audio.preload = "auto";
  audio.volume = 1;
  activeAudio = audio;
  let settled = false;

  const detach = () => {
    if (activeAudio === audio) {
      activeAudio = null;
    }
    audio.onended = null;
    audio.onerror = null;
  };

  /** @param {unknown} err */
  const handleFailure = (err) => {
    if (settled || seq !== clipSeq) return;
    settled = true;
    detach();
    if (!isNotAllowedAutoplayError(err)) {
      failedUrls.add(clipUrl);
    }
    callbacks.onSettled?.();
    callbacks.onFallback?.(err);
  };

  audio.onended = () => {
    if (settled || seq !== clipSeq) return;
    settled = true;
    detach();
    callbacks.onSettled?.();
  };

  audio.onerror = (ev) => {
    handleFailure(ev);
  };

  try {
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise.catch((err) => {
        handleFailure(err);
      });
    }
  } catch (err) {
    settled = true;
    detach();
    if (!isNotAllowedAutoplayError(err)) {
      failedUrls.add(clipUrl);
    }
    return false;
  }
  return true;
}
