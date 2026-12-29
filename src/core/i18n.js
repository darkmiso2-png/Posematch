/**
 * DOM-free ядро локализации Pozy (`RU | EN`), интерполяция `{param}` и плюрализация.
 */
import { I18N_CAMERA_CALIB_ROWS } from "./i18nCameraCalib.js";
import { I18N_COMMON_ROWS } from "./i18nCommon.js";
import { I18N_GALLERY_WELCOME_ROWS } from "./i18nGalleryWelcome.js";
import { I18N_SETTINGS_POSES_ROWS } from "./i18nSettingsPoses.js";

/** @typedef {Readonly<{ ru: string, en: string }>} I18nPair */

/**
 * Распаковывает массивы строк `key|ru|en` в замороженный словарь `{ [key]: { ru, en } }`.
 * @param {readonly (readonly string[])[]} groups
 * @returns {Readonly<Record<string, I18nPair>>}
 */
function mergeDictionaryGroups(groups) {
  /** @type {Record<string, I18nPair>} */
  const map = Object.create(null);
  for (const rows of groups) {
    for (const row of rows) {
      const first = row.indexOf("|");
      const second = first >= 0 ? row.indexOf("|", first + 1) : -1;
      if (first <= 0 || second <= first) continue;
      const key = row.slice(0, first);
      const ru = row.slice(first + 1, second);
      const en = row.slice(second + 1);
      map[key] = Object.freeze({ ru, en });
    }
  }
  return Object.freeze(map);
}

const DICTIONARY = mergeDictionaryGroups([
  I18N_COMMON_ROWS,
  I18N_SETTINGS_POSES_ROWS,
  I18N_CAMERA_CALIB_ROWS,
  I18N_GALLERY_WELCOME_ROWS
]);

const PARAM_RE = /\{([a-zA-Z0-9_]+)\}/g;

/**
 * Приводит произвольное значение языка интерфейса к `"RU" | "EN"`.
 * @param {unknown} lang
 * @returns {import("./types.js").UiLang}
 */
export function normalizeUiLang(lang) {
  return typeof lang === "string" && lang.trim().toUpperCase() === "EN" ? "EN" : "RU";
}

/**
 * Возвращает локализованную строку по ключу с опциональной интерполяцией `{param}`.
 * @param {string} key
 * @param {unknown} [lang]
 * @param {Readonly<Record<string, string | number>> | null} [params]
 * @returns {string}
 */
export function t(key, lang = "RU", params = null) {
  if (typeof key !== "string" || !key) return "";
  const pair = Object.prototype.hasOwnProperty.call(DICTIONARY, key) ? DICTIONARY[key] : null;
  if (!pair) return key;
  const raw = normalizeUiLang(lang) === "EN" ? pair.en : pair.ru;
  if (!params || typeof params !== "object") return raw;
  return raw.replace(PARAM_RE, (match, name) => {
    if (!Object.prototype.hasOwnProperty.call(params, name)) return match;
    const val = params[name];
    return val === undefined || val === null ? match : String(val);
  });
}

/**
 * Возвращает все пары ключей словаря (`[key, { ru, en }]`) для аудита паритета (`AC-518`).
 * @returns {Array<[string, I18nPair]>}
 */
export function getAllI18nEntries() {
  return Object.entries(DICTIONARY);
}

/**
 * Выбирает форму русского слова для числа `n` (`1 поза`, `2 позы`, `5 поз`).
 * @param {number} n
 * @param {string} one
 * @param {string} few
 * @param {string} many
 * @returns {string}
 */
export function pluralRu(n, one, few, many) {
  const abs = Math.abs(Math.trunc(Number.isFinite(n) ? n : 0));
  const m10 = abs % 10;
  const m100 = abs % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/**
 * Форматирует счётчик с корректным склонением в `RU` или `EN`.
 * @param {number} n
 * @param {string} oneRu
 * @param {string} fewRu
 * @param {string} manyRu
 * @param {string} oneEn
 * @param {string} manyEn
 * @param {unknown} [lang]
 * @returns {string}
 */
export function formatCount(n, oneRu, fewRu, manyRu, oneEn, manyEn, lang = "RU") {
  const safe = Math.trunc(Number.isFinite(n) ? n : 0);
  if (normalizeUiLang(lang) === "EN") {
    return `${safe} ${Math.abs(safe) === 1 ? oneEn : manyEn}`;
  }
  return `${safe} ${pluralRu(safe, oneRu, fewRu, manyRu)}`;
}
