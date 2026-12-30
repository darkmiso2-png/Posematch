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
 *   preRotator?: import("../core/engineTypes.js").VideoPreRotateService | null,
 *   cameraAdapter?: import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null,
 *   getFacingMode?: () => "user" | "environment" | "",
 *   faceLandmarkerService?: import("../core/engineTypes.js").FaceLandmarkerService,
 *   facePoseEvaluator?: ReturnType<typeof createFacePoseEvaluator>
 * }} deps
 */
export function createCameraFrameDetector(deps) {
  const { pipeline, getFacingMode } = deps;
  const preRotator = deps.preRotator || null;
  const adapter = deps.cameraAdapter || null;
  const ownsFaceLandmarker = !adapter && !deps.faceLandmarkerService;
  const faceLandmarker =
    deps.faceLandmarkerService || (adapter ? null : createFaceLandmarkerService());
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
   *   now: number,
   *   videoAspect: number,
   *   engineProfile: import("../core/types.js").EngineProfile,
   *   wantAuxFace?: boolean,
   *   wantSharpness?: boolean
   * }} input
   */
  function detectFrame(input) {
    const { video: v, ref, now, videoAspect, engineProfile } = input;
    const effectiveMode = resolvePoseTrackingMode(ref);
    const activeModel = resolveActiveVideoModel(engineProfile, effectiveMode);

    if (wasFaceMode && activeModel !== "face") {
      clearFaceCache();
      if (!adapter && !getEngineProfileCapabilities(engineProfile).useFaceLandmarker) {
        faceLandmarker?.dispose();
      }
      wasFaceMode = false;
    }

    if (activeModel === "none") {
      if (!wasSkippingDetection) cancelSpeech();
      wasSkippingDetection = true;
      clearPoseCache();
      clearFaceCache();
      lastPreparedSource = null;
      adapter?.readTelemetryFrame({
        ref,
        now,
        activeModel,
        engineProfile,
        facingMode: getFacingMode?.() || "",
        videoAspect,
        wantAuxFace: false,
        wantSharpness: false
      });
      return getSnapshot(activeModel, false);
    }

    wasSkippingDetection = false;

    if (adapter) {
      const frame = adapter.readTelemetryFrame({
        ref,
        now,
        activeModel,
        engineProfile,
        facingMode: getFacingMode?.() || "",
        videoAspect,
        wantAuxFace: Boolean(input.wantAuxFace),
        wantSharpness: Boolean(input.wantSharpness)
      });
      if (frame.stale) {
        clearPoseCache();
        clearFaceCache();
        lastPreparedSource = null;
        return getSnapshot(activeModel, true);
      }
      if (activeModel === "face") {
        wasFaceMode = true;
        clearPoseCache();
        if (frame.fresh) {
          lastTimestamp = frame.timestampMs || Math.max(lastTimestamp + 1, Math.round(now));
          lastPreparedSource = frame.preparedSource ?? null;
          const faceDet =
            frame.faceDetection ??
            (adapter.detectFaceForVideo
              ? {
                  result: adapter.detectFaceForVideo(lastTimestamp, lastPreparedSource),
                  timestampMs: lastTimestamp
                }
              : null);
          lastFaceDetection = faceDet;
          lastFaceRoi = computeFaceBoundingBox(faceDet?.result?.faceLandmarks ?? null);
        }
        return getSnapshot(activeModel, false, Boolean(frame.fresh));
      }
      if (frame.fresh) {
        lastTimestamp = frame.timestampMs || Math.max(lastTimestamp + 1, Math.round(now));
        lastPreparedSource = frame.preparedSource ?? null;
        const cands =
          Array.isArray(frame.candidates) && frame.candidates.length > 0
            ? frame.candidates
            : frame.userLandmarks
              ? [frame.userLandmarks]
              : [];
        const baseResolveWorld =
          frame.resolveWorldLandmarks ||
          ((/** @type {import("../core/types.js").JointPoint[] | null} */ pose) =>
            pose && pose === frame.userLandmarks ? (frame.userWorldLandmarks ?? null) : null);
        let selectedIdx = 0;
        /** @type {(pose: import("../core/types.js").JointPoint[] | null) => import("../core/types.js").JointPoint[] | null} */
        const resolveWorld = (pose) => {
          if (pose) {
            const idx = cands.indexOf(pose);
            if (idx >= 0) selectedIdx = idx;
          }
          return baseResolveWorld(pose);
        };
        const selected = pipeline.selectValidatedPose(
          cands,
          lastTimestamp,
          videoAspect,
          resolveWorld,
          engineProfile
        );
        adapter.setSelectedCandidateIndex?.(selectedIdx);
        lastCandidates = cands;
        userLandmarks = selected.userLandmarks;
        userWorldLandmarks = selected.userWorldLandmarks;
      }
      return getSnapshot(activeModel, false, Boolean(frame.fresh));
    }

    const isFreshFrame = v.videoWidth > 0 && v.readyState >= 2 && v.currentTime !== lastVideoTime;

    if (activeModel === "face") {
      wasFaceMode = true;
      clearPoseCache();
      if (isFreshFrame && faceLandmarker) {
        lastVideoTime = v.currentTime;
        lastTimestamp = Math.max(lastTimestamp + 1, Math.round(now));
        const prepared = preRotator
          ? preRotator.prepareFrame(v, { facingMode: getFacingMode?.() || "" })
          : { source: v, angleDeg: /** @type {const} */ (0), rotated: false };
        lastPreparedSource = prepared.source;
        const result = faceLandmarker.detectForVideo(prepared.source, lastTimestamp);
        lastFaceDetection = { result, timestampMs: lastTimestamp };
        lastFaceRoi = computeFaceBoundingBox(result.faceLandmarks);
      }
      return getSnapshot(activeModel, false, Boolean(isFreshFrame && faceLandmarker));
    }

    if (isFreshFrame) {
      lastVideoTime = v.currentTime;
      lastTimestamp = Math.max(lastTimestamp + 1, Math.round(now));
      const prepared = preRotator
        ? preRotator.prepareFrame(v, { facingMode: getFacingMode?.() || "" })
        : { source: v, angleDeg: /** @type {const} */ (0), rotated: false };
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
    return getSnapshot(activeModel, false, isFreshFrame);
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

  /** @param {"face" | "pose" | "none"} activeModel @param {boolean} [stale] @param {boolean} [fresh] */
  function getSnapshot(activeModel, stale = false, fresh = false) {
    return {
      activeModel,
      stale,
      fresh,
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
      if (ownsFaceLandmarker) faceLandmarker?.dispose();
    }
  };
}
