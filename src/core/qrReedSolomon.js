/**
 * Таблицы ISO/IEC 18004 (версии 1..18, уровни коррекции L и M),
 * математика GF(256) Reed-Solomon и многогрупповое чередование блоков.
 * DOM-free модуль без внешних зависимостей.
 */

/** @typedef {"L" | "M"} QrErrorCorrectionLevel */

/**
 * @typedef {Object} QrVersionSpec
 * @property {number} version
 * @property {number} ecCodewordsPerBlock
 * @property {number} g1Blocks
 * @property {number} g1DataCw
 * @property {number} g2Blocks
 * @property {number} g2DataCw
 * @property {number} totalDataCw
 */

const MAX_QR_VERSION = 18;

/** @type {readonly (readonly number[])[]} */
export const ALIGNMENT_CENTERS = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
  [6, 30, 54, 78],
  [6, 30, 56, 82]
];

/**
 * [ecCwPerBlock, g1Blocks, g1DataCw, g2Blocks, g2DataCw] для версий 1..18.
 * @type {Readonly<Record<QrErrorCorrectionLevel, readonly (readonly [number, number, number, number, number])[]>>}
 */
const EC_TABLE = {
  L: [
    [0, 0, 0, 0, 0],
    [7, 1, 19, 0, 0],
    [10, 1, 34, 0, 0],
    [15, 1, 55, 0, 0],
    [20, 1, 80, 0, 0],
    [26, 1, 108, 0, 0],
    [18, 2, 68, 0, 0],
    [20, 2, 78, 0, 0],
    [24, 2, 97, 0, 0],
    [30, 2, 116, 0, 0],
    [18, 2, 68, 2, 69],
    [20, 4, 81, 0, 0],
    [24, 2, 92, 2, 93],
    [26, 4, 107, 0, 0],
    [30, 3, 115, 1, 116],
    [22, 5, 87, 1, 88],
    [24, 5, 98, 1, 99],
    [28, 1, 107, 5, 108],
    [30, 5, 120, 1, 121]
  ],
  M: [
    [0, 0, 0, 0, 0],
    [10, 1, 16, 0, 0],
    [16, 1, 28, 0, 0],
    [26, 1, 44, 0, 0],
    [18, 2, 32, 0, 0],
    [24, 2, 43, 0, 0],
    [16, 4, 27, 0, 0],
    [18, 4, 31, 0, 0],
    [22, 2, 38, 2, 39],
    [22, 3, 36, 2, 37],
    [26, 4, 43, 1, 44],
    [30, 1, 50, 4, 51],
    [22, 6, 36, 2, 37],
    [22, 8, 37, 1, 38],
    [24, 4, 40, 5, 41],
    [24, 5, 41, 5, 42],
    [28, 7, 45, 3, 46],
    [28, 10, 46, 1, 47],
    [26, 9, 43, 4, 44]
  ]
};

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
}

/** @param {number} a @param {number} b @returns {number} */
function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

/** @param {number} degree @returns {Uint8Array} */
function buildRsGenerator(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly.subarray(1);
}

/**
 * Вычисляет `ecLen` байт коррекции ошибок Reed-Solomon для блока данных.
 * @param {Uint8Array} data
 * @param {number} ecLen
 * @returns {Uint8Array}
 */
function computeReedSolomonEc(data, ecLen) {
  const gen = buildRsGenerator(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecLen - 1; j += 1) rem[j] = rem[j + 1];
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j += 1) rem[j] ^= gfMul(gen[j], factor);
    }
  }
  return rem;
}

/**
 * Возвращает спецификацию версии QR для заданного уровня коррекции.
 * @param {number} version
 * @param {QrErrorCorrectionLevel} ecLevel
 * @returns {QrVersionSpec}
 */
export function getQrVersionSpec(version, ecLevel) {
  const row = EC_TABLE[ecLevel][version];
  const [ecCodewordsPerBlock, g1Blocks, g1DataCw, g2Blocks, g2DataCw] = row;
  return {
    version,
    ecCodewordsPerBlock,
    g1Blocks,
    g1DataCw,
    g2Blocks,
    g2DataCw,
    totalDataCw: g1Blocks * g1DataCw + g2Blocks * g2DataCw
  };
}

