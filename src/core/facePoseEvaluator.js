/**
 * DOM-free оценщик портретного режима Face-Only (`[AI-40]`):
 * EMA-сглаживание, зеркальная геометрия (`mirrorCamera` × `mirrorRef`), скоринг 0..100,
 * приоритетные подсказки (`PORTRAIT_HINT_DICTIONARY`), `turnDirection` и `breakdownFactors`.
 */

import { stepAutoShutter } from "./cameraHudLogic.js";
import { createPresenceTracker } from "./engineProfileLogic.js";
import {
  deriveFallbackFaceDataFromPoseLandmarks,
  extractFacePoseFromDetection,
  mirrorFaceReferencePose,
  sanitizeFaceReferencePose
} from "./facePoseLogic.js";
import { normalizeUiLang, t } from "./i18n.js";
import { resolveCameraTrackingState } from "./poseHints.js";
import { clamp } from "./poseMath.js";
import {
  POSE_HINT_DICTIONARY,
  PORTRAIT_HINT_DICTIONARY,
  resolveVoiceHintText
} from "./voiceHintsCatalog.js";

/**
 * @typedef {import("./faceTypes.js").FaceReferencePose} FacePose
 * @typedef {import("./faceTypes.js").FacePoseEvaluation} FaceEval
 * @typedef {import("./faceTypes.js").FaceBreakdownFactor} FaceFactor
 * @typedef {import("./faceTypes.js").FaceLandmarkerDetectResult | FacePose | null | undefined} FaceInput
 * @typedef {{
 *   ref: import("./types.js").PoseReference | null, faceDetection: FaceInput,
 *   mirrorCamera?: boolean, mirrorRef?: boolean, dtMs?: number, timestamp?: number,
 *   threshold?: number, captureMode?: import("./types.js").CaptureMode,
 *   shootingRole?: import("./types.js").ShootingRole, streamReady?: boolean,
 *   isTimerRunning?: boolean, prevHoldMs?: number, prevCooldownMs?: number, lang?: unknown
 * }} EvaluateFaceFrameInput
 */

const EMA_TAU_MS = 85;
const r1 = (/** @type {number} */ v) => Math.round(v * 10) / 10;
const r4 = (/** @type {number} */ v) => Math.round(v * 10000) / 10000;
const mix = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ t) =>
  a + (b - a) * t;

/** @type {Readonly<FaceEval>} */
const EMPTY_FACE_EVALUATION = Object.freeze({
  detected: false,
  score: 0,
  hint: PORTRAIT_HINT_DICTIONARY.face_come_closer,
  hintId: "face_come_closer",
  yawDiffDeg: 0,
  pitchDiffDeg: 0,
  rollDiffDeg: 0,
  scaleDiffRatio: 0,
  turnDirection: "none",
  liveFace: null,
  breakdownFactors: []
});

/** @param {import("./types.js").UiLang} lang @returns {Readonly<FaceEval>} */
function buildEmptyFaceEval(lang) {
  if (lang === "RU") return EMPTY_FACE_EVALUATION;
  return Object.freeze({
    ...EMPTY_FACE_EVALUATION,
    hint: resolveVoiceHintText("face_come_closer", PORTRAIT_HINT_DICTIONARY.face_come_closer, lang)
  });
}
/** @param {FacePose | null} prev @param {FacePose} next @param {number} dtMs @returns {FacePose} */
function smoothFacePose(prev, next, dtMs) {
  if (!prev) return next;
  const dt = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 33;
  const t = clamp(1 - Math.exp(-dt / EMA_TAU_MS), 0.2, 0.72);
  const yawDeg = mix(prev.yawDeg, next.yawDeg, t);
  return {
    yawDeg: r1(yawDeg),
    pitchDeg: r1(mix(prev.pitchDeg, next.pitchDeg, t)),
    rollDeg: r1(mix(prev.rollDeg, next.rollDeg, t)),
    centerX: r4(mix(prev.centerX, next.centerX, t)),
    centerY: r4(mix(prev.centerY, next.centerY, t)),
    radiusX: r4(mix(prev.radiusX, next.radiusX, t)),
    radiusY: r4(mix(prev.radiusY, next.radiusY, t)),
    eyeLineY: r4(mix(prev.eyeLineY, next.eyeLineY, t)),
    noseOffsetX: r4(mix(prev.noseOffsetX, next.noseOffsetX, t)),
    isProfile: Math.abs(yawDeg) >= 45,
    autoDetected: next.autoDetected !== false
  };
}

