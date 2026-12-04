/**
 * Единый DOM-free каталог текстовых и голосовых подсказок (24 базовых ключа
 * позирования на «ты» + ключи таймера `t3`/`t2`/`t1`).
 */

/** @type {string} */
export const VOICE_PRIME_TEXT = "Голос включён";

/** @type {Readonly<Record<import("./types.js").PoseHintId, import("./types.js").PoseHintEntry>>} */
export const POSE_HINT_DICTIONARY = Object.freeze({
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
});

/** @type {Readonly<Record<import("./types.js").TimerHintId, string>>} */
export const TIMER_HINT_DICTIONARY = Object.freeze({
  t3: "Три",
  t2: "Два",
  t1: "Один"
});

/** @type {Readonly<Record<import("./types.js").VoiceHintId, string>>} */
export const VOICE_HINTS_CATALOG = Object.freeze({
  enter_frame: POSE_HINT_DICTIONARY.enter_frame.text,
  step_back: POSE_HINT_DICTIONARY.step_back.text,
  step_closer: POSE_HINT_DICTIONARY.step_closer.text,
  move_left: POSE_HINT_DICTIONARY.move_left.text,
  move_right: POSE_HINT_DICTIONARY.move_right.text,
  level_shoulders: POSE_HINT_DICTIONARY.level_shoulders.text,
  turn_left: POSE_HINT_DICTIONARY.turn_left.text,
  turn_right: POSE_HINT_DICTIONARY.turn_right.text,
  tilt_head_left: POSE_HINT_DICTIONARY.tilt_head_left.text,
  tilt_head_right: POSE_HINT_DICTIONARY.tilt_head_right.text,
  left_arm_up: POSE_HINT_DICTIONARY.left_arm_up.text,
  left_arm_down: POSE_HINT_DICTIONARY.left_arm_down.text,
  right_arm_up: POSE_HINT_DICTIONARY.right_arm_up.text,
  right_arm_down: POSE_HINT_DICTIONARY.right_arm_down.text,
  bend_left_arm: POSE_HINT_DICTIONARY.bend_left_arm.text,
  bend_right_arm: POSE_HINT_DICTIONARY.bend_right_arm.text,
  straight_left_arm: POSE_HINT_DICTIONARY.straight_left_arm.text,
  straight_right_arm: POSE_HINT_DICTIONARY.straight_right_arm.text,
  legs_wider: POSE_HINT_DICTIONARY.legs_wider.text,
  legs_narrower: POSE_HINT_DICTIONARY.legs_narrower.text,
  bend_left_leg: POSE_HINT_DICTIONARY.bend_left_leg.text,
  bend_right_leg: POSE_HINT_DICTIONARY.bend_right_leg.text,
  almost: POSE_HINT_DICTIONARY.almost.text,
  hold: POSE_HINT_DICTIONARY.hold.text,
  ...TIMER_HINT_DICTIONARY
});

/**
 * Разрешает текст реплики для озвучки: сохраняет приоритет явно переданного
 * непустого `fallbackText` и подставляет фразу из `VOICE_HINTS_CATALOG` по `hintId`.
 * @param {import("./types.js").VoiceHintId | "" | null | undefined} hintId
 * @param {string} [fallbackText]
 * @returns {string}
 */
export function resolveVoiceHintText(hintId, fallbackText = "") {
  if (typeof fallbackText === "string" && fallbackText.length > 0) {
    return fallbackText;
  }
  if (hintId && Object.prototype.hasOwnProperty.call(VOICE_HINTS_CATALOG, hintId)) {
    return VOICE_HINTS_CATALOG[hintId];
  }
  return "";
}
