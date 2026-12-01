import { resolveCameraTrackingState } from "../../core/poseHints.js";
import { AudioFX } from "../../services/audioFx.js";
import {
  ensureAudioContext,
  setSpeechUnavailableHandler
} from "../../services/audioVoiceService.js";
import { clearActivePose, getState, navigateTo } from "../../state/store.js";
import { createCameraOverlayGestures } from "../cameraOverlayGestures.js";
import { createCameraPhotoOverlay } from "../cameraPhotoOverlay.js";
import { createScreenNotice } from "../screenNotice.js";
import { createCameraCaptureFx } from "./cameraCaptureFx.js";
import { mountCameraDeniedOverlay } from "./cameraDeniedOverlay.js";
import { createCameraDock } from "./cameraDock.js";
import { createCameraGuidesOverlay } from "./cameraGuidesOverlay.js";
import { createCameraSeriesBar } from "./cameraSeriesBar.js";
import { createCameraTopControls } from "./cameraTopControls.js";
import {
  mountCameraHeader,
  mountCameraViewport,
  mountShutterRow,
  updateShutterAndHeaderHud
} from "./cameraViewHelpers.js";

const SHUTTER_RING_RADIUS = 33;

/**
 * Экран 3: Полноэкранная Камера v1.2, компактная шапка `⊞ · ◯ % · [⏱|⚡|⚙]`,
 * морфинг-док «Режим съёмки» и состояние «Нет доступа к камере».
 * @param {HTMLElement} root
 * @param {{
 *   onSelectCamera?: (id: string) => void,
 *   onSwitchCamera: () => void,
 *   onRetryCamera: () => void,
 *   onManualShutter: () => void,
 *   onRecordPose?: () => void,
 *   onCancelRecordPose: () => void,
 *   onResetSmoothing?: () => void,
 *   onDockOpenChange?: (open: boolean) => void,
 *   onSeriesPoseStep?: (index: number, dir: 1 | -1) => void,
 *   onFlashModeChange?: (mode: import("../../core/types.js").FlashMode) => void
 * }} actions
 */
