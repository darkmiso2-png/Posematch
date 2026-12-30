/**
 * Вспомогательные функции состояния процессора кадров Камеры:
 * смена профиля движка, расчёт флагов нативной телеметрии (`wantAuxFace`/`wantSharpness`),
 * сброс при устаревании (`stale`) и диспетчеризация HUD/голоса (вынесено из `cameraFrameProcessor.js`).
 */
import { FACE_READY_SCORE_THRESHOLD } from "../core/constants.js";
import { getEngineProfileCapabilities } from "../core/engineProfileLogic.js";
import { isOverlayJointVisible } from "../core/overlayGeometryLogic.js";
import { setVideoEngineProfile } from "../services/mediapipeService.js";
import { getState } from "../state/store.js";
import { applyCameraFrameHudAndFeedback } from "./cameraFrameHudRunner.js";

const REF_LMS_EPS = 1e-4;

/**
 * Проверяет, совпадают ли два массива целевых суставов в пределах субпиксельного порога
 * (`1e-4`, с учётом видимости по единому правилу `isOverlayJointVisible`).
 * @param {readonly import("../core/types.js").JointPoint[] | null} a
 * @param {readonly import("../core/types.js").JointPoint[] | null} b
 * @returns {boolean}
 */
function areLandmarksClose(a, b) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const pa = a[i];
    const pb = b[i];
    const visA = isOverlayJointVisible(pa);
    const visB = isOverlayJointVisible(pb);
    if (visA !== visB) return false;
    if (!visA) continue;
    if (Math.abs(pa.x - pb.x) > REF_LMS_EPS || Math.abs(pa.y - pb.y) > REF_LMS_EPS) {
      return false;
    }
  }
  return true;
}

/**
 * Кэш-страж перерисовки `#overlay-canvas` в нативной камере (пропускает 120 Гц дубликаты,
 * когда нет новой телеметрии, не менялись размеры окна/буфера и геометрия `refLms` не сместилась).
 */
export function createOverlayRedrawGuard() {
  let lastKey = "";
  /** @type {readonly import("../core/types.js").JointPoint[] | null} */
  let lastDrawnRefLms = null;
  /** @type {unknown} */
  let lastRefFaceData = null;
  /** @type {unknown} */
  let lastUserLms = null;
  return {
    reset() {
      lastKey = "";
      lastDrawnRefLms = null;
      lastRefFaceData = null;
      lastUserLms = null;
    },
    /** @param {Parameters<typeof import("./cameraFrameOverlayDraw.js").renderCameraFrameOverlay>[0] & { fresh?: boolean }} p */
    shouldSkip(p) {
      const { canvas: c, cameraView, ref, settings, overlayTransform: t, evaluation: ev } = p;
      const fe = p.faceEvaluation;
      const hasPhoto = Boolean(cameraView.hasActivePhotoOverlay?.());
      const hasGhost = Boolean(cameraView.hasGhostCutout?.());
      const fgStyle =
        p.cameraFaceGuideStyle || getState().cameraFaceGuideStyle || ref.faceGuideStyle || "oval";
      const key = [
        c.width,
        c.height,
        c.clientWidth || c.width,
        c.clientHeight || c.height,
        ref.id,
        ref.aspect,
        p.decisionMode,
        p.isFaceFrame ? 1 : 0,
        p.trackingMode,
        ev ? (ev.totalScore >= settings.threshold ? 2 : ev.totalScore >= 50 ? 1 : 0) : -1,
        ev?.amberZone || "",
        fe
          ? `${fe.detected ? 1 : 0}:${fe.score >= settings.threshold ? 1 : 0}:${fe.turnDirection || ""}`
          : "",
        fgStyle,
        settings.overlayStyle,
        settings.overlayOpacity,
        settings.aspectRatio,
        settings.coating,
        settings.threshold,
        hasPhoto ? 1 : 0,
        hasGhost ? 1 : 0,
        p.effectiveMirrorRef ? 1 : 0,
        p.mirrorCamera ? 1 : 0,
        t ? `${t.scale}:${t.offsetX}:${t.offsetY}:${t.flipX ? 1 : 0}` : ""
      ].join("|");
      const nextRefLms = p.refLms ?? null;
      const rawFace = ref.faceData ?? null;
      const same =
        !p.fresh &&
        key === lastKey &&
        areLandmarksClose(nextRefLms, lastDrawnRefLms) &&
        rawFace === lastRefFaceData &&
        p.userLandmarks === lastUserLms;
      if (!same) {
        lastKey = key;
        lastDrawnRefLms = nextRefLms;
        lastRefFaceData = rawFace;
        lastUserLms = p.userLandmarks;
      }
      return same;
    }
  };
}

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
