import { IDLE_BLINK_BLUR_RESULT } from "../core/blinkBlurGateLogic.js";
import { getEngineProfileCapabilities } from "../core/engineProfileLogic.js";
import {
  INVALID_FACE_RESULT,
  createFaceExpressionAnalyzer,
  resolveFaceFrameHint
} from "../core/faceExpressionAnalyzer.js";
import { INVALID_LIGHT_RESULT, resolveEffectiveFrameHint } from "../core/frameLightAnalyzer.js";
import { createPhotobomberGate } from "../core/photobomberGateLogic.js";
import { createFaceLandmarkerService } from "../services/faceLandmarkerService.js";
import { createFrameLightSamplerService } from "../services/frameLightSamplerService.js";
import { createShutterQualityGateService } from "../services/shutterQualityGateService.js";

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
 * Координатор гейтов автозатвора (фотобомбер, моргание/смаз, выражение лица и освещённость).
 * @param {{
 *   lightSamplerService?: import("../core/engineTypes.js").FrameLightSamplerService,
 *   faceLandmarkerService?: import("../core/engineTypes.js").FaceLandmarkerService,
 *   faceExpressionOptions?: import("../core/engineTypes.js").FaceExpressionOptions,
 *   photobomberGateOptions?: import("../core/engineTypes.js").PhotobomberGateOptions,
 *   shutterQualityGateService?: ReturnType<typeof createShutterQualityGateService>
 * }} [options]
 */
