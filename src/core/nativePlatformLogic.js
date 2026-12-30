/**
 * DOM-free логика нативной оболочки Android Capacitor (`v1.4 Core`, Шаг 3 v1.5):
 * - детекция рантайма Capacitor без прямых обращений к `window`;
 * - канонический публичный базовый URL для QR / `#idea=` / `#pose=`;
 * - защита относительных путей `cacheDir` от path traversal;
 * - 11-уровневая машина состояний Android Back button с double-back `2000ms`;
 * - валидация и нормализация входящей пачки Android Share Intent (`1..4` фото, `<= 20 МБ`).
 */
import { PHOTO_UPLOAD_MAX_BYTES, validatePhotoUploadEntry } from "./preCropLogic.js";
import { SHARE_TARGET_MAX_FILES } from "./shareTargetLogic.js";

export const PUBLIC_SHARE_BASE_URL = "https://darkmiso2-png.github.io/Posematch/";
export const NATIVE_SHOTS_CACHE_DIR = "pozy_shots";
export const NATIVE_SHARE_OUT_DIR = "pozy_share_out";
export const NATIVE_SHARE_INBOX_DIR = "pozy_share_inbox";
export const NATIVE_ROOT_BACK_CONFIRM_MS = 2000;

/**
 * @typedef {"android" | "ios" | "web"} NativePlatformName
 *
 * @typedef {Object} NativeRuntimeInfo
 * @property {boolean} isNative
 * @property {NativePlatformName} platform
 *
 * @typedef {Object} NativeBackSnapshot
 * @property {boolean} [settingsDialogOpen]
 * @property {boolean} [mistActive]
 * @property {boolean} [mistCancellable]
 * @property {boolean} [welcomeOpen]
 * @property {boolean} [welcomeHasPrevStep]
 * @property {boolean} [preCropOpen]
 * @property {boolean} [sheetOpen]
 * @property {boolean} [cameraMoreOpen]
 * @property {boolean} [cameraDockOpen]
 * @property {boolean} [cameraFocusMode]
 * @property {boolean} [ideasShelfOpen]
 * @property {boolean} [posesSeriesMode]
 * @property {import("./types.js").ScreenId} currentScreen
 * @property {number} [nowMs]
 * @property {number} [lastRootBackMs]
 *
 * @typedef {
 *   | "close_settings_dialog"
 *   | "cancel_mist"
 *   | "swallow_mist"
 *   | "welcome_prev"
 *   | "welcome_close"
 *   | "close_precrop"
 *   | "close_sheet"
 *   | "close_camera_more"
 *   | "close_camera_dock"
 *   | "exit_focus_mode"
 *   | "close_ideas_shelf"
 *   | "exit_series_mode"
 *   | "exit_calibration"
 *   | "go_camera"
 *   | "toast_exit_confirm"
 *   | "exit_app"
 * } NativeBackAction
 *
 * @typedef {Object} NativeShareIntentItem
 * @property {string} path
 * @property {string} mime
 * @property {number} size
 * @property {string} name
 *
 * @typedef {Object} NormalizedNativeShareBatch
 * @property {string} batchId
 * @property {NativeShareIntentItem[]} items
 * @property {"mime" | "size" | "empty" | null} rejectedReason
 */

const SAFE_SEGMENT_RE = /^[A-Za-z0-9._-]{1,128}$/;
const UNSAFE_PATH_TOKEN_RE = /(\.\.|%2e|%2f|%5c|%25|\\|\0)/i;
const VALID_NATIVE_SHARE_REASONS = new Set(["mime", "size", "empty"]);

/**
 * Определяет, запущено ли приложение в нативной оболочке Capacitor.
 * Устойчив к `null`, неполным мокам и исключениям в геттерах.
 * @param {unknown} capObj
 * @returns {NativeRuntimeInfo}
 */