/** @param {import("./types.js").PoseReference | null | undefined} ref @param {boolean} mir */
function resolveTargetFace(ref, mir) {
  if (!ref) return null;
  const base =
    sanitizeFaceReferencePose(ref.faceData) ||
    deriveFallbackFaceDataFromPoseLandmarks(ref.landmarks);
  return base ? (mir ? mirrorFaceReferencePose(base) : base) : null;
}

/** @param {FaceInput} det @param {boolean} mir */
function resolveLiveFace(det, mir) {
  if (!det) return null;
  const direct =
    "yawDeg" in det && "centerX" in det
      ? sanitizeFaceReferencePose(det)
      : extractFacePoseFromDetection(det);
  return direct ? (mir ? mirrorFaceReferencePose(direct) : direct) : null;
}

/**
 * Детерминированные причины потерь точности для `[2.10]` (`FaceBreakdownFactor[]`).
 * @param {number[]} diffs @param {number[]} errs @returns {FaceFactor[]}
 */
function buildBreakdownFactors(diffs, errs) {
  const [yd, pd, rd, sd] = diffs;
  const [ye, pe, re, se] = errs;
  /** @type {Array<FaceFactor & { o: number }>} */
  const items = [];
  /** @param {boolean} ok @param {import("./runtimeTypes.js").ShotBreakdownReasonId} id @param {number} w @param {number} o */
  const add = (ok, id, w, o) => ok && w > 0 && items.push({ reasonId: id, lossWeight: r1(w), o });
  add(Math.abs(yd) >= 8, yd < 0 ? "face_yaw_left" : "face_yaw_right", ye * 36, 0);
  add(Math.abs(pd) >= 7, pd > 0 ? "face_pitch_up" : "face_pitch_down", pe * 24, 1);
  add(Math.abs(rd) >= 7, rd < 0 ? "face_roll_left" : "face_roll_right", re * 18, 2);
  add(sd <= -0.18 || sd >= 0.22, sd < 0 ? "face_too_far" : "face_too_close", se * 14, 3);
  items.sort((a, b) => b.lossWeight - a.lossWeight || a.o - b.o);
  return items.map(({ reasonId, lossWeight }) => ({ reasonId, lossWeight }));
}

/**
 * Выбирает приоритетную подсказку и направление докрута головы.
 * @param {number} score @param {number} thr @param {number} yd @param {number} pd
 * @param {number} rd @param {number} sd @param {number} dx @param {number} size
 * @param {import("./types.js").UiLang} [lang]
 * @returns {{ hintId: string, hint: string, turnDirection: "left" | "right" | "none" }}
 */
