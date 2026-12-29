import { countActiveSegments } from "./calibrationLogic.js";
import { CUSTOM_POSE_TITLE_MAX_LENGTH, FRAMING_LABELS, TOTAL_LANDMARKS } from "./constants.js";
import { cloneLandmarks } from "./poseMath.js";
import {
  QR_BINARY_VERSION,
  QR_HEADER_BYTES,
  QR_LANDMARKS_BYTES,
  QR_V1_MAX_B64URL_LEN,
  QR_V1_MIN_B64URL_LEN,
  base64UrlToBytes,
  bytesToBase64Url,
  decodeUtf8BytesStrict,
  encodeBoundedPoseName,
  packQrLandmarks,
  unpackQrLandmarks
} from "./poseQrBinary.js";
import { extractUrlParamValue, getPoseQrError, stripUrlParamValue } from "./poseQrErrors.js";
import { sanitizeUserText } from "./poseSanitizer.js";
import { isSkeletonTrackingMode } from "./trackingModeLogic.js";

export { base64UrlToBytes, bytesToBase64Url };

const QR_POSE_PARAM = "pose";
const QR_IDEA_PARAM = "idea";
const IDEA_POSE_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const QR_POSE_VERSION_PREFIX = "v1.";
const MIN_QR_ACTIVE_SEGMENTS = 2;

const FLAG_FRAMING_MASK = 0x03;
const FLAG_MIRRORED_BIT = 0x04;
const FLAG_RESERVED_MASK = 0xf8;

/** @type {readonly import("./types.js").PoseFraming[]} */
const FRAMING_BY_CODE = ["full", "waist", "closeup"];

/** @type {Readonly<Record<import("./types.js").PoseFraming, number>>} */
const CODE_BY_FRAMING = { full: 0, waist: 1, closeup: 2 };

/** @type {Readonly<Record<import("./types.js").PoseFraming, import("./types.js").PresetCategory>>} */
const CATEGORY_BY_FRAMING = { full: "fullbody", waist: "portrait", closeup: "portrait" };

/**
 * @param {import("./types.js").PoseReference} pose
 * @returns {import("./types.js").PoseFraming}
 */
function resolveFramingForCodec(pose) {
  if (pose.framing === "full" || pose.framing === "waist" || pose.framing === "closeup") {
    return pose.framing;
  }
  return pose.category === "portrait" ? "waist" : "full";
}

/**
 * Кодирует позу (только имя, кадрирование, зеркало и 33 точки скелета, БЕЗ фото)
 * в компактную версионированную строку `v1.<base64url>`.
 * @param {import("./types.js").PoseReference} pose
 * @param {{ mirrored?: boolean, lang?: unknown }} [options]
 * @returns {string}
 */
export function encodePoseToQrPayload(pose, options = {}) {
  const lang = options.lang ?? "RU";
  if (!isSkeletonTrackingMode(pose)) throw new Error(getPoseQrError("skeletonOnly", lang));
  if (!pose || !Array.isArray(pose.landmarks) || pose.landmarks.length !== TOTAL_LANDMARKS) {
    throw new Error(getPoseQrError("invalidPoseData", lang));
  }
  if (countActiveSegments(pose.landmarks) < MIN_QR_ACTIVE_SEGMENTS) {
    throw new Error(getPoseQrError("tooFewEncode", lang));
  }

  const framing = resolveFramingForCodec(pose);
  const flags =
    (CODE_BY_FRAMING[framing] & FLAG_FRAMING_MASK) | (options.mirrored ? FLAG_MIRRORED_BIT : 0);
  const nameBytes = encodeBoundedPoseName(pose.name, lang);
  const buf = new Uint8Array(QR_HEADER_BYTES + nameBytes.length + QR_LANDMARKS_BYTES);

  buf[0] = QR_BINARY_VERSION;
  buf[1] = flags;
  buf[2] = nameBytes.length;
  buf.set(nameBytes, QR_HEADER_BYTES);
  packQrLandmarks(pose.landmarks, buf, QR_HEADER_BYTES + nameBytes.length);

  return `${QR_POSE_VERSION_PREFIX}${bytesToBase64Url(buf)}`;
}

/**
 * Декодирует и валидирует QR-payload позы (`v1.<base64url>`).
 * Отсекает oversized payload за O(1) до аллокации буфера и вырожденные скелеты (`< 2` сегментов).
 * Не выбрасывает необработанных исключений.
 * @param {unknown} raw
 * @param {unknown} [lang]
 * @returns {{ ok: true, pose: import("./types.js").PoseReference, mirrored: boolean } | { ok: false, error: string }}
 */
