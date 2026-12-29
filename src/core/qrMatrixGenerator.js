import { t } from "./i18n.js";
import {
  ALIGNMENT_CENTERS,
  buildInterleavedCodewords,
  computeFormatBits,
  computeVersionBits,
  encodeByteModeCodewords,
  selectQrVersion
} from "./qrReedSolomon.js";

const DEFAULT_QUIET_ZONE = 4;
const utf8Encoder = new TextEncoder();

/**
 * @typedef {Object} QrMatrixResult
 * @property {number} version - Версия QR-кода (1..18)
 * @property {number} size - Размер матрицы модулей без quiet zone (`21 + 4*(version - 1)`)
 * @property {number} quietZone - Размер тихой зоны в модулях (4)
 * @property {boolean[][]} modules - Квадратная булева матрица [row][col] (true = тёмный модуль)
 */

/** @param {boolean[][]} grid @param {boolean[][]} isFunc @param {number} row @param {number} col @param {boolean} dark */
function setFuncModule(grid, isFunc, row, col, dark) {
  if (row < 0 || col < 0 || row >= grid.length || col >= grid.length) return;
  grid[row][col] = dark;
  isFunc[row][col] = true;
}

/** @param {boolean[][]} grid @param {boolean[][]} isFunc @param {number} top @param {number} left */
function placeFinderPattern(grid, isFunc, top, left) {
  for (let dy = -1; dy <= 7; dy += 1) {
    for (let dx = -1; dx <= 7; dx += 1) {
      const r = top + dy;
      const c = left + dx;
      if (r < 0 || c < 0 || r >= grid.length || c >= grid.length) continue;
      const inOuter = dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6;
      const onBorder = dy === 0 || dy === 6 || dx === 0 || dx === 6;
      const inCenter = dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4;
      setFuncModule(grid, isFunc, r, c, inOuter && (onBorder || inCenter));
    }
  }
}

/** @param {boolean[][]} grid @param {boolean[][]} isFunc @param {number} cy @param {number} cx */
function placeAlignmentPattern(grid, isFunc, cy, cx) {
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const dist = Math.max(Math.abs(dy), Math.abs(dx));
      setFuncModule(grid, isFunc, cy + dy, cx + dx, dist !== 1);
    }
  }
}

/** @param {boolean[][]} grid @param {boolean[][]} isFunc @param {number} version */
function placeFunctionPatterns(grid, isFunc, version) {
  const size = grid.length;
  placeFinderPattern(grid, isFunc, 0, 0);
  placeFinderPattern(grid, isFunc, 0, size - 7);
  placeFinderPattern(grid, isFunc, size - 7, 0);

  for (let i = 8; i < size - 8; i += 1) {
    const dark = i % 2 === 0;
    setFuncModule(grid, isFunc, 6, i, dark);
    setFuncModule(grid, isFunc, i, 6, dark);
  }

  const centers = ALIGNMENT_CENTERS[version];
  for (let i = 0; i < centers.length; i += 1) {
    for (let j = 0; j < centers.length; j += 1) {
      const isTopLeft = i === 0 && j === 0;
      const isTopRight = i === 0 && j === centers.length - 1;
      const isBottomLeft = i === centers.length - 1 && j === 0;
      if (isTopLeft || isTopRight || isBottomLeft) continue;
      placeAlignmentPattern(grid, isFunc, centers[i], centers[j]);
    }
  }

  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFuncModule(grid, isFunc, 8, i, false);
      setFuncModule(grid, isFunc, i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFuncModule(grid, isFunc, 8, size - 1 - i, false);
    setFuncModule(grid, isFunc, size - 1 - i, 8, false);
  }
  setFuncModule(grid, isFunc, 4 * version + 9, 8, true);

  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const bit = Boolean((vBits >>> i) & 1);
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFuncModule(grid, isFunc, a, b, bit);
      setFuncModule(grid, isFunc, b, a, bit);
    }
  }
}

/** @param {boolean[][]} grid @param {import("./qrReedSolomon.js").QrErrorCorrectionLevel} ecLevel @param {number} mask */
function writeFormatBits(grid, ecLevel, mask) {
  const size = grid.length;
  const bits = computeFormatBits(ecLevel, mask);

  for (let i = 0; i <= 5; i += 1) grid[8][i] = Boolean((bits >>> (14 - i)) & 1);
  grid[8][7] = Boolean((bits >>> 8) & 1);
  grid[8][8] = Boolean((bits >>> 7) & 1);
  grid[7][8] = Boolean((bits >>> 6) & 1);
  for (let i = 9; i < 15; i += 1) grid[14 - i][8] = Boolean((bits >>> (14 - i)) & 1);

  for (let i = 0; i < 8; i += 1) grid[8][size - 1 - i] = Boolean((bits >>> i) & 1);
  for (let i = 8; i < 15; i += 1) grid[size - 15 + i][8] = Boolean((bits >>> i) & 1);
}

