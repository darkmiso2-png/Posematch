/**
 * DOM-free реестр русских голосовых подсказок офлайн-аудиопака `[1.6]` (ровно 65 фраз:
 * 64 ключа `VOICE_HINTS_CATALOG` + тестовая фраза `voice_prime`).
 */

import { VOICE_HINTS_CATALOG, VOICE_PRIME_TEXT } from "./voiceHintsCatalog.js";

export const VOICE_PACK_PRIME_ID = "voice_prime";

/**
 * @typedef {import("./voiceHintsCatalog.js").AnyVoiceHintId | typeof VOICE_PACK_PRIME_ID} VoicePackHintId
 */

/** @type {Readonly<Record<VoicePackHintId, string>>} */
export const VOICE_PACK_RU_HINTS = Object.freeze({
  ...VOICE_HINTS_CATALOG,
  [VOICE_PACK_PRIME_ID]: VOICE_PRIME_TEXT
});

/**
 * Список реально сгенерированных RU-клипов в `assets/voice/ru/<id>.mp3`.
 * Остаётся пустым (`0` HTTP 404 в браузере) до запуска `scripts/generate-voice-pack.mjs --all`.
 * @type {readonly string[]}
 */
export const AVAILABLE_VOICE_PACK_RU_IDS = Object.freeze([
  "enter_frame",
  "step_back",
  "step_closer",
  "move_left",
  "move_right",
  "level_shoulders",
  "turn_left",
  "turn_right",
  "tilt_head_left",
  "tilt_head_right",
  "left_arm_up",
  "left_arm_down",
  "right_arm_up",
  "right_arm_down",
  "bend_left_arm",
  "bend_right_arm",
  "straight_left_arm",
  "straight_right_arm",
  "legs_wider",
  "legs_narrower",
  "bend_left_leg",
  "bend_right_leg",
  "left_shoulder_back",
  "right_shoulder_back",
  "left_shoulder_closer",
  "right_shoulder_closer",
  "left_elbow_closer",
  "left_elbow_back",
  "right_elbow_closer",
  "right_elbow_back",
  "left_knee_closer",
  "left_knee_back",
  "right_knee_closer",
  "right_knee_back",
  "straighten_posture",
  "almost",
  "hold",
  "t3",
  "t2",
  "t1",
  "light_too_dark",
  "light_too_bright",
  "light_backlight",
  "light_face_clipping",
  "light_low_contrast",
  "photobomber_wait",
  "face_relax_brows",
  "face_relax_jaw",
  "face_soft_smile",
  "face_open_eyes",
  "shutter_hold_still",
  "face_come_closer",
  "face_turn_left",
  "face_turn_right",
  "face_chin_up",
  "face_chin_down",
  "face_hold",
  "gaze_look_lens",
  "pitch_lower_phone",
  "pitch_raise_phone",
  "playlist_next_pose",
  "playlist_complete",
  "spot_return_anchor",
  "burst_hold_still",
  "voice_prime"
]);
