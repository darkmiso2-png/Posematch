/**
 * Безопасное хранилище флагов 4-шагового приветственного онбординга и 4 подсказок Слоя 2 (`localStorage`)
 * + детектор входящих deep-link (`#pose=`, `?pose=`, `#idea=`, `?share-target=1`, `?share-error=`).
 */

import { extractIdeaPoseIdFromUrl, extractPosePayloadFromUrl } from "../core/poseQrCodec.js";
import { parseShareTargetUrl } from "../core/shareTargetLogic.js";
import { COACH_HINT_KEYS, WELCOME_SEEN_KEY } from "../core/welcomeLogic.js";

/**
 * Безопасно читает значение из `localStorage`.
 * @param {string} key
 * @returns {string | null}
 */
function readStorageSafe(key) {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Безопасно записывает `"1"` в `localStorage`.
 * @param {string} key
 * @returns {boolean}
 */
function writeStorageFlagSafe(key) {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(key, "1");
    return true;
  } catch {
    return false;
  }
}

/** @returns {boolean} */
export function isWelcomeSeen() {
  return readStorageSafe(WELCOME_SEEN_KEY) === "1";
}

/** @returns {boolean} */
export function markWelcomeSeen() {
  return writeStorageFlagSafe(WELCOME_SEEN_KEY);
}

/**
 * @param {import("../core/welcomeLogic.js").CoachHintId} hintId
 * @returns {boolean}
 */
export function isCoachHintSeen(hintId) {
  if (!Object.prototype.hasOwnProperty.call(COACH_HINT_KEYS, hintId)) return true;
  const key = COACH_HINT_KEYS[hintId];
  return readStorageSafe(key) === "1";
}

/**
 * @param {import("../core/welcomeLogic.js").CoachHintId} hintId
 * @returns {boolean}
 */
export function markCoachHintSeen(hintId) {
  if (!Object.prototype.hasOwnProperty.call(COACH_HINT_KEYS, hintId)) return false;
  const key = COACH_HINT_KEYS[hintId];
  return writeStorageFlagSafe(key);
}

/**
 * Проверяет наличие входящего deep-link (QR-поза или Web Share Target / share-error),
 * чтобы на холодном старте не перекрывать импорт приветственным оверлеем.
 * @param {{ href?: string, search?: string, hash?: string } | Location | null | undefined} loc
 * @returns {boolean}
 */
export function hasStartupDeepLink(loc) {
  if (!loc) return false;
  const href = typeof loc.href === "string" ? loc.href : "";
  const search = typeof loc.search === "string" ? loc.search : "";
  const hash = typeof loc.hash === "string" ? loc.hash : "";
  if (
    extractPosePayloadFromUrl(href) ||
    extractPosePayloadFromUrl(hash) ||
    extractPosePayloadFromUrl(search) ||
    extractIdeaPoseIdFromUrl(href) ||
    extractIdeaPoseIdFromUrl(hash) ||
    extractIdeaPoseIdFromUrl(search)
  ) {
    return true;
  }
  const shareHref = parseShareTargetUrl(href);
  const shareSearch = search
    ? parseShareTargetUrl(search)
    : { isShareTarget: false, errorCode: null };
  return Boolean(
    shareHref.isShareTarget ||
    shareHref.errorCode ||
    shareSearch.isShareTarget ||
    shareSearch.errorCode
  );
}
