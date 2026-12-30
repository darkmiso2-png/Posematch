import { t } from "./i18n.js";
import { SHELL_CACHE_NAME } from "./pwaLogic.js";

export const DIAGNOSTICS_MAX_ERRORS = 5;
const DIAGNOSTICS_MAX_MESSAGE_LEN = 220;
export const APP_VERSION = "Pozy v1.3";
export const SUPPORT_ISSUE_URL = "https://github.com/darkmiso2-png/Posematch/issues/new";

/**
 * @typedef {Object} DiagnosticErrorEntry
 * @property {number} timestamp
 * @property {string} source
 * @property {string} message
 */

/**
 * @typedef {"webgl2" | "webgl" | "unavailable"} WebGlStatus
 *
 * @typedef {Object} FlashDiagnosticsInfo
 * @property {boolean} torchSupported
 * @property {"user" | "environment" | ""} facingMode
 * @property {import("./types.js").FlashMode} lastFlashMode
 * @property {"hardware" | "torch" | "screen" | "none"} lastFlashMethod
 *
 * @typedef {Object} DiagnosticsSnapshot
 * @property {string} appVersion
 * @property {string} cacheName
 * @property {string} userAgent
 * @property {string} platform
 * @property {WebGlStatus} webgl
 * @property {string} camera
 * @property {import("./cameraAdapterTypes.js").CameraAdapterKind} [backend]
 * @property {import("./cameraAdapterTypes.js").NativeCameraEngineDiagnostics | null} [nativeEngine]
 * @property {FlashDiagnosticsInfo | null} [flash]
 * @property {string} serviceWorker
 * @property {readonly DiagnosticErrorEntry[]} errors
 * @property {number} [collectedAt]
 */

/**
 * @param {string} text
 * @param {number} maxLen
 * @returns {string}
 */
function truncateText(text, maxLen) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

/**
 * Преобразует произвольное значение ошибки в компактную непустую строку.
 * @param {unknown} error
 * @param {unknown} [lang]
 * @returns {string}
 */
function normalizeErrorMessage(error, lang = "RU") {
  if (error instanceof Error) {
    const raw = error.message ? `${error.name}: ${error.message}` : error.name;
    return truncateText(raw || "Unknown Error", DIAGNOSTICS_MAX_MESSAGE_LEN);
  }
  if (typeof error === "string") {
    const clean = truncateText(error, DIAGNOSTICS_MAX_MESSAGE_LEN);
    return clean || t("diag.emptyErr", lang);
  }
  if (error && typeof error === "object") {
    const rec = /** @type {Record<string, unknown>} */ (error);
    if (typeof rec.message === "string" && rec.message.trim()) {
      return truncateText(rec.message, DIAGNOSTICS_MAX_MESSAGE_LEN);
    }
    try {
      const json = JSON.stringify(error);
      if (json && json !== "{}") {
        return truncateText(json, DIAGNOSTICS_MAX_MESSAGE_LEN);
      }
    } catch {
      // игнорируем циклические объекты
    }
  }
  if (error === null || error === undefined) {
    return t("diag.unknownErr", lang);
  }
  return truncateText(String(error), DIAGNOSTICS_MAX_MESSAGE_LEN) || t("diag.unknownErr", lang);
}

/**
 * Иммутабельно добавляет ошибку в кольцевой буфер (не более DIAGNOSTICS_MAX_ERRORS записей).
 * @param {readonly DiagnosticErrorEntry[]} entries
 * @param {string} source
 * @param {unknown} error
 * @param {number} [timestamp]
 * @param {unknown} [lang]
 * @returns {DiagnosticErrorEntry[]}
 */
export function appendDiagnosticError(entries, source, error, timestamp = Date.now(), lang = "RU") {
  const safeEntries = Array.isArray(entries) ? entries : [];
  const cleanSource = truncateText(String(source || "runtime"), 40) || "runtime";
  const nextEntry = {
    timestamp: Number.isFinite(timestamp) ? timestamp : Date.now(),
    source: cleanSource,
    message: normalizeErrorMessage(error, lang)
  };
  const combined = [...safeEntries, nextEntry];
  if (combined.length <= DIAGNOSTICS_MAX_ERRORS) {
    return combined;
  }
  return combined.slice(combined.length - DIAGNOSTICS_MAX_ERRORS);
}