export function detectNativeCapacitorRuntime(capObj) {
  if (!capObj || typeof capObj !== "object") {
    return { isNative: false, platform: "web" };
  }
  const rec = /** @type {Record<string, unknown>} */ (capObj);
  let isNative = false;
  let rawPlatform = "web";

  try {
    if (typeof rec.isNativePlatform === "function") {
      isNative = Boolean(rec.isNativePlatform());
    }
  } catch {
    return { isNative: false, platform: "web" };
  }

  try {
    if (typeof rec.getPlatform === "function") {
      const p = rec.getPlatform();
      if (typeof p === "string") rawPlatform = p.trim().toLowerCase();
    }
  } catch {
    rawPlatform = isNative ? "android" : "web";
  }

  if (!isNative) {
    return { isNative: false, platform: "web" };
  }
  /** @type {NativePlatformName} */
  const platform = rawPlatform === "ios" ? "ios" : rawPlatform === "android" ? "android" : "web";
  return { isNative: platform !== "web", platform };
}

/**
 * Разрешает канонический публичный базовый URL для QR-кодов и ссылок `#pose=` / `#idea=`.
 * В нативном рантайме (где WebView открыт на локальном хосте оболочки) всегда возвращает публичный URL,
 * а в браузере/PWA сохраняет реальный адрес страницы.
 * @param {{ locationHref?: unknown, isNative?: boolean, publicBaseUrl?: string }} [input]
 * @returns {string}
 */
export function resolveCanonicalShareBaseUrl(input = {}) {
  const publicBase =
    typeof input.publicBaseUrl === "string" && input.publicBaseUrl.trim()
      ? input.publicBaseUrl.trim()
      : PUBLIC_SHARE_BASE_URL;
  if (input.isNative) return publicBase;

  const rawHref = typeof input.locationHref === "string" ? input.locationHref.trim() : "";
  if (!rawHref) return publicBase;
  try {
    const parsed = new URL(rawHref);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return publicBase;
  } catch {
    return publicBase;
  }
}

/**
 * Проверяет, что относительный путь файла лежит строго внутри ожидаемого подкаталога `cacheDir`
 * без path traversal, абсолютных путей, обратных слэшей и URL-кодированных сегментов.
 * @param {unknown} rawPath
 * @param {string} expectedDir
 * @returns {boolean}
 */
export function isSafeNativeCacheRelativePath(rawPath, expectedDir) {
  if (typeof rawPath !== "string" || typeof expectedDir !== "string") return false;
  const trimmed = rawPath.trim();
  const dir = expectedDir.trim();
  if (!trimmed || !dir || !SAFE_SEGMENT_RE.test(dir)) return false;
  if (trimmed.startsWith("/") || trimmed.includes("//") || UNSAFE_PATH_TOKEN_RE.test(trimmed)) {
    return false;
  }
  const parts = trimmed.split("/");
  if (parts.length < 2 || parts.length > 3) return false;
  if (parts[0] !== dir) return false;
  for (let i = 1; i < parts.length; i += 1) {
    const seg = parts[i];
    if (!seg || seg === "." || seg === ".." || !SAFE_SEGMENT_RE.test(seg)) return false;
  }
  return true;
}

/**
 * Детерминированная 11-уровневая лестница приоритетов Android Back button.
 * @param {NativeBackSnapshot} snapshot
 * @returns {{ action: NativeBackAction, nextRootBackMs?: number }}
 */
