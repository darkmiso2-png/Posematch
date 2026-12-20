import { resolveEffectiveCameraOverlayStyle } from "../core/trackingModeLogic.js";
import { drawStageOverlay } from "./overlayRenderer.js";

/**
 * Очищает canvas оверлея камеры.
 * @param {HTMLCanvasElement} overlayCanvas
 * @returns {void}
 */
export function clearCameraOverlayCanvas(overlayCanvas) {
  const ctx = overlayCanvas.getContext("2d");
  if (ctx && overlayCanvas.width && overlayCanvas.height) {
    ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  }
}

/**
 * Синхронизирует физический размер overlay-canvas с текущим видеопотоком.
 * @param {HTMLVideoElement} video
 * @param {HTMLCanvasElement} overlayCanvas
 * @returns {void}
 */
export function syncOverlayCanvasSize(video, overlayCanvas) {
  if (
    video.videoWidth &&
    video.videoHeight &&
    (overlayCanvas.width !== video.videoWidth || overlayCanvas.height !== video.videoHeight)
  ) {
    [overlayCanvas.width, overlayCanvas.height] = [video.videoWidth, video.videoHeight];
  }
}

/**
 * Собирает контекст разбора кадра для `createCameraShotCapture`.
 * @param {{
 *   evaluation: import("../core/types.js").PoseEvaluation | null,
 *   videoAspect: number,
 *   faceEvaluation: import("../core/faceTypes.js").FacePoseEvaluation | null
 * }} input
 */
export function buildShotBreakdownContext({ evaluation, videoAspect, faceEvaluation }) {
  return {
    evaluation,
    videoAspect,
    faceBreakdownFactors: faceEvaluation?.breakdownFactors || null,
    faceMetrics: faceEvaluation
      ? {
          yawDiffDeg: faceEvaluation.yawDiffDeg,
          pitchDiffDeg: faceEvaluation.pitchDiffDeg,
          rollDiffDeg: faceEvaluation.rollDiffDeg,
          scaleDiffRatio: faceEvaluation.scaleDiffRatio
        }
      : null
  };
}

/**
 * Вычисляет решение позы или лица для текущего кадра видео.
 * @param {{
 *   detector: ReturnType<import("./cameraFrameDetector.js").createCameraFrameDetector>,
 *   pipeline: ReturnType<import("../core/cameraFramePipeline.js").createCameraFramePipeline>,
 *   det: ReturnType<ReturnType<import("./cameraFrameDetector.js").createCameraFrameDetector>["detectFrame"]>,
 *   ref: import("../core/types.js").PoseReference | null,
 *   isFaceFrame: boolean,
 *   mirrorCamera: boolean,
 *   effectiveMirrorRef: boolean,
 *   videoAspect: number,
 *   dtMs: number,
 *   streamReady: boolean,
 *   isTimerRunning: boolean,
 *   state: import("../core/types.js").AppState
 * }} p
 */
export function evaluateCameraFrameDecision(p) {
  const { detector, pipeline, det, ref, state: st } = p;
  const faceDecision =
    p.isFaceFrame && ref
      ? detector.evaluateFace({
          ref,
          mirrorCamera: p.mirrorCamera,
          mirrorRef: p.effectiveMirrorRef,
          dtMs: p.dtMs,
          timestamp: det.lastTimestamp,
          threshold: st.settings.threshold,
          captureMode: st.settings.captureMode,
          streamReady: p.streamReady,
          isTimerRunning: p.isTimerRunning,
          isRecordingPose: st.runtime.isRecordingPose,
          prevHoldMs: st.runtime.holdMs,
          prevCooldownMs: st.runtime.shutterCooldownMs
        })
      : null;
  const decision = faceDecision
    ? { ...faceDecision, refLms: null, evaluation: null }
    : pipeline.evaluateFrame({
        ref,
        userLandmarks: det.userLandmarks,
        userWorldLandmarks: det.userWorldLandmarks,
        videoAspect: p.videoAspect,
        mirrorCamera: p.mirrorCamera,
        dtMs: p.dtMs,
        timestamp: det.lastTimestamp,
        streamReady: p.streamReady,
        isTimerRunning: p.isTimerRunning,
        settings: st.settings,
        overlayTransform: st.overlayTransform,
        runtime: st.runtime
      });
  return { faceDecision, decision };
}

/**
 * Отрисовывает оверлей позы/лица/силуэта поверх кадра камеры.
 * Выделено из `cameraFrameProcessor.js` для соблюдения бюджета строк.
 * @param {{
 *   ctx: CanvasRenderingContext2D,
 *   canvas: HTMLCanvasElement,
 *   cameraView: ReturnType<import("./screens/cameraScreen.js").createCameraScreen>,
 *   ref: import("../core/types.js").PoseReference,
 *   userLandmarks: import("../core/types.js").JointPoint[] | null,
 *   refLms: import("../core/types.js").JointPoint[] | null,
 *   evaluation: import("../core/types.js").PoseEvaluation | null,
 *   decisionMode: string,
 *   isFaceFrame: boolean,
 *   trackingMode: import("../core/types.js").TrackingMode,
 *   faceEvaluation: import("../core/faceTypes.js").FacePoseEvaluation | null,
 *   effectiveMirrorRef: boolean,
 *   mirrorCamera: boolean,
 *   smoothing: import("../core/types.js").SmoothingState,
 *   settings: import("../core/types.js").AppSettings,
 *   overlayTransform: import("../core/types.js").OverlayTransform
 * }} p
 */
export function renderCameraFrameOverlay(p) {
  const { canvas: c, cameraView, ref, settings } = p;
  const photoEl = c.parentElement?.querySelector?.("#cam-photo-overlay") || null;
  const hasPhotoLayer = Boolean(cameraView.hasActivePhotoOverlay?.());
  const rawOverlayStyle = resolveEffectiveCameraOverlayStyle(ref, settings.overlayStyle);
  drawStageOverlay(
    p.ctx,
    c.width,
    c.height,
    p.decisionMode === "detected" ? p.userLandmarks : null,
    p.refLms,
    ref.aspect,
    settings.attachToBody,
    p.smoothing,
    p.evaluation,
    settings.threshold,
    {
      trackingMode: p.isFaceFrame ? "face" : p.trackingMode,
      faceData: ref.faceData || null,
      faceGuideStyle: ref.faceGuideStyle || "oval",
      faceEvaluation: p.faceEvaluation,
      effectiveMirrorRef: p.effectiveMirrorRef,
      overlayStyle: p.decisionMode === "silhouette" && !hasPhotoLayer ? "ghost" : rawOverlayStyle,
      overlayOpacity: settings.overlayOpacity,
      hasPhotoLayer,
      hasGhostCutout: Boolean(photoEl?.classList?.contains("is-ghost-cutout")),
      overlayTransform: p.overlayTransform,
      effectiveCameraMirror: p.mirrorCamera,
      stageWidth: c.clientWidth || c.width,
      stageHeight: c.clientHeight || c.height,
      aspectRatio: settings.aspectRatio
    }
  );
}