/**
 * @param {"user" | "environment" | "" | undefined} facing
 * @param {unknown} [lang]
 * @returns {string}
 */
function formatFlashFacingLabel(facing, lang = "RU") {
  if (facing === "environment") return t("common.rear", lang);
  if (facing === "user") return t("common.front", lang);
  return t("diag.facingUnknown", lang);
}

/**
 * @param {import("./cameraAdapterTypes.js").NativeCameraEngineDiagnostics} ne
 * @param {unknown} [lang]
 * @returns {string}
 */
function formatNativeEngineLine(ne, lang = "RU") {
  const rawStack =
    typeof ne.cameraStack === "string" && ne.cameraStack.trim() ? ne.cameraStack.trim() : "camerax";
  const stack = rawStack.toLowerCase() === "camerax" ? "CameraX" : rawStack;
  const delegate =
    typeof ne.mlDelegate === "string" && ne.mlDelegate.trim() ? ne.mlDelegate.trim() : "unknown";
  const reason =
    typeof ne.gpuFallbackReason === "string" && ne.gpuFallbackReason.trim()
      ? truncateText(ne.gpuFallbackReason, 80)
      : "";
  const fallback = reason ? `, gpuFallbackReason=${reason}` : "";
  const heavy = ne.heavyModelReady ? "ready" : ne.heavyDownloading ? "downloading" : "on-demand";
  return t("diag.nativeEngine", lang, { stack, delegate, fallback, heavy });
}

/**
 * Форматирует компактный читаемый отчёт диагностики для копирования в буфер обмена (`RU | EN`).
 * @param {DiagnosticsSnapshot} snapshot
 * @param {unknown} [lang]
 * @returns {string}
 */
export function formatDiagnosticsReport(snapshot, lang = "RU") {
  const appVersion = snapshot.appVersion || APP_VERSION;
  const cacheName = snapshot.cacheName || SHELL_CACHE_NAME;
  const userAgent = snapshot.userAgent || "unknown";
  const platform = snapshot.platform || "unknown";
  const webgl = snapshot.webgl || "unavailable";
  const camera = snapshot.camera || "unknown";
  const serviceWorker = snapshot.serviceWorker || "unavailable";
  const f = snapshot.flash;
  const flashMode = f?.lastFlashMode ?? "off";
  const flashMethod = f?.lastFlashMethod ?? "none";
  const flashLine = f
    ? t("diag.flash", lang, {
        torch: t(f.torchSupported ? "diag.yes" : "diag.no", lang),
        facing: formatFlashFacingLabel(f.facingMode, lang),
        mode: flashMode,
        method: flashMethod
      })
    : t("diag.flashNone", lang);
  const nativeEngineLine =
    snapshot.nativeEngine && typeof snapshot.nativeEngine === "object"
      ? formatNativeEngineLine(snapshot.nativeEngine, lang)
      : "";
  const errors = Array.isArray(snapshot.errors)
    ? snapshot.errors.slice(-DIAGNOSTICS_MAX_ERRORS)
    : [];

  const lines = [
    t("diag.header", lang, { app: appVersion }),
    t("diag.build", lang, { app: appVersion, cache: cacheName }),
    t("diag.platform", lang, { val: platform }),
    `User-Agent: ${userAgent}`,
    `WebGL: ${webgl}`,
    t("diag.camera", lang, { val: camera }),
    ...(snapshot.backend ? [t("diag.backend", lang, { val: snapshot.backend })] : []),
    ...(nativeEngineLine ? [nativeEngineLine] : []),
    flashLine,
    `Service Worker: ${serviceWorker}`,
    t("diag.lastErrors", lang)
  ];

  if (errors.length === 0) {
    lines.push(t("diag.noErrors", lang));
  } else {
    errors.forEach((entry, index) => {
      const iso = new Date(entry.timestamp).toISOString();
      lines.push(`${index + 1}. [${iso}] (${entry.source}) ${entry.message}`);
    });
  }

  return lines.join("\n");
}
