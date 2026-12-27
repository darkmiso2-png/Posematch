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
 * @param {{ mirrored?: boolean }} [options]
 * @returns {string}
 */
export function encodePoseToQrPayload(pose, options = {}) {
  if (!isSkeletonTrackingMode(pose)) {
    throw new Error("QR-код доступен только для поз в режиме «Скелет».");
  }
  if (!pose || !Array.isArray(pose.landmarks) || pose.landmarks.length !== TOTAL_LANDMARKS) {
    throw new Error("Некорректные данные позы для кодирования в QR.");
  }
  if (countActiveSegments(pose.landmarks) < MIN_QR_ACTIVE_SEGMENTS) {
    throw new Error("В позе слишком мало активных точек скелета для QR-кода.");
  }

  const framing = resolveFramingForCodec(pose);
  const flags =
    (CODE_BY_FRAMING[framing] & FLAG_FRAMING_MASK) | (options.mirrored ? FLAG_MIRRORED_BIT : 0);
  const nameBytes = encodeBoundedPoseName(pose.name);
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
 * @returns {{ ok: true, pose: import("./types.js").PoseReference, mirrored: boolean } | { ok: false, error: string }}
 */
export function decodePoseFromQrPayload(raw) {
  if (typeof raw !== "string") {
    return { ok: false, error: "Ссылка позы пустая или повреждена." };
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith(QR_POSE_VERSION_PREFIX)) {
    return { ok: false, error: "Неподдерживаемая версия ссылки позы." };
  }

  const encoded = trimmed.slice(QR_POSE_VERSION_PREFIX.length);
  if (encoded.length < QR_V1_MIN_B64URL_LEN || encoded.length > QR_V1_MAX_B64URL_LEN) {
    return { ok: false, error: "Ссылка позы обрезана или повреждена." };
  }

  const buf = base64UrlToBytes(encoded);
  if (!buf || buf.length < QR_HEADER_BYTES + QR_LANDMARKS_BYTES) {
    return { ok: false, error: "Ссылка позы обрезана или повреждена." };
  }

  if (buf[0] !== QR_BINARY_VERSION) {
    return { ok: false, error: "Неподдерживаемая бинарная версия позы." };
  }

  const flags = buf[1];
  if ((flags & FLAG_RESERVED_MASK) !== 0) {
    return { ok: false, error: "Некорректные флаги в ссылке позы." };
  }

  const framingCode = flags & FLAG_FRAMING_MASK;
  if (framingCode >= FRAMING_BY_CODE.length) {
    return { ok: false, error: "Некорректное кадрирование в ссылке позы." };
  }
  const framing = FRAMING_BY_CODE[framingCode];
  const mirrored = Boolean(flags & FLAG_MIRRORED_BIT);

  const nameByteLen = buf[2];
  if (buf.length !== QR_HEADER_BYTES + nameByteLen + QR_LANDMARKS_BYTES) {
    return { ok: false, error: "Неверная длина данных в ссылке позы." };
  }

  const decodedName = decodeUtf8BytesStrict(
    buf.subarray(QR_HEADER_BYTES, QR_HEADER_BYTES + nameByteLen)
  );
  if (decodedName === null) {
    return { ok: false, error: "Повреждённая кодировка названия позы." };
  }
  const name = sanitizeUserText(decodedName, CUSTOM_POSE_TITLE_MAX_LENGTH) || "Поза из QR";

  const landmarks = unpackQrLandmarks(buf, QR_HEADER_BYTES + nameByteLen);
  if (countActiveSegments(landmarks) < MIN_QR_ACTIVE_SEGMENTS) {
    return { ok: false, error: "В QR-позе слишком мало активных точек скелета." };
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
 * @param {{ mirrored?: boolean }} [options]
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
  if (typeof urlOrSearchOrHash !== "string" || !urlOrSearchOrHash.trim()) return null;
  const input = urlOrSearchOrHash.trim();

  /** @param {string} rawParams */
  const readFromParams = (rawParams) => {
    const cleaned = rawParams.replace(/^[#?]+/, "");
    if (!cleaned) return null;
    const val = new URLSearchParams(cleaned).get(QR_POSE_PARAM);
    return val !== null ? val : null;
  };

  if (input.startsWith("#") || input.startsWith("?")) return readFromParams(input);

  try {
    const parsed = new URL(input);
    return readFromParams(parsed.hash) ?? readFromParams(parsed.search);
  } catch {
    const hashIdx = input.indexOf("#");
    const fromHash = hashIdx >= 0 ? readFromParams(input.slice(hashIdx)) : null;
    if (fromHash !== null) return fromHash;
    const qIdx = input.indexOf("?");
    if (qIdx < 0) return null;
    const end = hashIdx > qIdx ? hashIdx : input.length;
    return readFromParams(input.slice(qIdx, end));
  }
}

/**
 * Удаляет параметр `pose` из query и hash URL для безопасного `history.replaceState`.
 * @param {string} urlString
 * @returns {string}
 */
export function stripPoseParamFromUrl(urlString) {
  try {
    const parsed = new URL(urlString);
    parsed.searchParams.delete(QR_POSE_PARAM);
    if (parsed.hash && parsed.hash.slice(1).includes(`${QR_POSE_PARAM}=`)) {
      const hashParams = new URLSearchParams(parsed.hash.slice(1));
      hashParams.delete(QR_POSE_PARAM);
      const nextHash = hashParams.toString();
      parsed.hash = nextHash ? `#${nextHash}` : "";
    }
    return parsed.toString();
  } catch {
    return urlString.split("#")[0];
  }
}

/**
 * Строит прямую ссылку на каталожную позу «Идей» вида `<origin><path>#idea=<poseId>`.
 * @param {string} poseId
 * @param {string} baseUrl
 * @returns {string}
 */
export function buildIdeaPoseShareUrl(poseId, baseUrl) {
  const cleanId = typeof poseId === "string" ? poseId.trim() : "";
  if (!IDEA_POSE_ID_RE.test(cleanId)) {
    throw new Error("Некорректный идентификатор позы каталога.");
  }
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
  if (typeof urlOrSearchOrHash !== "string" || !urlOrSearchOrHash.trim()) return null;
  const input = urlOrSearchOrHash.trim();

  /** @param {string} rawParams */
  const readFromParams = (rawParams) => {
    const cleaned = rawParams.replace(/^[#?]+/, "");
    if (!cleaned) return null;
    const val = new URLSearchParams(cleaned).get(QR_IDEA_PARAM);
    if (val === null) return null;
    const trimmed = val.trim();
    return IDEA_POSE_ID_RE.test(trimmed) ? trimmed : null;
  };

  if (input.startsWith("#") || input.startsWith("?")) return readFromParams(input);
  try {
    const parsed = new URL(input);
    return readFromParams(parsed.hash) ?? readFromParams(parsed.search);
  } catch {
    const hashIdx = input.indexOf("#");
    const fromHash = hashIdx >= 0 ? readFromParams(input.slice(hashIdx)) : null;
    if (fromHash !== null) return fromHash;
    const qIdx = input.indexOf("?");
    if (qIdx < 0) return null;
    const end = hashIdx > qIdx ? hashIdx : input.length;
    return readFromParams(input.slice(qIdx, end));
  }
}

/**
 * Удаляет параметр `idea` из query и hash URL для безопасного `history.replaceState`.
 * @param {string} urlString
 * @returns {string}
 */
export function stripIdeaParamFromUrl(urlString) {
  try {
    const parsed = new URL(urlString);
    parsed.searchParams.delete(QR_IDEA_PARAM);
    if (parsed.hash && parsed.hash.length > 1) {
      const hashParams = new URLSearchParams(parsed.hash.slice(1));
      if (hashParams.has(QR_IDEA_PARAM)) {
        hashParams.delete(QR_IDEA_PARAM);
        const nextHash = hashParams.toString();
        parsed.hash = nextHash ? `#${nextHash}` : "";
      }
    }
    return parsed.toString();
  } catch {
    return urlString.split("#")[0];
  }
}
