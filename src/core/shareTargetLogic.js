/**
 * DOM-free логика `[0.15]`: лимиты JSON (`5 МБ` UTF-8 / `200` поз),
 * константы/URL Web Share Target и извлечение фото из буфера `paste`.
 */
import { t } from "./i18n.js";

export const IMPORT_JSON_MAX_BYTES = 5 * 1024 * 1024;
export const IMPORT_JSON_MAX_POSES = 200;

export const SHARE_TARGET_CACHE_NAME = "posematch-share-target-v1";
export const SHARE_TARGET_MAX_FILES = 4;
export const SHARE_TARGET_PARAM = "share-target";
const SHARE_ERROR_PARAM = "share-error";
export const SHARE_META_CACHE_PATH = "/__pozy_share_target__/meta.json";
export const SHARE_FILE_CACHE_PREFIX = "/__pozy_share_target__/file-";

/**
 * @typedef {"mime" | "size" | "quota" | "empty"} ShareTargetErrorCode
 * @typedef {{ ok: true, importedCount: number } | { ok: false, error: string, reason?: string, quotaExceeded?: boolean }} ImportPosesJsonResult
 */

const VALID_SHARE_ERRORS = new Set(["mime", "size", "quota", "empty"]);

/** @param {unknown} lang */
const makeJsonLimitErr = (lang = "RU") => ({
  ok: /** @type {const} */ (false),
  reason: /** @type {const} */ ("size"),
  title: t("imp.limitTitle", lang),
  desc: t("imp.limitDesc", lang),
  error: t("imp.limitErr", lang)
});

/**
 * Точный расчёт размера строки в байтах UTF-8 (DOM-free).
 * @param {string} text
 * @returns {number}
 */
export function getUtf8ByteLength(text) {
  if (typeof text !== "string" || !text.length) return 0;
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text).byteLength;
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c <= 0x7f) bytes += 1;
    else if (c <= 0x7ff) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) ((bytes += 4), (i += 1));
    else bytes += 3;
  }
  return bytes;
}

/**
 * Проверяет размер текстового JSON по лимиту `5 МБ` UTF-8.
 * @param {string} rawText
 * @param {unknown} [lang]
 * @returns {{ ok: true, bytes: number } | { ok: false, reason: "empty" | "size", bytes: number, title: string, desc: string, error: string }}
 */
export function validateImportJsonText(rawText, lang = "RU") {
  if (typeof rawText !== "string" || !rawText.trim()) {
    return {
      ok: false,
      reason: "empty",
      bytes: 0,
      title: t("imp.emptyTitle", lang),
      desc: t("imp.emptyDesc", lang),
      error: t("imp.emptyErr", lang)
    };
  }
  const bytes = getUtf8ByteLength(rawText);
  return bytes > IMPORT_JSON_MAX_BYTES ? { ...makeJsonLimitErr(lang), bytes } : { ok: true, bytes };
}

/**
 * Проверяет размер `.json` файла ДО `FileReader.readAsText` (поддерживает `MockFile` без `.size`).
 * @param {{ size?: unknown } | null | undefined} file
 * @param {unknown} [lang]
 * @returns {{ ok: true } | { ok: false, reason: "empty" | "size", title: string, desc: string, error: string }}
 */
export function validateImportJsonFile(file, lang = "RU") {
  if (!file || typeof file !== "object") {
    return {
      ok: false,
      reason: "empty",
      title: t("imp.noFileTitle", lang),
      desc: t("imp.noFileDesc", lang),
      error: t("imp.noFileErr", lang)
    };
  }
  if (typeof file.size === "number" && Number.isFinite(file.size)) {
    if (file.size <= 0) {
      return {
        ok: false,
        reason: "empty",
        title: t("imp.emptyFileTitle", lang),
        desc: t("imp.noFileDesc", lang),
        error: t("imp.emptyErr", lang)
      };
    }
    if (file.size > IMPORT_JSON_MAX_BYTES) return makeJsonLimitErr(lang);
  }
  return { ok: true };
}

/**
 * Разбирает URL старта на параметры PWA Web Share Target (`?share-target=1`).
 * @param {string} href
 * @returns {{ isShareTarget: boolean, errorCode: ShareTargetErrorCode | null }}
 */
