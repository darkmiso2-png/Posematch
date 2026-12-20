import { IDLE_BLINK_BLUR_RESULT } from "../core/blinkBlurGateLogic.js";
import { getEngineProfileCapabilities } from "../core/engineProfileLogic.js";
import {
  INVALID_FACE_RESULT,
  createFaceExpressionAnalyzer,
  resolveFaceFrameHint
} from "../core/faceExpressionAnalyzer.js";
import {
  extractEulerFromFaceLandmarks,
  extractEulerFromFaceMatrix
} from "../core/facePoseLogic.js";
import { INVALID_LIGHT_RESULT, resolveEffectiveFrameHint } from "../core/frameLightAnalyzer.js";
import { INVALID_GAZE_RESULT, createGazeLockAnalyzer } from "../core/gazeLockAnalyzer.js";
import { createPhotobomberGate } from "../core/photobomberGateLogic.js";
import { POSE_HINT_DICTIONARY } from "../core/voiceHintsCatalog.js";
import { createFaceLandmarkerService } from "../services/faceLandmarkerService.js";
import { createFrameLightSamplerService } from "../services/frameLightSamplerService.js";
import { createShutterQualityGateService } from "../services/shutterQualityGateService.js";

const FACE_BLENDSHAPES_MAX_AGE_MS = 600;

/** @type {Readonly<import("../core/engineTypes.js").PhotobomberGateResult>} */
const IDLE_PHOTOBOMBER_RESULT = Object.freeze({
  blocked: false,
  hasPhotobomber: false,
  yielded: false,
  hintId: null,
  hint: "",
  otherPeopleCount: 0
});

/**
 * @typedef {ReturnType<ReturnType<typeof import("../core/cameraFramePipeline.js").createCameraFramePipeline>["evaluateFrame"]>} FrameDecision
 * @typedef {{ lightSamplerService?: import("../core/engineTypes.js").FrameLightSamplerService, faceLandmarkerService?: import("../core/engineTypes.js").FaceLandmarkerService, faceExpressionOptions?: import("../core/engineTypes.js").FaceExpressionOptions, gazeLockOptions?: import("../core/gazeLockAnalyzer.js").GazeLockOptions, photobomberGateOptions?: import("../core/engineTypes.js").PhotobomberGateOptions, shutterQualityGateService?: ReturnType<typeof createShutterQualityGateService> }} CameraFrameGatesOptions
 * @typedef {{ decision: FrameDecision, ref: import("../core/types.js").PoseReference, video: HTMLVideoElement, preparedSource: HTMLVideoElement | HTMLCanvasElement | null, candidates: import("../core/types.js").JointPoint[][], userLandmarks: import("../core/types.js").JointPoint[] | null, threshold: number, captureMode: import("../core/types.js").CaptureMode, isRecordingPose: boolean, isTimerRunning: boolean, dtMs: number, now: number, lastTimestamp: number, engineProfile?: import("../core/types.js").EngineProfile, facingMode?: "user" | "environment" | "", trackingMode?: import("../core/types.js").TrackingMode, preDetectedFace?: import("../core/faceTypes.js").FaceLandmarkerDetectResult | null, preDetectedFaceTimestampMs?: number | null, headYawDeg?: number | null, pitchSnapshot?: import("../core/pitchGuidanceLogic.js").PitchGuidanceSnapshot | null }} EvaluateGatesInput
 * @typedef {{ decision: FrameDecision, gate: ReturnType<ReturnType<typeof createPhotobomberGate>["evaluate"]>, qGate: ReturnType<ReturnType<typeof createShutterQualityGateService>["evaluate"]>, faceResult: ReturnType<ReturnType<typeof createFaceExpressionAnalyzer>["analyze"]>, video: HTMLVideoElement, userLandmarks: import("../core/types.js").JointPoint[] | null, now: number, cooldownMs: number, isRecordingPose: boolean, isTimerRunning: boolean, engineProfile?: import("../core/types.js").EngineProfile, gazeResult?: import("../core/gazeLockAnalyzer.js").GazeLockResult | null, pitchSnapshot?: import("../core/pitchGuidanceLogic.js").PitchGuidanceSnapshot | null }} ResolveHintInput
 */

