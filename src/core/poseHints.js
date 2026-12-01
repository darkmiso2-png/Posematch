/**
 * Словарь из 24 подсказок позирования на «ты» (5 приоритетов) и чистая логика
 * состояний камеры / янтарных зон подсветки.
 */

const LOW_MATCH_CUTOFF = 45;
const ALMOST_LOCK_MARGIN = 8;

/** @type {Readonly<Record<import("./types.js").PoseHintId, import("./types.js").PoseHintEntry>>} */
export const POSE_HINT_DICTIONARY = {
  // Priority 1 — Кадр (framing)
  enter_frame: {
    id: "enter_frame",
    text: "Встань в кадр",
    group: "framing",
    priority: 1,
    amberZone: null
  },
  step_back: { id: "step_back", text: "Шаг назад", group: "framing", priority: 1, amberZone: null },
  step_closer: {
    id: "step_closer",
    text: "Подойди ближе",
    group: "framing",
    priority: 1,
    amberZone: null
  },
  move_left: {
    id: "move_left",
    text: "Чуть левее",
    group: "framing",
    priority: 1,
    amberZone: null
  },
  move_right: {
    id: "move_right",
    text: "Чуть правее",
    group: "framing",
    priority: 1,
    amberZone: null
  },

  // Priority 2 — Корпус и голова (torso)
  level_shoulders: {
    id: "level_shoulders",
    text: "Выровняй плечи",
    group: "torso",
    priority: 2,
    amberZone: "shoulders"
  },
  turn_left: {
    id: "turn_left",
    text: "Повернись чуть левее",
    group: "torso",
    priority: 2,
    amberZone: "shoulders"
  },
  turn_right: {
    id: "turn_right",
    text: "Повернись чуть правее",
    group: "torso",
    priority: 2,
    amberZone: "shoulders"
  },
  tilt_head_left: {
    id: "tilt_head_left",
    text: "Наклони голову влево",
    group: "torso",
    priority: 2,
    amberZone: "head"
  },
  tilt_head_right: {
    id: "tilt_head_right",
    text: "Наклони голову вправо",
    group: "torso",
    priority: 2,
    amberZone: "head"
  },

  // Priority 3 — Руки (arms)
  left_arm_up: {
    id: "left_arm_up",
    text: "Левую руку выше",
    group: "arms",
    priority: 3,
    amberZone: "leftArm"
  },
  left_arm_down: {
    id: "left_arm_down",
    text: "Левую руку ниже",
    group: "arms",
    priority: 3,
    amberZone: "leftArm"
  },
  right_arm_up: {
    id: "right_arm_up",
    text: "Правую руку выше",
    group: "arms",
    priority: 3,
    amberZone: "rightArm"
  },
  right_arm_down: {
    id: "right_arm_down",
    text: "Правую руку ниже",
    group: "arms",
    priority: 3,
    amberZone: "rightArm"
  },
  bend_left_arm: {
    id: "bend_left_arm",
    text: "Согни левую руку",
    group: "arms",
    priority: 3,
    amberZone: "leftArm"
  },
  bend_right_arm: {
    id: "bend_right_arm",
    text: "Согни правую руку",
    group: "arms",
    priority: 3,
    amberZone: "rightArm"
  },
  straight_left_arm: {
    id: "straight_left_arm",
    text: "Выпрями левую руку",
    group: "arms",
    priority: 3,
    amberZone: "leftArm"
  },
  straight_right_arm: {
    id: "straight_right_arm",
    text: "Выпрями правую руку",
    group: "arms",
    priority: 3,
    amberZone: "rightArm"
  },

  // Priority 4 — Ноги (legs — только для full)
  legs_wider: {
    id: "legs_wider",
    text: "Ноги чуть шире",
    group: "legs",
    priority: 4,
    amberZone: "legs"
  },
  legs_narrower: {
    id: "legs_narrower",
    text: "Ноги чуть уже",
    group: "legs",
    priority: 4,
    amberZone: "legs"
  },
  bend_left_leg: {
    id: "bend_left_leg",
    text: "Согни левую ногу",
    group: "legs",
    priority: 4,
    amberZone: "leftLeg"
  },
  bend_right_leg: {
    id: "bend_right_leg",
    text: "Согни правую ногу",
    group: "legs",
    priority: 4,
    amberZone: "rightLeg"
  },

  // Priority 5 — Фиксация (lock)
  almost: { id: "almost", text: "Почти", group: "lock", priority: 5, amberZone: null },
  hold: { id: "hold", text: "Замри", group: "lock", priority: 5, amberZone: null }
};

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
