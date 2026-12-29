import { CUSTOM_POSE_TITLE_MAX_LENGTH, TOTAL_LANDMARKS } from "./constants.js";
import { t } from "./i18n.js";
import { clamp } from "./poseMath.js";
import { sanitizeUserText } from "./poseSanitizer.js";

export const QR_BINARY_VERSION = 1;
export const QR_HEADER_BYTES = 3;
const BYTES_PER_LANDMARK = 5;
export const QR_LANDMARKS_BYTES = TOTAL_LANDMARKS * BYTES_PER_LANDMARK;
const MAX_NAME_BYTES = 255;

export const QR_V1_MIN_B64URL_LEN = Math.ceil(((QR_HEADER_BYTES + QR_LANDMARKS_BYTES) * 4) / 3);
export const QR_V1_MAX_B64URL_LEN = Math.ceil(
  ((QR_HEADER_BYTES + MAX_NAME_BYTES + QR_LANDMARKS_BYTES) * 4) / 3
);

const B64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64URL_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < B64URL_ALPHABET.length; i += 1) {
  B64URL_LOOKUP[B64URL_ALPHABET.charCodeAt(i)] = i;
}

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
 * Очищает и обрезает имя позы по символам, гарантируя UTF-8 длину <= 255 байт.
 * @param {string} name
 * @param {unknown} [lang]
 * @returns {Uint8Array}
 */
export function encodeBoundedPoseName(name, lang = "RU") {
  const safeName =
    sanitizeUserText(name, CUSTOM_POSE_TITLE_MAX_LENGTH) || t("qr.fallbackName", lang);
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
 * Строго декодирует UTF-8 байты (с fatal-режимом без молчаливых replacement-символов).
 * @param {Uint8Array} bytes
 * @returns {string | null}
 */
export function decodeUtf8BytesStrict(bytes) {
  try {
    return utf8Decoder.decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Квантизирует 33 точки скелета в бинарный буфер (зажим в `[0, 1]` выполняется строго здесь).
 * @param {readonly import("./types.js").JointPoint[]} landmarks
 * @param {Uint8Array} buf
 * @param {number} startOffset
 */
export function packQrLandmarks(landmarks, buf, startOffset) {
  let offset = startOffset;
  for (let i = 0; i < TOTAL_LANDMARKS; i += 1) {
    const pt = landmarks[i];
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
}

/**
 * Распаковывает 33 квантизированные точки скелета из бинарного буфера.
 * @param {Uint8Array} buf
 * @param {number} startOffset
 * @returns {import("./types.js").JointPoint[]}
 */
export function unpackQrLandmarks(buf, startOffset) {
  /** @type {import("./types.js").JointPoint[]} */
  const landmarks = [];
  let offset = startOffset;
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
  return landmarks;
}
