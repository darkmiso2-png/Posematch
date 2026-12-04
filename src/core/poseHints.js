/**
 * Словарь подсказок позирования на «ты» (6 приоритетов), чистая логика
 * состояний камеры, янтарных зон подсветки, Back-View и интеграция 3D-анализа.
 */

import { POSE_HINT_DICTIONARY } from "./voiceHintsCatalog.js";

export { POSE_HINT_DICTIONARY };

const LOW_MATCH_CUTOFF = 45;
const ALMOST_LOCK_MARGIN = 8;

/** @type {Partial<Readonly<Record<import("./types.js").PoseHintId, import("./types.js").PoseHintId>>>} */
const BACK_VIEW_DIRECTION_FLIP = Object.freeze({
  move_left: "move_right",
  move_right: "move_left",
  turn_left: "turn_right",
  turn_right: "turn_left",
  tilt_head_left: "tilt_head_right",
  tilt_head_right: "tilt_head_left"
});

/**
 * Проверяет, допустима ли подсказка для выбранной крупности плана.
 * @param {import("./types.js").PoseHintId} id
 * @param {import("./types.js").PoseFraming} [framing]
 * @returns {boolean}
 */
function isHintAllowedForFraming(id, framing = "full") {
  const entry = POSE_HINT_DICTIONARY[id];
  if (!entry) return false;
  if (entry.group === "legs") return framing === "full";
  if (entry.group === "arms" && framing === "closeup") return false;
  return true;
}

/**
 * Допустима ли подсказка с учётом крупности плана и маски видимости эталона:
 * подсказки по замаскированным (невидимым) частям тела не выдаются.
 * @param {import("./types.js").PoseHintId} id
 * @param {import("./types.js").PoseFraming} [framing]
 * @param {import("./engineTypes.js").VisibilityMask | null} [visibilityMask]
 * @returns {boolean}
 */
export function isHintAllowedForMask(id, framing = "full", visibilityMask = null) {
  const entry = POSE_HINT_DICTIONARY[id];
  if (!entry) return false;
  const effFraming = visibilityMask ? visibilityMask.effectiveFraming : framing;
  if (!isHintAllowedForFraming(id, effFraming)) return false;
  if (!visibilityMask || !entry.amberZone) return true;
  const zoneSegs = AMBER_ZONE_SEGMENTS[entry.amberZone];
  return (
    Array.isArray(zoneSegs) && zoneSegs.some((segId) => visibilityMask.activeSegments.has(segId))
  );
}

/**
 * Выбирает одну подсказку с наивысшим приоритетом (1 -> 6) с учётом крупности плана.
 * @param {readonly import("./types.js").PoseHintId[]} candidates
 * @param {import("./types.js").PoseFraming} [framing]
 * @param {import("./engineTypes.js").VisibilityMask | null} [visibilityMask]
 * @returns {import("./types.js").PoseHintEntry | null}
 */
export function selectTopPriorityHint(candidates, framing = "full", visibilityMask = null) {
  /** @type {import("./types.js").PoseHintEntry | null} */
  let best = null;
  for (const id of candidates) {
    if (!isHintAllowedForMask(id, framing, visibilityMask)) continue;
    const entry = POSE_HINT_DICTIONARY[id];
    if (!best || entry.priority < best.priority) {
      best = entry;
      if (best.priority === 1) break;
    }
  }
  return best;
}

/**
 * Определяет текущее состояние трекинга камеры:
 * - "free": поза не выбрана (свободная съёмка)
 * - "waiting": поза выбрана, но человек не в кадре
 * - "locked": поза совпала (score >= threshold)
 * - "in_frame": человек в кадре, ведём к позе
 * @param {{ hasPose: boolean, hasPerson: boolean, score: number, threshold: number }} input
 * @returns {import("./types.js").CameraTrackingState}
 */
export function resolveCameraTrackingState(input) {
  if (!input.hasPose) return "free";
  if (!input.hasPerson) return "waiting";
  if (input.score > 0 && input.score >= input.threshold) return "locked";
  return "in_frame";
}

/**
 * Проверяет, находится ли оценка в зоне «Почти» перед порогом фиксации.
 * @param {number} score
 * @param {number} threshold
 * @returns {boolean}
 */
export function isAlmostMatch(score, threshold) {
  if (score <= 0 || score >= threshold) return false;
  const almostStart = Math.max(LOW_MATCH_CUTOFF, threshold - ALMOST_LOCK_MARGIN);
  return score >= almostStart;
}

