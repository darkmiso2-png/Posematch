import { FRAMING_LABELS, TOTAL_LANDMARKS } from "./constants.js";
import { t } from "./i18n.js";
import { normalizeLegacyAssetPhotoUrl } from "./legacyMigrationLogic.js";
import { clamp, cloneLandmarks } from "./poseMath.js";
import { normalizeTrackingMode } from "./trackingModeLogic.js";
import {
  sanitizeFaceGuideStyle,
  sanitizeFaceReferencePose,
  sanitizeTargetPitchDeg
} from "./waveBSanitizerHelpers.js";

export const CALIBRATION_NAME_MAX_LENGTH = 40;
export const MAX_POSE_LABEL_LENGTH = 64;

const MAX_POSE_ID_LENGTH = 120;

const MAX_CSS_POS_LENGTH = 64;
const MAX_CSS_BG_LENGTH = 512;
const MAX_TIMESTAMP_MS = 8_640_000_000_000_000;
const COORD_2D_MIN = -20;
const COORD_2D_MAX = 20;
const COORD_3D_LIMIT = 10;

const DANGEROUS_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);
export const VALID_POSE_SOURCES = new Set(["preset", "photo", "upload", "recorded", "custom"]);
export const VALID_POSE_CATEGORIES = new Set(["all", "portrait", "fullbody", "dynamic", "saved"]);
export const VALID_POSE_FRAMINGS = new Set(["full", "waist", "closeup"]);

const RASTER_DATA_URL_RE = /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=_-]+$/i;
const SAFE_LOCAL_ASSET_RE =
  /^(?:\.?\/)?assets\/[A-Za-z0-9._/-]+\.(?:webp|png|jpe?g)(?:\?[A-Za-z0-9=&._-]+)?$/i;
