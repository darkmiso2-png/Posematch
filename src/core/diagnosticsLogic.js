import { t } from "./i18n.js";
import { SHELL_CACHE_NAME } from "./pwaLogic.js";

export const DIAGNOSTICS_MAX_ERRORS = 5;
const DIAGNOSTICS_MAX_MESSAGE_LEN = 220;
export const APP_VERSION = "Pozy v1.3";
export const NATIVE_BETA_VERSION = "Pozy v1.5 Beta";
export const SUPPORT_ISSUE_URL = "https://t.me/kaskadiad";

const SAFE_ERROR_KEYS = ["code", "name", "reason", "error", "message"];
const SAFE_NATIVE_CODE_RE = /^[A-Za-z0-9_.:-]{2,64}$/;

/**
 * Приводит нативную ошибку (строку, Error или объект) к безопасному коду без путей и сырого текста.
 * @param {unknown} raw
 * @param {string} fallback
 * @returns {string}
 */
export function toSafeNativeErrorCode(raw, fallback) {
  const pick = (/** @type {unknown} */ v) => {
    const s = typeof v === "string" ? v.trim() : "";
    return s && SAFE_NATIVE_CODE_RE.test(s) ? s : "";
  };
  if (typeof raw === "string") return pick(raw) || fallback;
  if (raw instanceof Error) {
    const code = pick(/** @type {{ code?: unknown }} */ (raw).code);
    if (code) return code;
    const msg = pick(raw.message);
    if (msg) return msg;
    const name = pick(raw.name);
    return name && name !== "Error" ? name : fallback;
  }
  if (raw && typeof raw === "object") {
    const rec = /** @type {Record<string, unknown>} */ (raw);
    for (const k of ["code", "error", "reason", "name", "message"]) {
      const v = pick(rec[k]);
      if (v) return v;
    }
  }
  return fallback;
}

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
 * Удаляет из диагностического текста локальные пути, URI, data-URL, base64 и query/hash параметры.
 * @param {string} raw
 * @returns {string}
 */
