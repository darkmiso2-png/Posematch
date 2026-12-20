import { autoTagPose } from "./poseAutoTagger.js";
import { clamp, cloneLandmarks, isJointActive } from "./poseMath.js";

export const CALIBRATION_LOUPE_SIZE = 112;
const LOUPE_RADIUS = CALIBRATION_LOUPE_SIZE / 2;
const LOUPE_OFFSET_Y = 88;
const LOUPE_MARGIN = 10;
const LOUPE_TOP_SAFE_OFFSET = 54;
const LOUPE_SIDE_OFFSET_X = 84;
const MAX_HISTORY_STEPS = 25;

/** @type {Readonly<Record<import("./types.js").PoseFraming, ReadonlySet<number>>>} */
const FRAMING_EXCLUDED_JOINTS = {
  full: new Set(),
  waist: new Set([25, 26, 27, 28]),
  closeup: new Set([13, 14, 15, 16, 23, 24, 25, 26, 27, 28])
};

/**
 * @typedef {import("./types.js").PoseFraming | "auto"} CalibrationFramingSelection
 *
 * @typedef {Object} CalibrationFramingOption
 * @property {import("./types.js").PoseFraming} key
 * @property {string} label
 * @property {string} hint
 *
 * @typedef {Object} CalibrationFramingSelectorOption
 * @property {CalibrationFramingSelection} key
 * @property {string} label
 * @property {string} hint
 */

/** @type {readonly CalibrationFramingOption[]} */
export const CALIBRATION_FRAMING_OPTIONS = [
  {
    key: "full",
    label: "Полный",
    hint: "Потяни точку или нажми дважды, чтобы скрыть"
  },
  {
    key: "waist",
    label: "По пояс",
    hint: "Верх тела и руки, ноги не учитываются"
  },
  {
    key: "closeup",
    label: "Крупно",
    hint: "Голова и плечи, только крупный план"
  }
];

