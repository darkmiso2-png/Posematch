import { resolveCameraTrackingState } from "../../core/poseHints.js";
import { getState, navigateTo } from "../../state/store.js";
import { createCameraPhotoOverlay } from "../cameraPhotoOverlay.js";
import { createScreenNotice } from "../screenNotice.js";
import { createCameraDock } from "./cameraDock.js";
import { createCameraScreenActions } from "./cameraScreenActions.js";
import {
  applyCameraScreenHud,
  bindCameraScreenControls,
  renderCameraScreenState,
  syncCameraMirrorOverlays
} from "./cameraScreenBindings.js";
import { mountCameraScreenSubcomponents } from "./cameraScreenMounts.js";
import { mountCameraHeader, mountCameraViewport, mountShutterRow } from "./cameraViewHelpers.js";

const SHUTTER_RING_RADIUS = 33;

/**
 * Экран 3: Полноэкранная Камера v1.3, компактная шапка, морфинг-док «Вид / Режим»
 * и состояния ошибок камеры.
 * @param {HTMLElement} root
 * @param {{
 *   onSelectCamera?: (id: string) => void,
 *   onSwitchCamera: () => void,
 *   onRetryCamera: () => void,
 *   onManualShutter: () => void,
 *   onResetSmoothing?: () => void,
 *   onDockOpenChange?: (open: boolean) => void,
 *   onSeriesPoseStep?: (index: number, dir: 1 | -1) => void,
 *   onFlashModeChange?: (mode: import("../../core/types.js").FlashMode) => void,
 *   onOpenIdeas?: () => void,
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
  let closeMoreMenu = () => {};
  /** @type {ReturnType<typeof import("../cameraOverlayGestures.js").createCameraOverlayGestures> | null} */
  let gestures = null;
  /** @type {ReturnType<typeof import("./cameraWaveBSlot.js").createCameraWaveBSlot> | null} */
  let waveB = null;
  /** @type {ReturnType<typeof import("./cameraHudMentor.js").createCameraHudMentor> | null} */
  let hudMentor = null;
  /** @type {ReturnType<typeof import("./cameraFreeShotView.js").mountCameraFreeShotView> | null} */
  let freePoseViewRef = null;
  /** @type {ReturnType<typeof import("./cameraHeaderRoleAndPip.js").createCameraRefPipCard> | null} */
  let refPipRef = null;
  let isActiveView = false;

  /** @type {import("../../core/cameraHudLogic.js").CameraErrorInfo | null} */
  let cameraErrorInfo = null;
  let lastHudScore = 0;
  let lastHudHint = "";
  let lastHoldMs = 0;
  /** @type {import("../../core/types.js").CameraTrackingState} */
  let lastTrackingState = getState().activeReference ? "waiting" : "free";

  const screenActions = createCameraScreenActions({
    overlayCanvas: viewport.overlayCanvas,
    photoOverlay,
    showNotice,
    getFreePoseView: () => freePoseViewRef,
    onPoseCleared: () => {
      lastHudScore = 0;
      lastHudHint = "";
      lastHoldMs = 0;
      lastTrackingState = "free";
      render(getState());
    }
  });

  const dock = createCameraDock({
    onOpenChange: (open) => {
      if (open) {
        resetFocusMode();
        closeMoreMenu();
        actions.onCancelToasts?.();
        hudMentor?.hide();
      }
      root.classList.toggle("has-morph-open", open);
      gestures?.syncHint();
      const st = getState();
      waveB?.syncFromState(st);
      waveB?.syncGuidesPitch(st);
      waveB?.seriesBar.syncSwipeable(st);
      syncSoloTips(st);
      actions.onDockOpenChange?.(open);
    },
    onAdjustTabChange: () => gestures?.syncHint(),
    onApplyScale: (s) => gestures?.applyScaleWithReclamp(s),
    onResetTransform: () => gestures?.resetDragHint(),
    isSpotAnchorActive: () => Boolean(waveB?.spotAnchor.isActive()),
    onToggleSpotAnchor: () => Boolean(waveB?.toggleSpotAnchor()),
    onClearPose: screenActions.handleClearPose,
    onRoleChanged: () => {
      lastHoldMs = 0;
      actions.onResetSmoothing?.();
      applyHudState();
      syncSoloTips();
    }
  });
  const bottom = mountShutterRow(dock.el);
  const openHub = () => {
    clearNotice();
    dock.close();
    navigateTo("hub");
  };
  const openIdeas = () => {
    clearNotice();
    dock.close();
    if (typeof actions.onOpenIdeas === "function") actions.onOpenIdeas();
    else navigateTo("ideas");
  };
  const sub = mountCameraScreenSubcomponents({
    root,
    viewport,
    header,
    bottom,
    dock,
    getState,
    getHudSnapshot: () => ({ score: lastHudScore, trackingState: lastTrackingState }),
    openHub,
    onOpenIdeas: openIdeas,
    clearNotice,
    onOpenUploadPhoto: () => {
      clearNotice();
      dock.close();
      if (typeof actions.onOpenUploadPhoto === "function") actions.onOpenUploadPhoto();
      else navigateTo("hub");
    },
    onSeriesPoseStep: actions.onSeriesPoseStep,
    onFlashModeChange: actions.onFlashModeChange,
    onMirrorChange: () => {
      const st = getState();
      if (isActiveView && refPipRef && st.currentScreen === "camera") {
        syncCameraMirrorOverlays({ viewport, photoOverlay, refPip: refPipRef }, st);
      }
    },
    onSpotAnchorActiveChange: (active) => dock.syncSpotAnchor?.(active)
  });
  const { denied, topControls, moreMenu, refPip, soloTipsHint } = sub;
  refPipRef = refPip;
  freePoseViewRef = sub.freePoseView;
  waveB = sub.waveB;
  hudMentor = sub.hudMentor;
  gestures = sub.gestures;
  const { guides, seriesBar, captureFx } = waveB;
  resetFocusMode = () => captureFx.setFocusMode(false);
  closeMoreMenu = () => moreMenu.close();

  /** @param {import("../../core/types.js").AppState} [st] */
  function syncSoloTips(st = getState()) {
    const show =
      st.currentScreen === "camera" &&
      Boolean(st.activeReference) &&
      st.settings.shootingRole === "solo" &&
      !st.runtime.cameraError &&
      !cameraErrorInfo &&
      !dock.isOpen() &&
      !captureFx.isFocusMode() &&
      !screenActions.isTimerRunning();
    soloTipsHint.sync({ show, lang: st.settings.lang });
  }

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
    moreMenu,
    actions,
    clearNotice,
    onBeforeShutterTimer: screenActions.armTimerHide,
    hasTimerCountdownStarted: screenActions.hasTimerCountdownStarted,
    onDisarmTimerHide: screenActions.disarmTimerHide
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
    dock,
    photoOverlay,
    guides,
    seriesBar,
    captureFx,
    topControls,
    waveB,
    hudMentor,
    moreMenu,
    refPip,
    syncNoPoseUi: screenActions.syncNoPoseUi,
    getGestures: () => gestures,
    getCameraErrorInfo: () => cameraErrorInfo,
    clearCanvasNow: screenActions.clearCanvasNow,
    applyHudState
  };

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    isActiveView = state.currentScreen === "camera";
    renderCameraScreenState(renderDeps, state);
    syncSoloTips(state);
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
    notifyMissingRuVoice: screenActions.notifyMissingRuVoice,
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
      screenActions.setTimerRunning(active);
      viewport.viewportBox.dataset.timerSec = active ? String(secondsLeft) : "";
      bottom.btnShutter.setAttribute("aria-busy", String(active));
      guides.setTimerCountdown(secondsLeft);
      screenActions.syncNoPoseUi(getState());
      syncSoloTips();
    },
    /** @param {boolean} active */
    setScreenFlash(active) {
      guides.setScreenFlash(active);
    },
    getPitchSnapshot: waveB.getPitchSnapshot,
    setBurstStatus: waveB.setBurstStatus,
    setBurstRingState: waveB.setBurstRingState,
    setBurstThumbCount: waveB.setBurstThumbCount,
    setPlaylistBanner: waveB.setPlaylistBanner,
    evaluateSpotAnchorFrame: waveB.evaluateSpotAnchorFrame,
    toggleSpotAnchor: waveB.toggleSpotAnchor,
    isDockOpen: () => dock.isOpen(),
    isFocusMode: () => captureFx.isFocusMode(),
    hasActivePhotoOverlay: () => photoOverlay.hasActivePhoto(),
    hasGhostCutout: () => photoOverlay.hasGhostCutout(),
    /** @param {boolean} next */
    setFocusMode(next) {
      captureFx.setFocusMode(next);
      syncSoloTips();
    },
    cleanup() {
      isActiveView = false;
      screenActions.reset();
      dock.cleanup();
      moreMenu.destroy();
      refPip.cleanup();
      soloTipsHint.destroy();
      root.classList.remove("has-morph-open");
      photoOverlay.hide();
      gestures?.cleanup();
      hudMentor?.cleanup();
      waveB.cleanup();
      freePoseViewRef?.setActive(false);
      denied.mascot.update({ active: false });
    }
  };
}
