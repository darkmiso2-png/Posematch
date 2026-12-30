import { resolveEffectiveCameraOverlayStyle } from "../core/trackingModeLogic.js";
import { getState } from "../state/store.js";
import { drawStageOverlay } from "./overlayRenderer.js";
import { readPortraitCoatingPalette } from "./portraitGuideRenderer.js";

/**
 * Кэш палитры покрытия (считывает CSS-переменные только при смене `settings.coating`, 0 `getComputedStyle` в rAF).
 */
export function createCoatingPaletteCache() {
  let cachedCoating = "";
  /** @type {{ c1: string, c2: string } | null} */
  let cachedPalette = null;
  return {
    /**
     * @param {HTMLCanvasElement | null | undefined} canvas
     * @param {string | undefined} coating
     * @returns {{ c1: string, c2: string }}
     */
    get(canvas, coating) {
      const key = coating || "opal";
      if (cachedPalette && cachedCoating === key) return cachedPalette;
      cachedCoating = key;
      cachedPalette = readPortraitCoatingPalette(canvas);
      return cachedPalette;
    },
    reset() {
      cachedCoating = "";
      cachedPalette = null;
    }
  };
}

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
 * Синхронизирует физический размер overlay-canvas с текущим видеопотоком или адаптером.
 * @param {HTMLVideoElement | import("../core/cameraAdapterTypes.js").CameraFrameDims | null | undefined} source
 * @param {HTMLCanvasElement} overlayCanvas
 * @returns {boolean} `true`, если буфер холста был переразмерен (и очищен браузером).
 */
export function syncOverlayCanvasSize(source, overlayCanvas) {
  if (!source) return false;
  const width = "videoWidth" in source ? source.videoWidth : source.width;
  const height = "videoHeight" in source ? source.videoHeight : source.height;
  if (width && height && (overlayCanvas.width !== width || overlayCanvas.height !== height)) {
    [overlayCanvas.width, overlayCanvas.height] = [width, height];
    return true;
  }
  return false;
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
          shootingRole: st.settings.shootingRole,
          streamReady: p.streamReady,
          isTimerRunning: p.isTimerRunning,
          prevHoldMs: st.runtime.holdMs,
          prevCooldownMs: st.runtime.shutterCooldownMs,
          lang: st.settings.lang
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
 *   overlayTransform: import("../core/types.js").OverlayTransform,
 *   cameraFaceGuideStyle?: import("../core/faceTypes.js").FaceGuideStyle | null,
 *   palette?: { c1: string, c2: string }
 * }} p
 */
export function renderCameraFrameOverlay(p) {
  const { canvas: c, cameraView, ref, settings } = p;
  const hasPhotoLayer = Boolean(cameraView.hasActivePhotoOverlay?.());
  const hasGhostCutout = Boolean(cameraView.hasGhostCutout?.());
  const rawOverlayStyle = resolveEffectiveCameraOverlayStyle(ref, settings.overlayStyle);
  const effectiveFaceGuideStyle =
    p.cameraFaceGuideStyle || getState().cameraFaceGuideStyle || ref.faceGuideStyle || "oval";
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
      faceGuideStyle: effectiveFaceGuideStyle,
      faceEvaluation: p.faceEvaluation,
      effectiveMirrorRef: p.effectiveMirrorRef,
      palette: p.palette,
      overlayStyle: p.decisionMode === "silhouette" && !hasPhotoLayer ? "ghost" : rawOverlayStyle,
      overlayOpacity: settings.overlayOpacity,
      hasPhotoLayer,
      hasGhostCutout,
      overlayTransform: p.overlayTransform,
      effectiveCameraMirror: p.mirrorCamera,
      stageWidth: c.clientWidth || c.width,
      stageHeight: c.clientHeight || c.height,
      aspectRatio: settings.aspectRatio
    }
  );
}

/**
 * Согласует HUD-подсказку и речевую реплику с приоритетом дрейфа якоря `spot_return_anchor` (`AUD-07`).
 * @param {{
 *   anchorDrift: { drifted?: boolean, hint?: string, hintId?: "spot_return_anchor" | null } | null | undefined,
 *   gateBlocked: boolean,
 *   resolvedHint: { hint: string, hintId: string, isPitchHint: boolean },
 *   shouldSpeakHint: boolean,
 *   gazeVoiceHint: { hint: string, hintId: import("../core/voiceHintsCatalog.js").GazeHintId } | null,
 *   hasVoicePresence: boolean,
 *   suppressFeedback: boolean
 * }} p
 * @returns {{
 *   displayHint: string,
 *   displayHintId: string,
 *   activeSpeech: { text: string, id: import("../core/voiceHintsCatalog.js").AnyVoiceHintId | undefined, isGaze: boolean } | null
 * }}
 */
export function resolveFrameHudAndSpeech(p) {
  const { anchorDrift, resolvedHint } = p;
  const useAnchor = Boolean(
    anchorDrift?.drifted &&
    !p.gateBlocked &&
    !resolvedHint.isPitchHint &&
    resolvedHint.hintId !== "enter_frame"
  );
  const displayHint = useAnchor ? anchorDrift?.hint || resolvedHint.hint : resolvedHint.hint;
  const displayHintId = useAnchor
    ? anchorDrift?.hintId || "spot_return_anchor"
    : resolvedHint.hintId || "";
  if (useAnchor && anchorDrift?.hint && p.hasVoicePresence && !p.suppressFeedback) {
    return {
      displayHint,
      displayHintId,
      activeSpeech: {
        text: anchorDrift.hint,
        id: anchorDrift.hintId || "spot_return_anchor",
        isGaze: false
      }
    };
  }
  const activeSpeech = p.shouldSpeakHint
    ? {
        text: resolvedHint.hint,
        id: /** @type {import("../core/voiceHintsCatalog.js").AnyVoiceHintId | undefined} */ (
          resolvedHint.hintId || undefined
        ),
        isGaze: false
      }
    : p.gazeVoiceHint
      ? { text: p.gazeVoiceHint.hint, id: p.gazeVoiceHint.hintId, isGaze: true }
      : null;
  return { displayHint, displayHintId, activeSpeech };
}
