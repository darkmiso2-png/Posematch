/**
 * Pure DOM-free English voice hint catalog matching all 64 keys of `VOICE_HINTS_CATALOG`.
 */

/** @type {string} */
export const VOICE_PRIME_TEXT_EN = "Voice hints enabled";

/** @type {Readonly<Record<import("./voiceHintsCatalog.js").AnyVoiceHintId, string>>} */
export const VOICE_HINTS_CATALOG_EN = Object.freeze({
  // Priority 1 — Framing
  enter_frame: "Step into the frame",
  step_back: "Step back",
  step_closer: "Step closer",
  move_left: "Move slightly left",
  move_right: "Move slightly right",

  // Priority 2 — Torso & head
  level_shoulders: "Level your shoulders",
  turn_left: "Turn slightly left",
  turn_right: "Turn slightly right",
  tilt_head_left: "Tilt your head left",
  tilt_head_right: "Tilt your head right",

  // Priority 3 — Arms
  left_arm_up: "Raise your left arm",
  left_arm_down: "Lower your left arm",
  right_arm_up: "Raise your right arm",
  right_arm_down: "Lower your right arm",
  bend_left_arm: "Bend your left arm",
  bend_right_arm: "Bend your right arm",
  straight_left_arm: "Straighten your left arm",
  straight_right_arm: "Straighten your right arm",

  // Priority 4 — Legs
  legs_wider: "Spread your legs slightly",
  legs_narrower: "Bring your legs closer",
  bend_left_leg: "Bend your left knee",
  bend_right_leg: "Bend your right knee",

  // Priority 5 — 3D depth & posture
  left_shoulder_back: "Rotate your left shoulder back",
  right_shoulder_back: "Rotate your right shoulder back",
  left_shoulder_closer: "Bring your left shoulder closer",
  right_shoulder_closer: "Bring your right shoulder closer",
  left_elbow_closer: "Bring your left elbow forward",
  left_elbow_back: "Move your left elbow back",
  right_elbow_closer: "Bring your right elbow forward",
  right_elbow_back: "Move your right elbow back",
  left_knee_closer: "Bring your left knee forward",
  left_knee_back: "Move your left knee back",
  right_knee_closer: "Bring your right knee forward",
  right_knee_back: "Move your right knee back",
  straighten_posture: "Straighten your back and neck",

  // Priority 6 — Lock
  almost: "Almost there",
  hold: "Hold still",

  // Timer
  t3: "Three",
  t2: "Two",
  t1: "One",

  // Light
  light_too_dark: "Too dark, add more light",
  light_too_bright: "Too bright, reduce light",
  light_backlight: "Backlight detected, face the light",
  light_face_clipping: "Face overexposed, step into soft shade",
  light_low_contrast: "Low contrast, change background",

  // Photobomber
  photobomber_wait: "Wait, someone is behind you",

  // Face expression
  face_relax_brows: "Relax your eyebrows",
  face_relax_jaw: "Relax your face and lips",
  face_soft_smile: "Soften up, add a gentle smile",
  face_open_eyes: "Open your eyes",

  // Shutter quality
  shutter_hold_still: "Hold still, taking photo",

  // Portrait Face-Only ([AI-40])
  face_come_closer: "Move a bit closer to the camera",
  face_turn_left: "Turn your head slightly left",
  face_turn_right: "Turn your head slightly right",
  face_chin_up: "Lift your chin slightly",
  face_chin_down: "Lower your chin slightly",
  face_hold: "Perfect, hold still",

  // Rear-Lens Gaze Lock ([AI-29])
  gaze_look_lens: "Look into the camera lens",

  // Target Camera Pitch ([2.7])
  pitch_lower_phone: "Lower the phone slightly",
  pitch_raise_phone: "Raise the phone slightly",

  // Playlists, Spot Anchor & Burst ([3.1], [AI-24], [2.2])
  playlist_next_pose: "Next pose",
  playlist_complete: "Playlist complete",
  spot_return_anchor: "Step back to the mark",
  burst_hold_still: "Hold still, taking burst"
});
