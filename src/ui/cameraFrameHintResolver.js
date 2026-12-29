import { getEngineProfileCapabilities } from "../core/engineProfileLogic.js";
import { resolveFaceFrameHint } from "../core/faceExpressionAnalyzer.js";
import { INVALID_LIGHT_RESULT, resolveEffectiveFrameHint } from "../core/frameLightAnalyzer.js";
import { POSE_HINT_DICTIONARY } from "../core/voiceHintsCatalog.js";

/**
 * Разрешает приоритетную HUD-подсказку и речевые триггеры для кадра камеры.
 * Выделено из `cameraFrameGates.js` для соблюдения бюджета строк.
 * @param {import("./cameraFrameGates.js").ResolveHintInput} p
 * @param {{
 *   cameraAdapter?: import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null,
 *   lightSampler?: import("../core/engineTypes.js").FrameLightSamplerService | null,
 *   lastPitchSnapshot: import("../core/pitchGuidanceLogic.js").PitchGuidanceSnapshot | null,
 *   lastGazeResult: import("../core/gazeLockAnalyzer.js").GazeLockResult
 * }} deps
 */
export function resolveCameraFrameHintAndSpeech(p, deps) {
  const caps = getEngineProfileCapabilities(p.engineProfile);
  const lightAnalysis = caps.useLightAnalyzer
    ? deps.cameraAdapter
      ? deps.cameraAdapter.sampleLight(p.userLandmarks, p.now).analysis
      : deps.lightSampler
        ? deps.lightSampler.sample(p.video, p.userLandmarks, p.now).analysis
        : INVALID_LIGHT_RESULT
    : INVALID_LIGHT_RESULT;
  const activeGate = p.gate.blocked ? p.gate : p.qGate.blocked && p.qGate.hintId ? p.qGate : null;
  const pitch = p.pitchSnapshot !== undefined ? p.pitchSnapshot : deps.lastPitchSnapshot;
  const gaze = p.gazeResult !== undefined ? p.gazeResult : deps.lastGazeResult;

  const rawId = p.decision.hintId;
  const poseEntry =
    rawId && Object.prototype.hasOwnProperty.call(POSE_HINT_DICTIONARY, rawId)
      ? POSE_HINT_DICTIONARY[/** @type {import("../core/types.js").PoseHintId} */ (rawId)]
      : null;
  const isPriority1 = Boolean(
    poseEntry?.priority === 1 || /** @type {string} */ (rawId) === "face_come_closer"
  );
  const usePitch = Boolean(
    !activeGate &&
    !isPriority1 &&
    p.decision.trackingState !== "free" &&
    p.cooldownMs <= 0 &&
    !p.isTimerRunning &&
    pitch?.active &&
    pitch.hasData &&
    !pitch.isLocked &&
    pitch.hintId &&
    pitch.hint
  );

  /**
   * @param {string} hint
   * @param {string} hintId
   * @param {boolean} isPitchHint
   */
  const mkHint = (hint, hintId, isPitchHint) => ({
    hint,
    hintId,
    isLightHint: false,
    isFaceHint: false,
    isPitchHint
  });
  const resolvedHint = activeGate
    ? mkHint(activeGate.hint, activeGate.hintId || "", false)
    : usePitch && pitch?.hintId
      ? mkHint(pitch.hint, pitch.hintId, true)
      : {
          ...resolveFaceFrameHint(
            resolveEffectiveFrameHint(
              {
                hint: p.decision.hint,
                hintId: p.decision.hintId,
                trackingState: p.decision.trackingState,
                cooldownMs: p.cooldownMs
              },
              lightAnalysis
            ),
            p.faceResult,
            p.decision.score,
            p.decision.trackingState,
            p.cooldownMs
          ),
          isPitchHint: false
        };

  const busy = p.isTimerRunning;
  const shouldSpeakHint =
    Boolean(p.decision.hasVoicePresence) &&
    (p.decision.shouldSpeak ||
      Boolean(activeGate) ||
      ((resolvedHint.isPitchHint || resolvedHint.isLightHint || resolvedHint.isFaceHint) &&
        !busy)) &&
    p.cooldownMs <= 0;

  const gazeVoiceHint =
    !shouldSpeakHint &&
    Boolean(p.decision.hasVoicePresence) &&
    p.decision.trackingState !== "free" &&
    p.decision.trackingState !== "waiting" &&
    !busy &&
    p.cooldownMs <= 0 &&
    gaze?.valid &&
    gaze.shouldHint &&
    gaze.hintId
      ? { hintId: gaze.hintId, hint: gaze.hint }
      : null;

  return { resolvedHint, shouldSpeakHint, gazeVoiceHint };
}
