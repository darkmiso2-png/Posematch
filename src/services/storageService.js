import { DEFAULT_SETTINGS, FRAMING_LABELS, TOTAL_LANDMARKS } from "../core/constants.js";
import { normalizeLegacyAssetPhotoUrl } from "../core/legacyMigrationLogic.js";
import { clamp, cloneLandmarks } from "../core/poseMath.js";
import { normalizeSettings } from "../core/settingsLogic.js";

const CALIBRATIONS_KEY = "posematch_calibrations_v1";
const SETTINGS_KEY = "posematch_settings_v1";
const ACTIVE_REF_KEY = "posematch_active_ref_v1";
const PRESET_FAVORITES_KEY = "posematch_preset_favorites_v1";
export const CALIBRATION_NAME_MAX_LENGTH = 40;

const VALID_SOURCES = new Set(["preset", "photo", "upload", "recorded", "custom"]);
const VALID_CATEGORIES = new Set(["all", "portrait", "fullbody", "dynamic", "saved"]);
const VALID_FRAMINGS = new Set(["full", "waist", "closeup"]);

/**
 * Безопасная валидация массива из 33 точек скелета.
 * @param {unknown} raw
 * @param {boolean} [clampUnit2d]
 * @returns {import("../core/types.js").JointPoint[] | null}
 */
function sanitizeLandmarks(raw, clampUnit2d = true) {
  if (!Array.isArray(raw) || raw.length !== TOTAL_LANDMARKS) return null;
  /** @type {import("../core/types.js").JointPoint[]} */
  const clean = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const pt = /** @type {Record<string, unknown>} */ (item);
    if (typeof pt.x !== "number" || !Number.isFinite(pt.x)) return null;
    if (typeof pt.y !== "number" || !Number.isFinite(pt.y)) return null;
    const z = typeof pt.z === "number" && Number.isFinite(pt.z) ? pt.z : 0;
    const visibility =
      typeof pt.visibility === "number" && Number.isFinite(pt.visibility)
        ? clamp(pt.visibility, 0, 1)
        : 1;
    clean.push({
      x: clampUnit2d ? clamp(pt.x, 0, 1) : pt.x,
      y: clampUnit2d ? clamp(pt.y, 0, 1) : pt.y,
      z,
      visibility
    });
  }
  return clean;
}

/**
 * Валидация и нормализация одной записи калибровки из localStorage.
 * @param {unknown} raw
 * @returns {import("../core/types.js").PoseReference | null}
 */
function sanitizeCalibrationItem(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = /** @type {Record<string, unknown>} */ (raw);
  const id = typeof obj.id === "string" ? obj.id.trim() : "";
  if (!id) return null;

  const nameRes = validateCalibrationName(typeof obj.name === "string" ? obj.name : "");
  if (!nameRes.ok) return null;

  const rawImg = obj.imageDataUrl;
  const validImg = typeof rawImg === "string" && rawImg.startsWith("data:image/");
  if (rawImg !== undefined && rawImg !== "" && !validImg) return null;
  const imageDataUrl = typeof rawImg === "string" ? rawImg : "";

  const landmarks = sanitizeLandmarks(obj.landmarks);
  if (!landmarks) return null;

  const autoLandmarks = sanitizeLandmarks(obj.autoLandmarks) || cloneLandmarks(landmarks);
  const worldLandmarks = sanitizeLandmarks(obj.worldLandmarks, false);
  const source =
    typeof obj.source === "string" && VALID_SOURCES.has(obj.source)
      ? /** @type {import("../core/types.js").ReferenceSource} */ (obj.source)
      : "custom";
  const category =
    typeof obj.category === "string" && VALID_CATEGORIES.has(obj.category)
      ? /** @type {import("../core/types.js").PresetCategory} */ (obj.category)
      : "saved";
  const aspect =
    typeof obj.aspect === "number" && Number.isFinite(obj.aspect) && obj.aspect > 0
      ? clamp(obj.aspect, 0.2, 5)
      : 0.75;
  const createdAt =
    typeof obj.createdAt === "number" && Number.isFinite(obj.createdAt) && obj.createdAt > 0
      ? obj.createdAt
      : Date.now();

  const rawPhotoUrl =
    typeof obj.photoUrl === "string" && obj.photoUrl.trim() ? obj.photoUrl.trim() : undefined;
  const photoUrl = rawPhotoUrl ? normalizeLegacyAssetPhotoUrl(rawPhotoUrl) : undefined;
  const photoPosition =
    typeof obj.photoPosition === "string" && obj.photoPosition.trim()
      ? obj.photoPosition.trim()
      : undefined;
  const bg = typeof obj.bg === "string" && obj.bg.trim() ? obj.bg.trim() : undefined;
  const framing =
    typeof obj.framing === "string" && VALID_FRAMINGS.has(obj.framing)
      ? /** @type {import("../core/types.js").PoseFraming} */ (obj.framing)
      : category === "portrait"
        ? "waist"
        : "full";
  const framingLabel =
    typeof obj.framingLabel === "string" && obj.framingLabel.trim()
      ? obj.framingLabel.trim()
      : FRAMING_LABELS[framing];
  const favorite = Boolean(obj.favorite);
  const isCustom = obj.isCustom !== false;

  return {
    id,
    name: nameRes.name,
    source,
    category,
    framing,
    framingLabel,
    favorite,
    isCustom,
    imageDataUrl,
    ...(photoUrl ? { photoUrl } : {}),
    ...(photoPosition ? { photoPosition } : {}),
    ...(bg ? { bg } : {}),
    aspect,
    landmarks,
    autoLandmarks,
    ...(worldLandmarks ? { worldLandmarks } : {}),
    autoDetected: Boolean(obj.autoDetected),
    createdAt
  };
}

