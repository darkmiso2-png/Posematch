/**
 * Единый DOM-free каталог текстовых и голосовых подсказок (37 ключей
 * позирования на «ты» + 3 ключа таймера `t3`/`t2`/`t1` + 5 световых ключей `2.1`/`AI-08`
 * + 1 ключ прохожего `AI-25` + 4 ключа мимики `AI-11` + 1 ключ качества затвора `AI-04`).
 */

import { VOICE_HINTS_CATALOG_EN, VOICE_PRIME_TEXT_EN } from "./voiceHintsEn.js";

/** @typedef {"shutter_hold_still"} ShutterQualityHintId */
/**
 * @typedef {"face_come_closer" | "face_turn_left" | "face_turn_right" | "face_chin_up" | "face_chin_down" | "face_hold"} PortraitHintId
 * @typedef {"gaze_look_lens"} GazeHintId
 * @typedef {"pitch_lower_phone" | "pitch_raise_phone"} PitchHintId
 * @typedef {"playlist_next_pose" | "playlist_complete" | "spot_return_anchor" | "burst_hold_still"} PlaylistBurstHintId
 * @typedef {import("./engineTypes.js").ExtendedVoiceHintId | ShutterQualityHintId | PortraitHintId | GazeHintId | PitchHintId | PlaylistBurstHintId} AnyVoiceHintId
 */

export { VOICE_PRIME_TEXT_EN };

/** @type {string} */
export const VOICE_PRIME_TEXT = "Голос включён";

/**
 * @param {import("./types.js").PoseHintId} id
 * @param {string} text
 * @param {import("./types.js").PoseHintGroup} group
 * @param {import("./types.js").PoseHintPriority} priority
 * @param {import("./types.js").PoseHintZone | null} amberZone
 * @returns {import("./types.js").PoseHintEntry}
 */
const h = (id, text, group, priority, amberZone) => ({ id, text, group, priority, amberZone });

/** @type {Readonly<Record<import("./types.js").PoseHintId, import("./types.js").PoseHintEntry>>} */
export const POSE_HINT_DICTIONARY = Object.freeze({
  // Priority 1 — Кадр (framing)
  enter_frame: h("enter_frame", "Встань в кадр", "framing", 1, null),
  step_back: h("step_back", "Шаг назад", "framing", 1, null),
  step_closer: h("step_closer", "Подойди ближе", "framing", 1, null),
  move_left: h("move_left", "Чуть левее", "framing", 1, null),
  move_right: h("move_right", "Чуть правее", "framing", 1, null),

  // Priority 2 — Корпус и голова (torso)
  level_shoulders: h("level_shoulders", "Выровняй плечи", "torso", 2, "shoulders"),
  turn_left: h("turn_left", "Повернись чуть левее", "torso", 2, "shoulders"),
  turn_right: h("turn_right", "Повернись чуть правее", "torso", 2, "shoulders"),
  tilt_head_left: h("tilt_head_left", "Наклони голову влево", "torso", 2, "head"),
  tilt_head_right: h("tilt_head_right", "Наклони голову вправо", "torso", 2, "head"),

  // Priority 3 — Руки (arms)
  left_arm_up: h("left_arm_up", "Левую руку выше", "arms", 3, "leftArm"),
  left_arm_down: h("left_arm_down", "Левую руку ниже", "arms", 3, "leftArm"),
  right_arm_up: h("right_arm_up", "Правую руку выше", "arms", 3, "rightArm"),
  right_arm_down: h("right_arm_down", "Правую руку ниже", "arms", 3, "rightArm"),
  bend_left_arm: h("bend_left_arm", "Согни левую руку", "arms", 3, "leftArm"),
  bend_right_arm: h("bend_right_arm", "Согни правую руку", "arms", 3, "rightArm"),
  straight_left_arm: h("straight_left_arm", "Выпрями левую руку", "arms", 3, "leftArm"),
  straight_right_arm: h("straight_right_arm", "Выпрями правую руку", "arms", 3, "rightArm"),

  // Priority 4 — Ноги (legs — только для full)
  legs_wider: h("legs_wider", "Ноги чуть шире", "legs", 4, "legs"),
  legs_narrower: h("legs_narrower", "Ноги чуть уже", "legs", 4, "legs"),
  bend_left_leg: h("bend_left_leg", "Согни левую ногу", "legs", 4, "leftLeg"),
  bend_right_leg: h("bend_right_leg", "Согни правую ногу", "legs", 4, "rightLeg"),

  // Priority 5 — 3D-глубина и осанка (AI-02)
  left_shoulder_back: h(
    "left_shoulder_back",
    "Разверни левое плечо назад",
    "torso",
    5,
    "shoulders"
  ),
  right_shoulder_back: h(
    "right_shoulder_back",
    "Разверни правое плечо назад",
    "torso",
    5,
    "shoulders"
  ),
  left_shoulder_closer: h("left_shoulder_closer", "Левое плечо к камере", "torso", 5, "shoulders"),
  right_shoulder_closer: h(
    "right_shoulder_closer",
    "Правое плечо к камере",
    "torso",
    5,
    "shoulders"
  ),
  left_elbow_closer: h("left_elbow_closer", "Левый локоть к камере", "arms", 5, "leftArm"),
  left_elbow_back: h("left_elbow_back", "Левый локоть чуть назад", "arms", 5, "leftArm"),
  right_elbow_closer: h("right_elbow_closer", "Правый локоть к камере", "arms", 5, "rightArm"),
  right_elbow_back: h("right_elbow_back", "Правый локоть чуть назад", "arms", 5, "rightArm"),
  left_knee_closer: h("left_knee_closer", "Левое колено вперёд", "legs", 5, "leftLeg"),
  left_knee_back: h("left_knee_back", "Левое колено чуть назад", "legs", 5, "leftLeg"),
  right_knee_closer: h("right_knee_closer", "Правое колено вперёд", "legs", 5, "rightLeg"),
  right_knee_back: h("right_knee_back", "Правое колено чуть назад", "legs", 5, "rightLeg"),
  straighten_posture: h("straighten_posture", "Выпрями спину и шею", "torso", 5, "shoulders"),

  // Priority 6 — Фиксация (lock)
  almost: h("almost", "Почти", "lock", 6, null),
  hold: h("hold", "Замри", "lock", 6, null)
});

