/**
 * Словарь из 24 подсказок позирования на «ты» (5 приоритетов) и чистая логика
 * состояний камеры / янтарных зон подсветки.
 */

import { POSE_HINT_DICTIONARY } from "./voiceHintsCatalog.js";

export { POSE_HINT_DICTIONARY };

const LOW_MATCH_CUTOFF = 45;
const ALMOST_LOCK_MARGIN = 8;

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
 * Выбирает одну подсказку с наивысшим приоритетом (1 -> 5) с учётом крупности плана.
 * @param {readonly import("./types.js").PoseHintId[]} candidates
 * @param {import("./types.js").PoseFraming} [framing]
 * @returns {import("./types.js").PoseHintEntry | null}
 */
export function selectTopPriorityHint(candidates, framing = "full") {
  /** @type {import("./types.js").PoseHintEntry | null} */
  let best = null;
  for (const id of candidates) {
    if (!isHintAllowedForFraming(id, framing)) continue;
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
  shoulders: ["shoulder_line", "left_torso", "right_torso"],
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
