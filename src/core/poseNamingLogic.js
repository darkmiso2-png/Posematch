import {
  CUSTOM_POSE_DEFAULT_PREFIX,
  CUSTOM_POSE_DEFAULT_PREFIX_EN,
  CUSTOM_POSE_TITLE_MAX_LENGTH
} from "./constants.js";
import { normalizeUiLang } from "./i18n.js";

const CUSTOM_POSE_INDEX_RX = /^(?:моя\s+поза|my\s+pose)\s+(\d+)$/i;
const FILE_EXTENSION_RX = /\.[a-z0-9]{1,8}$/i;
const CAMERA_PREFIX_RX = /^(?:IMG|PXL|DSC|DCIM|MVIMG|Screenshot|Photo|VID)[_-]/i;
const UUID_LIKE_RX =
  /^(?:[a-z0-9_-]*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[a-z0-9_-]*|[0-9a-f]{32})$/i;

/**
 * Срезает расширение файла и лишние пробелы по краям.
 * @param {string | null | undefined} rawName
 * @returns {string}
 */
function stripFileExtension(rawName) {
  const trimmed = typeof rawName === "string" ? rawName.trim() : "";
  if (!trimmed) return "";
  return trimmed.replace(FILE_EXTENSION_RX, "").trim();
}

/**
 * Нормализует пробелы и ограничивает длину названия пользовательской позы.
 * @param {string | null | undefined} rawTitle
 * @returns {string}
 */
export function normalizePoseTitleText(rawTitle) {
  return (typeof rawTitle === "string" ? rawTitle : "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, CUSTOM_POSE_TITLE_MAX_LENGTH)
    .trim();
}

/**
 * Вычисляет следующее уникальное имя вида «Моя поза N» / «My Pose N» на основе существующих поз.
 * Безопасно игнорирует невалидные элементы, дубли и устаревшие числовые имена (напр. `1000022405`).
 * @param {readonly (Pick<import("./types.js").PoseReference, "name"> | null | undefined)[] | null | undefined} existingPoses
 * @param {unknown} [lang]
 * @returns {string}
 */
export function generateNextCustomPoseName(existingPoses, lang = "RU") {
  let maxNum = 0;
  if (Array.isArray(existingPoses)) {
    for (const pose of existingPoses) {
      if (!pose || typeof pose !== "object") continue;
      const title = typeof pose.name === "string" ? pose.name.trim() : "";
      if (!title) continue;
      const match = title.match(CUSTOM_POSE_INDEX_RX);
      if (!match) continue;
      const n = Number.parseInt(match[1], 10);
      if (Number.isSafeInteger(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  const prefix =
    normalizeUiLang(lang) === "EN" ? CUSTOM_POSE_DEFAULT_PREFIX_EN : CUSTOM_POSE_DEFAULT_PREFIX;
  return `${prefix} ${maxNum + 1}`;
}

/**
 * Проверяет, является ли строка пустой или сырым именем файла камеры/галереи/скриншота.
 * @param {string | null | undefined} rawName
 * @returns {boolean}
 */
export function isRawCameraFilename(rawName) {
  const stem = stripFileExtension(rawName);
  if (!stem) return true;
  if (/^\d+$/.test(stem)) return true;
  if (CAMERA_PREFIX_RX.test(stem)) return true;
  if (UUID_LIKE_RX.test(stem)) return true;
  return false;
}

/**
 * Разрешает итоговое название загружаемой позы: сырые имена файлов заменяет на «Моя поза N» / «My Pose N»,
 * а явные пользовательские названия нормализует и ограничивает по длине.
 * @param {string | null | undefined} rawName
 * @param {readonly (Pick<import("./types.js").PoseReference, "name"> | null | undefined)[] | null | undefined} existingPoses
 * @param {unknown} [lang]
 * @returns {string}
 */
export function resolveUploadedPoseName(rawName, existingPoses, lang = "RU") {
  if (isRawCameraFilename(rawName)) {
    return generateNextCustomPoseName(existingPoses, lang);
  }
  const normalized = normalizePoseTitleText(stripFileExtension(rawName));
  return normalized || generateNextCustomPoseName(existingPoses, lang);
}