export function parseShareTargetUrl(href) {
  if (typeof href !== "string" || !href.trim()) return { isShareTarget: false, errorCode: null };
  try {
    const parsed = new URL(href, "https://pozy.local/");
    const rawErr = parsed.searchParams.get(SHARE_ERROR_PARAM);
    const errorCode =
      rawErr && VALID_SHARE_ERRORS.has(rawErr)
        ? /** @type {ShareTargetErrorCode} */ (rawErr)
        : null;
    return {
      isShareTarget: parsed.searchParams.get(SHARE_TARGET_PARAM) === "1" || errorCode !== null,
      errorCode
    };
  } catch {
    return { isShareTarget: false, errorCode: null };
  }
}

/**
 * Удаляет query-параметры `share-target` и `share-error` для `history.replaceState`.
 * @param {string} href
 * @returns {string}
 */
export function stripShareTargetParamsFromUrl(href) {
  if (typeof href !== "string" || !href.trim()) return "./";
  try {
    const parsed = new URL(href, "https://pozy.local/");
    parsed.searchParams.delete(SHARE_TARGET_PARAM);
    parsed.searchParams.delete(SHARE_ERROR_PARAM);
    const qs = parsed.searchParams.toString();
    return `${parsed.pathname}${qs ? `?${qs}` : ""}${parsed.hash || ""}`;
  } catch {
    return "./";
  }
}

/**
 * Строит относительный путь редиректа `sw.js` для Web Share Target.
 * @param {ShareTargetErrorCode | null} [errorCode]
 * @returns {string}
 */
export function buildShareTargetRedirectPath(errorCode = null) {
  if (errorCode && VALID_SHARE_ERRORS.has(errorCode)) {
    return `./?${SHARE_TARGET_PARAM}=1&${SHARE_ERROR_PARAM}=${errorCode}`;
  }
  return `./?${SHARE_TARGET_PARAM}=1`;
}

/**
 * Возвращает копирайт ошибки или пустого состояния для шторки Web Share Target.
 * @param {ShareTargetErrorCode | null | undefined} errorCode
 * @param {unknown} [lang]
 * @returns {{ tone: "warn" | "danger", title: string, desc: string }}
 */
export function resolveShareTargetErrorCopy(errorCode, lang = "RU") {
  if (errorCode === "size") {
    return {
      tone: "danger",
      title: t("share.errSizeTitle", lang),
      desc: t("share.errSizeDesc", lang)
    };
  }
  if (errorCode === "quota") {
    return {
      tone: "danger",
      title: t("share.errQuotaTitle", lang),
      desc: t("share.errQuotaDesc", lang)
    };
  }
  if (errorCode === "empty") {
    return {
      tone: "warn",
      title: t("share.errEmptyTitle", lang),
      desc: t("share.errEmptyDesc", lang)
    };
  }
  return {
    tone: "danger",
    title: t("share.errMimeTitle", lang),
    desc: t("share.errMimeDesc", lang)
  };
}

/**
 * Извлекает файлы изображений из `ClipboardEvent.clipboardData` (DOM-free).
 * @param {{
 *   items?: ArrayLike<{ kind?: string, type?: string, getAsFile?: () => File | null }>,
 *   files?: ArrayLike<File>
 * } | null | undefined} clipboardData
 * @returns {File[]}
 */
export function extractImageFilesFromClipboard(clipboardData) {
  if (!clipboardData || typeof clipboardData !== "object") return [];
  /** @type {File[]} */
  const out = [];
  const items = clipboardData.items;
  if (items && typeof items.length === "number") {
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (!it || it.kind !== "file") continue;
      const t = typeof it.type === "string" ? it.type.toLowerCase() : "";
      if (t && !t.startsWith("image/")) continue;
      const f = typeof it.getAsFile === "function" ? it.getAsFile() : null;
      if (f) out.push(f);
    }
  }
  if (!out.length && clipboardData.files && typeof clipboardData.files.length === "number") {
    for (let i = 0; i < clipboardData.files.length; i += 1) {
      if (clipboardData.files[i]) out.push(clipboardData.files[i]);
    }
  }
  return out;
}