export function decodePoseFromQrPayload(raw, lang = "RU") {
  if (typeof raw !== "string") return { ok: false, error: getPoseQrError("emptyPayload", lang) };
  const trimmed = raw.trim();
  if (!trimmed.startsWith(QR_POSE_VERSION_PREFIX)) {
    return { ok: false, error: getPoseQrError("unsupportedVersion", lang) };
  }

  const encoded = trimmed.slice(QR_POSE_VERSION_PREFIX.length);
  if (encoded.length < QR_V1_MIN_B64URL_LEN || encoded.length > QR_V1_MAX_B64URL_LEN) {
    return { ok: false, error: getPoseQrError("truncatedPayload", lang) };
  }

  const buf = base64UrlToBytes(encoded);
  if (!buf || buf.length < QR_HEADER_BYTES + QR_LANDMARKS_BYTES) {
    return { ok: false, error: getPoseQrError("truncatedPayload", lang) };
  }
  if (buf[0] !== QR_BINARY_VERSION) {
    return { ok: false, error: getPoseQrError("unsupportedBinary", lang) };
  }

  const flags = buf[1];
  if ((flags & FLAG_RESERVED_MASK) !== 0) {
    return { ok: false, error: getPoseQrError("invalidFlags", lang) };
  }

  const framingCode = flags & FLAG_FRAMING_MASK;
  if (framingCode >= FRAMING_BY_CODE.length) {
    return { ok: false, error: getPoseQrError("invalidFraming", lang) };
  }
  const framing = FRAMING_BY_CODE[framingCode];
  const mirrored = Boolean(flags & FLAG_MIRRORED_BIT);

  const nameByteLen = buf[2];
  if (buf.length !== QR_HEADER_BYTES + nameByteLen + QR_LANDMARKS_BYTES) {
    return { ok: false, error: getPoseQrError("invalidLength", lang) };
  }

  const decodedName = decodeUtf8BytesStrict(
    buf.subarray(QR_HEADER_BYTES, QR_HEADER_BYTES + nameByteLen)
  );
  if (decodedName === null) return { ok: false, error: getPoseQrError("invalidUtf8", lang) };
  const name =
    sanitizeUserText(decodedName, CUSTOM_POSE_TITLE_MAX_LENGTH) ||
    getPoseQrError("defaultPoseName", lang);

  const landmarks = unpackQrLandmarks(buf, QR_HEADER_BYTES + nameByteLen);
  if (countActiveSegments(landmarks) < MIN_QR_ACTIVE_SEGMENTS) {
    return { ok: false, error: getPoseQrError("tooFewDecode", lang) };
  }

  const now = Date.now();
  /** @type {import("./types.js").PoseReference} */
  const pose = {
    id: `qr-${now}-${Math.floor(Math.random() * 10000)}`,
    name,
    source: "custom",
    category: CATEGORY_BY_FRAMING[framing],
    framing,
    framingLabel: FRAMING_LABELS[framing],
    favorite: false,
    isCustom: true,
    imageDataUrl: "",
    aspect: 0.75,
    landmarks,
    autoLandmarks: cloneLandmarks(landmarks),
    autoDetected: true,
    trackingMode: "skeleton",
    createdAt: now
  };

  return { ok: true, pose, mirrored };
}

/**
 * Строит компактную share-ссылку вида `<origin><path>#pose=v1.<base64url>` без посторонних query-параметров.
 * @param {import("./types.js").PoseReference} pose
 * @param {string} baseUrl
 * @param {{ mirrored?: boolean, lang?: unknown }} [options]
 * @returns {string}
 */
export function buildPoseShareUrl(pose, baseUrl, options = {}) {
  const payload = encodePoseToQrPayload(pose, options);
  const safeBase =
    typeof baseUrl === "string" && baseUrl.trim() ? baseUrl.trim() : "https://pozy.app/";
  try {
    const url = new URL(safeBase);
    url.search = "";
    url.hash = `${QR_POSE_PARAM}=${payload}`;
    return url.toString();
  } catch {
    const clean = safeBase.split("#")[0].split("?")[0] || "https://pozy.app/";
    return `${clean}#${QR_POSE_PARAM}=${payload}`;
  }
}

/**
 * Извлекает значение параметра `pose` из полного URL, `location.hash` или `location.search`.
 * @param {string} urlOrSearchOrHash
 * @returns {string | null}
 */
export function extractPosePayloadFromUrl(urlOrSearchOrHash) {
  return extractUrlParamValue(urlOrSearchOrHash, QR_POSE_PARAM);
}

/**
 * Удаляет параметр `pose` из query и hash URL для безопасного `history.replaceState`.
 * @param {string} urlString
 * @returns {string}
 */
export function stripPoseParamFromUrl(urlString) {
  return stripUrlParamValue(urlString, QR_POSE_PARAM);
}

/**
 * Строит прямую ссылку на каталожную позу «Идей» вида `<origin><path>#idea=<poseId>`.
 * @param {string} poseId
 * @param {string} baseUrl
 * @param {unknown} [lang]
 * @returns {string}
 */
export function buildIdeaPoseShareUrl(poseId, baseUrl, lang = "RU") {
  const cleanId = typeof poseId === "string" ? poseId.trim() : "";
  if (!IDEA_POSE_ID_RE.test(cleanId)) throw new Error(getPoseQrError("invalidIdeaId", lang));
  const safeBase =
    typeof baseUrl === "string" && baseUrl.trim() ? baseUrl.trim() : "https://pozy.app/";
  try {
    const url = new URL(safeBase);
    url.search = "";
    url.hash = `${QR_IDEA_PARAM}=${encodeURIComponent(cleanId)}`;
    return url.toString();
  } catch {
    const clean = safeBase.split("#")[0].split("?")[0] || "https://pozy.app/";
    return `${clean}#${QR_IDEA_PARAM}=${encodeURIComponent(cleanId)}`;
  }
}

/**
 * Извлекает и валидирует идентификатор позы каталога (`idea`) из URL, `hash` или `search`.
 * @param {string} urlOrSearchOrHash
 * @returns {string | null}
 */
export function extractIdeaPoseIdFromUrl(urlOrSearchOrHash) {
  const raw = extractUrlParamValue(urlOrSearchOrHash, QR_IDEA_PARAM);
  if (raw === null) return null;
  const trimmed = raw.trim();
  return IDEA_POSE_ID_RE.test(trimmed) ? trimmed : null;
}

/**
 * Удаляет параметр `idea` из query и hash URL для безопасного `history.replaceState`.
 * @param {string} urlString
 * @returns {string}
 */
export function stripIdeaParamFromUrl(urlString) {
  return stripUrlParamValue(urlString, QR_IDEA_PARAM);
}