const CSS_POS_TOKEN_RE = /^(?:left|right|top|bottom|center|-?\d+(?:\.\d+)?(?:%|px|em|rem)?)$/i;
const CSS_BG_CHARS_RE = /^[A-Za-z0-9#(),.%\s+\-/_]+$/;
const CSS_BG_FORBIDDEN_RE =
  /\/\*|\*\/|\/\/|\b(?:url|image-set|image|cross-fade|element|expression|import|behavior|attr|env)\s*\(/i;
const ALLOWED_CSS_BG_FUNCS = new Set([
  "linear-gradient",
  "radial-gradient",
  "conic-gradient",
  "repeating-linear-gradient",
  "repeating-radial-gradient",
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "var"
]);
const SAFE_CSS_VAR_ARG_RE = /^--[a-z0-9-]+(?:\s*,\s*(?:#[0-9a-f]{3,8}|transparent))?$/i;

/** @param {unknown} v @param {number} min @param {number} max @returns {v is number} */
const isFiniteInRange = (v, min, max) =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

/** Проверяет, что ключ объекта не относится к прототипным ключам. @param {string} key @returns {boolean} */
export function isSafeObjectKey(key) {
  return typeof key === "string" && key.length > 0 && !DANGEROUS_OBJECT_KEYS.has(key);
}

/** Удаляет C0/C1 управляющие символы и Unicode bidi-переопределения. @param {string} raw @returns {string} */
function stripControlAndBidiChars(raw) {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw.charCodeAt(i);
    if (
      c <= 0x1f ||
      (c >= 0x7f && c <= 0x9f) ||
      c === 0x200e ||
      c === 0x200f ||
      (c >= 0x202a && c <= 0x202e) ||
      (c >= 0x2066 && c <= 0x2069)
    ) {
      if (c === 0x09 || c === 0x0a || c === 0x0d) out += " ";
      continue;
    }
    out += raw[i];
  }
  return out;
}

/** Очищает пользовательский текст от control/bidi, схлопывает пробелы и ограничивает длину. @param {unknown} raw @param {number} maxLen @returns {string} */
export function sanitizeUserText(raw, maxLen) {
  if (typeof raw !== "string") return "";
  return stripControlAndBidiChars(raw).trim().replace(/\s+/g, " ").slice(0, maxLen).trim();
}

/** Санитизирует ID сущности (без control/bidi и прототипных ключей). @param {unknown} raw @param {number} [maxLen] @returns {string} */
export function sanitizeSafeId(raw, maxLen = MAX_POSE_ID_LENGTH) {
  const clean = sanitizeUserText(raw, maxLen);
  return isSafeObjectKey(clean) ? clean : "";
}

/**
 * Валидация и нормализация названия пользовательской калибровки.
 * @param {string} rawName
 * @param {unknown} [lang]
 * @returns {{ ok: true, name: string } | { ok: false, name: string, code: "empty_name", error: string }}
 */
export function validateCalibrationName(rawName, lang = "RU") {
  const normalized = sanitizeUserText(rawName, CALIBRATION_NAME_MAX_LENGTH);
  if (!normalized) {
    return { ok: false, name: "", code: "empty_name", error: t("calib.err.emptyName", lang) };
  }
  return { ok: true, name: normalized };
}

/** Проверяет безопасный растровый base64 Data URL (`png|jpeg|jpg|webp`, без SVG/HTML). @param {unknown} raw @returns {raw is string} */
export function isSafeRasterDataUrl(raw) {
  return typeof raw === "string" && RASTER_DATA_URL_RE.test(raw.trim());
}

/** Санитизирует `imageDataUrl` (`undefined`/`null`/`""` → `""`, невалидные → `null`). @param {unknown} raw @returns {string | null} */
export function sanitizeImageDataUrl(raw) {
  if (raw === undefined || raw === null || raw === "") return "";
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return RASTER_DATA_URL_RE.test(trimmed) ? trimmed : null;
}

/**
 * Санитизирует `photoUrl`/`coverPhotoUrl`: локальные ассеты `assets/...` (без `..`) с миграцией
 * `.jpg/.jpeg → .webp` либо растровый `data:image/...;base64,...`. Отсекает SVG/HTML/JS/http(s).
 * @param {unknown} raw
 * @returns {string | undefined}
 */
export function sanitizePhotoUrl(raw) {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || stripControlAndBidiChars(trimmed) !== trimmed) return undefined;
  if (RASTER_DATA_URL_RE.test(trimmed)) return trimmed;
  if (trimmed.includes("..") || trimmed.includes("//") || trimmed.includes("\\")) return undefined;
  if (!SAFE_LOCAL_ASSET_RE.test(trimmed)) return undefined;
  const migrated = normalizeLegacyAssetPhotoUrl(trimmed);
  return typeof migrated === "string" && SAFE_LOCAL_ASSET_RE.test(migrated) ? migrated : undefined;
}

/** Санитизирует CSS `object-position` (`photoPosition`). @param {unknown} raw @returns {string | undefined} */
export function sanitizeCssPhotoPosition(raw) {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_CSS_POS_LENGTH) return undefined;
  if (stripControlAndBidiChars(trimmed) !== trimmed) return undefined;
  const tokens = trimmed.split(/\s+/);
  if (tokens.length < 1 || tokens.length > 4) return undefined;
  return tokens.every((tok) => CSS_POS_TOKEN_RE.test(tok)) ? tokens.join(" ") : undefined;
}

/**
 * Санитизирует CSS-фон (`bg`/`accentBg`): цвета, градиенты, `var(--...)` и одиночный `/` (`rgb(255 255 255 / 0.12)`).
 * @param {unknown} raw
 * @returns {string | undefined}
 */
export function sanitizeCssBackground(raw) {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_CSS_BG_LENGTH) return undefined;
  if (stripControlAndBidiChars(trimmed) !== trimmed) return undefined;
  if (!CSS_BG_CHARS_RE.test(trimmed) || CSS_BG_FORBIDDEN_RE.test(trimmed)) return undefined;

  let depth = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] === "(") depth += 1;
    else if (trimmed[i] === ")" && --depth < 0) return undefined;
  }
  if (depth !== 0) return undefined;

  for (const m of trimmed.matchAll(/([a-z-]+)\s*\(/gi)) {
    if (!ALLOWED_CSS_BG_FUNCS.has(m[1].toLowerCase())) return undefined;
  }
  for (const m of trimmed.matchAll(/\bvar\s*\(([^)]*)\)/gi)) {
    if (!SAFE_CSS_VAR_ARG_RE.test(m[1].trim())) return undefined;
  }
  return trimmed;
}

/** Ограничивает timestamp в валидный диапазон ECMAScript Date `(0, 8.64e15]`. @param {unknown} raw @param {number} fallback @returns {number} */
export function sanitizeTimestampMs(raw, fallback) {
  return isFiniteInRange(raw, 1, MAX_TIMESTAMP_MS) ? raw : fallback;
}

/**
 * Валидирует 33 точки скелета: 2D сохраняет вылет MediaPipe `[-20, 20]` без `[0, 1]` клиппинга;
 * 3D `worldLandmarks` проверяет конечность и диапазон `[-10, 10]`.
 * @param {unknown} raw
 * @param {{ isWorld?: boolean }} [options]
 * @returns {import("./types.js").JointPoint[] | null}
 */
