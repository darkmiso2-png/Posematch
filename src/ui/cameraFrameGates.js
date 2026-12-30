import { IDLE_BLINK_BLUR_RESULT } from "../core/blinkBlurGateLogic.js";
import { getEngineProfileCapabilities } from "../core/engineProfileLogic.js";
import {
  INVALID_FACE_RESULT,
  createFaceExpressionAnalyzer
} from "../core/faceExpressionAnalyzer.js";
import {
  extractEulerFromFaceLandmarks,
  extractEulerFromFaceMatrix
} from "../core/facePoseLogic.js";
import { INVALID_GAZE_RESULT, createGazeLockAnalyzer } from "../core/gazeLockAnalyzer.js";
import { createPhotobomberGate } from "../core/photobomberGateLogic.js";
import { createFaceLandmarkerService } from "../services/faceLandmarkerService.js";
import { createFrameLightSamplerService } from "../services/frameLightSamplerService.js";
import { createShutterQualityGateService } from "../services/shutterQualityGateService.js";
import { resolveCameraFrameHintAndSpeech } from "./cameraFrameHintResolver.js";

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
 * @typedef {{ cameraAdapter?: import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null, lightSamplerService?: import("../core/engineTypes.js").FrameLightSamplerService, faceLandmarkerService?: import("../core/engineTypes.js").FaceLandmarkerService, faceExpressionOptions?: import("../core/engineTypes.js").FaceExpressionOptions, gazeLockOptions?: import("../core/gazeLockAnalyzer.js").GazeLockOptions, photobomberGateOptions?: import("../core/engineTypes.js").PhotobomberGateOptions, shutterQualityGateService?: ReturnType<typeof createShutterQualityGateService> }} CameraFrameGatesOptions
 * @typedef {{ decision: FrameDecision, ref: import("../core/types.js").PoseReference, video: HTMLVideoElement, preparedSource: HTMLVideoElement | HTMLCanvasElement | null, candidates: import("../core/types.js").JointPoint[][], userLandmarks: import("../core/types.js").JointPoint[] | null, threshold: number, captureMode: import("../core/types.js").CaptureMode, shootingRole?: import("../core/types.js").ShootingRole, isTimerRunning: boolean, dtMs: number, now: number, lastTimestamp: number, engineProfile?: import("../core/types.js").EngineProfile, facingMode?: "user" | "environment" | "", trackingMode?: import("../core/types.js").TrackingMode, preDetectedFace?: import("../core/faceTypes.js").FaceLandmarkerDetectResult | null, preDetectedFaceTimestampMs?: number | null, headYawDeg?: number | null, pitchSnapshot?: import("../core/pitchGuidanceLogic.js").PitchGuidanceSnapshot | null }} EvaluateGatesInput
 * @typedef {{ decision: FrameDecision, gate: ReturnType<ReturnType<typeof createPhotobomberGate>["evaluate"]>, qGate: ReturnType<ReturnType<typeof createShutterQualityGateService>["evaluate"]>, faceResult: ReturnType<ReturnType<typeof createFaceExpressionAnalyzer>["analyze"]>, video: HTMLVideoElement, userLandmarks: import("../core/types.js").JointPoint[] | null, now: number, cooldownMs: number, isTimerRunning: boolean, engineProfile?: import("../core/types.js").EngineProfile, gazeResult?: import("../core/gazeLockAnalyzer.js").GazeLockResult | null, pitchSnapshot?: import("../core/pitchGuidanceLogic.js").PitchGuidanceSnapshot | null }} ResolveHintInput
 */

