import { ensureAudioContext } from "../../services/audioVoiceService.js";
import { navigateTo } from "../../state/store.js";
import { updateShutterAndHeaderHud } from "./cameraViewHelpers.js";

/**
 * Привязывает DOM-обработчики кнопок экрана Камеры и выполняет стартовую синхронизацию капсул.
 * @param {{
 *   header: ReturnType<import("./cameraViewHelpers.js").mountCameraHeader>,
 *   bottom: ReturnType<import("./cameraViewHelpers.js").mountShutterRow>,
 *   denied: ReturnType<import("./cameraDeniedOverlay.js").mountCameraDeniedOverlay>,
 *   viewport: ReturnType<import("./cameraViewHelpers.js").mountCameraViewport>,
 *   dock: ReturnType<import("./cameraDock.js").createCameraDock>,
 *   topControls: ReturnType<import("./cameraTopControls.js").createCameraTopControls>,
 *   actions: {
 *     onSwitchCamera: () => void,
 *     onRetryCamera: () => void,
 *     onManualShutter: () => void,
 *     onCancelRecordPose: () => void
 *   },
 *   clearNotice: () => void
 * }} deps
 */
export function bindCameraScreenControls(deps) {
  const { header, bottom, denied, viewport, dock, topControls, actions, clearNotice } = deps;

  function openHub() {
    clearNotice();
    dock.close();
    navigateTo("hub");
  }

  header.btnHub.addEventListener("click", openHub);
  denied.btnFallbackHub.addEventListener("click", openHub);
  denied.btnRetryCam.addEventListener("click", () => actions.onRetryCamera());
  header.btnSettings.addEventListener("click", () => {
    clearNotice();
    dock.close();
    navigateTo("settings");
  });
  header.btnTimer.addEventListener("click", topControls.cycleTimer);
  header.btnFlash.addEventListener("click", topControls.cycleFlash);
  bottom.btnSwitchCam.addEventListener("click", () => {
    if (!bottom.btnSwitchCam.disabled) actions.onSwitchCamera();
  });
  bottom.btnShutter.addEventListener("click", () => {
    ensureAudioContext();
    actions.onManualShutter();
  });
  bottom.btnGallery.addEventListener("click", () => {
    clearNotice();
    dock.close();
    navigateTo("gallery");
  });
  viewport.btnCancelRecord.addEventListener("click", () => actions.onCancelRecordPose());

  topControls.syncSwitchControl();
  topControls.syncMirrorControl();
  topControls.syncFlashCapsule();
}

/**
 * Применяет состояние HUD-капсулы, парящей подсказки и дуги удержания затвора.
 * @param {{
 *   header: ReturnType<import("./cameraViewHelpers.js").mountCameraHeader>,
 *   bottom: ReturnType<import("./cameraViewHelpers.js").mountShutterRow>,
 *   captureFx: ReturnType<import("./cameraCaptureFx.js").createCameraCaptureFx>,
 *   state: import("../../core/types.js").AppState,
 *   lastTrackingState: import("../../core/types.js").CameraTrackingState,
 *   score: number,
 *   hint: string,
 *   holdMs: number,
 *   ringRadius: number
 * }} p
 */
export function applyCameraScreenHud(p) {
  const hasCameraError = Boolean(p.state.runtime.cameraError);
  const trackingState = p.state.activeReference ? p.lastTrackingState : "free";
  updateShutterAndHeaderHud(
    {
      hudPill: p.header.hudPill,
      fgCircle: p.header.fgCircle,
      tickGroup: p.header.tickGroup,
      tickBg: p.header.tickBg,
      tickFg: p.header.tickFg,
      hudScore: p.header.hudScore,
      hudHint: p.header.hudHint,
      ringProgress: p.bottom.ringProgress,
      btnShutter: p.bottom.btnShutter
    },
    {
      trackingState,
      score: p.score,
      hint: p.hint,
      holdMs: 0,
      threshold: p.state.settings.threshold,
      captureMode: p.state.settings.captureMode,
      hasCameraError,
      ringRadius: p.ringRadius
    }
  );
  p.captureFx?.updateHoldArc({
    holdMs: p.holdMs,
    trackingState,
    captureMode: p.state.settings.captureMode,
    hasCameraError
  });
}