/** @type {readonly CalibrationFramingSelectorOption[]} */
export const CALIBRATION_FRAMING_SELECTOR_OPTIONS = [
  {
    key: "auto",
    label: "Авто",
    hint: "Потяни точку или нажми дважды, чтобы скрыть"
  },
  ...CALIBRATION_FRAMING_OPTIONS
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
 * @property {boolean} [isSwappedLr]
 * @property {number | null} [targetPitchDeg]
 * @property {CalibrationFramingSelection} [currentFraming]
 */

/**
 * Возвращает описание выбранного режима кадрирования для экрана калибровки.
 * @param {CalibrationFramingSelection} framing
 * @returns {CalibrationFramingSelectorOption}
 */
function getCalibrationFramingOption(framing) {
  return (
    CALIBRATION_FRAMING_SELECTOR_OPTIONS.find((opt) => opt.key === framing) ||
    CALIBRATION_FRAMING_OPTIONS[0]
  );
}

/**
 * Разрешает выбранный режим кадрирования («Авто» -> full/waist/closeup) по точкам позы.
 * @param {CalibrationFramingSelection} selection
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @param {{ aspect?: number, worldLandmarks?: import("./types.js").JointPoint[] | null }} [options]
 * @returns {import("./types.js").PoseFraming}
 */
export function resolveCalibrationFraming(selection, landmarks, options = {}) {
  if (selection === "full" || selection === "waist" || selection === "closeup") {
    return selection;
  }
  const tagged = autoTagPose(landmarks, {
    aspect: options.aspect,
    worldLandmarks: options.worldLandmarks
  });
  return tagged.isValid ? tagged.framing : "full";
}

/**
 * Возвращает заголовок и подсказку для выбранного режима кадрирования.
 * @param {CalibrationFramingSelection} selection
 * @param {import("./types.js").PoseFraming} resolvedFraming
 * @returns {{ label: string, hint: string }}
 */
export function getCalibrationFramingDisplay(selection, resolvedFraming) {
  if (selection === "auto") {
    return {
      label: "Авто",
      hint: getCalibrationFramingOption(resolvedFraming).hint
    };
  }
  const opt = getCalibrationFramingOption(resolvedFraming);
  return { label: opt.label, hint: opt.hint };
}

/**
 * Возвращает множество индексов суставов, исключённых для данного кадрирования.
 * @param {import("./types.js").PoseFraming} framing
 * @returns {ReadonlySet<number>}
 */
export function getExcludedJointsForFraming(framing) {
  return FRAMING_EXCLUDED_JOINTS[framing] || FRAMING_EXCLUDED_JOINTS.full;
}

/**
 * Вычисляет нормализованную Y-границу отсечения для режимов «По пояс» и «Крупно».
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @param {import("./types.js").PoseFraming} framing
 * @returns {number | null}
 */
export function getFramingCutoffY(landmarks, framing) {
  if (framing !== "waist" && framing !== "closeup") return null;
  if (!Array.isArray(landmarks)) return framing === "closeup" ? 0.42 : 0.62;

  const avgActiveY = (/** @type {number[]} */ ids) => {
    const ys = ids.filter((i) => isJointActive(landmarks[i])).map((i) => landmarks[i].y);
    return ys.length > 0 ? ys.reduce((a, b) => a + b, 0) / ys.length : null;
  };

  if (framing === "waist") {
    const hipY = avgActiveY([23, 24]);
    const kneeY = avgActiveY([25, 26]);
    if (hipY !== null && kneeY !== null && kneeY > hipY) {
      return clamp(hipY + (kneeY - hipY) * 0.35, hipY + 0.03, 0.88);
    }
    return clamp((hipY ?? 0.56) + 0.08, 0.32, 0.86);
  }

  const shY = avgActiveY([11, 12]);
  const hipY = avgActiveY([23, 24]);
  if (shY !== null && hipY !== null && hipY > shY) {
    return clamp(shY + (hipY - shY) * 0.34, shY + 0.04, 0.68);
  }
  return clamp((shY ?? 0.28) + 0.12, 0.24, 0.64);
}

/**
 * Умное позиционирование круглой оптической лупы 112px относительно сустава:
 * - По умолчанию смещается ~88px выше сустава, чтобы палец не перекрывал точку.
 * - Если сустав у верхнего края stage, переключается ниже сустава (если снизу не меньше места).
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
  const clampedAbove = clamp(aboveY, minEdge, maxY);
  const clampedBelow = clamp(jy + LOUPE_OFFSET_Y, minEdge, maxY);
  const wantBelow = aboveY < topSafeY;
  const useBelow =
    wantBelow && (clampedBelow - jy >= LOUPE_RADIUS - 4 || clampedBelow - jy >= jy - clampedAbove);
  const y = useBelow ? clampedBelow : clampedAbove;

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
 * Рассчитывает область выборки холста для центрирования лупы на перетаскиваемой точке.
 * @param {number} normX
 * @param {number} normY
 * @param {number} stageWidth
 * @param {number} stageHeight
 * @param {number} [loupeSize]
 * @param {number} [zoom]
 * @returns {{ cx: number, cy: number, halfSpan: number, minX: number, maxX: number, minY: number, maxY: number }}
 */
export function computeLoupeSampleViewport(
  normX,
  normY,
  stageWidth,
  stageHeight,
  loupeSize = CALIBRATION_LOUPE_SIZE,
  zoom = 2.6
) {
  const sw = Number.isFinite(stageWidth) && stageWidth > 0 ? stageWidth : 320;
  const sh = Number.isFinite(stageHeight) && stageHeight > 0 ? stageHeight : 420;
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 2.6;
  const cx = clamp(Number.isFinite(normX) ? normX : 0.5, 0, 1) * sw;
  const cy = clamp(Number.isFinite(normY) ? normY : 0.5, 0, 1) * sh;
  const halfSpan = (Number.isFinite(loupeSize) && loupeSize > 0 ? loupeSize : 112) / (2 * safeZoom);
  return {
    cx,
    cy,
    halfSpan,
    minX: cx - halfSpan,
    maxX: cx + halfSpan,
    minY: cy - halfSpan,
    maxY: cy + halfSpan
  };
}

/**
 * Создаёт иммутабельный снимок состояния скелета для Undo-стека.
 * @param {import("./types.js").JointPoint[]} landmarks
 * @param {boolean} isMirrored
 * @param {boolean} [isSwappedLr]
 * @param {number | null} [targetPitchDeg]
 * @param {CalibrationFramingSelection} [currentFraming]
 * @returns {CalibrationHistoryEntry}
 */
export function createCalibrationSnapshot(
  landmarks,
  isMirrored,
  isSwappedLr = false,
  targetPitchDeg,
  currentFraming
) {
  return {
    landmarks: cloneLandmarks(landmarks),
    isMirrored: Boolean(isMirrored),
    isSwappedLr: Boolean(isSwappedLr),
    ...(targetPitchDeg !== undefined ? { targetPitchDeg } : {}),
    ...(currentFraming !== undefined ? { currentFraming } : {})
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
