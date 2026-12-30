import { resolveCameraTrackingState } from "../../core/poseHints.js";
import { getState } from "../../state/store.js";

/**
 * Собирает публичное API экрана Камеры (HUD, таймер, фокус-режим, прокси Wave B и cleanup).
 * @param {{
 *   root: HTMLElement,
 *   viewport: ReturnType<typeof import("./cameraViewHelpers.js").mountCameraViewport>,
 *   bottom: ReturnType<typeof import("./cameraViewHelpers.js").mountShutterRow>,
 *   denied: ReturnType<typeof import("./cameraDeniedOverlay.js").mountCameraDeniedOverlay>,
 *   dock: ReturnType<typeof import("./cameraDock.js").createCameraDock>,
 *   topControls: ReturnType<typeof import("./cameraTopControls.js").createCameraTopControls>,
 *   moreMenu: ReturnType<typeof import("./cameraHeaderRoleAndPip.js").createCameraMoreMenuController>,
 *   refPip: ReturnType<typeof import("./cameraHeaderRoleAndPip.js").createCameraRefPipCard>,
 *   lensRail?: ReturnType<typeof import("./cameraLensRail.js").createCameraLensRail>,
 *   soloTipsHint: ReturnType<typeof import("../welcomeCoachHints.js").createCameraSoloTipsCoachHint>,
 *   photoOverlay: ReturnType<typeof import("../cameraPhotoOverlay.js").createCameraPhotoOverlay>,
 *   waveB: ReturnType<typeof import("./cameraWaveBSlot.js").createCameraWaveBSlot>,
 *   hudMentor: ReturnType<typeof import("./cameraHudMentor.js").createCameraHudMentor> | null,
 *   gestures: ReturnType<typeof import("../cameraOverlayGestures.js").createCameraOverlayGestures> | null,
 *   freePoseViewRef: ReturnType<typeof import("./cameraFreeShotView.js").mountCameraFreeShotView> | null,
 *   screenActions: ReturnType<typeof import("./cameraScreenActions.js").createCameraScreenActions>,
 *   showNotice: (text: string, tone?: "info" | "error") => void,
 *   clearNotice: () => void,
 *   render: (state: import("../../core/types.js").AppState) => void,
 *   applyHudState: () => void,
 *   syncSoloTips: (st?: import("../../core/types.js").AppState) => void,
 *   setHudValues: (score: number, hint: string, holdMs: number, trackingState: import("../../core/types.js").CameraTrackingState) => void,
 *   setCameraErrorInfo: (info: import("../../core/cameraHudLogic.js").CameraErrorInfo | null) => void,
 *   onCleanupStart: () => void
 * }} d
 */
export function buildCameraScreenApi(d) {
  const { guides, seriesBar, captureFx } = d.waveB;
  /** @type {import("../../core/cameraAdapterTypes.js").CameraSessionAdapter | import("../../core/cameraAdapterTypes.js").CameraGuidesAdapterBinding | null} */
  let boundAdapter = null;

  /**
   * @param {number} score
   * @param {string} hint
   * @param {number} holdMs
   * @param {import("../../core/types.js").CameraTrackingState} [trackingState]
   */
  function updateHud(score, hint, holdMs, trackingState) {
    const st = getState();
    const resolved =
      trackingState ||
      resolveCameraTrackingState({
        hasPose: Boolean(st.activeReference),
        hasPerson: score > 0,
        score,
        threshold: st.settings.threshold
      });
    d.setHudValues(score, hint, holdMs, resolved);
    d.applyHudState();
  }

  function triggerFlash() {
    d.viewport.flashEl.classList.add("flash");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => d.viewport.flashEl.classList.remove("flash"))
    );
  }

  return {
    video: d.viewport.video,
    viewportBox: d.viewport.viewportBox,
    overlayCanvas: d.viewport.overlayCanvas,
    render: d.render,
    /** @param {import("../../core/cameraAdapterTypes.js").CameraSessionAdapter | import("../../core/cameraAdapterTypes.js").CameraGuidesAdapterBinding | null} adapter */
    setCameraAdapter(adapter) {
      const next = adapter || null;
      if (next === boundAdapter) return;
      boundAdapter = next;
      guides.setAdapter(
        next
          ? {
              getFrameDims: () => next.getFrameDims(),
              subscribeFrameDimsChange: (cb) => next.subscribeFrameDimsChange(cb)
            }
          : null
      );
    },
    setCameraList: d.topControls.setCameraList,
    setCameraSwitchState: d.topControls.setCameraSwitchState,
    setCameraMirrored: d.topControls.setCameraMirrored,
    /** @param {import("../../core/cameraAdapterTypes.js").CameraZoomStateSnapshot | null} snap */
    setLensState: (snap) => d.lensRail?.setState(snap),
    /** @param {boolean} busy */
    setLensBusy: (busy) => d.lensRail?.setBusy(busy),
    /** @param {((ratio: number) => void) | null} fn */
    setLensSelectHandler: (fn) => d.lensRail?.setSelectHandler(fn),
    setCameraErrorInfo: d.setCameraErrorInfo,
    showNotice: d.showNotice,
    clearNotice: d.clearNotice,
    notifyMissingRuVoice: d.screenActions.notifyMissingRuVoice,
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
      d.screenActions.setTimerRunning(active);
      d.viewport.viewportBox.dataset.timerSec = active ? String(secondsLeft) : "";
      d.bottom.btnShutter.setAttribute("aria-busy", String(active));
      guides.setTimerCountdown(secondsLeft);
      d.screenActions.syncNoPoseUi(getState());
      d.syncSoloTips();
    },
    /** @param {boolean} active */
    setScreenFlash(active) {
      guides.setScreenFlash(active);
    },
    getPitchSnapshot: d.waveB.getPitchSnapshot,
    setBurstStatus: d.waveB.setBurstStatus,
    setBurstRingState: d.waveB.setBurstRingState,
    setBurstThumbCount: d.waveB.setBurstThumbCount,
    setPlaylistBanner: d.waveB.setPlaylistBanner,
    evaluateSpotAnchorFrame: d.waveB.evaluateSpotAnchorFrame,
    toggleSpotAnchor: d.waveB.toggleSpotAnchor,
    isMoreMenuOpen: () => d.moreMenu.isOpen(),
    closeMoreMenu: () => d.moreMenu.close(),
    isDockOpen: () => d.dock.isOpen(),
    closeDock: () => d.dock.close(),
    isFocusMode: () => captureFx.isFocusMode(),
    hasActivePhotoOverlay: () => d.photoOverlay.hasActivePhoto(),
    hasGhostCutout: () => d.photoOverlay.hasGhostCutout(),
    /** @param {boolean} next */
    setFocusMode(next) {
      captureFx.setFocusMode(next);
      d.lensRail?.setVisibilityContext({ isFocusMode: captureFx.isFocusMode() });
      d.syncSoloTips();
    },
    cleanup() {
      boundAdapter = null;
      d.onCleanupStart();
      d.screenActions.reset();
      d.dock.cleanup();
      d.moreMenu.destroy();
      d.refPip.cleanup();
      d.lensRail?.cleanup();
      d.soloTipsHint.destroy();
      d.root.classList.remove("has-morph-open");
      d.photoOverlay.hide();
      d.gestures?.cleanup();
      d.hudMentor?.cleanup();
      d.waveB.cleanup();
      d.freePoseViewRef?.setActive(false);
      d.denied.mascot.update({ active: false });
    }
  };
}