export function resolveNativeBackAction(snapshot) {
  if (snapshot.settingsDialogOpen) return { action: "close_settings_dialog" };
  if (snapshot.mistActive) {
    return { action: snapshot.mistCancellable ? "cancel_mist" : "swallow_mist" };
  }
  if (snapshot.welcomeOpen) {
    return { action: snapshot.welcomeHasPrevStep ? "welcome_prev" : "welcome_close" };
  }
  if (snapshot.preCropOpen) return { action: "close_precrop" };
  if (snapshot.sheetOpen) return { action: "close_sheet" };
  if (snapshot.currentScreen === "camera") {
    if (snapshot.cameraMoreOpen) return { action: "close_camera_more" };
    if (snapshot.cameraDockOpen) return { action: "close_camera_dock" };
    if (snapshot.cameraFocusMode) return { action: "exit_focus_mode" };
  }
  if (snapshot.currentScreen === "ideas" && snapshot.ideasShelfOpen) {
    return { action: "close_ideas_shelf" };
  }
  if (snapshot.currentScreen === "hub" && snapshot.posesSeriesMode) {
    return { action: "exit_series_mode" };
  }
  if (snapshot.currentScreen === "calibration") {
    return { action: "exit_calibration" };
  }
  if (snapshot.currentScreen !== "camera") {
    return { action: "go_camera" };
  }
  const now =
    typeof snapshot.nowMs === "number" && Number.isFinite(snapshot.nowMs) ? snapshot.nowMs : 0;
  const last =
    typeof snapshot.lastRootBackMs === "number" && Number.isFinite(snapshot.lastRootBackMs)
      ? snapshot.lastRootBackMs
      : -Infinity;
  if (now > 0 && last > 0 && now >= last && now - last <= NATIVE_ROOT_BACK_CONFIRM_MS) {
    return { action: "exit_app", nextRootBackMs: 0 };
  }
  return { action: "toast_exit_confirm", nextRootBackMs: now };
}

/**
 * Нормализует и валидирует пачку входящих фото из нативного Android Share Intent (`PozyShareIntent`).
 * Отсекает traversal-пути, неразрешённые MIME (вкл. SVG), файлы `> 20 МБ` и обрезает пачку до `4` фото.
 * @param {unknown} raw
 * @returns {NormalizedNativeShareBatch}
 */
export function normalizeNativeShareIntentBatch(raw) {
  if (!raw || typeof raw !== "object") {
    return { batchId: "", items: [], rejectedReason: null };
  }
  const rec = /** @type {Record<string, unknown>} */ (raw);
  const batchId =
    typeof rec.batchId === "string" && SAFE_SEGMENT_RE.test(rec.batchId.trim())
      ? rec.batchId.trim()
      : "";
  /** @type {"mime" | "size" | "empty" | null} */
  let rejectedReason =
    typeof rec.rejectedReason === "string" && VALID_NATIVE_SHARE_REASONS.has(rec.rejectedReason)
      ? /** @type {"mime" | "size" | "empty"} */ (rec.rejectedReason)
      : null;

  const rawItems = Array.isArray(rec.items) ? rec.items : [];
  /** @type {NativeShareIntentItem[]} */
  const items = [];

  for (const entry of rawItems) {
    if (items.length >= SHARE_TARGET_MAX_FILES) break;
    if (!entry || typeof entry !== "object") continue;
    const item = /** @type {Record<string, unknown>} */ (entry);
    const path = typeof item.path === "string" ? item.path.trim() : "";
    if (!isSafeNativeCacheRelativePath(path, NATIVE_SHARE_INBOX_DIR)) continue;

    const size = typeof item.size === "number" && Number.isFinite(item.size) ? item.size : -1;
    const mime = typeof item.mime === "string" ? item.mime.trim().toLowerCase() : "";
    const name =
      typeof item.name === "string" && item.name.trim()
        ? item.name.trim().slice(0, 120)
        : `shared-photo-${items.length + 1}.jpg`;

    if (size <= 0 || size > PHOTO_UPLOAD_MAX_BYTES) {
      if (!rejectedReason) rejectedReason = size > PHOTO_UPLOAD_MAX_BYTES ? "size" : "empty";
      continue;
    }

    const check = validatePhotoUploadEntry({ type: mime, name, size });
    if (!check.ok) {
      if (!rejectedReason) rejectedReason = check.reason;
      continue;
    }
    items.push({ path, mime: check.mime, size, name });
  }

  return { batchId, items, rejectedReason };
}