function pickPortraitHint(score, thr, yd, pd, rd, sd, dx, size, lang = "RU") {
  /** @param {import("./voiceHintsCatalog.js").AnyVoiceHintId} id @param {string} ru */
  const txt = (id, ru) => resolveVoiceHintText(id, ru, lang);
  if (score >= thr) {
    return {
      hintId: "face_hold",
      hint: txt("face_hold", PORTRAIT_HINT_DICTIONARY.face_hold),
      turnDirection: "none"
    };
  }
  /** @type {"left" | "right" | "none"} */
  const turn = Math.abs(yd) >= 9 ? (yd > 0 ? "left" : "right") : "none";
  /** @param {import("./voiceHintsCatalog.js").AnyVoiceHintId} id @param {string} ru @param {"left" | "right" | "none"} [dir] */
  const out = (id, ru, dir = turn) => ({ hintId: id, hint: txt(id, ru), turnDirection: dir });

  if (sd < -0.24 || size < 0.08) {
    return out("face_come_closer", PORTRAIT_HINT_DICTIONARY.face_come_closer);
  }
  if (sd > 0.32) return out("step_back", POSE_HINT_DICTIONARY.step_back.text);
  if (Math.abs(dx) > 0.16) {
    const id = dx > 0 ? "move_left" : "move_right";
    return out(id, POSE_HINT_DICTIONARY[id].text);
  }
  const [yn, pn, rn] = [Math.abs(yd) / 10, Math.abs(pd) / 9, Math.abs(rd) / 9];
  if (Math.max(yn, pn, rn) >= 1) {
    if (yn >= pn && yn >= rn) {
      const id = yd > 0 ? "face_turn_left" : "face_turn_right";
      return out(id, PORTRAIT_HINT_DICTIONARY[id], yd > 0 ? "left" : "right");
    }
    if (pn >= rn) {
      const id = pd < 0 ? "face_chin_up" : "face_chin_down";
      return out(id, PORTRAIT_HINT_DICTIONARY[id]);
    }
    const id = rd > 0 ? "tilt_head_left" : "tilt_head_right";
    return out(id, POSE_HINT_DICTIONARY[id].text);
  }
  return out("almost", POSE_HINT_DICTIONARY.almost.text);
}

/** @param {FacePose} target @param {FacePose} live @param {number} threshold @param {import("./types.js").UiLang} [lang] @returns {FaceEval} */
function scoreFaceMatch(target, live, threshold, lang = "RU") {
  const [yd, pd, rd] = [
    r1(live.yawDeg - target.yawDeg),
    r1(live.pitchDeg - target.pitchDeg),
    r1(live.rollDeg - target.rollDeg)
  ];
  const [dx, dy] = [live.centerX - target.centerX, live.centerY - target.centerY];
  const liveSize = (live.radiusX + live.radiusY) * 0.5;
  const refSize = Math.max(0.04, (target.radiusX + target.radiusY) * 0.5);
  const sd = Math.round(((liveSize - refSize) / refSize) * 1000) / 1000;
  const ye = clamp((Math.abs(yd) - 3) / 32, 0, 1);
  const pe = clamp((Math.abs(pd) - 3) / 26, 0, 1);
  const re = clamp((Math.abs(rd) - 3) / 26, 0, 1);
  const se = clamp((Math.abs(sd) - 0.1) / 0.45, 0, 1);
  const posErr = clamp((Math.hypot(dx, dy) - 0.06) / 0.32, 0, 1);
  const wErr = 0.36 * ye + 0.24 * pe + 0.18 * re + 0.14 * se + 0.08 * posErr;
  const peak = Math.max(ye, pe, re, se * 0.85, posErr * 0.7);
  const score = Math.round(clamp((1 - clamp(wErr * 0.78 + peak * 0.22, 0, 1)) * 100, 0, 100));

  return {
    detected: true,
    score,
    ...pickPortraitHint(score, threshold, yd, pd, rd, sd, dx, liveSize, lang),
    yawDiffDeg: yd,
    pitchDiffDeg: pd,
    rollDiffDeg: rd,
    scaleDiffRatio: sd,
    liveFace: live,
    breakdownFactors: buildBreakdownFactors([yd, pd, rd, sd], [ye, pe, re, se])
  };
}

