/**
 * Сообщения об ошибках и чистые URL-хелперы для QR-кодека поз (`src/core/poseQrCodec.js`).
 */
import { t } from "./i18n.js";

/**
 * @typedef {"skeletonOnly" | "invalidPoseData" | "tooFewEncode" | "emptyPayload" | "unsupportedVersion" | "truncatedPayload" | "unsupportedBinary" | "invalidFlags" | "invalidFraming" | "invalidLength" | "invalidUtf8" | "tooFewDecode" | "invalidIdeaId" | "defaultPoseName"} PoseQrErrorKey
 */

/**
 * Возвращает локализованный текст ошибки QR-кодека по ключу (`RU | EN`).
 * @param {PoseQrErrorKey} key
 * @param {unknown} [lang]
 * @returns {string}
 */
export function getPoseQrError(key, lang = "RU") {
  if (key === "defaultPoseName") return t("qr.defaultName", lang);
  return t(`qr.err.${key}`, lang);
}

/**
 * Извлекает значение параметра `paramName` из URL, `#hash` или `?search`.
 * @param {string} urlOrSearchOrHash
 * @param {string} paramName
 * @returns {string | null}
 */
export function extractUrlParamValue(urlOrSearchOrHash, paramName) {
  if (typeof urlOrSearchOrHash !== "string" || !urlOrSearchOrHash.trim()) return null;
  const input = urlOrSearchOrHash.trim();

  /** @param {string} rawParams */
  const readFromParams = (rawParams) => {
    const cleaned = rawParams.replace(/^[#?]+/, "");
    if (!cleaned) return null;
    const val = new URLSearchParams(cleaned).get(paramName);
    return val !== null ? val : null;
  };

  if (input.startsWith("#") || input.startsWith("?")) return readFromParams(input);
  try {
    const parsed = new URL(input);
    return readFromParams(parsed.hash) ?? readFromParams(parsed.search);
  } catch {
    const hashIdx = input.indexOf("#");
    const fromHash = hashIdx >= 0 ? readFromParams(input.slice(hashIdx)) : null;
    if (fromHash !== null) return fromHash;
    const qIdx = input.indexOf("?");
    if (qIdx < 0) return null;
    const end = hashIdx > qIdx ? hashIdx : input.length;
    return readFromParams(input.slice(qIdx, end));
  }
}

/**
 * Удаляет параметр `paramName` из query и hash URL для безопасного `history.replaceState`.
 * @param {string} urlString
 * @param {string} paramName
 * @returns {string}
 */
export function stripUrlParamValue(urlString, paramName) {
  try {
    const parsed = new URL(urlString);
    parsed.searchParams.delete(paramName);
    if (parsed.hash && parsed.hash.length > 1) {
      const hashParams = new URLSearchParams(parsed.hash.slice(1));
      if (hashParams.has(paramName)) {
        hashParams.delete(paramName);
        const nextHash = hashParams.toString();
        parsed.hash = nextHash ? `#${nextHash}` : "";
      }
    }
    return parsed.toString();
  } catch {
    return urlString.split("#")[0];
  }
}
