import { getExcludedJointsForFraming } from "./calibrationLoupeLogic.js";
import { EDITABLE_JOINTS } from "./constants.js";
import { t } from "./i18n.js";
import { clamp, isJointActive } from "./poseMath.js";

const DEFAULT_PORTRAIT_ZOOM_ORIGIN = Object.freeze({ xPct: 50, yPct: 24 });

/** @type {Readonly<Record<import("./types.js").PoseFraming, string>>} */
const HEADER_FRAMING_KEYS = {
  full: "calib.fr.subFull",
  waist: "calib.fr.subWaist",
  closeup: "calib.fr.subCloseup"
};

/**
 * Форматирует чистый подзаголовок шапки калибровки без лишних префиксов.
 * @param {import("./calibrationLoupeLogic.js").CalibrationFramingSelection} selection
 * @param {import("./types.js").PoseFraming} resolvedFraming
 * @param {unknown} [lang]
 * @returns {string}
 */
export function formatCalibrationHeaderSubtitle(selection, resolvedFraming, lang = "RU") {
  if (selection === "auto") return t("common.auto", lang);
  return t(HEADER_FRAMING_KEYS[resolvedFraming] || HEADER_FRAMING_KEYS.full, lang);
}

/**
 * Рассчитывает безопасный transform-origin (в %) для портретного зума
 * по активным точкам головы (0) и плеч (11, 12).
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @returns {{ xPct: number, yPct: number }}
 */
export function computePortraitZoomOrigin(landmarks) {
  if (!Array.isArray(landmarks)) {
    return { ...DEFAULT_PORTRAIT_ZOOM_ORIGIN };
  }

  const head = isJointActive(landmarks[0]) ? landmarks[0] : null;
  const shoulders = [11, 12]
    .map((idx) => landmarks[idx])
    .filter((pt) => isJointActive(pt) && Number.isFinite(pt?.x) && Number.isFinite(pt?.y));

  const validHead = head && Number.isFinite(head.x) && Number.isFinite(head.y) ? head : null;
  if (!validHead && shoulders.length === 0) {
    return { ...DEFAULT_PORTRAIT_ZOOM_ORIGIN };
  }

  let anchorX = 0.5;
  let anchorY = 0.24;

  if (validHead && shoulders.length > 0) {
    const shX = shoulders.reduce((sum, pt) => sum + pt.x, 0) / shoulders.length;
    const shY = shoulders.reduce((sum, pt) => sum + pt.y, 0) / shoulders.length;
    anchorX = (validHead.x + shX) / 2;
    anchorY = validHead.y * 0.55 + shY * 0.45;
  } else if (validHead) {
    anchorX = validHead.x;
    anchorY = validHead.y;
  } else {
    anchorX = shoulders.reduce((sum, pt) => sum + pt.x, 0) / shoulders.length;
    anchorY = shoulders.reduce((sum, pt) => sum + pt.y, 0) / shoulders.length - 0.06;
  }

  return {
    xPct: Math.round(clamp(anchorX * 100, 18, 82) * 10) / 10,
    yPct: Math.round(clamp(anchorY * 100, 14, 72) * 10) / 10
  };
}

/**
 * Фильтрует список скрытых точек по текущему кадрированию без изменения landmarks.
 * @param {import("./calibrationLogic.js").HiddenJointInfo[] | null | undefined} hiddenJoints
 * @param {import("./types.js").PoseFraming} framing
 * @returns {import("./calibrationLogic.js").HiddenJointInfo[]}
 */
export function filterHiddenJointsForFraming(hiddenJoints, framing) {
  if (!Array.isArray(hiddenJoints)) return [];
  const excluded = getExcludedJointsForFraming(framing);
  return hiddenJoints.filter(
    (item) => item && typeof item.index === "number" && !excluded.has(item.index)
  );
}

/**
 * Возвращает индексы скрытых точек, доступных для восстановления кнопкой «Вернуть все»
 * в текущем кадрировании.
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @param {import("./types.js").PoseFraming} framing
 * @returns {number[]}
 */
export function getRestorableJointIndicesForFraming(landmarks, framing) {
  if (!Array.isArray(landmarks)) return [];
  const excluded = getExcludedJointsForFraming(framing);
  return EDITABLE_JOINTS.filter(
    (idx) => !excluded.has(idx) && Boolean(landmarks[idx]) && !isJointActive(landmarks[idx])
  );
}

/**
 * Проверяет, должен ли сустав затемняться как вне-зонный для текущего кадрирования.
 * @param {number} jointIdx
 * @param {import("./types.js").PoseFraming} framing
 * @returns {boolean}
 */
export function isJointDimmedForFraming(jointIdx, framing) {
  return getExcludedJointsForFraming(framing).has(jointIdx);
}

/**
 * Единое правило визуального состояния сустава (для активных и восстановленных точек).
 * @param {number} jointIdx
 * @param {boolean} active
 * @param {import("./types.js").PoseFraming} framing
 * @param {boolean} isSelected
 * @returns {{ dimmed: boolean, inZone: boolean, alpha: number, dashed: boolean, active: boolean }}
 */
export function resolveCalibrationJointVisualState(jointIdx, active, framing, isSelected) {
  const dimmed = isJointDimmedForFraming(jointIdx, framing);
  const isActive = Boolean(active);
  const selected = Boolean(isSelected);
  return {
    dimmed,
    inZone: !dimmed,
    alpha: dimmed ? (selected ? 0.55 : 0.16) : 1,
    dashed: !isActive || dimmed,
    active: isActive
  };
}

/**
 * Проверяет, изменились ли координаты или видимость суставов между двумя снимками.
 * @param {import("./types.js").JointPoint[] | null | undefined} prevLandmarks
 * @param {import("./types.js").JointPoint[] | null | undefined} nextLandmarks
 * @returns {boolean}
 */
export function haveLandmarksChanged(prevLandmarks, nextLandmarks) {
  if (!Array.isArray(prevLandmarks) || !Array.isArray(nextLandmarks)) {
    return prevLandmarks !== nextLandmarks;
  }
  if (prevLandmarks.length !== nextLandmarks.length) return true;
  for (let i = 0; i < prevLandmarks.length; i += 1) {
    const a = prevLandmarks[i];
    const b = nextLandmarks[i];
    if (!a || !b) {
      if (a !== b) return true;
      continue;
    }
    if (
      Math.abs((a.x ?? 0) - (b.x ?? 0)) > 1e-6 ||
      Math.abs((a.y ?? 0) - (b.y ?? 0)) > 1e-6 ||
      isJointActive(a) !== isJointActive(b)
    ) {
      return true;
    }
  }
  return false;
}