export function sanitizePoseLandmarks(raw, options = {}) {
  if (!Array.isArray(raw) || raw.length !== TOTAL_LANDMARKS) return null;
  const isWorld = Boolean(options.isWorld);
  const minXY = isWorld ? -COORD_3D_LIMIT : COORD_2D_MIN;
  const maxXY = isWorld ? COORD_3D_LIMIT : COORD_2D_MAX;

  /** @type {import("./types.js").JointPoint[]} */
  const clean = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const pt = /** @type {Record<string, unknown>} */ (item);
    if (!isFiniteInRange(pt.x, minXY, maxXY) || !isFiniteInRange(pt.y, minXY, maxXY)) return null;

    let z = 0;
    if (pt.z !== undefined && pt.z !== null) {
      if (!isFiniteInRange(pt.z, -COORD_3D_LIMIT, COORD_3D_LIMIT)) return null;
      z = pt.z;
    }

    let visibility = 1;
    if (pt.visibility !== undefined && pt.visibility !== null) {
      if (typeof pt.visibility !== "number" || !Number.isFinite(pt.visibility)) return null;
      visibility = clamp(pt.visibility, 0, 1);
    }

    clean.push({ x: pt.x, y: pt.y, z, visibility });
  }
  return clean;
}

/**
 * Валидация и нормализация одной записи калибровки из localStorage.
 * @param {unknown} raw
 * @returns {import("./types.js").PoseReference | null}
 */
export function sanitizeCalibrationItem(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = /** @type {Record<string, unknown>} */ (raw);
  const id = sanitizeSafeId(obj.id);
  if (!id) return null;

  const rawName =
    typeof obj.name === "string" ? obj.name : typeof obj.title === "string" ? obj.title : "";
  const nameRes = validateCalibrationName(rawName);
  if (!nameRes.ok) return null;

  const imageDataUrl = sanitizeImageDataUrl(obj.imageDataUrl);
  if (imageDataUrl === null) return null;

  const landmarks = sanitizePoseLandmarks(obj.landmarks);
  if (!landmarks) return null;

  const autoLandmarks = sanitizePoseLandmarks(obj.autoLandmarks) || cloneLandmarks(landmarks);
  const worldLandmarks = sanitizePoseLandmarks(obj.worldLandmarks, { isWorld: true });
  const source =
    typeof obj.source === "string" && VALID_POSE_SOURCES.has(obj.source)
      ? /** @type {import("./types.js").ReferenceSource} */ (obj.source)
      : "custom";
  const category =
    typeof obj.category === "string" && VALID_POSE_CATEGORIES.has(obj.category)
      ? /** @type {import("./types.js").PresetCategory} */ (obj.category)
      : "saved";
  const aspect =
    typeof obj.aspect === "number" && Number.isFinite(obj.aspect) && obj.aspect > 0
      ? clamp(obj.aspect, 0.2, 5)
      : 0.75;
  const photoUrl = sanitizePhotoUrl(obj.photoUrl);
  const photoPosition = sanitizeCssPhotoPosition(obj.photoPosition);
  const bg = sanitizeCssBackground(obj.bg);
  const framing =
    typeof obj.framing === "string" && VALID_POSE_FRAMINGS.has(obj.framing)
      ? /** @type {import("./types.js").PoseFraming} */ (obj.framing)
      : category === "portrait"
        ? "waist"
        : "full";
  const framingLabel =
    sanitizeUserText(obj.framingLabel, MAX_POSE_LABEL_LENGTH) || FRAMING_LABELS[framing];
  const faceData = sanitizeFaceReferencePose(obj.faceData);
  const faceGuideStyle =
    obj.faceGuideStyle !== undefined ? sanitizeFaceGuideStyle(obj.faceGuideStyle) : undefined;
  const targetPitchDeg = sanitizeTargetPitchDeg(obj.targetPitchDeg);

  return {
    id,
    name: nameRes.name,
    source,
    category,
    framing,
    framingLabel,
    favorite: Boolean(obj.favorite),
    isCustom: obj.isCustom !== false,
    imageDataUrl,
    ...(photoUrl ? { photoUrl } : {}),
    ...(photoPosition ? { photoPosition } : {}),
    ...(bg ? { bg } : {}),
    aspect,
    landmarks,
    autoLandmarks,
    ...(worldLandmarks ? { worldLandmarks } : {}),
    autoDetected: Boolean(obj.autoDetected),
    trackingMode: normalizeTrackingMode(obj.trackingMode),
    ...(faceData ? { faceData } : {}),
    ...(faceGuideStyle ? { faceGuideStyle } : {}),
    ...(targetPitchDeg !== null ? { targetPitchDeg } : {}),
    createdAt: sanitizeTimestampMs(obj.createdAt, Date.now())
  };
}
