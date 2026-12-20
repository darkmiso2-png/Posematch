/**
 * Диспетчер видеодетекции кадра Камеры (`src/ui/cameraFrameDetector.js`).
 * Реализует эксклюзивный выбор видеомодели (`BUG-68`): `"none"` в `silhouette`,
 * `"face"` в портретном режиме `[AI-40]` (1 вызов `FaceLandmarker` на кадр, 0 `detectPosesOnVideo`,
 * автоосвобождение `FaceLandmarker` при выходе из `face` в `"basic"`), и `"pose"` в `skeleton`.
 */

import {
  getEngineProfileCapabilities,
  resolveActiveVideoModel
} from "../core/engineProfileLogic.js";
import { createFacePoseEvaluator } from "../core/facePoseEvaluator.js";
import { computeFaceBoundingBox } from "../core/facePoseLogic.js";
import { resolvePoseTrackingMode } from "../core/trackingModeLogic.js";
import { unrotateVideoPoses } from "../core/videoPreRotateLogic.js";
import { cancelSpeech } from "../services/audioVoiceService.js";
import { createFaceLandmarkerService } from "../services/faceLandmarkerService.js";
import { detectPosesOnVideo, getWorldLandmarksForPose } from "../services/mediapipeService.js";

/**
 * Создаёт контроллер видеодетекции для одного инстанса `cameraFrameProcessor`.
 * @param {{
 *   pipeline: ReturnType<import("../core/cameraFramePipeline.js").createCameraFramePipeline>,
 *   preRotator: import("../core/engineTypes.js").VideoPreRotateService,
 *   getFacingMode?: () => "user" | "environment" | "",
 *   faceLandmarkerService?: import("../core/engineTypes.js").FaceLandmarkerService,
 *   facePoseEvaluator?: ReturnType<typeof createFacePoseEvaluator>
 * }} deps
 */