/** @type {Readonly<Record<import("./types.js").TimerHintId, string>>} */
export const TIMER_HINT_DICTIONARY = Object.freeze({
  t3: "Три",
  t2: "Два",
  t1: "Один"
});

/** @type {Readonly<Record<import("./engineTypes.js").LightHintId, string>>} */
export const LIGHT_HINT_DICTIONARY = Object.freeze({
  light_too_dark: "Темно, добавь света",
  light_too_bright: "Слишком ярко, меньше света",
  light_backlight: "Контровой свет, встань к свету",
  light_face_clipping: "Пересвет на лице, чуть в тень",
  light_low_contrast: "Сливаешься с фоном, смени фон"
});

/** @type {Readonly<Record<import("./engineTypes.js").PhotobomberHintId, string>>} */
export const PHOTOBOMBER_HINT_DICTIONARY = Object.freeze({
  photobomber_wait: "Подожди, сзади идут"
});

/** @type {Readonly<Record<import("./engineTypes.js").FaceHintId, string>>} */
export const FACE_HINT_DICTIONARY = Object.freeze({
  face_relax_brows: "Расслабь брови",
  face_relax_jaw: "Расслабь лицо и губы",
  face_soft_smile: "Чуть мягче, добавь улыбку",
  face_open_eyes: "Открой глаза"
});

/** @type {Readonly<Record<ShutterQualityHintId, string>>} */
export const SHUTTER_QUALITY_HINT_DICTIONARY = Object.freeze({
  shutter_hold_still: "Не двигайся, снимаю"
});

/** @type {Readonly<Record<PortraitHintId, string>>} */
export const PORTRAIT_HINT_DICTIONARY = Object.freeze({
  face_come_closer: "Подойди чуть ближе к камере",
  face_turn_left: "Чуть поверни голову влево",
  face_turn_right: "Чуть поверни голову вправо",
  face_chin_up: "Слегка подними подбородок",
  face_chin_down: "Слегка опусти подбородок",
  face_hold: "Идеально, замри"
});

/** @type {Readonly<Record<GazeHintId, string>>} */
export const GAZE_HINT_DICTIONARY = Object.freeze({
  gaze_look_lens: "Посмотри в объектив"
});