/** @type {Readonly<Record<import("./types.js").PoseHintZone, readonly string[]>>} */
const AMBER_ZONE_SEGMENTS = {
  head: ["head_neck"],
  shoulders: ["shoulder_line", "left_torso", "right_torso", "torso_spine"],
  leftArm: ["left_upper_arm", "left_forearm"],
  rightArm: ["right_upper_arm", "right_forearm"],
  leftLeg: ["left_thigh", "left_shin"],
  rightLeg: ["right_thigh", "right_shin"],
  legs: ["left_thigh", "right_thigh", "left_shin", "right_shin"]
};

/**
 * Проверяет, принадлежит ли сегмент скелета активной янтарной зоне подсказки.
 * @param {string} segmentId
 * @param {import("./types.js").PoseHintZone | null | undefined} amberZone
 * @returns {boolean}
 */
export function isSegmentInAmberZone(segmentId, amberZone) {
  if (!amberZone) return false;
  const list = AMBER_ZONE_SEGMENTS[amberZone];
  return Array.isArray(list) ? list.includes(segmentId) : false;
}

/**
 * Перемаппинг горизонтальных экранных команд («левее/правее», «наклон головы»)
 * при съёмке со спины (`Back-View`). Анатомические команды конечностей сохраняются.
 * @param {import("./types.js").PoseHintId} hintId
 * @param {boolean} isBackView
 * @returns {import("./types.js").PoseHintId}
 */
export function remapHintIdForBackView(hintId, isBackView) {
  if (!isBackView) return hintId;
  return BACK_VIEW_DIRECTION_FLIP[hintId] || hintId;
}

/**
 * Объединяет базовую 2D-оценку с результатом 3D-анализа и Back-View.
 * Приоритеты 1..4 (2D-контур) всегда выше 3D-доводки (5), а 3D-доводка выше `almost`/`hold` (6).
 * @param {import("./types.js").PoseEvaluation} ev
 * @param {import("./types.js").Pose3dAnalysisResult | null | undefined} analysis3d
 * @param {import("./types.js").PoseFraming} [framing]
 * @param {number} [threshold]
 * @param {import("./engineTypes.js").VisibilityMask | null} [visibilityMask]
 * @returns {import("./types.js").PoseEvaluation}
 */
export function apply3dAnalysisToEvaluation(
  ev,
  analysis3d,
  framing = "full",
  threshold = 80,
  visibilityMask = null
) {
  if (!ev || !analysis3d || (ev.totalScore === 0 && ev.hintId === "enter_frame")) {
    return ev;
  }

  const effFraming = visibilityMask ? visibilityMask.effectiveFraming : framing;
  const hint3d =
    analysis3d.hintId && isHintAllowedForMask(analysis3d.hintId, effFraming, visibilityMask)
      ? analysis3d.hintId
      : null;
  const penalty =
    hint3d && analysis3d.hasRefWorldData && analysis3d.scorePenalty > 0
      ? analysis3d.scorePenalty
      : 0;
  const totalScore =
    penalty > 0 && ev.totalScore >= LOW_MATCH_CUTOFF
      ? Math.max(LOW_MATCH_CUTOFF, Math.min(100, Math.round(ev.totalScore - penalty)))
      : ev.totalScore;

  if (totalScore >= threshold) {
    const hold = POSE_HINT_DICTIONARY.hold;
    return {
      ...ev,
      totalScore,
      worstHint: hold.text,
      hintId: hold.id,
      amberZone: hold.amberZone
    };
  }

  const baseHintId =
    ev.hintId === "hold" ? "almost" : remapHintIdForBackView(ev.hintId, analysis3d.isBackView);
  /** @type {import("./types.js").PoseHintId[]} */
  const candidates = hint3d ? [baseHintId, hint3d] : [baseHintId];
  const selected =
    selectTopPriorityHint(candidates, effFraming, visibilityMask) ||
    (isHintAllowedForMask(baseHintId, effFraming, visibilityMask)
      ? POSE_HINT_DICTIONARY[baseHintId]
      : null) ||
    (isHintAllowedForMask("level_shoulders", effFraming, visibilityMask)
      ? POSE_HINT_DICTIONARY.level_shoulders
      : POSE_HINT_DICTIONARY.almost);

  return {
    ...ev,
    totalScore,
    worstHint: selected.text,
    hintId: selected.id,
    amberZone: selected.amberZone
  };
}
