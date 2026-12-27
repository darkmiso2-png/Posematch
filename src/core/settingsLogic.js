import { DEFAULT_SETTINGS } from "./constants.js";
import { resolveAvailableUiLang, resolveEffectiveVoiceLang } from "./legacyMigrationLogic.js";
import { clamp } from "./poseMath.js";

export { resolveEffectiveVoiceLang };

const VALID_COATINGS = new Set(["opal", "sakura", "champagne", "mint"]);
const VALID_SHOOTING_ROLES = new Set(["solo", "friend"]);
const VALID_SOUND_PROFILES = new Set(["kalimba", "studio"]);
const VALID_SHUTTER_SOUNDS = new Set(["crystal", "leica", "silk", "drop"]);
const VALID_ASPECT_RATIOS = new Set(["4:3", "16:9", "1:1", "full"]);
const VALID_TIMERS = new Set([0, 3, 5, 10]);
const VALID_DEFAULT_CAMERAS = new Set(["rear", "front"]);
const VALID_CAPTURE_MODES = new Set(["manual", "auto", "burst"]);
const VALID_OVERLAY_STYLES = new Set(["skeleton", "ghost", "photo", "outline"]);
const VALID_ENGINE_PROFILES = new Set(["basic", "advanced"]);

/**
 * Нормализует язык голосовых подсказок без учёта регистра (`"auto" | "RU" | "EN"`).
 * @param {unknown} val
 * @returns {import("./types.js").HintLang}
 */
function normalizeHintLang(val) {
  if (typeof val !== "string") return DEFAULT_SETTINGS.hintLang;
  const upper = val.trim().toUpperCase();
  if (upper === "AUTO") return "auto";
  if (upper === "RU" || upper === "EN") return upper;
  return DEFAULT_SETTINGS.hintLang;
}

/**
 * @template {string} T
 * @param {unknown} val
 * @param {Set<string>} allowed
 * @param {T} fallback
 * @returns {T}
 */
function pickEnum(val, allowed, fallback) {
  return typeof val === "string" && allowed.has(val) ? /** @type {T} */ (val) : fallback;
}

/**
 * Округляет и ограничивает порог автозатвора для Настроек (70..95, шаг 5).
 * @param {number} value
 * @returns {number}
 */
export function clampAutoThreshold(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_SETTINGS.autoThreshold;
  }
  return clamp(Math.round(value / 5) * 5, 70, 95);
}

/**
 * Нормализует сырые настройки в строгий контракт AppSettings.
 * Сохраняет обратную совместимость: mirrorFront -> mirrorFrontCamera,
 * voice <-> voiceHints, threshold <-> autoThreshold, shutterSound -> audioFxEnabled.
 * @param {unknown} raw
 * @returns {import("./types.js").AppSettings}
 */
