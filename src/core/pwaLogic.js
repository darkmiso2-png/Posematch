import { SHARE_TARGET_CACHE_NAME, SHARE_TARGET_PARAM } from "./shareTargetLogic.js";

const CACHE_PREFIX = "posematch-";
export const SHELL_CACHE_NAME = "posematch-shell-v3";
export const CDN_CACHE_NAME = "posematch-cdn-v1";
export const PACKS_CACHE_NAME = "posematch-packs-v1";
export { SHARE_TARGET_CACHE_NAME };

/** @type {readonly string[]} */
export const ACTIVE_CACHE_NAMES = [
  SHELL_CACHE_NAME,
  CDN_CACHE_NAME,
  SHARE_TARGET_CACHE_NAME,
  PACKS_CACHE_NAME
];

export { PRECACHE_URLS } from "./pwaPrecacheList.js";

/** @type {readonly string[]} */
const MEDIAPIPE_CDN_HOSTS = ["cdn.jsdelivr.net", "storage.googleapis.com"];

/** @type {readonly string[]} */
const EXCLUDED_PROTOCOLS = [
  "chrome-extension:",
  "moz-extension:",
  "blob:",
  "data:",
  "file:",
  "about:"
];

/**
 * @typedef {"network-first" | "cache-first" | "bypass"} CacheStrategy
 *
 * @typedef {Object} FetchClassification
 * @property {CacheStrategy} strategy
 * @property {string | null} cacheName
 */

const PACK_INNER_PHOTO_RE =
  /^(?:\/[A-Za-z0-9._-]+)?\/assets\/packs\/[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+\.(?:webp|png|jpe?g)$/i;
const PACKS_PATH_TOUCH_RE = /(?:^|\/|%2f|\\|%5c)assets(?:\/|%2f|\\|%5c)packs(?:\/|%2f|\\|%5c|$)/i;
const RAW_UNSAFE_PACK_PATH_RE = /(\.\.|%2e|%2f|%5c|%25|\\|\/\/)/i;

/**
 * Извлекает сырой путь до query/hash без нормализации `..` и `%2e`.
 * @param {string} rawUrlOrPath
 * @returns {string}
 */
function extractRawPathPart(rawUrlOrPath) {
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
 * Проверяет, что сырой или относительный путь указывает на валидное растровое фото внутри `/assets/packs/`.
 * @param {string} rawUrlOrPath
 * @returns {boolean}
 */
export function isPackInnerPhotoPath(rawUrlOrPath) {
  if (typeof rawUrlOrPath !== "string" || !rawUrlOrPath) return false;
  const rawPath = extractRawPathPart(rawUrlOrPath);
  if (!rawPath || !PACKS_PATH_TOUCH_RE.test(rawPath)) return false;
  if (RAW_UNSAFE_PACK_PATH_RE.test(rawPath)) return false;
  const normalized = rawPath.startsWith("./") ? rawPath.slice(1) : rawPath;
  /** @type {string} */
  let decoded;
  try {
    decoded = decodeURIComponent(normalized);
  } catch {
    return false;
  }
  if (/(\.\.|\\|\/\/)/.test(decoded)) return false;
  return PACK_INNER_PHOTO_RE.test(decoded);
}

/**
 * Классифицирует HTTP-запрос для Service Worker.
 * @param {{ method: string, url: string, appOrigin: string }} input
 * @returns {FetchClassification}
 */
export function classifyFetchRequest({ method, url, appOrigin }) {
  if (!method || method.toUpperCase() !== "GET") {
    return { strategy: "bypass", cacheName: null };
  }
  if (!url) {
    return { strategy: "bypass", cacheName: null };
  }

  /** @type {URL} */
  let parsed;
  try {
    parsed = new URL(url, appOrigin);
  } catch {
    return { strategy: "bypass", cacheName: null };
  }

  if (EXCLUDED_PROTOCOLS.includes(parsed.protocol)) {
    return { strategy: "bypass", cacheName: null };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { strategy: "bypass", cacheName: null };
  }
  if (parsed.origin === appOrigin) {
    const rawPath = extractRawPathPart(url);
    if (PACKS_PATH_TOUCH_RE.test(rawPath) || PACKS_PATH_TOUCH_RE.test(parsed.pathname)) {
      return isPackInnerPhotoPath(rawPath)
        ? { strategy: "cache-first", cacheName: PACKS_CACHE_NAME }
        : { strategy: "bypass", cacheName: null };
    }
    return { strategy: "network-first", cacheName: SHELL_CACHE_NAME };
  }
  if (MEDIAPIPE_CDN_HOSTS.includes(parsed.hostname)) {
    return { strategy: "cache-first", cacheName: CDN_CACHE_NAME };
  }
  return { strategy: "bypass", cacheName: null };
}

/**
 * Возвращает только устаревшие кэши PoseMatch для удаления при activate.
 * @param {readonly string[]} cacheNames
 * @returns {string[]}
 */
export function getObsoleteCacheNames(cacheNames) {
  return cacheNames.filter(
    (name) => name.startsWith(CACHE_PREFIX) && !ACTIVE_CACHE_NAMES.includes(name)
  );
}

/**
 * Проверяет допустимость кэширования HTTP-ответа (без редиректов и opaque-ответов).
 * @param {{ status: number, redirected?: boolean, type?: string } | null | undefined} response
 * @returns {boolean}
 */
export function isCacheableResponse(response) {
  if (!response || response.status !== 200 || response.redirected) {
    return false;
  }
  return response.type === "basic" || response.type === "cors";
}

/**
 * Проверяет безопасность и допустимость регистрации Service Worker.
 * @param {{
 *   hasServiceWorker: boolean,
 *   isSecureContext: boolean,
 *   protocol: string,
 *   hostname: string
 * }} env
 * @returns {boolean}
 */
export function canRegisterServiceWorker(env) {
  if (!env.hasServiceWorker || !env.isSecureContext) {
    return false;
  }
  if (env.protocol === "https:") {
    return true;
  }
  if (env.protocol === "http:") {
    return env.hostname === "localhost" || env.hostname === "127.0.0.1" || env.hostname === "[::1]";
  }
  return false;
}

/**
 * Определяет входящий `POST`-запрос PWA Web Share Target (`./?share-target=1`) того же origin.
 * @param {{ method: string, url: string, appOrigin: string }} input
 * @returns {boolean}
 */
export function isShareTargetPostRequest({ method, url, appOrigin }) {
  if (!method || method.toUpperCase() !== "POST" || !url) {
    return false;
  }
  try {
    const parsed = new URL(url, appOrigin);
    if (parsed.origin !== appOrigin) return false;
    return parsed.searchParams.get(SHARE_TARGET_PARAM) === "1";
  } catch {
    return false;
  }
}
