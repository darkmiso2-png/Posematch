import { clamp, cloneLandmarks } from "./poseMath.js";

export const CALIBRATION_LOUPE_SIZE = 112;
const LOUPE_RADIUS = CALIBRATION_LOUPE_SIZE / 2;
const LOUPE_OFFSET_Y = 88;
const LOUPE_MARGIN = 10;
const LOUPE_TOP_SAFE_OFFSET = 54;
const LOUPE_SIDE_OFFSET_X = 84;
const MAX_HISTORY_STEPS = 25;

/**
 * @typedef {Object} CalibrationFramingOption
 * @property {import("./types.js").PoseFraming} key
 * @property {string} label
 * @property {string} hint
 */

/** @type {readonly CalibrationFramingOption[]} */
export const CALIBRATION_FRAMING_OPTIONS = [
  {
    key: "full",
    label: "Полный",
    hint: "Учитывается всё тело от головы до стоп"
  },
  {
    key: "waist",
    label: "По пояс",
    hint: "Верх тела и руки · ноги не учитываются"
  },
  {
    key: "closeup",
    label: "Портрет",
    hint: "Голова и плечи · только крупный план"
  }
];

/**
 * @typedef {Object} LoupePlacement
 * @property {number} x - Центр лупы по X внутри stage (px)
 * @property {number} y - Центр лупы по Y внутри stage (px)
 * @property {"above" | "below"} verticalSide
 * @property {"center" | "left" | "right"} horizontalSide
 */

/**
 * @typedef {Object} CalibrationHistoryEntry
 * @property {import("./types.js").JointPoint[]} landmarks
 * @property {boolean} isMirrored
 */

/**
 * Возвращает описание выбранного режима кадрирования для экрана калибровки.
 * @param {import("./types.js").PoseFraming} framing
 * @returns {CalibrationFramingOption}
 */
export function getCalibrationFramingOption(framing) {
  return (
    CALIBRATION_FRAMING_OPTIONS.find((opt) => opt.key === framing) || CALIBRATION_FRAMING_OPTIONS[0]
  );
}

/**
 * Умное позиционирование круглой оптической лупы 112px относительно сустава:
 * - По умолчанию смещается выше сустава, чтобы палец не перекрывал точку.
 * - Если сустав у верхнего края stage, переключается ниже сустава.
 * - Если сустав у левого/правого края stage, смещается в противоположную сторону с отступом.
 *
 * @param {number} jointX - Координата сустава по X внутри stage (px)
 * @param {number} jointY - Координата сустава по Y внутри stage (px)
 * @param {number} stageWidth - Ширина stage (px)
 * @param {number} stageHeight - Высота stage (px)
 * @returns {LoupePlacement}
 */
export function computeLoupePosition(jointX, jointY, stageWidth, stageHeight) {
  const sw = Number.isFinite(stageWidth) && stageWidth > 0 ? stageWidth : 320;
  const sh = Number.isFinite(stageHeight) && stageHeight > 0 ? stageHeight : 420;
  const jx = Number.isFinite(jointX) ? clamp(jointX, 0, sw) : sw / 2;
  const jy = Number.isFinite(jointY) ? clamp(jointY, 0, sh) : sh / 2;

  const minEdge = LOUPE_RADIUS + LOUPE_MARGIN;
  const maxX = Math.max(minEdge, sw - minEdge);
  const maxY = Math.max(minEdge, sh - minEdge);
  const topSafeY = LOUPE_RADIUS + LOUPE_TOP_SAFE_OFFSET;

  const aboveY = jy - LOUPE_OFFSET_Y;
  const useBelow = aboveY < topSafeY;
  const rawY = useBelow ? jy + LOUPE_OFFSET_Y : aboveY;
  const y = clamp(rawY, minEdge, maxY);

  /** @type {"center" | "left" | "right"} */
  let horizontalSide = "center";
  let rawX = jx;
  if (jx < minEdge + 12) {
    horizontalSide = "right";
    rawX = jx + LOUPE_SIDE_OFFSET_X;
  } else if (jx > sw - minEdge - 12) {
    horizontalSide = "left";
    rawX = jx - LOUPE_SIDE_OFFSET_X;
  }
  const x = clamp(rawX, minEdge, maxX);

  return {
    x: Math.round(x),
    y: Math.round(y),
    verticalSide: useBelow ? "below" : "above",
    horizontalSide
  };
}

/**
 * Создаёт иммутабельный снимок состояния скелета для Undo-стека.
 * @param {import("./types.js").JointPoint[]} landmarks
 * @param {boolean} isMirrored
 * @returns {CalibrationHistoryEntry}
 */
export function createCalibrationSnapshot(landmarks, isMirrored) {
  return {
    landmarks: cloneLandmarks(landmarks),
    isMirrored: Boolean(isMirrored)
  };
}

/**
 * Добавляет снимок в Undo-стек с ограничением глубины.
 * @param {CalibrationHistoryEntry[]} stack
 * @param {CalibrationHistoryEntry} entry
 * @returns {CalibrationHistoryEntry[]}
 */
export function pushCalibrationHistory(stack, entry) {
  const next = [...stack, entry];
  if (next.length > MAX_HISTORY_STEPS) {
    return next.slice(next.length - MAX_HISTORY_STEPS);
  }
  return next;
}

/**
 * Извлекает последний снимок из Undo-стека.
 * @param {CalibrationHistoryEntry[]} stack
 * @returns {{ entry: CalibrationHistoryEntry | null, stack: CalibrationHistoryEntry[] }}
 */
export function popCalibrationHistory(stack) {
  if (!Array.isArray(stack) || stack.length === 0) {
    return { entry: null, stack: [] };
  }
  const entry = stack[stack.length - 1];
  return {
    entry,
    stack: stack.slice(0, -1)
  };
}