/**
 * Синхронизирует DOM экрана Камеры с текущим `AppState`.
 * @param {{
 *   viewport: ReturnType<import("./cameraViewHelpers.js").mountCameraViewport>,
 *   header: ReturnType<import("./cameraViewHelpers.js").mountCameraHeader>,
 *   bottom: ReturnType<import("./cameraViewHelpers.js").mountShutterRow>,
 *   denied: ReturnType<import("./cameraDeniedOverlay.js").mountCameraDeniedOverlay>,
 *   noPoseCard: ReturnType<import("./cameraNoPoseCard.js").mountCameraNoPoseCard>,
 *   dock: ReturnType<import("./cameraDock.js").createCameraDock>,
 *   photoOverlay: ReturnType<import("../cameraPhotoOverlay.js").createCameraPhotoOverlay>,
 *   guides: ReturnType<import("./cameraGuidesOverlay.js").createCameraGuidesOverlay>,
 *   seriesBar: ReturnType<import("./cameraSeriesBar.js").createCameraSeriesBar>,
 *   captureFx: ReturnType<import("./cameraCaptureFx.js").createCameraCaptureFx>,
 *   topControls: ReturnType<import("./cameraTopControls.js").createCameraTopControls>,
 *   getGestures: () => ReturnType<import("../cameraOverlayGestures.js").createCameraOverlayGestures> | null,
 *   getCameraErrorInfo: () => import("../../core/cameraHudLogic.js").CameraErrorInfo | null,
 *   clearCanvasNow: () => void,
 *   applyHudState: () => void
 * }} deps
 * @param {import("../../core/types.js").AppState} state
 */
export function renderCameraScreenState(deps, state) {
  const {
    viewport,
    header,
    bottom,
    denied,
    noPoseCard,
    dock,
    photoOverlay,
    guides,
    seriesBar,
    captureFx,
    topControls,
    getGestures,
    getCameraErrorInfo,
    clearCanvasNow,
    applyHudState
  } = deps;
  const r = state.runtime;
  const hasCameraError = Boolean(r.cameraError);
  const streamReady = r.cameraReady && !hasCameraError;
  const cameraErrorInfo = getCameraErrorInfo();

  topControls.syncMirrorControl(state);
  photoOverlay.sync({
    ref: state.activeReference,
    overlayStyle: state.settings.overlayStyle,
    overlayOpacity: state.settings.overlayOpacity,
    mirrorRef: state.settings.mirrorRef,
    effectiveCameraMirror: viewport.overlayCanvas.classList.contains("is-mirrored"),
    hasCameraError,
    overlayTransform: state.overlayTransform
  });
  if (hasCameraError || !state.activeReference) clearCanvasNow();
  topControls.syncTimerCapsule(state.settings.timer);
  topControls.syncFlashCapsule();
  dock.render(state);
  dock.setHidden(hasCameraError);
  getGestures()?.syncHint();
  seriesBar.render(state);
  captureFx.syncGalleryThumb(state.shots);
  if (state.currentScreen !== "camera") dock.close();
  if (hasCameraError || state.currentScreen !== "camera") captureFx.setFocusMode(false);

  bottom.btnShutter.disabled = !streamReady || r.isRecordingPose;
  topControls.syncSwitchControl();
  guides.sync({
    grid: state.settings.grid,
    horizonLevel: state.settings.horizonLevel,
    aspectRatio: state.settings.aspectRatio,
    hasCameraError,
    isCameraScreen: state.currentScreen === "camera"
  });

  denied.overlay.hidden = !hasCameraError;
  denied.mascot.update({ active: hasCameraError && state.currentScreen === "camera" });
  noPoseCard.sync({
    show: !state.activeReference && !hasCameraError,
    isRecording: r.isRecordingPose,
    isCameraScreen: state.currentScreen === "camera"
  });
  viewport.viewportBox.classList.toggle("has-camera-error", hasCameraError);
  if (hasCameraError) {
    denied.title.textContent = "Нет доступа к камере";
    denied.msg.textContent =
      cameraErrorInfo?.code === "permission"
        ? "Дай заглянуть в камеру — без неё не поймаю позу"
        : r.cameraError || "Дай заглянуть в камеру — без неё не поймаю позу";
    denied.btnRetryCam.hidden = cameraErrorInfo ? !cameraErrorInfo.canRetry : false;
  }

  header.parkMuted.classList.toggle(
    "is-show",
    Boolean(state.activeReference) && !state.settings.parktronic && !hasCameraError
  );
  applyHudState();

  viewport.countdownEl.classList.toggle("active", r.isRecordingPose);
  viewport.countdownNum.textContent = r.countdownSec > 0 ? String(r.countdownSec) : "";
}