/** @type {Readonly<Record<PitchHintId, string>>} */
export const PITCH_HINT_DICTIONARY = Object.freeze({
  pitch_lower_phone: "Опусти телефон чуть ниже",
  pitch_raise_phone: "Подними телефон чуть выше"
});

/** @type {Readonly<Record<PlaylistBurstHintId, string>>} */
export const PLAYLIST_HINT_DICTIONARY = Object.freeze({
  playlist_next_pose: "Следующая поза",
  playlist_complete: "Вся подборка готова",
  spot_return_anchor: "Вернись на отметку",
  burst_hold_still: "Не двигайся, снимаю серию"
});

/** @type {Readonly<Record<AnyVoiceHintId, string>>} */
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
  left_shoulder_back: POSE_HINT_DICTIONARY.left_shoulder_back.text,
  right_shoulder_back: POSE_HINT_DICTIONARY.right_shoulder_back.text,
  left_shoulder_closer: POSE_HINT_DICTIONARY.left_shoulder_closer.text,
  right_shoulder_closer: POSE_HINT_DICTIONARY.right_shoulder_closer.text,
  left_elbow_closer: POSE_HINT_DICTIONARY.left_elbow_closer.text,
  left_elbow_back: POSE_HINT_DICTIONARY.left_elbow_back.text,
  right_elbow_closer: POSE_HINT_DICTIONARY.right_elbow_closer.text,
  right_elbow_back: POSE_HINT_DICTIONARY.right_elbow_back.text,
  left_knee_closer: POSE_HINT_DICTIONARY.left_knee_closer.text,
  left_knee_back: POSE_HINT_DICTIONARY.left_knee_back.text,
  right_knee_closer: POSE_HINT_DICTIONARY.right_knee_closer.text,
  right_knee_back: POSE_HINT_DICTIONARY.right_knee_back.text,
  straighten_posture: POSE_HINT_DICTIONARY.straighten_posture.text,
  almost: POSE_HINT_DICTIONARY.almost.text,
  hold: POSE_HINT_DICTIONARY.hold.text,
  ...TIMER_HINT_DICTIONARY,
  ...LIGHT_HINT_DICTIONARY,
  ...PHOTOBOMBER_HINT_DICTIONARY,
  ...FACE_HINT_DICTIONARY,
  ...SHUTTER_QUALITY_HINT_DICTIONARY,
  ...PORTRAIT_HINT_DICTIONARY,
  ...GAZE_HINT_DICTIONARY,
  ...PITCH_HINT_DICTIONARY,
  ...PLAYLIST_HINT_DICTIONARY
});

/**
 * Разрешает текст реплики для озвучки на русском или английском языке:
 * для `"EN"` приоритет у `VOICE_HINTS_CATALOG_EN[hintId]`, для `"RU"` (по умолчанию)
 * сохраняется приоритет явно переданного непустого `fallbackText` и `VOICE_HINTS_CATALOG`.
 * @param {AnyVoiceHintId | "" | null | undefined} hintId
 * @param {string} [fallbackText]
 * @param {import("./types.js").UiLang} [voiceLang]
 * @returns {string}
 */
export function resolveVoiceHintText(hintId, fallbackText = "", voiceLang = "RU") {
  const normLang =
    typeof voiceLang === "string" && voiceLang.trim().toUpperCase() === "EN" ? "EN" : "RU";
  if (normLang === "EN") {
    if (hintId && Object.prototype.hasOwnProperty.call(VOICE_HINTS_CATALOG_EN, hintId)) {
      return VOICE_HINTS_CATALOG_EN[hintId];
    }
    if (typeof fallbackText === "string" && fallbackText.length > 0) {
      return fallbackText;
    }
    return "";
  }
  if (hintId && Object.prototype.hasOwnProperty.call(TIMER_HINT_DICTIONARY, hintId)) {
    return TIMER_HINT_DICTIONARY[/** @type {import("./types.js").TimerHintId} */ (hintId)];
  }
  if (typeof fallbackText === "string" && fallbackText.length > 0) {
    return fallbackText;
  }
  if (hintId && Object.prototype.hasOwnProperty.call(VOICE_HINTS_CATALOG, hintId)) {
    return VOICE_HINTS_CATALOG[hintId];
  }
  return "";
}