/**
 * Подбирает минимальную версию QR (1..18) для заданной длины байтов в byte-mode.
 * @param {number} byteLength
 * @param {QrErrorCorrectionLevel} ecLevel
 * @returns {QrVersionSpec}
 */
export function selectQrVersion(byteLength, ecLevel) {
  for (let v = 1; v <= MAX_QR_VERSION; v += 1) {
    const spec = getQrVersionSpec(v, ecLevel);
    const countBits = v <= 9 ? 8 : 16;
    const totalBitsNeeded = 4 + countBits + byteLength * 8;
    if (totalBitsNeeded <= spec.totalDataCw * 8) {
      return spec;
    }
  }
  throw new Error(`QR payload exceeds max capacity (${byteLength} bytes, EC ${ecLevel}).`);
}

/**
 * Кодирует байты в поток data codewords (byte-mode + terminator + pad bytes 0xEC/0x11).
 * @param {Uint8Array} bytes
 * @param {QrVersionSpec} spec
 * @returns {Uint8Array}
 */
export function encodeByteModeCodewords(bytes, spec) {
  const totalBits = spec.totalDataCw * 8;
  const out = new Uint8Array(spec.totalDataCw);
  let bitPos = 0;

  /** @param {number} value @param {number} len */
  const pushBits = (value, len) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      if ((value >>> i) & 1) {
        out[bitPos >>> 3] |= 1 << (7 - (bitPos & 7));
      }
      bitPos += 1;
    }
  };

  pushBits(0x4, 4);
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i += 1) pushBits(bytes[i], 8);

  bitPos += Math.min(4, totalBits - bitPos);
  bitPos += (8 - (bitPos & 7)) & 7;

  let byteIdx = bitPos >>> 3;
  let padToggle = 0;
  while (byteIdx < spec.totalDataCw) {
    out[byteIdx++] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
  }
  return out;
}

/**
 * Разбивает поток data codewords на Group 1 и Group 2, считает RS EC и чередует блоки.
 * @param {Uint8Array} dataCw
 * @param {QrVersionSpec} spec
 * @returns {Uint8Array}
 */
export function buildInterleavedCodewords(dataCw, spec) {
  /** @type {Uint8Array[]} */
  const dataBlocks = [];
  /** @type {Uint8Array[]} */
  const ecBlocks = [];
  let offset = 0;

  for (let i = 0; i < spec.g1Blocks; i += 1) {
    const block = dataCw.subarray(offset, offset + spec.g1DataCw);
    offset += spec.g1DataCw;
    dataBlocks.push(block);
    ecBlocks.push(computeReedSolomonEc(block, spec.ecCodewordsPerBlock));
  }
  for (let i = 0; i < spec.g2Blocks; i += 1) {
    const block = dataCw.subarray(offset, offset + spec.g2DataCw);
    offset += spec.g2DataCw;
    dataBlocks.push(block);
    ecBlocks.push(computeReedSolomonEc(block, spec.ecCodewordsPerBlock));
  }

  const totalBlocks = dataBlocks.length;
  const maxDataCw = Math.max(spec.g1DataCw, spec.g2DataCw);
  const interleaved = new Uint8Array(spec.totalDataCw + totalBlocks * spec.ecCodewordsPerBlock);
  let outIdx = 0;

  for (let i = 0; i < maxDataCw; i += 1) {
    for (let b = 0; b < totalBlocks; b += 1) {
      if (i < dataBlocks[b].length) interleaved[outIdx++] = dataBlocks[b][i];
    }
  }
  for (let i = 0; i < spec.ecCodewordsPerBlock; i += 1) {
    for (let b = 0; b < totalBlocks; b += 1) {
      interleaved[outIdx++] = ecBlocks[b][i];
    }
  }
  return interleaved;
}

/**
 * Вычисляет 15-битный Format Info (BCH mod 0x537, XOR 0x5412).
 * @param {QrErrorCorrectionLevel} ecLevel
 * @param {number} mask
 * @returns {number}
 */
export function computeFormatBits(ecLevel, mask) {
  const ecIndicator = ecLevel === "L" ? 0x01 : 0x00;
  const data = (ecIndicator << 3) | (mask & 0x07);
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

/**
 * Вычисляет 18-битный Version Info (BCH mod 0x1F25) для версий >= 7.
 * @param {number} version
 * @returns {number}
 */
export function computeVersionBits(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}