function sanitizeDiagnosticText(raw) {
  return String(raw || "")
    .replace(/data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[a-z0-9+/=_-]+/gi, "[redacted-data]")
    .replace(/data:image\/[^\s"'<>]+/gi, "[redacted-data]")
    .replace(/(?:content|file):\/\/[^\s"'<>]+/gi, "[redacted-uri]")
    .replace(
      /[A-Za-z]:\\(?:[^"'<>\r\n\\=;?#:]+\\)*(?:[^"'<>\r\n\\=;?#:]+?\.[A-Za-z0-9]{1,8}(?=$|[\s"'<>)\]},;:?#])|[^\s"'<>)\]},;?#]+)/g,
      "[redacted-path]"
    )
    .replace(
      /(?:^|[\s([{"'=:;])(\/(?:data|storage|sdcard|mnt|emulated|Users|home|var|tmp|proc|sys|cache)\/(?:[^"'<>\r\n/=;?#:\\]+\/)*(?:[^"'<>\r\n/=;?#:\\]+?\.[A-Za-z0-9]{1,8}(?=$|[\s"'<>)\]},;:?#])|[^\s"'<>)\]},;?#]+))/g,
      (m, p1) => m.replace(p1, "[redacted-path]")
    )
    .replace(/(https?:\/\/[^\s"'<>?#]+)[?#][^\s"'<>]+/gi, "$1?[redacted]")
    .replace(
      /#(?:token|key|secret|auth|session|pose|idea|code|sig|pass|email|user|path|file|uri)=[^\s"'<>)\]},;]*/gi,
      "#[redacted]"
    )
    .replace(/\?[A-Za-z0-9_.-]+=[^\s"'<>)\]},;]*/g, "?[redacted]")
    .replace(/\b[A-Za-z0-9+/=_-]{48,}\b/g, "[redacted-token]");
}

/**
 * Преобразует ошибку в безопасную компактную строку без сырой сериализации вложенных объектов.
 * @param {unknown} error
 * @param {unknown} [lang]
 * @returns {string}
 */
function normalizeErrorMessage(error, lang = "RU") {
  if (error instanceof Error) {
    const code = /** @type {{ code?: unknown }} */ (error).code;
    const prefix =
      typeof code === "string" || typeof code === "number"
        ? `${error.name}[${String(code)}]`
        : error.name;
    const raw = error.message ? `${prefix}: ${error.message}` : prefix;
    return truncateText(
      sanitizeDiagnosticText(raw || "Unknown Error"),
      DIAGNOSTICS_MAX_MESSAGE_LEN
    );
  }
  if (typeof error === "string") {
    const clean = truncateText(sanitizeDiagnosticText(error), DIAGNOSTICS_MAX_MESSAGE_LEN);
    return clean || t("diag.emptyErr", lang);
  }
  if (error && typeof error === "object") {
    const rec = /** @type {Record<string, unknown>} */ (error);
    /** @type {string[]} */
    const parts = [];
    for (const key of SAFE_ERROR_KEYS) {
      const val = rec[key];
      if (typeof val === "string" && val.trim()) {
        const clean = sanitizeDiagnosticText(val.trim());
        if (clean && !parts.includes(clean)) parts.push(clean);
      } else if (typeof val === "number" && Number.isFinite(val)) {
        parts.push(`${key}=${val}`);
      }
    }
    if (parts.length > 0) {
      return truncateText(parts.join(": "), DIAGNOSTICS_MAX_MESSAGE_LEN);
    }
    return t("diag.unknownErr", lang);
  }
  if (error === null || error === undefined) {
    return t("diag.unknownErr", lang);
  }
  return (
    truncateText(sanitizeDiagnosticText(String(error)), DIAGNOSTICS_MAX_MESSAGE_LEN) ||
    t("diag.unknownErr", lang)
  );
}

/**
 * Иммутабельно добавляет ошибку в кольцевой буфер (до `DIAGNOSTICS_MAX_ERRORS`, без подряд идущих дублей).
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
  const message = normalizeErrorMessage(error, lang);
  const ts = Number.isFinite(timestamp) ? timestamp : Date.now();
  const prev = safeEntries[safeEntries.length - 1];
  if (prev && prev.source === cleanSource && prev.message === message) {
    return [...safeEntries.slice(0, -1), { ...prev, timestamp: ts }];
  }
  const combined = [...safeEntries, { timestamp: ts, source: cleanSource, message }];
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
      ? truncateText(sanitizeDiagnosticText(ne.gpuFallbackReason), 80)
      : "";
  const fallback = reason ? `, gpuFallbackReason=${reason}` : "";
  const heavy = ne.heavyModelReady ? "ready" : ne.heavyDownloading ? "downloading" : "on-demand";
  return t("diag.nativeEngine", lang, { stack, delegate, fallback, heavy });
}

/**
 * Собирает опциональные строки нативной телеметрии устройства (модель, Android, GPU, объективы).
 * @param {import("./cameraAdapterTypes.js").NativeCameraEngineDiagnostics | null | undefined} ne
 * @param {unknown} lang
 * @returns {string[]}
 */
function formatNativeDeviceLines(ne, lang) {
  if (!ne || typeof ne !== "object") return [];
  /** @type {string[]} */
  const extra = [];
  if (typeof ne.deviceModel === "string" && ne.deviceModel.trim()) {
    extra.push(t("diag.device", lang, { val: truncateText(ne.deviceModel, 80) }));
  }
  if (typeof ne.androidVersion === "string" && ne.androidVersion.trim()) {
    extra.push(t("diag.android", lang, { val: truncateText(ne.androidVersion, 60) }));
  }
  if (typeof ne.glRenderer === "string" && ne.glRenderer.trim()) {
    extra.push(t("diag.gpu", lang, { val: truncateText(ne.glRenderer, 80) }));
  }
  /** @type {string[]} */
  const lensParts = [];
  if (Array.isArray(ne.availableLenses) && ne.availableLenses.length > 0) {
    lensParts.push(ne.availableLenses.join(" / "));
  }
  if (typeof ne.zoomRange === "string" && ne.zoomRange.trim()) {
    lensParts.push(`(${ne.zoomRange.trim()})`);
  }
  if (ne.cameraCount && typeof ne.cameraCount === "object") {
    const r = Number(ne.cameraCount.rear);
    const f = Number(ne.cameraCount.front);
    if (Number.isFinite(r) || Number.isFinite(f)) {
      lensParts.push(`rear=${Number.isFinite(r) ? r : 0}, front=${Number.isFinite(f) ? f : 0}`);
    }
  }
  if (lensParts.length > 0) {
    extra.push(t("diag.lenses", lang, { val: lensParts.join(" ") }));
  }
  return extra;
}

/**
 * Форматирует компактный читаемый отчёт диагностики для копирования в буфер обмена (`RU | EN`).
 * @param {DiagnosticsSnapshot} snapshot
 * @param {unknown} [lang]
 * @returns {string}
 */
export function formatDiagnosticsReport(snapshot, lang = "RU") {
  const ne =
    snapshot.nativeEngine && typeof snapshot.nativeEngine === "object"
      ? snapshot.nativeEngine
      : null;
  const nativeVer =
    ne && typeof ne.appVersionName === "string" && ne.appVersionName.trim()
      ? `Pozy v${ne.appVersionName.trim()}${
          typeof ne.appVersionCode === "number" && ne.appVersionCode > 0
            ? ` (${ne.appVersionCode})`
            : ""
        }`
      : "";
  const appVersion = nativeVer || snapshot.appVersion || APP_VERSION;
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
  const nativeEngineLine = ne ? formatNativeEngineLine(ne, lang) : "";
  const nativeDeviceLines = formatNativeDeviceLines(ne, lang);
  const errors = Array.isArray(snapshot.errors)
    ? snapshot.errors.slice(-DIAGNOSTICS_MAX_ERRORS)
    : [];

  const lines = [
    t("diag.header", lang, { app: appVersion }),
    t("diag.build", lang, { app: appVersion, cache: cacheName }),
    t("diag.platform", lang, { val: platform }),
    ...nativeDeviceLines,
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
      const safeMsg = truncateText(
        sanitizeDiagnosticText(entry.message),
        DIAGNOSTICS_MAX_MESSAGE_LEN
      );
      lines.push(`${index + 1}. [${iso}] (${entry.source}) ${safeMsg}`);
    });
  }

  return lines.join("\n");
}
