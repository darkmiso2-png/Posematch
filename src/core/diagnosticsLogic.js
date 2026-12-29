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
 * @property {"torch" | "screen" | "none"} lastFlashMethod
 *
 * @typedef {Object} DiagnosticsSnapshot
 * @property {string} appVersion
 * @property {string} cacheName
 * @property {string} userAgent
 * @property {string} platform
 * @property {WebGlStatus} webgl
 * @property {string} camera
 * @property {import("./cameraAdapterTypes.js").CameraAdapterKind} [backend]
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
 * @returns {string}
 */
function normalizeErrorMessage(error) {
  if (error instanceof Error) {
    const raw = error.message ? `${error.name}: ${error.message}` : error.name;
    return truncateText(raw || "Unknown Error", DIAGNOSTICS_MAX_MESSAGE_LEN);
  }
  if (typeof error === "string") {
    const clean = truncateText(error, DIAGNOSTICS_MAX_MESSAGE_LEN);
    return clean || "Пустая ошибка";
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
    return "Неизвестная ошибка";
  }
  return truncateText(String(error), DIAGNOSTICS_MAX_MESSAGE_LEN) || "Неизвестная ошибка";
}

/**
 * Иммутабельно добавляет ошибку в кольцевой буфер (не более DIAGNOSTICS_MAX_ERRORS записей).
 * @param {readonly DiagnosticErrorEntry[]} entries
 * @param {string} source
 * @param {unknown} error
 * @param {number} [timestamp]
 * @returns {DiagnosticErrorEntry[]}
 */
export function appendDiagnosticError(entries, source, error, timestamp = Date.now()) {
  const safeEntries = Array.isArray(entries) ? entries : [];
  const cleanSource = truncateText(String(source || "runtime"), 40) || "runtime";
  const nextEntry = {
    timestamp: Number.isFinite(timestamp) ? timestamp : Date.now(),
    source: cleanSource,
    message: normalizeErrorMessage(error)
  };
  const combined = [...safeEntries, nextEntry];
  if (combined.length <= DIAGNOSTICS_MAX_ERRORS) {
    return combined;
  }
  return combined.slice(combined.length - DIAGNOSTICS_MAX_ERRORS);
}

/**
 * @param {"user" | "environment" | "" | undefined} facing
 * @returns {string}
 */
function formatFlashFacingLabel(facing) {
  if (facing === "environment") return "Задняя";
  if (facing === "user") return "Передняя";
  return "не определена";
}

/**
 * Форматирует компактный читаемый отчёт диагностики для копирования в буфер обмена.
 * @param {DiagnosticsSnapshot} snapshot
 * @returns {string}
 */
export function formatDiagnosticsReport(snapshot) {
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
    ? `Вспышка: torch=${f.torchSupported ? "да" : "нет"}, камера=${formatFlashFacingLabel(f.facingMode)}, режим=${flashMode}, метод=${flashMethod}`
    : "Вспышка: нет данных";
  const errors = Array.isArray(snapshot.errors)
    ? snapshot.errors.slice(-DIAGNOSTICS_MAX_ERRORS)
    : [];

  const lines = [
    `${appVersion} — Диагностический отчёт`,
    `Сборка / кэш: ${appVersion} (${cacheName})`,
    `Платформа: ${platform}`,
    `User-Agent: ${userAgent}`,
    `WebGL: ${webgl}`,
    `Камера: ${camera}`,
    ...(snapshot.backend ? [`Бэкенд камеры: ${snapshot.backend}`] : []),
    flashLine,
    `Service Worker: ${serviceWorker}`,
    "Последние ошибки:"
  ];

  if (errors.length === 0) {
    lines.push("— Ошибок не зафиксировано");
  } else {
    errors.forEach((entry, index) => {
      const iso = new Date(entry.timestamp).toISOString();
      lines.push(`${index + 1}. [${iso}] (${entry.source}) ${entry.message}`);
    });
  }

  return lines.join("\n");
}
