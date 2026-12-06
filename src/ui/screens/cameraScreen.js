import { resolveCameraTrackingState } from "../../core/poseHints.js";
import { AudioFX } from "../../services/audioFx.js";
import { setSpeechUnavailableHandler } from "../../services/audioVoiceService.js";
import { clearActivePose, getState, navigateTo } from "../../state/store.js";
import { createCameraOverlayGestures } from "../cameraOverlayGestures.js";
import { createCameraPhotoOverlay } from "../cameraPhotoOverlay.js";
import { createScreenNotice } from "../screenNotice.js";
import { createCameraCaptureFx } from "./cameraCaptureFx.js";
import { mountCameraDeniedOverlay } from "./cameraDeniedOverlay.js";
import { createCameraDock } from "./cameraDock.js";
import { createCameraGuidesOverlay } from "./cameraGuidesOverlay.js";
import { mountCameraNoPoseCard } from "./cameraNoPoseCard.js";
import {
  applyCameraScreenHud,
  bindCameraScreenControls,
  renderCameraScreenState
} from "./cameraScreenBindings.js";
import { createCameraSeriesBar } from "./cameraSeriesBar.js";
import { createCameraTopControls } from "./cameraTopControls.js";
import { mountCameraHeader, mountCameraViewport, mountShutterRow } from "./cameraViewHelpers.js";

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
 *   onFlashModeChange?: (mode: import("../../core/types.js").FlashMode) => void,
 *   onOpenUploadPhoto?: () => void,
 *   onCancelToasts?: () => void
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
  /** @type {ReturnType<typeof createCameraSeriesBar> | null} */
  let seriesBar = null;
  const clearCanvasNow = () => {
    const c = viewport.overlayCanvas;
    const ctx = c.getContext?.("2d");
    if (ctx && c.width && c.height) ctx.clearRect(0, 0, c.width, c.height);
  };
  const dock = createCameraDock({
    onOpenChange: (open) => {
      if (open) {
        resetFocusMode();
        actions.onCancelToasts?.();
      }
      root.classList.toggle("has-morph-open", open);
      gestures?.syncHint();
      seriesBar?.syncSwipeable();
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
      lastHudScore = 0;
      lastHudHint = "";
      lastHoldMs = 0;
      lastTrackingState = "free";
      render(getState());
    }
  });
  const bottom = mountShutterRow(dock.el);
  const denied = mountCameraDeniedOverlay();
  const noPoseCard = mountCameraNoPoseCard({
    onChoosePose: () => {
      clearNotice();
      dock.close();
      navigateTo("hub");
    },
    onUploadPhoto: () => {
      clearNotice();
      dock.close();
      if (typeof actions.onOpenUploadPhoto === "function") actions.onOpenUploadPhoto();
      else navigateTo("hub");
    }
  });
  const guides = createCameraGuidesOverlay({
    viewportBox: viewport.viewportBox,
    video: viewport.video
  });
  viewport.viewportBox.append(header.header, noPoseCard.stage, denied.overlay, bottom.bottom);
  seriesBar = createCameraSeriesBar({
    screenRoot: root,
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
    applyCameraScreenHud({
      header,
      bottom,
      captureFx,
      state: getState(),
      lastTrackingState,
      score: lastHudScore,
      hint: lastHudHint,
      holdMs: lastHoldMs,
      ringRadius: SHUTTER_RING_RADIUS
    });
  }

  bindCameraScreenControls({
    header,
    bottom,
    denied,
    viewport,
    dock,
    topControls,
    actions,
    clearNotice
  });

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

  const renderDeps = {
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
    getGestures: () => gestures,
    getCameraErrorInfo: () => cameraErrorInfo,
    clearCanvasNow,
    applyHudState
  };

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    renderCameraScreenState(renderDeps, state);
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
    isDockOpen: () => dock.isOpen(),
    isFocusMode: () => captureFx.isFocusMode(),
    hasActivePhotoOverlay: () => photoOverlay.hasActivePhoto(),
    /** @param {boolean} next */
    setFocusMode(next) {
      captureFx.setFocusMode(next);
    },
    cleanup() {
      dock.close();
      root.classList.remove("has-morph-open");
      photoOverlay.hide();
      gestures?.cleanup();
      guides.cleanup();
      seriesBar.cleanup();
      captureFx.cleanup();
      noPoseCard.cleanup();
      denied.mascot.update({ active: false });
    }
  };
}