/** Координатор гейтов автозатвора, взгляда в задний объектив `[AI-29]` и наклона `[2.7]`. @param {CameraFrameGatesOptions} [options] */
export function createCameraFrameGates(options = {}) {
  const photobomberGate = createPhotobomberGate(options.photobomberGateOptions);
  const qualityGate = options.shutterQualityGateService || createShutterQualityGateService();
  const lightSampler = options.lightSamplerService || createFrameLightSamplerService();
  const faceLandmarker = options.faceLandmarkerService || createFaceLandmarkerService();
  const faceAnalyzer = createFaceExpressionAnalyzer(options.faceExpressionOptions);
  const gazeAnalyzer = createGazeLockAnalyzer(options.gazeLockOptions);

  /** @type {{ blendshapes: import("../core/faceTypes.js").FaceBlendshapeCategory[] | null, timestampMs: number } | null} */
  let lastFaceBlendshapes = null;
  /** @type {import("../core/gazeLockAnalyzer.js").GazeLockResult} */
  let lastGazeResult = INVALID_GAZE_RESULT;
  /** @type {import("../core/pitchGuidanceLogic.js").PitchGuidanceSnapshot | null} */
  let lastPitchSnapshot = null;
  /** @type {import("../core/faceTypes.js").FaceLandmarkerDetectResult | null} */
  let lastPreFaceRef = null;
  let lastPreFaceTs = -1;

  /** @param {number} [now] */
  function getLastFaceBlendshapes(now) {
    if (!lastFaceBlendshapes) return null;
    if (typeof now === "number" && Number.isFinite(now)) {
      const age = now - lastFaceBlendshapes.timestampMs;
      if (age < 0 || age > FACE_BLENDSHAPES_MAX_AGE_MS) return null;
    }
    return lastFaceBlendshapes;
  }

  const clearEphemeral = (keepPitch = false) => {
    lastFaceBlendshapes = null;
    lastGazeResult = INVALID_GAZE_RESULT;
    if (!keepPitch) lastPitchSnapshot = null;
    lastPreFaceRef = null;
    lastPreFaceTs = -1;
  };
  const resetTransient = (/** @type {boolean} */ resetPb) => {
    if (resetPb) photobomberGate.reset();
    qualityGate.reset();
    faceAnalyzer.resetHysteresis();
    gazeAnalyzer.resetHysteresis();
    clearEphemeral();
  };
  const disposeResources = (/** @type {boolean} */ resetPb) => {
    if (resetPb) photobomberGate.reset();
    qualityGate.dispose();
    faceAnalyzer.reset();
    gazeAnalyzer.reset();
    clearEphemeral();
    faceLandmarker.dispose();
    lightSampler.dispose();
  };
  /** @param {boolean} resetLock */
  const clearDetection = (resetLock) => {
    resetTransient(true);
    faceAnalyzer.reset();
    gazeAnalyzer.reset();
    if (resetLock) lightSampler.reset();
  };

  /** @param {EvaluateGatesInput} p */
  function evaluateGates(p) {
    const caps = getEngineProfileCapabilities(p.engineProfile);
    const isFaceMode = p.trackingMode === "face" || p.ref?.trackingMode === "face";
    const isRear = p.facingMode === "environment";
    lastPitchSnapshot = p.pitchSnapshot ?? null;

    if (
      !isFaceMode &&
      !caps.usePhotobomberGate &&
      !caps.useFaceLandmarker &&
      !caps.useBlinkBlurGate
    ) {
      gazeAnalyzer.resetHysteresis();
      clearEphemeral(true);
      return {
        gate: IDLE_PHOTOBOMBER_RESULT,
        qGate: IDLE_BLINK_BLUR_RESULT,
        gateBlocked: false,
        faceResult: INVALID_FACE_RESULT,
        gazeResult: INVALID_GAZE_RESULT,
        lastFaceBlendshapes: null
      };
    }

    const isBlockedByState =
      p.isRecordingPose ||
      p.isTimerRunning ||
      (p.decision.cooldownMs > 0 && !p.decision.shouldShoot);
    const gateCtx = {
      score: p.decision.score,
      threshold: p.threshold,
      autoEnabled: p.captureMode !== "manual",
      isBlockedByState,
      dtMs: p.dtMs
    };
    const gate =
      caps.usePhotobomberGate && !isFaceMode
        ? photobomberGate.evaluate({
            ...gateCtx,
            candidates: p.candidates,
            primaryLandmarks: p.userLandmarks
          })
        : IDLE_PHOTOBOMBER_RESULT;
    const faceBlocked = gate.blocked || isBlockedByState;
    const rFace = /** @type {import("../core/engineTypes.js").PoseReferenceWithFace} */ (p.ref);
    /** @type {import("../core/engineTypes.js").FaceBlendshapesInput | null | undefined} */
    let faceBlendshapes;
    let faceResult = INVALID_FACE_RESULT;
    /** @type {import("../core/gazeLockAnalyzer.js").GazeLockResult} */
    let gazeResult = INVALID_GAZE_RESULT;

    /** @param {import("../core/faceTypes.js").FaceLandmarkerDetectResult} face */
    const evalFaceAndGaze = (face, runFace, runGaze = true) => {
      if (Array.isArray(face.blendshapes)) {
        lastFaceBlendshapes = { blendshapes: face.blendshapes, timestampMs: p.now };
      }
      if (runFace) {
        faceResult = faceAnalyzer.analyze({
          blendshapes: face.blendshapes,
          refBlendshapes: rFace.faceBlendshapes ?? null,
          refMood: rFace.expressionMood ?? null,
          now: p.now
        });
      }
      if (!isRear) {
        gazeAnalyzer.resetHysteresis();
        gazeResult = INVALID_GAZE_RESULT;
        return;
      }
      if (!runGaze) {
        gazeResult = gazeAnalyzer.getLastResult(p.now);
        return;
      }
      const resolvedYawDeg =
        typeof p.headYawDeg === "number" && Number.isFinite(p.headYawDeg)
          ? p.headYawDeg
          : (extractEulerFromFaceMatrix(face.transformationMatrix)?.yawDeg ??
            extractEulerFromFaceLandmarks(face.faceLandmarks)?.yawDeg ??
            null);
      gazeResult = gazeAnalyzer.analyze({
        facingMode: p.facingMode,
        blendshapes: face.blendshapes ?? null,
        faceLandmarks: face.faceLandmarks ?? null,
        headYawDeg: resolvedYawDeg,
        now: p.now
      });
    };

    const readyForFace =
      caps.useFaceLandmarker &&
      !faceBlocked &&
      p.decision.score >= faceAnalyzer.getReadyScoreThreshold();
    const shouldInfer =
      readyForFace &&
      faceAnalyzer.shouldRunInference({ score: p.decision.score, now: p.now, isBlocked: false });

    if (isFaceMode) {
      const preFace = p.preDetectedFace || null;
      faceBlendshapes = preFace?.blendshapes ?? null;
      if (!readyForFace) faceAnalyzer.resetHysteresis();
      else if (preFace?.blendshapes && shouldInfer) faceAnalyzer.markInferenceRun(p.now);
      else faceResult = faceAnalyzer.getLastResult();
      if (preFace && !faceBlocked) {
        const preTs =
          typeof p.preDetectedFaceTimestampMs === "number" ? p.preDetectedFaceTimestampMs : p.now;
        const isFreshFrame = preFace !== lastPreFaceRef || preTs !== lastPreFaceTs;
        [lastPreFaceRef, lastPreFaceTs] = [preFace, preTs];
        evalFaceAndGaze(preFace, Boolean(preFace.blendshapes && shouldInfer), isFreshFrame);
      } else if (faceBlocked || !isRear) {
        [lastPreFaceRef, lastPreFaceTs] = [null, -1];
        gazeAnalyzer.resetHysteresis();
      } else {
        gazeResult = gazeAnalyzer.getLastResult(p.now);
      }
    } else if (!readyForFace) {
      faceBlendshapes = null;
      faceAnalyzer.resetHysteresis();
      gazeAnalyzer.resetHysteresis();
    } else if (shouldInfer) {
      const detected = faceLandmarker.detectForVideo(p.preparedSource || p.video, p.lastTimestamp);
      faceAnalyzer.markInferenceRun(p.now);
      faceBlendshapes = detected.blendshapes;
      evalFaceAndGaze(detected, true);
    } else {
      faceResult = faceAnalyzer.getLastResult();
      gazeResult = isRear
        ? gazeAnalyzer.getLastResult(p.now)
        : (gazeAnalyzer.resetHysteresis(), INVALID_GAZE_RESULT);
    }

    const qGate = caps.useBlinkBlurGate
      ? qualityGate.evaluate({
          ...gateCtx,
          video: p.video,
          userLandmarks: p.userLandmarks,
          blendshapes: faceBlendshapes,
          isBlockedByState: faceBlocked,
          now: p.now
        })
      : IDLE_BLINK_BLUR_RESULT;
    lastGazeResult = gazeResult;
    return {
      gate,
      qGate,
      gateBlocked: gate.blocked || qGate.blocked,
      faceResult,
      gazeResult,
      lastFaceBlendshapes: getLastFaceBlendshapes(p.now)
    };
  }

  /** @param {ResolveHintInput} p */
  function resolveHintAndSpeech(p) {
    const caps = getEngineProfileCapabilities(p.engineProfile);
    const lightAnalysis = caps.useLightAnalyzer
      ? lightSampler.sample(p.video, p.userLandmarks, p.now).analysis
      : INVALID_LIGHT_RESULT;
    const activeGate = p.gate.blocked ? p.gate : p.qGate.blocked && p.qGate.hintId ? p.qGate : null;
    const pitch = p.pitchSnapshot !== undefined ? p.pitchSnapshot : lastPitchSnapshot;
    const gaze = p.gazeResult !== undefined ? p.gazeResult : lastGazeResult;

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
      !p.isRecordingPose &&
      !p.isTimerRunning &&
      pitch?.active &&
      pitch.hasData &&
      !pitch.isLocked &&
      pitch.hintId &&
      pitch.hint
    );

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

    const busy = p.isRecordingPose || p.isTimerRunning;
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

  return {
    clearDetection,
    resetForFree: () => resetTransient(false),
    resetForWaiting: () => resetTransient(true),
    resetForSession: () => disposeResources(true),
    dispose: () => disposeResources(false),
    evaluateGates,
    resolveHintAndSpeech,
    getLastFaceBlendshapes,
    /** @param {number} now */
    markGazeHintSpoken: (now) => gazeAnalyzer.markSpoken(now)
  };
}