export function createCameraFrameDetector(deps) {
  const { pipeline, preRotator, getFacingMode } = deps;
  const ownsFaceLandmarker = !deps.faceLandmarkerService;
  const faceLandmarker = deps.faceLandmarkerService || createFaceLandmarkerService();
  const faceEvaluator = deps.facePoseEvaluator || createFacePoseEvaluator();

  /** @type {HTMLVideoElement | HTMLCanvasElement | null} */
  let lastPreparedSource = null;
  /** @type {import("../core/types.js").JointPoint[][]} */
  let lastCandidates = [];
  /** @type {import("../core/types.js").JointPoint[] | null} */
  let userLandmarks = null;
  /** @type {import("../core/types.js").JointPoint[] | null} */
  let userWorldLandmarks = null;
  /** @type {{ result: import("../core/faceTypes.js").FaceLandmarkerDetectResult, timestampMs: number } | null} */
  let lastFaceDetection = null;
  /** @type {{ minX: number, minY: number, maxX: number, maxY: number } | null} */
  let lastFaceRoi = null;
  /** @type {import("../core/faceTypes.js").FacePoseEvaluation | null} */
  let lastFaceEvaluation = null;
  let lastVideoTime = -1;
  let lastTimestamp = 0;
  let wasSkippingDetection = false;
  let wasFaceMode = false;

  function clearFaceCache() {
    lastFaceDetection = null;
    lastFaceRoi = null;
    lastFaceEvaluation = null;
    faceEvaluator.reset();
  }

  function clearPoseCache() {
    lastCandidates = [];
    userLandmarks = null;
    userWorldLandmarks = null;
  }

  /**
   * Выполняет шаг детекции на новом видеокадре (с защитой `currentTime !== lastVideoTime`).
   * @param {{
   *   video: HTMLVideoElement,
   *   ref: import("../core/types.js").PoseReference | null,
   *   isRecordingPose: boolean,
   *   now: number,
   *   videoAspect: number,
   *   engineProfile: import("../core/types.js").EngineProfile
   * }} input
   */
  function detectFrame(input) {
    const { video: v, ref, isRecordingPose, now, videoAspect, engineProfile } = input;
    const effectiveMode = isRecordingPose ? "skeleton" : resolvePoseTrackingMode(ref);
    const activeModel = resolveActiveVideoModel(engineProfile, effectiveMode);

    if (wasFaceMode && activeModel !== "face") {
      clearFaceCache();
      if (!getEngineProfileCapabilities(engineProfile).useFaceLandmarker) {
        faceLandmarker.dispose();
      }
      wasFaceMode = false;
    }

    if (activeModel === "none") {
      if (!wasSkippingDetection) cancelSpeech();
      wasSkippingDetection = true;
      clearPoseCache();
      clearFaceCache();
      lastPreparedSource = null;
      return getSnapshot(activeModel);
    }

    wasSkippingDetection = false;
    const isFreshFrame = v.videoWidth > 0 && v.readyState >= 2 && v.currentTime !== lastVideoTime;

    if (activeModel === "face") {
      wasFaceMode = true;
      clearPoseCache();
      if (isFreshFrame) {
        lastVideoTime = v.currentTime;
        lastTimestamp = Math.max(lastTimestamp + 1, Math.round(now));
        const prepared = preRotator.prepareFrame(v, {
          facingMode: getFacingMode?.() || ""
        });
        lastPreparedSource = prepared.source;
        const result = faceLandmarker.detectForVideo(prepared.source, lastTimestamp);
        lastFaceDetection = { result, timestampMs: lastTimestamp };
        lastFaceRoi = computeFaceBoundingBox(result.faceLandmarks);
      }
      return getSnapshot(activeModel);
    }

    if (isFreshFrame) {
      lastVideoTime = v.currentTime;
      lastTimestamp = Math.max(lastTimestamp + 1, Math.round(now));
      const prepared = preRotator.prepareFrame(v, {
        facingMode: getFacingMode?.() || ""
      });
      lastPreparedSource = prepared.source;
      const rawCandidates = detectPosesOnVideo(
        /** @type {HTMLVideoElement} */ (prepared.source),
        lastTimestamp
      );
      const { poses: candidates, resolveWorldLandmarks } = unrotateVideoPoses(
        rawCandidates,
        prepared.angleDeg,
        getWorldLandmarksForPose
      );
      const selected = pipeline.selectValidatedPose(
        candidates,
        lastTimestamp,
        videoAspect,
        resolveWorldLandmarks,
        engineProfile
      );
      lastCandidates = candidates;
      userLandmarks = selected.userLandmarks;
      userWorldLandmarks = selected.userWorldLandmarks;
    }
    return getSnapshot(activeModel);
  }

  /**
   * Оценивает текущий кэшированный кадр лица через `facePoseEvaluator` и сохраняет `lastFaceEvaluation`.
   * @param {Omit<import("../core/facePoseEvaluator.js").EvaluateFaceFrameInput, "faceDetection"> & {
   *   faceDetection?: import("../core/facePoseEvaluator.js").EvaluateFaceFrameInput["faceDetection"]
   * }} params
   */
  function evaluateFace(params) {
    const decision = faceEvaluator.evaluateFaceFrame({
      ...params,
      faceDetection:
        params.faceDetection !== undefined
          ? params.faceDetection
          : lastFaceDetection?.result || null,
      timestamp: params.timestamp ?? lastTimestamp
    });
    lastFaceEvaluation = decision.faceEvaluation;
    return decision;
  }

  /** @param {"face" | "pose" | "none"} activeModel */
  function getSnapshot(activeModel) {
    return {
      activeModel,
      preparedSource: lastPreparedSource,
      candidates: lastCandidates,
      userLandmarks,
      userWorldLandmarks,
      faceDetection: lastFaceDetection,
      faceRoi: lastFaceRoi,
      faceEvaluation: lastFaceEvaluation,
      lastTimestamp
    };
  }

  function reset() {
    clearPoseCache();
    clearFaceCache();
    lastPreparedSource = null;
    lastVideoTime = -1;
    wasSkippingDetection = false;
    wasFaceMode = false;
  }

  return {
    detectFrame,
    evaluateFace,
    reset,
    getUserLandmarks: () => userLandmarks,
    getUserWorldLandmarks: () => userWorldLandmarks,
    getLastFaceDetection: () => lastFaceDetection,
    getLastFaceRoi: () => lastFaceRoi,
    getLastFaceEvaluation: () => lastFaceEvaluation,
    /** @param {import("../core/faceTypes.js").FacePoseEvaluation | null} ev */
    setLastFaceEvaluation: (ev) => {
      lastFaceEvaluation = ev;
    },
    getFaceLandmarkerService: () => faceLandmarker,
    dispose: () => {
      clearFaceCache();
      lastPreparedSource = null;
      wasFaceMode = false;
      if (ownsFaceLandmarker) faceLandmarker.dispose();
    }
  };
}