export function normalizeSettings(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_SETTINGS };
  }
  const obj = /** @type {Record<string, unknown>} */ (raw);

  const hasAutoThr = typeof obj.autoThreshold === "number" && Number.isFinite(obj.autoThreshold);
  const hasThr = typeof obj.threshold === "number" && Number.isFinite(obj.threshold);
  const threshold = hasThr
    ? clamp(Math.round(/** @type {number} */ (obj.threshold)), 60, 95)
    : hasAutoThr
      ? clampAutoThreshold(/** @type {number} */ (obj.autoThreshold))
      : DEFAULT_SETTINGS.threshold;
  const autoThreshold = hasAutoThr
    ? clampAutoThreshold(/** @type {number} */ (obj.autoThreshold))
    : clampAutoThreshold(threshold);

  const voice =
    typeof obj.voice === "boolean"
      ? obj.voice
      : typeof obj.voiceHints === "boolean"
        ? obj.voiceHints
        : DEFAULT_SETTINGS.voice;
  const voiceHints = typeof obj.voiceHints === "boolean" ? obj.voiceHints : voice;

  const mirrorFrontCamera =
    typeof obj.mirrorFrontCamera === "boolean"
      ? obj.mirrorFrontCamera
      : typeof obj.mirrorFront === "boolean"
        ? obj.mirrorFront
        : DEFAULT_SETTINGS.mirrorFrontCamera;

  const audioFxEnabled =
    typeof obj.audioFxEnabled === "boolean"
      ? obj.audioFxEnabled
      : typeof obj.shutterSound === "boolean"
        ? obj.shutterSound
        : DEFAULT_SETTINGS.audioFxEnabled;

  const timer =
    typeof obj.timer === "number" && VALID_TIMERS.has(obj.timer)
      ? /** @type {import("./types.js").TimerSeconds} */ (obj.timer)
      : DEFAULT_SETTINGS.timer;

  const migratedCaptureMode =
    typeof obj.autoCapture === "boolean"
      ? obj.autoCapture
        ? "auto"
        : "manual"
      : DEFAULT_SETTINGS.captureMode;
  const shootingRole = pickEnum(
    obj.shootingRole,
    VALID_SHOOTING_ROLES,
    DEFAULT_SETTINGS.shootingRole
  );
  const rawCaptureMode = pickEnum(obj.captureMode, VALID_CAPTURE_MODES, migratedCaptureMode);
  const captureMode =
    shootingRole === "friend" && rawCaptureMode === "auto" ? "manual" : rawCaptureMode;
  const overlayStyle = pickEnum(
    obj.overlayStyle,
    VALID_OVERLAY_STYLES,
    DEFAULT_SETTINGS.overlayStyle
  );
  const showRefPip =
    typeof obj.showRefPip === "boolean" ? obj.showRefPip : DEFAULT_SETTINGS.showRefPip;
  const overlayOpacity =
    typeof obj.overlayOpacity === "number" && Number.isFinite(obj.overlayOpacity)
      ? clamp(Math.round(obj.overlayOpacity), 0, 100)
      : DEFAULT_SETTINGS.overlayOpacity;

  return {
    attachToBody:
      typeof obj.attachToBody === "boolean" ? obj.attachToBody : DEFAULT_SETTINGS.attachToBody,
    mirrorRef: typeof obj.mirrorRef === "boolean" ? obj.mirrorRef : DEFAULT_SETTINGS.mirrorRef,
    mirrorFrontCamera,
    parktronic: typeof obj.parktronic === "boolean" ? obj.parktronic : DEFAULT_SETTINGS.parktronic,
    voice,
    voiceHints,
    hintLang: normalizeHintLang(obj.hintLang),
    captureMode,
    shootingRole,
    overlayStyle,
    showRefPip,
    overlayOpacity,
    threshold,
    autoThreshold,
    lang: resolveAvailableUiLang(obj.lang ?? obj.uiLang),
    aspectRatio: pickEnum(obj.aspectRatio, VALID_ASPECT_RATIOS, DEFAULT_SETTINGS.aspectRatio),
    timer,
    defaultCamera: pickEnum(
      obj.defaultCamera,
      VALID_DEFAULT_CAMERAS,
      DEFAULT_SETTINGS.defaultCamera
    ),
    grid: typeof obj.grid === "boolean" ? obj.grid : DEFAULT_SETTINGS.grid,
    horizonLevel:
      typeof obj.horizonLevel === "boolean" ? obj.horizonLevel : DEFAULT_SETTINGS.horizonLevel,
    hdQuality: typeof obj.hdQuality === "boolean" ? obj.hdQuality : DEFAULT_SETTINGS.hdQuality,
    activeDeviceId:
      typeof obj.activeDeviceId === "string" ? obj.activeDeviceId : DEFAULT_SETTINGS.activeDeviceId,
    coating: pickEnum(obj.coating, VALID_COATINGS, DEFAULT_SETTINGS.coating),
    soundProfile: pickEnum(obj.soundProfile, VALID_SOUND_PROFILES, DEFAULT_SETTINGS.soundProfile),
    shutterSoundId: pickEnum(
      obj.shutterSoundId,
      VALID_SHUTTER_SOUNDS,
      DEFAULT_SETTINGS.shutterSoundId
    ),
    audioFxEnabled,
    engineProfile: pickEnum(
      obj.engineProfile,
      VALID_ENGINE_PROFILES,
      DEFAULT_SETTINGS.engineProfile
    )
  };
}

/**
 * Применяет патч настроек с синхронизацией threshold <-> autoThreshold и voice <-> voiceHints.
 * @param {import("./types.js").AppSettings} current
 * @param {Partial<import("./types.js").AppSettings>} patch
 * @returns {import("./types.js").AppSettings}
 */
export function mergeSettingsPatch(current, patch) {
  /** @type {Record<string, unknown>} */
  const next = { ...current, ...patch };
  if (typeof patch.voice === "boolean" && patch.voiceHints === undefined) {
    next.voiceHints = patch.voice;
  } else if (typeof patch.voiceHints === "boolean" && patch.voice === undefined) {
    next.voice = patch.voiceHints;
  }
  if (typeof patch.autoThreshold === "number" && patch.threshold === undefined) {
    const stepped = clampAutoThreshold(patch.autoThreshold);
    next.autoThreshold = stepped;
    next.threshold = stepped;
  } else if (typeof patch.threshold === "number" && patch.autoThreshold === undefined) {
    const clamped = clamp(Math.round(patch.threshold), 60, 95);
    next.threshold = clamped;
    next.autoThreshold = clampAutoThreshold(clamped);
  }
  return normalizeSettings(next);
}
