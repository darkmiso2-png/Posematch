import { CUSTOM_POSE_TITLE_MAX_LENGTH, FRAMING_LABELS, TOTAL_LANDMARKS } from "./constants.js";
import { clamp, cloneLandmarks } from "./poseMath.js";

const QR_POSE_PARAM = "pose";
const QR_POSE_VERSION_PREFIX = "v1.";

const BINARY_VERSION = 1;
const HEADER_BYTES = 3;
const BYTES_PER_LANDMARK = 5;
const LANDMARKS_BYTES = TOTAL_LANDMARKS * BYTES_PER_LANDMARK;
const MAX_NAME_BYTES = 255;

const FLAG_FRAMING_MASK = 0x03;
const FLAG_MIRRORED_BIT = 0x04;
const FLAG_RESERVED_MASK = 0xf8;

const B64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64URL_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < B64URL_ALPHABET.length; i += 1) {
  B64URL_LOOKUP[B64URL_ALPHABET.charCodeAt(i)] = i;
}

/** @type {readonly import("./types.js").PoseFraming[]} */
const FRAMING_BY_CODE = ["full", "waist", "closeup"];

/** @type {Readonly<Record<import("./types.js").PoseFraming, number>>} */
const CODE_BY_FRAMING = { full: 0, waist: 1, closeup: 2 };

/** @type {Readonly<Record<import("./types.js").PoseFraming, import("./types.js").PresetCategory>>} */
const CATEGORY_BY_FRAMING = { full: "fullbody", waist: "portrait", closeup: "portrait" };

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

/**
 * Кодирует Uint8Array в строку base64url без padding (DOM-free).
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function bytesToBase64Url(bytes) {
  let out = "";
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < len;
    const has2 = i + 2 < len;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += B64URL_ALPHABET[(triple >>> 18) & 0x3f];
    out += B64URL_ALPHABET[(triple >>> 12) & 0x3f];
    if (has1) out += B64URL_ALPHABET[(triple >>> 6) & 0x3f];
    if (has2) out += B64URL_ALPHABET[triple & 0x3f];
  }
  return out;
}

/**
 * Декодирует строку base64url (без padding) в Uint8Array с жёсткой валидацией (DOM-free).
 * @param {string} raw
 * @returns {Uint8Array | null}
 */
export function base64UrlToBytes(raw) {
  if (typeof raw !== "string" || raw.length === 0) return null;
  if (raw.length % 4 === 1) return null;

  const byteLen = Math.floor((raw.length * 3) / 4);
  const out = new Uint8Array(byteLen);
  let outIdx = 0;

  for (let i = 0; i < raw.length; i += 4) {
    const c0 = raw.charCodeAt(i);
    const c1 = raw.charCodeAt(i + 1);
    const v0 = c0 < 128 ? B64URL_LOOKUP[c0] : -1;
    const v1 = c1 < 128 ? B64URL_LOOKUP[c1] : -1;
    if (v0 < 0 || v1 < 0) return null;

    const has2 = i + 2 < raw.length;
    const has3 = i + 3 < raw.length;
    const c2 = has2 ? raw.charCodeAt(i + 2) : 0;
    const c3 = has3 ? raw.charCodeAt(i + 3) : 0;
    const v2 = has2 ? (c2 < 128 ? B64URL_LOOKUP[c2] : -1) : 0;
    const v3 = has3 ? (c3 < 128 ? B64URL_LOOKUP[c3] : -1) : 0;
    if (v2 < 0 || v3 < 0) return null;

    if (!has2 && (v1 & 0x0f) !== 0) return null;
    if (has2 && !has3 && (v2 & 0x03) !== 0) return null;

    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out[outIdx++] = (triple >>> 16) & 0xff;
    if (has2) out[outIdx++] = (triple >>> 8) & 0xff;
    if (has3) out[outIdx++] = triple & 0xff;
  }
  return out;
}

/**
 * Обрезает имя позы по символам и гарантирует UTF-8 длину <= 255 байт.
 * @param {string} name
 * @returns {Uint8Array}
 */