/**
 * Безопасный доступ к localStorage (не падает в Node/Vitest).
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
 * Валидация и нормализация названия пользовательской калибровки.
 * @param {string} rawName
 * @returns {{ ok: true, name: string } | { ok: false, name: string, error: string }}
 */
export function validateCalibrationName(rawName) {
  const normalized = (typeof rawName === "string" ? rawName : "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, CALIBRATION_NAME_MAX_LENGTH)
    .trim();

  if (!normalized) {
    return {
      ok: false,
      name: "",
      error: "Введите название позы (нельзя сохранить пустое имя)."
    };
  }

  return { ok: true, name: normalized };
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
    for (const item of parsed) {
      const clean = sanitizeCalibrationItem(item);
      if (!clean) continue;
      const rawPhoto =
        item && typeof item === "object" && !Array.isArray(item)
          ? /** @type {Record<string, unknown>} */ (item).photoUrl
          : undefined;
      if (typeof rawPhoto === "string" && rawPhoto.trim() && clean.photoUrl !== rawPhoto.trim()) {
        migrated = true;
      }
      valid.push(clean);
    }
    if (migrated) saveCalibrationsList(valid);
    return valid;
  } catch (err) {
    console.warn("Failed to load calibrations:", err);
    return [];
  }
}

/**
 * @param {import("../core/types.js").PoseReference[]} list
 * @returns {{ ok: true } | { ok: false, quotaExceeded: boolean, error: string }}
 */
export function saveCalibrationsList(list) {
  const storage = getStorage();
  if (!storage) {
    return {
      ok: false,
      quotaExceeded: false,
      error: "Хранилище localStorage недоступно в текущей среде."
    };
  }
  try {
    storage.setItem(CALIBRATIONS_KEY, JSON.stringify(list));
    return { ok: true };
  } catch (err) {
    console.warn("Failed to save calibrations (QuotaExceeded?):", err);
    const e = /** @type {{ name?: string, code?: number }} */ (err);
    const quotaExceeded =
      e?.name === "QuotaExceededError" ||
      e?.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      e?.code === 22 ||
      e?.code === 1014;
    return {
      ok: false,
      quotaExceeded,
      error: quotaExceeded
        ? "Память localStorage переполнена. Удалите старые калибровки, чтобы сохранить изменения."
        : "Не удалось сохранить изменения в localStorage."
    };
  }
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
 * @returns {void}
 */
export function saveSettings(settings) {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (err) {
    console.warn("Failed to save settings:", err);
  }
}

/**
 * Чтение последнего выбранного ID эталона.
 * @returns {string | null}
 */
export function loadLastActiveReferenceId() {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const id = storage.getItem(ACTIVE_REF_KEY);
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Сохранение ID последнего выбранного эталона.
 * @param {string | null} id
 * @returns {void}
 */
export function saveLastActiveReferenceId(id) {
  const storage = getStorage();
  if (!storage) return;
  try {
    if (id) {
      storage.setItem(ACTIVE_REF_KEY, id);
    } else {
      storage.removeItem(ACTIVE_REF_KEY);
    }
  } catch (err) {
    console.warn("Failed to save active reference ID:", err);
  }
}

/**
 * Загрузка переопределений избранного для встроенных пресетов (`Record<string, boolean>`).
 * @returns {Record<string, boolean>}
 */
export function loadPresetFavoriteOverrides() {
  const storage = getStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(PRESET_FAVORITES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    /** @type {Record<string, boolean>} */
    const clean = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof k === "string" && k.trim() && typeof v === "boolean") {
        clean[k.trim()] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

/**
 * Сохранение переопределений избранного для встроенных пресетов.
 * @param {Readonly<Record<string, boolean>>} overrides
 * @returns {void}
 */
export function savePresetFavoriteOverrides(overrides) {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(PRESET_FAVORITES_KEY, JSON.stringify(overrides));
  } catch (err) {
    console.warn("Failed to save preset favorites:", err);
  }
}
