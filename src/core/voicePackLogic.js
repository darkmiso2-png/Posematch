/**
 * DOM-free логика резолвинга локальных аудиоклипов `[1.6]`, валидации путей `/assets/voice/`
 * (включая subpath GitHub Pages) и разбора HTTP `Range` для Service Worker.
 */

import { VOICE_PACK_RU_HINTS } from "./voicePackManifest.js";

export const VOICE_CACHE_NAME = "posematch-voice-v1";

export const VOICE_PATH_TOUCH_RE =
  /(?:^|\/|%2f|\\|%5c)assets(?:\/|%2f|\\|%5c)voice(?:\/|%2f|\\|%5c|$)/i;

const VOICE_PACK_AUDIO_RE =
  /^(?:\/[A-Za-z0-9._-]+)?\/assets\/voice\/(?:ru|en)\/[a-z0-9_]+\.(?:mp3|ogg)$/i;

const RAW_UNSAFE_VOICE_PATH_RE = /(\.\.|%2e|%2f|%5c|%25|\\|\/\/)/i;

/**
 * Извлекает сырой путь до query/hash без нормализации `..` и `%2e`.
 * @param {string} rawUrlOrPath
 * @returns {string}
 */
export function extractRawPathPart(rawUrlOrPath) {
  const trimmed = rawUrlOrPath.trim();
  if (!trimmed) return "";
  const noQuery = trimmed.split(/[?#]/, 1)[0];
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(noQuery);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== "http" && scheme !== "https") return "";
    const afterScheme = noQuery.slice(schemeMatch[0].length);
    if (!afterScheme.startsWith("//")) return "";
    const rest = afterScheme.slice(2);
    const slashIdx = rest.indexOf("/");
    return slashIdx >= 0 ? rest.slice(slashIdx) : "/";
  }
  return noQuery;
}

/**
 * Проверяет, что сырой или относительный путь указывает на валидный аудиоклип внутри `/assets/voice/`.
 * Поддерживает опциональный repo-subpath GitHub Pages и блокирует `..`, `%2e`, `%2f`, `%5c`, `%25`, `\\`, `//`.
 * @param {string} rawUrlOrPath
 * @returns {boolean}
 */
export function isVoicePackAudioPath(rawUrlOrPath) {
  if (typeof rawUrlOrPath !== "string" || !rawUrlOrPath) return false;
  const rawPath = extractRawPathPart(rawUrlOrPath);
  if (!rawPath || !VOICE_PATH_TOUCH_RE.test(rawPath)) return false;
  if (RAW_UNSAFE_VOICE_PATH_RE.test(rawPath)) return false;
  const normalized = rawPath.startsWith("./") ? rawPath.slice(1) : rawPath;
  /** @type {string} */
  let decoded;
  try {
    decoded = decodeURIComponent(normalized);
  } catch {
    return false;
  }
  if (/(\.\.|\\|\/\/)/.test(decoded)) return false;
  return VOICE_PACK_AUDIO_RE.test(decoded);
}

/**
 * Возвращает локальный URL `"./assets/voice/ru/<hintId>.mp3"`, только если `lang === "RU"`,
 * `hintId` принадлежит собственным ключам `VOICE_PACK_RU_HINTS`, входит в `availableIds`
 * и переданный `text` пуст либо совпадает со штатной репликой каталога.
 * @param {{
 *   hintId?: string | null,
 *   text?: string | null,
 *   lang?: string | null,
 *   availableIds?: readonly string[] | ReadonlySet<string> | null
 * }} [input]
 * @returns {string | null}
 */
export function resolveVoiceClipUrl(input = {}) {
  if (!input || typeof input !== "object") return null;
  const { hintId, text, lang, availableIds } = input;
  if (lang !== "RU" || typeof hintId !== "string" || !hintId) return null;
  if (!Object.prototype.hasOwnProperty.call(VOICE_PACK_RU_HINTS, hintId)) return null;
  const isAvailable = Array.isArray(availableIds)
    ? availableIds.includes(hintId)
    : availableIds instanceof Set
      ? availableIds.has(hintId)
      : false;
  if (!isAvailable) return null;
  const canonical =
    VOICE_PACK_RU_HINTS[/** @type {import("./voicePackManifest.js").VoicePackHintId} */ (hintId)];
  if (text !== undefined && text !== null) {
    if (typeof text !== "string") return null;
    if (text.length > 0 && text !== canonical) return null;
  }
  return `./assets/voice/ru/${hintId}.mp3`;
}

/**
 * Разбирает одиночный HTTP-заголовок `Range: bytes=start-end` (RFC 9110 §14.1.2).
 * Возвращает включительные границы `{ start, end }` или `null` при невалидном диапазоне (`416`).
 * @param {string | null | undefined} rangeHeader
 * @param {number} totalBytes
 * @returns {{ start: number, end: number } | null}
 */
export function parseByteRangeHeader(rangeHeader, totalBytes) {
  if (typeof rangeHeader !== "string" || !Number.isInteger(totalBytes) || totalBytes <= 0) {
    return null;
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return null;
  if (!startStr) {
    const suffixLen = Number(endStr);
    if (!Number.isInteger(suffixLen) || suffixLen <= 0) return null;
    return { start: Math.max(0, totalBytes - suffixLen), end: totalBytes - 1 };
  }
  const start = Number(startStr);
  if (!Number.isInteger(start) || start < 0 || start >= totalBytes) return null;
  if (!endStr) {
    return { start, end: totalBytes - 1 };
  }
  const rawEnd = Number(endStr);
  if (!Number.isInteger(rawEnd) || rawEnd < start) return null;
  return { start, end: Math.min(rawEnd, totalBytes - 1) };
}