function encodeBoundedPoseName(name) {
  const trimmed = (typeof name === "string" ? name.trim() : "").slice(
    0,
    CUSTOM_POSE_TITLE_MAX_LENGTH
  );
  const safeName = trimmed || "Поза";
  let bytes = utf8Encoder.encode(safeName);
  if (bytes.length <= MAX_NAME_BYTES) return bytes;

  const chars = Array.from(safeName);
  let acc = "";
  for (const ch of chars) {
    const next = utf8Encoder.encode(acc + ch);
    if (next.length > MAX_NAME_BYTES) break;
    acc += ch;
    bytes = next;
  }
  return bytes;
}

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
  if (!pose || !Array.isArray(pose.landmarks) || pose.landmarks.length !== TOTAL_LANDMARKS) {
    throw new Error("Некорректные данные позы для кодирования в QR.");
  }

  const framing = resolveFramingForCodec(pose);
  const flags =
    (CODE_BY_FRAMING[framing] & FLAG_FRAMING_MASK) | (options.mirrored ? FLAG_MIRRORED_BIT : 0);
  const nameBytes = encodeBoundedPoseName(pose.name);
  const buf = new Uint8Array(HEADER_BYTES + nameBytes.length + LANDMARKS_BYTES);

  buf[0] = BINARY_VERSION;
  buf[1] = flags;
  buf[2] = nameBytes.length;
  buf.set(nameBytes, HEADER_BYTES);

  let offset = HEADER_BYTES + nameBytes.length;
  for (let i = 0; i < TOTAL_LANDMARKS; i += 1) {
    const pt = pose.landmarks[i];
    const xRaw = typeof pt?.x === "number" && Number.isFinite(pt.x) ? clamp(pt.x, 0, 1) : 0.5;
    const yRaw = typeof pt?.y === "number" && Number.isFinite(pt.y) ? clamp(pt.y, 0, 1) : 0.5;
    const vRaw =
      typeof pt?.visibility === "number" && Number.isFinite(pt.visibility)
        ? clamp(pt.visibility, 0, 1)
        : 1;

    const qx = Math.round(xRaw * 65535);
    const qy = Math.round(yRaw * 65535);
    const qv = Math.round(vRaw * 255);

    buf[offset++] = (qx >>> 8) & 0xff;
    buf[offset++] = qx & 0xff;
    buf[offset++] = (qy >>> 8) & 0xff;
    buf[offset++] = qy & 0xff;
    buf[offset++] = qv & 0xff;
  }

  return `${QR_POSE_VERSION_PREFIX}${bytesToBase64Url(buf)}`;
}

/**
 * Декодирует и валидирует QR-payload позы (`v1.<base64url>`).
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
  const buf = base64UrlToBytes(encoded);
  if (!buf || buf.length < HEADER_BYTES + LANDMARKS_BYTES) {
    return { ok: false, error: "Ссылка позы обрезана или повреждена." };
  }

  if (buf[0] !== BINARY_VERSION) {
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
  if (buf.length !== HEADER_BYTES + nameByteLen + LANDMARKS_BYTES) {
    return { ok: false, error: "Неверная длина данных в ссылке позы." };
  }

  let decodedName = "";
  try {
    decodedName = utf8Decoder.decode(buf.subarray(HEADER_BYTES, HEADER_BYTES + nameByteLen));
  } catch {
    return { ok: false, error: "Повреждённая кодировка названия позы." };
  }
  const name = decodedName.trim().slice(0, CUSTOM_POSE_TITLE_MAX_LENGTH) || "Поза из QR";

  /** @type {import("./types.js").JointPoint[]} */
  const landmarks = [];
  let offset = HEADER_BYTES + nameByteLen;
  for (let i = 0; i < TOTAL_LANDMARKS; i += 1) {
    const qx = (buf[offset++] << 8) | buf[offset++];
    const qy = (buf[offset++] << 8) | buf[offset++];
    const qv = buf[offset++];
    landmarks.push({
      x: clamp(qx / 65535, 0, 1),
      y: clamp(qy / 65535, 0, 1),
      z: 0,
      visibility: clamp(qv / 255, 0, 1)
    });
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
    createdAt: now
  };

  return { ok: true, pose, mirrored };
}

/**
 * Строит компактную share-ссылку вида `<origin><path>#pose=v1.<base64url>`.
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
    url.searchParams.delete(QR_POSE_PARAM);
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