export function createCameraFrameGates(options = {}) {
  const photobomberGate = createPhotobomberGate(options.photobomberGateOptions);
  const qualityGate = options.shutterQualityGateService || createShutterQualityGateService();
  const lightSampler = options.lightSamplerService || createFrameLightSamplerService();
  const faceLandmarker = options.faceLandmarkerService || createFaceLandmarkerService();
  const faceAnalyzer = createFaceExpressionAnalyzer(options.faceExpressionOptions);

  /** @param {boolean} resetLock */
  function clearDetection(resetLock) {
    photobomberGate.reset();
    qualityGate.reset();
    faceAnalyzer.reset();
    if (resetLock) lightSampler.reset();
  }

  function resetForFree() {
    qualityGate.reset();
    faceAnalyzer.resetHysteresis();
  }

  function resetForWaiting() {
    photobomberGate.reset();
    qualityGate.reset();
    faceAnalyzer.resetHysteresis();
  }

  function resetForSession() {
    photobomberGate.reset();
    qualityGate.dispose();
    faceAnalyzer.reset();
    faceLandmarker.dispose();
    lightSampler.dispose();
  }

  function dispose() {
    qualityGate.dispose();
    faceAnalyzer.reset();
    faceLandmarker.dispose();
    lightSampler.dispose();
  }

  /**
   * Оценивает гейты фотобомбера, выражения лица и качества затвора для распознанного кадра.
   * @param {{
   *   decision: ReturnType<ReturnType<typeof import("../core/cameraFramePipeline.js").createCameraFramePipeline>["evaluateFrame"]>,
   *   ref: import("../core/types.js").PoseReference,
   *   video: HTMLVideoElement,
   *   preparedSource: HTMLVideoElement | HTMLCanvasElement | null,
   *   candidates: import("../core/types.js").JointPoint[][],
   *   userLandmarks: import("../core/types.js").JointPoint[] | null,
   *   threshold: number,
   *   captureMode: import("../core/types.js").CaptureMode,
   *   isRecordingPose: boolean,
   *   isTimerRunning: boolean,
   *   dtMs: number,
   *   now: number,
   *   lastTimestamp: number,
   *   engineProfile?: import("../core/types.js").EngineProfile
   * }} p
   */
  function evaluateGates(p) {
    const caps = getEngineProfileCapabilities(p.engineProfile);
    if (!caps.usePhotobomberGate && !caps.useFaceLandmarker && !caps.useBlinkBlurGate) {
      return {
        gate: IDLE_PHOTOBOMBER_RESULT,
        qGate: IDLE_BLINK_BLUR_RESULT,
        gateBlocked: false,
        faceResult: INVALID_FACE_RESULT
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
    const gate = caps.usePhotobomberGate
      ? photobomberGate.evaluate({
          ...gateCtx,
          candidates: p.candidates,
          primaryLandmarks: p.userLandmarks
        })
      : IDLE_PHOTOBOMBER_RESULT;
    const faceBlocked = gate.blocked || isBlockedByState;
    /** @type {import("../core/engineTypes.js").FaceBlendshapesInput | null | undefined} */
    let faceBlendshapes;
    let faceResult = INVALID_FACE_RESULT;
    if (!caps.useFaceLandmarker) {
      faceAnalyzer.resetHysteresis();
      faceBlendshapes = null;
    } else if (p.decision.score < faceAnalyzer.getReadyScoreThreshold() || faceBlocked) {
      faceAnalyzer.resetHysteresis();
      faceBlendshapes = null;
    } else if (
      faceAnalyzer.shouldRunInference({ score: p.decision.score, now: p.now, isBlocked: false })
    ) {
      const detectedFace = faceLandmarker.detectForVideo(
        p.preparedSource || p.video,
        p.lastTimestamp
      );
      faceAnalyzer.markInferenceRun(p.now);
      faceBlendshapes = detectedFace.blendshapes;
      const rFace = /** @type {import("../core/engineTypes.js").PoseReferenceWithFace} */ (p.ref);
      faceResult = faceAnalyzer.analyze({
        blendshapes: detectedFace.blendshapes,
        refBlendshapes: rFace.faceBlendshapes ?? null,
        refMood: rFace.expressionMood ?? null,
        now: p.now
      });
    } else {
      faceResult = faceAnalyzer.getLastResult();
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
    return {
      gate,
      qGate,
      gateBlocked: gate.blocked || qGate.blocked,
      faceResult
    };
  }

  /**
   * Сэмплирует свет (только в `"advanced"`), выбирает итоговую подсказку кадра и флаг озвучки.
   * @param {{
   *   decision: ReturnType<ReturnType<typeof import("../core/cameraFramePipeline.js").createCameraFramePipeline>["evaluateFrame"]>,
   *   gate: ReturnType<ReturnType<typeof createPhotobomberGate>["evaluate"]>,
   *   qGate: ReturnType<ReturnType<typeof createShutterQualityGateService>["evaluate"]>,
   *   faceResult: ReturnType<ReturnType<typeof createFaceExpressionAnalyzer>["analyze"]>,
   *   video: HTMLVideoElement,
   *   userLandmarks: import("../core/types.js").JointPoint[] | null,
   *   now: number,
   *   cooldownMs: number,
   *   isRecordingPose: boolean,
   *   isTimerRunning: boolean,
   *   engineProfile?: import("../core/types.js").EngineProfile
   * }} p
   */
  function resolveHintAndSpeech(p) {
    const caps = getEngineProfileCapabilities(p.engineProfile);
    const lightAnalysis = caps.useLightAnalyzer
      ? lightSampler.sample(p.video, p.userLandmarks, p.now).analysis
      : INVALID_LIGHT_RESULT;
    const activeGate = p.gate.blocked ? p.gate : p.qGate.blocked && p.qGate.hintId ? p.qGate : null;
    const resolvedHint = activeGate
      ? {
          hint: activeGate.hint,
          hintId: activeGate.hintId || "",
          isLightHint: false,
          isFaceHint: false
        }
      : resolveFaceFrameHint(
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
        );
    const shouldSpeakHint =
      Boolean(p.decision.hasVoicePresence) &&
      (p.decision.shouldSpeak ||
        Boolean(activeGate) ||
        ((resolvedHint.isLightHint || resolvedHint.isFaceHint) &&
          !p.isRecordingPose &&
          !p.isTimerRunning)) &&
      p.cooldownMs <= 0;
    return { resolvedHint, shouldSpeakHint };
  }

  return {
    clearDetection,
    resetForFree,
    resetForWaiting,
    resetForSession,
    dispose,
    evaluateGates,
    resolveHintAndSpeech
  };
}
