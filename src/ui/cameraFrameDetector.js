/**
 * Pre-extracted диспетчер видеодетекции кадра Камеры (`src/ui/cameraFrameProcessor.js` -> `cameraFrameDetector.js`).
 * Отвечает за пропуск детекции в `silhouette`, пре-ротацию и выбор валидированной позы в `VIDEO`-режиме;
 * в Эшелоне 1 расширяется треком `@face-ml-core` для портретного режима `[AI-40]` (`trackingMode: "face"`).
 */

import { isSilhouetteTrackingMode } from "../core/trackingModeLogic.js";
import { unrotateVideoPoses } from "../core/videoPreRotateLogic.js";
import { cancelSpeech } from "../services/audioVoiceService.js";
import { detectPosesOnVideo, getWorldLandmarksForPose } from "../services/mediapipeService.js";

/**
 * Создаёт контроллер видеодетекции для одного инстанса `cameraFrameProcessor`.
 * @param {{
 *   pipeline: ReturnType<import("../core/cameraFramePipeline.js").createCameraFramePipeline>,
 *   preRotator: import("../core/engineTypes.js").VideoPreRotateService,
 *   getFacingMode?: () => "user" | "environment" | ""
 * }} deps
 */
export function createCameraFrameDetector(deps) {
  const { pipeline, preRotator, getFacingMode } = deps;
  /** @type {HTMLVideoElement | HTMLCanvasElement | null} */
  let lastPreparedSource = null;
  /** @type {import("../core/types.js").JointPoint[][]} */
  let lastCandidates = [];
  /** @type {import("../core/types.js").JointPoint[] | null} */
  let userLandmarks = null;
  /** @type {import("../core/types.js").JointPoint[] | null} */
  let userWorldLandmarks = null;
  let lastVideoTime = -1;
  let lastTimestamp = 0;
  let wasSkippingDetection = false;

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
    const skipPoseDetection = isSilhouetteTrackingMode(ref) && !isRecordingPose;
    if (skipPoseDetection) {
      if (!wasSkippingDetection) cancelSpeech();
      wasSkippingDetection = true;
      lastCandidates = [];
      userLandmarks = null;
      userWorldLandmarks = null;
      lastPreparedSource = null;
      return getSnapshot();
    }

    wasSkippingDetection = false;
    if (v.videoWidth > 0 && v.readyState >= 2 && v.currentTime !== lastVideoTime) {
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
    return getSnapshot();
  }

  function getSnapshot() {
    return {
      preparedSource: lastPreparedSource,
      candidates: lastCandidates,
      userLandmarks,
      userWorldLandmarks,
      lastTimestamp
    };
  }

  function reset() {
    lastCandidates = [];
    userLandmarks = null;
    userWorldLandmarks = null;
    lastPreparedSource = null;
    lastVideoTime = -1;
    wasSkippingDetection = false;
  }

  return {
    detectFrame,
    reset,
    getUserLandmarks: () => userLandmarks,
    getUserWorldLandmarks: () => userWorldLandmarks,
    dispose: () => {
      lastPreparedSource = null;
    }
  };
}
