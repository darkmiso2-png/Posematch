/**
 * Вспомогательные функции состояния процессора кадров Камеры:
 * смена профиля движка, расчёт флагов нативной телеметрии (`wantAuxFace`/`wantSharpness`),
 * сброс при устаревании (`stale`) и диспетчеризация HUD/голоса (вынесено из `cameraFrameProcessor.js`).
 */
import { FACE_READY_SCORE_THRESHOLD } from "../core/constants.js";
import { getEngineProfileCapabilities } from "../core/engineProfileLogic.js";
import { setVideoEngineProfile } from "../services/mediapipeService.js";
import { applyCameraFrameHudAndFeedback } from "./cameraFrameHudRunner.js";

/**
 * Применяет смену профиля движка (`basic` / `advanced`) к пайплайну, гейтам и адаптеру.
 * @param {{
 *   nextProfile: import("../core/types.js").EngineProfile,
 *   activeEngineProfile: import("../core/types.js").EngineProfile,
 *   pipeline: ReturnType<import("../core/cameraFramePipeline.js").createCameraFramePipeline>,
 *   gates: ReturnType<import("./cameraFrameGates.js").createCameraFrameGates>,
 *   adapter: import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null
 * }} p
 * @returns {import("../core/types.js").EngineProfile}
 */
export function syncFrameProcessorEngineProfile(p) {
  if (p.nextProfile === p.activeEngineProfile) return p.activeEngineProfile;
  p.pipeline.resetDetection(true);
  p.gates.resetForSession();
  if (p.adapter) {
    p.adapter.resetDetection(true);
    void p.adapter.setEngineProfile(p.nextProfile);
  } else {
    void setVideoEngineProfile(p.nextProfile);
  }
  return p.nextProfile;
}

/**
 * Вычисляет флаги запроса прореженного `FaceLandmarker` и Лапласиана для нативного бэкенда.
 * @param {{
 *   engineProfile: import("../core/types.js").EngineProfile,
 *   trackingMode: import("../core/types.js").TrackingMode,
 *   ref: import("../core/types.js").PoseReference | null,
 *   lastScore: number,
 *   threshold: number,
 *   captureMode: import("../core/types.js").CaptureMode,
 *   shootingRole: import("../core/types.js").ShootingRole,
 *   isTimerRunning: boolean,
 *   cooldownMs: number
 * }} p
 * @returns {{ wantAuxFace: boolean, wantSharpness: boolean }}
 */
export function resolveNativeTelemetryFlags(p) {
  const caps = getEngineProfileCapabilities(p.engineProfile);
  const blocked = p.isTimerRunning || p.cooldownMs > 0;
  const readyThreshold = Number.isFinite(p.threshold)
    ? Math.max(FACE_READY_SCORE_THRESHOLD, p.threshold)
    : FACE_READY_SCORE_THRESHOLD;
  const wantAuxFace = Boolean(
    caps.useFaceLandmarker &&
    p.ref &&
    p.trackingMode === "skeleton" &&
    !blocked &&
    p.lastScore >= FACE_READY_SCORE_THRESHOLD
  );
  const autoEnabled = p.captureMode !== "manual" && p.shootingRole !== "friend";
  const wantSharpness = Boolean(
    p.captureMode === "burst" ||
    (caps.useBlinkBlurGate && autoEnabled && !blocked && p.lastScore >= readyThreshold)
  );
  return { wantAuxFace, wantSharpness };
}

/**
 * Сбрасывает удержание автозатвора и эфемерные гейты при устаревании нативной телеметрии (`stale`).
 * @param {{
 *   stale: boolean,
 *   runtime: import("../core/types.js").AppState["runtime"],
 *   pipeline: ReturnType<import("../core/cameraFramePipeline.js").createCameraFramePipeline>,
 *   gates: ReturnType<import("./cameraFrameGates.js").createCameraFrameGates>,
 *   feedback: ReturnType<import("./cameraFrameFeedback.js").createCameraFrameFeedback>
 * }} p
 * @returns {boolean}
 */
export function applyStaleTelemetryReset(p) {
  if (!p.stale) return false;
  p.runtime.holdMs = 0;
  p.pipeline.resetDetection(false);
  p.gates.resetForWaiting();
  p.feedback.reset(true);
  return true;
}

/**
 * Вычисляет итоговую подсказку, обновляет HUD и озвучивает голосовую подсказку кадра.
 * @param {{
 *   cameraView: ReturnType<import("./screens/cameraScreen.js").createCameraScreen>,
 *   feedback: ReturnType<import("./cameraFrameFeedback.js").createCameraFrameFeedback>,
 *   gates: ReturnType<import("./cameraFrameGates.js").createCameraFrameGates>,
 *   state: import("../core/types.js").AppState,
 *   decision: any,
 *   det: any,
 *   gate: any,
 *   qGate: any,
 *   faceResult: any,
 *   gazeResult: any,
 *   gateBlocked: boolean,
 *   pitchSnapshot: any,
 *   video: HTMLVideoElement,
 *   now: number,
 *   isTimerRunning: boolean,
 *   engineProfile: import("../core/types.js").EngineProfile,
 *   mirrorCamera: boolean
 * }} p
 */
export function prepareCameraFrameFeedbackSpeech(p) {
  const anchorDrift =
    p.det.activeModel === "pose"
      ? p.cameraView.evaluateSpotAnchorFrame?.({
          userLandmarks: p.det.userLandmarks,
          mirrorCamera: p.mirrorCamera
        })
      : null;
  const { resolvedHint, shouldSpeakHint, gazeVoiceHint } = p.gates.resolveHintAndSpeech({
    decision: p.decision,
    gate: p.gate,
    qGate: p.qGate,
    faceResult: p.faceResult,
    video: p.video,
    userLandmarks: p.det.userLandmarks,
    now: p.now,
    cooldownMs: p.state.runtime.shutterCooldownMs,
    isTimerRunning: p.isTimerRunning,
    engineProfile: p.engineProfile,
    gazeResult: p.gazeResult,
    pitchSnapshot: p.pitchSnapshot
  });
  const suppressFeedback = p.state.runtime.shutterCooldownMs > 0 || p.isTimerRunning;
  return applyCameraFrameHudAndFeedback({
    cameraView: p.cameraView,
    feedback: p.feedback,
    state: p.state,
    decision: p.decision,
    resolvedHint,
    shouldSpeakHint,
    gazeVoiceHint,
    anchorDrift,
    gateBlocked: p.gateBlocked,
    suppressFeedback
  });
}