/**
 * Заполняет матрицу битами чередованных кодовых слов змейкой справа налево.
 * @param {boolean[][]} grid
 * @param {boolean[][]} isFunc
 * @param {Uint8Array} codewords
 */
function placeDataBits(grid, isFunc, codewords) {
  const size = grid.length;
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const col = right - dx;
        if (isFunc[row][col]) continue;
        let dark = false;
        if (bitIndex < totalBits) {
          dark = Boolean((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1);
          bitIndex += 1;
        }
        grid[row][col] = dark;
      }
    }
    upward = !upward;
  }
}

/** @param {number} mask @param {number} row @param {number} col @returns {boolean} */
function isMasked(mask, row, col) {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
}

/** @param {readonly boolean[]} line @returns {number} */
function scoreLinePenalty(line) {
  const n = line.length;
  let penalty = 0;
  let run = 1;
  for (let i = 1; i < n; i += 1) {
    if (line[i] === line[i - 1]) {
      run += 1;
      if (run === 5) penalty += 3;
      else if (run > 5) penalty += 1;
    } else {
      run = 1;
    }
  }
  for (let i = 0; i <= n - 11; i += 1) {
    const p1 =
      line[i] &&
      !line[i + 1] &&
      line[i + 2] &&
      line[i + 3] &&
      line[i + 4] &&
      !line[i + 5] &&
      line[i + 6] &&
      !line[i + 7] &&
      !line[i + 8] &&
      !line[i + 9] &&
      !line[i + 10];
    const p2 =
      !line[i] &&
      !line[i + 1] &&
      !line[i + 2] &&
      !line[i + 3] &&
      line[i + 4] &&
      !line[i + 5] &&
      line[i + 6] &&
      line[i + 7] &&
      line[i + 8] &&
      !line[i + 9] &&
      line[i + 10];
    if (p1 || p2) penalty += 40;
  }
  return penalty;
}

/** @param {boolean[][]} grid @returns {number} */
function computePenaltyScore(grid) {
  const n = grid.length;
  let penalty = 0;
  /** @type {boolean[]} */
  const colBuf = new Array(n);

  for (let r = 0; r < n; r += 1) {
    penalty += scoreLinePenalty(grid[r]);
    for (let c = 0; c < n; c += 1) colBuf[c] = grid[c][r];
    penalty += scoreLinePenalty(colBuf);
  }

  let darkCount = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (grid[r][c]) darkCount += 1;
      if (
        r + 1 < n &&
        c + 1 < n &&
        grid[r][c] === grid[r][c + 1] &&
        grid[r][c] === grid[r + 1][c] &&
        grid[r][c] === grid[r + 1][c + 1]
      ) {
        penalty += 3;
      }
    }
  }
  const percent = (darkCount * 100) / (n * n);
  return penalty + Math.floor(Math.abs(percent - 50) / 5) * 10;
}

/**
 * Генерирует офлайн QR-матрицу (byte-mode, EC `L` или `M`, версии 1..18, quietZone = 4).
 * @param {string} text
 * @param {{ ecLevel?: import("./qrReedSolomon.js").QrErrorCorrectionLevel, lang?: unknown }} [options]
 * @returns {QrMatrixResult}
 */
export function generateQrMatrix(text, options = {}) {
  if (typeof text !== "string" || text.length === 0) {
    throw new Error(t("qr.err.emptyText", options.lang));
  }
  const ecLevel = options.ecLevel === "M" ? "M" : "L";
  const bytes = utf8Encoder.encode(text);
  const spec = selectQrVersion(bytes.length, ecLevel);
  const dataCw = encodeByteModeCodewords(bytes, spec);
  const interleaved = buildInterleavedCodewords(dataCw, spec);

  const size = 21 + 4 * (spec.version - 1);
  /** @type {boolean[][]} */
  const baseGrid = Array.from({ length: size }, () => new Array(size).fill(false));
  /** @type {boolean[][]} */
  const isFunc = Array.from({ length: size }, () => new Array(size).fill(false));

  placeFunctionPatterns(baseGrid, isFunc, spec.version);
  placeDataBits(baseGrid, isFunc, interleaved);

  let bestPenalty = Infinity;
  /** @type {boolean[][]} */
  let bestGrid = baseGrid;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = baseGrid.map((row, r) =>
      row.map((val, c) => (!isFunc[r][c] && isMasked(mask, r, c) ? !val : val))
    );
    writeFormatBits(candidate, ecLevel, mask);
    const score = computePenaltyScore(candidate);
    if (score < bestPenalty) {
      bestPenalty = score;
      bestGrid = candidate;
    }
  }

  return {
    version: spec.version,
    size,
    quietZone: DEFAULT_QUIET_ZONE,
    modules: bestGrid
  };
}
