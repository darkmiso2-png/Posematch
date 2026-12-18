import { DEFAULT_SETTINGS } from "../core/constants.js";
import { normalizeLegacyAssetPhotoUrl } from "../core/legacyMigrationLogic.js";
import {
  CALIBRATION_NAME_MAX_LENGTH,
  isSafeObjectKey,
  sanitizeCalibrationItem,
  sanitizeSafeId,
  validateCalibrationName
} from "../core/poseSanitizer.js";
import { normalizeSettings } from "../core/settingsLogic.js";

export { CALIBRATION_NAME_MAX_LENGTH, validateCalibrationName };

const CALIBRATIONS_KEY = "posematch_calibrations_v1";
const SETTINGS_KEY = "posematch_settings_v1";
const ACTIVE_REF_KEY = "posematch_active_ref_v1";
const PRESET_FAVORITES_KEY = "posematch_preset_favorites_v1";

/**
 * @typedef {{ ok: true } | { ok: false, quotaExceeded: boolean, error: string }} StorageWriteResult
 */

/**
 * Безопасный доступ к localStorage (не падает в Node/Vitest и restricted-режимах).
 * @returns {Storage | null}
 */
function getStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Определяет, связана ли ошибка записи с исчерпанием квоты `localStorage`.
 * @param {unknown} err
 * @returns {boolean}
 */
function isQuotaError(err) {
  const e = /** @type {{ name?: string, code?: number } | null} */ (err);
  return (
    e?.name === "QuotaExceededError" ||
    e?.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    e?.code === 22 ||
    e?.code === 1014
  );
}

/**
 * Унифицированная безопасная запись строкового значения в `localStorage`.
 * @param {string} key
 * @param {string} serialized
 * @param {string} quotaMsg
 * @param {string} failMsg
 * @returns {StorageWriteResult}
 */
function writeStorageItem(key, serialized, quotaMsg, failMsg) {
  const storage = getStorage();
  if (!storage) {
    return {
      ok: false,
      quotaExceeded: false,
      error: "Хранилище localStorage недоступно в текущей среде."
    };
  }
  try {
    storage.setItem(key, serialized);
    return { ok: true };
  } catch (err) {
    console.warn(`Failed to save ${key} (QuotaExceeded?):`, err);
    const quotaExceeded = isQuotaError(err);
    return { ok: false, quotaExceeded, error: quotaExceeded ? quotaMsg : failMsg };
  }
}

/**
 * @returns {import("../core/types.js").PoseReference[]}
 */
export function loadSavedCalibrations() {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(CALIBRATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    /** @type {import("../core/types.js").PoseReference[]} */
    const valid = [];
    let migrated = false;
    let dropped = false;
    for (const item of parsed) {
      const clean = sanitizeCalibrationItem(item);
      if (!clean) {
        dropped = true;
        continue;
      }
      const rawPhoto =
        item && typeof item === "object" && !Array.isArray(item)
          ? /** @type {Record<string, unknown>} */ (item).photoUrl
          : undefined;
      if (typeof rawPhoto === "string" && rawPhoto.trim()) {
        const trimmed = rawPhoto.trim();
        const legacyMigrated = normalizeLegacyAssetPhotoUrl(trimmed);
        if (legacyMigrated !== trimmed && clean.photoUrl === legacyMigrated) {
          migrated = true;
        }
      }
      valid.push(clean);
    }
    if (migrated && !dropped) saveCalibrationsList(valid);
    return valid;
  } catch (err) {
    console.warn("Failed to load calibrations:", err);
    return [];
  }
}

/**
 * @param {import("../core/types.js").PoseReference[]} list
 * @returns {StorageWriteResult}
 */
export function saveCalibrationsList(list) {
  return writeStorageItem(
    CALIBRATIONS_KEY,
    JSON.stringify(list),
    "Память localStorage переполнена. Удалите старые калибровки, чтобы сохранить изменения.",
    "Не удалось сохранить изменения в localStorage."
  );
}

/**
 * @returns {import("../core/types.js").AppSettings}
 */
export function loadSettings() {
  const storage = getStorage();
  if (!storage) return { ...DEFAULT_SETTINGS };
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = /** @type {unknown} */ (JSON.parse(raw));
    const normalized = normalizeSettings(parsed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const obj = /** @type {Record<string, unknown>} */ (parsed);
      const rawUiLang = obj.lang ?? obj.uiLang;
      if (
        (typeof rawUiLang === "string" && rawUiLang !== normalized.lang) ||
        (obj.uiLang !== undefined && obj.lang === undefined)
      ) {
        saveSettings(normalized);
      }
    }
    return normalized;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * @param {import("../core/types.js").AppSettings} settings
 * @returns {StorageWriteResult}
 */
export function saveSettings(settings) {
  return writeStorageItem(
    SETTINGS_KEY,
    JSON.stringify(settings),
    "Память localStorage переполнена. Не удалось сохранить настройки.",
    "Не удалось сохранить настройки в localStorage."
  );
}

/**
 * Чтение последнего выбранного ID эталона.
 * @returns {string | null}
 */
export function loadLastActiveReferenceId() {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const id = sanitizeSafeId(storage.getItem(ACTIVE_REF_KEY));
    return id || null;
  } catch {
    return null;
  }
}

/**
 * Сохранение ID последнего выбранного эталона.
 * @param {string | null} id
 * @returns {StorageWriteResult}
 */
export function saveLastActiveReferenceId(id) {
  const storage = getStorage();
  if (!storage) {
    return {
      ok: false,
      quotaExceeded: false,
      error: "Хранилище localStorage недоступно в текущей среде."
    };
  }
  if (!id) {
    try {
      storage.removeItem(ACTIVE_REF_KEY);
      return { ok: true };
    } catch (err) {
      console.warn("Failed to clear active reference ID:", err);
      return {
        ok: false,
        quotaExceeded: isQuotaError(err),
        error: "Не удалось сбросить активный эталон в localStorage."
      };
    }
  }
  return writeStorageItem(
    ACTIVE_REF_KEY,
    id,
    "Память localStorage переполнена. Не удалось сохранить активный эталон.",
    "Не удалось сохранить активный эталон в localStorage."
  );
}

/**
 * Загрузка переопределений избранного для встроенных пресетов (`Record<string, boolean>`).
 * Возвращает null-prototype объект и отфильтровывает прототипные ключи.
 * @returns {Record<string, boolean>}
 */
export function loadPresetFavoriteOverrides() {
  /** @type {Record<string, boolean>} */
  const clean = Object.create(null);
  const storage = getStorage();
  if (!storage) return clean;
  try {
    const raw = storage.getItem(PRESET_FAVORITES_KEY);
    if (!raw) return clean;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return clean;
    for (const [k, v] of Object.entries(parsed)) {
      const key = typeof k === "string" ? k.trim() : "";
      if (isSafeObjectKey(key) && typeof v === "boolean") {
        clean[key] = v;
      }
    }
    return clean;
  } catch {
    return clean;
  }
}

/**
 * Сохранение переопределений избранного для встроенных пресетов.
 * @param {Readonly<Record<string, boolean>>} overrides
 * @returns {StorageWriteResult}
 */
export function savePresetFavoriteOverrides(overrides) {
  return writeStorageItem(
    PRESET_FAVORITES_KEY,
    JSON.stringify(overrides),
    "Память localStorage переполнена. Не удалось сохранить избранные позы.",
    "Не удалось сохранить избранные позы в localStorage."
  );
}