export function createCameraScreen(root, actions) {
  const viewport = mountCameraViewport(root);
  const { show: showNotice, clear: clearNotice } = createScreenNotice(root, "cam", {
    defaultTone: "info"
  });
  const header = mountCameraHeader();
  const photoOverlay = createCameraPhotoOverlay(viewport.viewportBox, viewport.overlayCanvas);
  let resetFocusMode = () => {};
  /** @type {ReturnType<typeof createCameraOverlayGestures> | null} */
  let gestures = null;
  const clearCanvasNow = () => {
    const c = viewport.overlayCanvas;
    const ctx = c.getContext?.("2d");
    if (ctx && c.width && c.height) ctx.clearRect(0, 0, c.width, c.height);
  };
  const dock = createCameraDock({
    onOpenChange: (open) => {
      if (open) resetFocusMode();
      gestures?.syncHint();
      actions.onDockOpenChange?.(open);
    },
    onAdjustTabChange: () => gestures?.syncHint(),
    onApplyScale: (s) => gestures?.applyScaleWithReclamp(s),
    onResetTransform: () => gestures?.resetDragHint(),
    onClearPose: () => {
      AudioFX.resetProximityGate();
      photoOverlay.hide();
      clearCanvasNow();
      clearActivePose();
      updateHud(0, "", 0, "free");
    }
  });
  const bottom = mountShutterRow(dock.el);
  const denied = mountCameraDeniedOverlay();
  const guides = createCameraGuidesOverlay({
    viewportBox: viewport.viewportBox,
    video: viewport.video
  });
  viewport.viewportBox.append(header.header, denied.overlay, bottom.bottom);
  const seriesBar = createCameraSeriesBar({
    viewportBox: viewport.viewportBox,
    bottomEl: bottom.bottom,
    dockEl: dock.el,
    isDockOpen: () => dock.isOpen(),
    onInteraction: () => resetFocusMode(),
    onStepPose: (idx, dir) => actions.onSeriesPoseStep?.(idx, dir)
  });
  const captureFx = createCameraCaptureFx({
    screenRoot: root,
    viewportBox: viewport.viewportBox,
    btnShutter: bottom.btnShutter,
    ringProgress: bottom.ringProgress,
    btnGallery: bottom.btnGallery,
    isDockOpen: () => dock.isOpen()
  });
  resetFocusMode = () => captureFx.setFocusMode(false);
  gestures = createCameraOverlayGestures({
    viewportBox: viewport.viewportBox,
    isAdjustActive: () => dock.isAdjustActive()
  });

  /** @type {import("../../core/cameraHudLogic.js").CameraErrorInfo | null} */
  let cameraErrorInfo = null;
  let missingRuVoiceNotified = false;
  let lastHudScore = 0;
  let lastHudHint = "";
  let lastHoldMs = 0;
  /** @type {import("../../core/types.js").CameraTrackingState} */
  let lastTrackingState = getState().activeReference ? "waiting" : "free";

  const topControls = createCameraTopControls({
    header,
    bottom,
    viewport,
    onFlashModeChange: (mode) => actions.onFlashModeChange?.(mode)
  });

  function notifyMissingRuVoice() {
    if (missingRuVoiceNotified) return;
    missingRuVoiceNotified = true;
    showNotice(
      "Озвучка речи недоступна в этом браузере или не установлен русский TTS (включён звуковой сигнал)",
      "info"
    );
  }

  setSpeechUnavailableHandler(() => {
    if (getState().settings.voice) notifyMissingRuVoice();
  });

  function applyHudState() {
    const st = getState();
    const hasCameraError = Boolean(st.runtime.cameraError);
    const trackingState = st.activeReference ? lastTrackingState : "free";
    updateShutterAndHeaderHud(
      {
        hudPill: header.hudPill,
        fgCircle: header.fgCircle,
        tickGroup: header.tickGroup,
        tickBg: header.tickBg,
        tickFg: header.tickFg,
        hudScore: header.hudScore,
        hudHint: header.hudHint,
        ringProgress: bottom.ringProgress,
        btnShutter: bottom.btnShutter
      },
      {
        trackingState,
        score: lastHudScore,
        hint: lastHudHint,
        holdMs: 0,
        threshold: st.settings.threshold,
        captureMode: st.settings.captureMode,
        hasCameraError,
        ringRadius: SHUTTER_RING_RADIUS
      }
    );
    captureFx?.updateHoldArc({
      holdMs: lastHoldMs,
      trackingState,
      captureMode: st.settings.captureMode,
      hasCameraError
    });
  }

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

  /**
   * @param {number} score
   * @param {string} hint
   * @param {number} holdMs
   * @param {import("../../core/types.js").CameraTrackingState} [trackingState]
   */
  function updateHud(score, hint, holdMs, trackingState) {
    const st = getState();
    lastHudScore = score;
    lastHudHint = hint;
    lastHoldMs = holdMs;
    lastTrackingState =
      trackingState ||
      resolveCameraTrackingState({
        hasPose: Boolean(st.activeReference),
        hasPerson: score > 0,
        score,
        threshold: st.settings.threshold
      });
    applyHudState();
  }

  function triggerFlash() {
    viewport.flashEl.classList.add("flash");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => viewport.flashEl.classList.remove("flash"))
    );
  }

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    const r = state.runtime;
    const hasCameraError = Boolean(r.cameraError);
    const streamReady = r.cameraReady && !hasCameraError;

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
    gestures?.syncHint();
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

  return {
    video: viewport.video,
    overlayCanvas: viewport.overlayCanvas,
    render,
    setCameraList: topControls.setCameraList,
    setCameraSwitchState: topControls.setCameraSwitchState,
    setCameraMirrored: topControls.setCameraMirrored,
    /** @param {import("../../core/cameraHudLogic.js").CameraErrorInfo | null} info */
    setCameraErrorInfo(info) {
      cameraErrorInfo = info;
    },
    showNotice,
    clearNotice,
    notifyMissingRuVoice,
    updateHud,
    triggerFlash,
    /**
     * @param {import("../../core/types.js").CapturedShot | null} shot
     * @param {import("../../core/types.js").CapturedShot[]} shots
     */
    onShotCaptured(shot, shots) {
      captureFx.triggerShotFlight(shot, shots);
    },
    /** @param {boolean} hidden */
    setSeriesToastHidden(hidden) {
      seriesBar.setToastHidden(hidden);
    },
    /** @param {number | null} secondsLeft */
    setTimerCountdown(secondsLeft) {
      const active = typeof secondsLeft === "number" && secondsLeft > 0;
      viewport.viewportBox.dataset.timerSec = active ? String(secondsLeft) : "";
      bottom.btnShutter.setAttribute("aria-busy", String(active));
      guides.setTimerCountdown(secondsLeft);
    },
    /** @param {boolean} active */
    setScreenFlash(active) {
      guides.setScreenFlash(active);
    },
    isFocusMode: () => captureFx.isFocusMode(),
    hasActivePhotoOverlay: () => photoOverlay.hasActivePhoto(),
    /** @param {boolean} next */
    setFocusMode(next) {
      captureFx.setFocusMode(next);
    },
    cleanup() {
      dock.close();
      photoOverlay.hide();
      gestures?.cleanup();
      guides.cleanup();
      seriesBar.cleanup();
      captureFx.cleanup();
      denied.mascot.update({ active: false });
    }
  };
}