/** Координатор гейтов автозатвора, взгляда в задний объектив `[AI-29]` и наклона `[2.7]`. @param {CameraFrameGatesOptions} [options] */
export function createCameraFrameGates(options = {}) {
  const adapter = options.cameraAdapter || null;
  const photobomberGate = createPhotobomberGate(options.photobomberGateOptions);
  const qualityGate =
    options.shutterQualityGateService || (adapter ? null : createShutterQualityGateService());
  const lightSampler =
    options.lightSamplerService || (adapter ? null : createFrameLightSamplerService());
  const faceLandmarker =
    options.faceLandmarkerService || (adapter ? null : createFaceLandmarkerService());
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
  let qualityGateDirty = false;

  const resetQualityGate = () => {
    qualityGate?.reset();
    if (qualityGateDirty) {
      qualityGateDirty = false;
      adapter?.resetDetection(false);
    }
  };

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
    resetQualityGate();
    faceAnalyzer.resetHysteresis();
    gazeAnalyzer.resetHysteresis();
    clearEphemeral();
  };
  const disposeResources = (/** @type {boolean} */ resetPb) => {
    if (resetPb) photobomberGate.reset();
    qualityGateDirty = false;
    qualityGate?.dispose();
    faceAnalyzer.reset();
    gazeAnalyzer.reset();
    clearEphemeral();
    faceLandmarker?.dispose();
    lightSampler?.dispose();
  };
  /** @param {boolean} resetLock */
  const clearDetection = (resetLock) => {
    resetTransient(true);
    faceAnalyzer.reset();
    gazeAnalyzer.reset();
    if (resetLock) lightSampler?.reset();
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
      p.isTimerRunning || (p.decision.cooldownMs > 0 && !p.decision.shouldShoot);
    const gateCtx = {
      score: p.decision.score,
      threshold: p.threshold,
      autoEnabled: p.captureMode !== "manual" && p.shootingRole !== "friend",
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
        const ownTs = /** @type {{ timestampMs?: unknown }} */ (face).timestampMs;
        const faceTs =
          typeof ownTs === "number" && Number.isFinite(ownTs)
            ? ownTs
            : typeof p.preDetectedFaceTimestampMs === "number" &&
                Number.isFinite(p.preDetectedFaceTimestampMs)
              ? p.preDetectedFaceTimestampMs
              : p.now;
        lastFaceBlendshapes = { blendshapes: face.blendshapes, timestampMs: faceTs };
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
      const detected = adapter
        ? adapter.detectFaceForVideo(p.now, p.preparedSource)
        : faceLandmarker
          ? faceLandmarker.detectForVideo(p.preparedSource || p.video, p.lastTimestamp)
          : {
              blendshapes: null,
              faceLandmarks: null,
              transformationMatrix: null,
              attempted: false,
              status: /** @type {const} */ ("idle")
            };
      faceAnalyzer.markInferenceRun(p.now);
      faceBlendshapes = detected.blendshapes;
      evalFaceAndGaze(detected, true);
    } else {
      faceResult = faceAnalyzer.getLastResult();
      gazeResult = isRear
        ? gazeAnalyzer.getLastResult(p.now)
        : (gazeAnalyzer.resetHysteresis(), INVALID_GAZE_RESULT);
    }

    let qGate = IDLE_BLINK_BLUR_RESULT;
    if (caps.useBlinkBlurGate) {
      if (adapter) {
        qualityGateDirty = true;
        qGate = adapter.evaluateQualityGate({
          ...gateCtx,
          userLandmarks: p.userLandmarks,
          blendshapes: faceBlendshapes,
          isBlockedByState: faceBlocked,
          now: p.now
        });
      } else if (qualityGate) {
        qGate = qualityGate.evaluate({
          ...gateCtx,
          video: p.video,
          userLandmarks: p.userLandmarks,
          blendshapes: faceBlendshapes,
          isBlockedByState: faceBlocked,
          now: p.now
        });
      }
    } else if (qualityGateDirty) {
      resetQualityGate();
    }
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
    return resolveCameraFrameHintAndSpeech(p, {
      cameraAdapter: adapter,
      lightSampler,
      lastPitchSnapshot,
      lastGazeResult
    });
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
