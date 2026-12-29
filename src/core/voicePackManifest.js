/**
 * DOM-free реестр русских голосовых подсказок офлайн-аудиопака `[1.6]` (ровно 65 фраз:
 * 64 ключа `VOICE_HINTS_CATALOG` + тестовая фраза `voice_prime`).
 */

import { VOICE_HINTS_CATALOG, VOICE_PRIME_TEXT } from "./voiceHintsCatalog.js";

export const VOICE_PACK_PRIME_ID = "voice_prime";

/**
 * @typedef {import("./voiceHintsCatalog.js").AnyVoiceHintId | typeof VOICE_PACK_PRIME_ID} VoicePackHintId
 */

/** @type {Readonly<Record<VoicePackHintId, string>>} */
export const VOICE_PACK_RU_HINTS = Object.freeze({
  ...VOICE_HINTS_CATALOG,
  [VOICE_PACK_PRIME_ID]: VOICE_PRIME_TEXT
});

/**
 * Список реально сгенерированных RU-клипов в `assets/voice/ru/<id>.mp3`.
 * Остаётся пустым (`0` HTTP 404 в браузере) до запуска `scripts/generate-voice-pack.mjs --all`.
 * @type {readonly string[]}
 */
export const AVAILABLE_VOICE_PACK_RU_IDS = Object.freeze(/** @type {readonly string[]} */ ([]));