/** Создаёт stateful-оценщик портретных кадров с EMA-сглаживанием и трекером присутствия. */
export function createFacePoseEvaluator() {
  /** @type {FacePose | null} */
  let smoothedLive = null;
  /** @type {FaceEval | null} */
  let lastEvaluation = null;
  const presence = createPresenceTracker(400, 4, 240);

  function reset() {
    smoothedLive = null;
    lastEvaluation = null;
    presence.reset();
  }

  /**
   * @param {{ ref: import("./types.js").PoseReference | null, faceDetection: FaceInput, mirrorCamera?: boolean, mirrorRef?: boolean, dtMs?: number, threshold?: number, lang?: unknown }} input
   * @returns {FaceEval}
   */
  function evaluate(input) {
    const lang = normalizeUiLang(input.lang);
    const target = resolveTargetFace(input.ref, Boolean(input.mirrorRef));
    const liveRaw = resolveLiveFace(input.faceDetection, Boolean(input.mirrorCamera));
    if (!target || !liveRaw) {
      smoothedLive = null;
      lastEvaluation = buildEmptyFaceEval(lang);
      return lastEvaluation;
    }
    smoothedLive = smoothFacePose(smoothedLive, liveRaw, input.dtMs ?? 33);
    lastEvaluation = scoreFaceMatch(target, smoothedLive, input.threshold ?? 85, lang);
    return lastEvaluation;
  }

  /** @param {EvaluateFaceFrameInput} input */
  function evaluateFrame(input) {
    const lang = normalizeUiLang(input.lang);
    const dtMs = input.dtMs ?? 16;
    const threshold = input.threshold ?? 85;
    const prev = { holdMs: input.prevHoldMs ?? 0, cooldownMs: input.prevCooldownMs ?? 0 };
    const isTimer = Boolean(input.isTimerRunning);
    const cameraReady = input.streamReady !== false;
    const faceEvaluation = evaluate(input);
    const autoOn = (input.captureMode || "auto") !== "manual" && input.shootingRole !== "friend";

    const detected = faceEvaluation.detected;
    const shouldResetProximity = !detected && presence.wasStable();
    const { hasVoicePresence, shouldPingProximity } = detected
      ? presence.step(dtMs, input.timestamp ?? 0)
      : (presence.reset(), { hasVoicePresence: false, shouldPingProximity: false });
    const s = stepAutoShutter(prev, {
      dtMs,
      hasPose: detected && autoOn,
      score: detected ? faceEvaluation.score : 0,
      threshold,
      isRecording: detected ? isTimer : false,
      cameraReady
    });
    const trackingState = detected
      ? resolveCameraTrackingState({
          hasPose: true,
          hasPerson: true,
          score: faceEvaluation.score,
          threshold
        })
      : /** @type {const} */ ("waiting");
    const locked = trackingState === "locked";
    const cd = s.cooldownMs;
    const lockHint =
      cd > 0
        ? t("cam.shotSaved", lang)
        : resolveVoiceHintText("face_hold", PORTRAIT_HINT_DICTIONARY.face_hold, lang);
    const waitHint = resolveVoiceHintText(
      "face_come_closer",
      PORTRAIT_HINT_DICTIONARY.face_come_closer,
      lang
    );
    return {
      mode: detected ? /** @type {const} */ ("detected") : /** @type {const} */ ("waiting"),
      trackingState,
      score: detected ? faceEvaluation.score : 0,
      hint: !detected ? waitHint : locked ? lockHint : faceEvaluation.hint,
      hintId: !detected ? "face_come_closer" : locked ? "face_hold" : faceEvaluation.hintId,
      holdMs: !detected || autoOn ? s.holdMs : 0,
      cooldownMs: cd,
      shouldShoot: detected && autoOn && s.shouldShoot,
      shouldSpeak: detected && hasVoicePresence && !locked && !isTimer && cd <= 0,
      hasVoicePresence,
      shouldPingProximity,
      shouldResetProximity,
      refLms: null,
      evaluation: null,
      faceEvaluation
    };
  }

  return {
    evaluate,
    evaluateFaceFrame: evaluateFrame,
    reset,
    getLastEvaluation: () => lastEvaluation
  };
}

/** @param {EvaluateFaceFrameInput} input */
export function evaluateFaceFrame(input) {
  return createFacePoseEvaluator().evaluateFaceFrame(input);
}
