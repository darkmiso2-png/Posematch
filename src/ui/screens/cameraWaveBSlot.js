/**
 * Тонкий координатор слотов Волны B внутри экрана Камеры (`[2.2]`, `[2.7]`, `[3.1]`, `[AI-24]`):
 * монтирует `guides`, `seriesBar`, `captureFx` и `spotAnchor`, синхронизирует их с `AppState`
 * и управляет приоритетом слота над морфинг-доком.
 */

import { getState, navigateTo } from "../../state/store.js";
import { createCameraCaptureFx } from "./cameraCaptureFx.js";
import { createCameraGuidesOverlay } from "./cameraGuidesOverlay.js";
import { createCameraSeriesBar } from "./cameraSeriesBar.js";
import { createCameraSpotAnchor } from "./cameraSpotAnchor.js";

/**
 * @param {{
 *   screenRoot: HTMLElement,
 *   viewport: ReturnType<import("./cameraViewHelpers.js").mountCameraViewport>,
 *   bottom: ReturnType<import("./cameraViewHelpers.js").mountShutterRow>,
 *   dock: ReturnType<import("./cameraDock.js").createCameraDock>,
 *   headerEl: HTMLElement,
 *   deniedOverlayEl: HTMLElement,
 *   isDockOpen: () => boolean,
 *   getActiveFacingMode: () => "user" | "environment" | "",
 *   clearNotice: () => void,
 *   onSeriesPoseStep?: (idx: number, dir: 1 | -1) => void,
 *   onPlaylistInfo?: (snapshot: import("../../core/playlistSessionLogic.js").PlaylistUiSnapshot) => void,
 *   onSpotAnchorActiveChange?: (active: boolean) => void,
 *   onFocusModeChange?: (active: boolean) => void
 * }} deps
 */
export function createCameraWaveBSlot(deps) {
  const {
    screenRoot,
    viewport,
    bottom,
    dock,
    headerEl,
    deniedOverlayEl,
    isDockOpen,
    getActiveFacingMode,
    clearNotice,
    onSeriesPoseStep,
    onPlaylistInfo,
    onSpotAnchorActiveChange
  } = deps;

  /** @type {readonly import("../../core/types.js").JointPoint[] | null} */
  let latestUserLandmarks = null;
  let latestMirrorCamera = false;
  let isPlaylistCompleted = false;
  let resetFocusMode = () => {};
  let toggleSpotAnchorAction = () => {};
  let refreshSeriesBar = () => {};

  const guides = createCameraGuidesOverlay({
    viewportBox: viewport.viewportBox,
    video: viewport.video,
    bottomEl: bottom.bottom,
    dockEl: dock.el,
    onPitchPermissionChange: () => refreshSeriesBar()
  });
  viewport.viewportBox.append(headerEl, deniedOverlayEl, bottom.bottom);

  const seriesBar = createCameraSeriesBar({
    screenRoot,
    viewportBox: viewport.viewportBox,
    bottomEl: bottom.bottom,
    dockEl: dock.el,
    isDockOpen,
    isSuppressedByPitchPermission: () => guides.isPitchPermissionPillVisible(),
    onInteraction: () => resetFocusMode(),
    onToggleAnchor: () => toggleSpotAnchorAction(),
    onOpenGallery: () => {
      clearNotice();
      dock.close();
      navigateTo("gallery");
    },
    onPlaylistInfo: (snap) => onPlaylistInfo?.(snap),
    onStepPose: (idx, dir) => onSeriesPoseStep?.(idx, dir)
  });

  const captureFx = createCameraCaptureFx({
    screenRoot,
    viewportBox: viewport.viewportBox,
    btnShutter: bottom.btnShutter,
    ringProgress: bottom.ringProgress,
    btnGallery: bottom.btnGallery,
    isDockOpen,
    onFocusModeChange: deps.onFocusModeChange
  });
  resetFocusMode = () => captureFx.setFocusMode(false);
  refreshSeriesBar = () => seriesBar.render(getState());

  const spotAnchor = createCameraSpotAnchor({
    viewportBox: viewport.viewportBox,
    onActiveChange: (active) => {
      seriesBar.setAnchorActive(active);
      onSpotAnchorActiveChange?.(active);
    },
    onInteraction: () => resetFocusMode()
  });

  /** @param {import("../../core/types.js").AppState} state */
  function syncFromState(state) {
    const hasCameraError = Boolean(state.runtime.cameraError);
    const activePlaylist = Array.isArray(state.poseQueue) && state.poseQueue.length >= 2;
    spotAnchor.syncContext({
      activePlaylist,
      pose: state.activeReference,
      completed: isPlaylistCompleted,
      hasCameraError,
      hideWhenDockOpen: isDockOpen(),
      lang: state.settings.lang
    });
    seriesBar.setAnchorActive(spotAnchor.isActive());
    seriesBar.render(state);
    onSpotAnchorActiveChange?.(spotAnchor.isActive());
    if (!seriesBar.hasBurstStatus()) {
      const mode =
        state.settings.captureMode === "burst" &&
        Boolean(state.activeReference) &&
        !hasCameraError &&
        state.currentScreen === "camera"
          ? "idle"
          : "off";
      captureFx.setBurstRingState(mode, 0);
    }
  }

  /** @param {import("../../core/types.js").AppState} state */
  function syncGuidesPitch(state) {
    const prevPermVisible = guides.isPitchPermissionPillVisible();
    guides.sync({
      grid: state.settings.grid,
      horizonLevel: state.settings.horizonLevel,
      aspectRatio: state.settings.aspectRatio,
      hasCameraError: Boolean(state.runtime.cameraError),
      isCameraScreen: state.currentScreen === "camera",
      targetPitchDeg: state.activeReference?.targetPitchDeg ?? null,
      facingMode: getActiveFacingMode(),
      hidePermissionPill: isDockOpen() || seriesBar.hasBurstStatus(),
      lang: state.settings.lang
    });
    if (guides.isPitchPermissionPillVisible() !== prevPermVisible) {
      seriesBar.render(state);
    }
  }

  /** @param {import("../cameraBurstPlaylistFlow.js").BurstPillStatus | null} next */
  function setBurstStatus(next) {
    seriesBar.setBurstStatus(next);
    syncGuidesPitch(getState());
  }

  /** @param {import("../cameraBurstPlaylistFlow.js").PlaylistBannerState | null} next */
  function setPlaylistBanner(next) {
    isPlaylistCompleted = next?.phase === "completed";
    seriesBar.setPlaylistBanner(next);
    syncFromState(getState());
  }

  function toggleSpotAnchor() {
    return spotAnchor.toggle(latestUserLandmarks, latestMirrorCamera);
  }
  toggleSpotAnchorAction = () => {
    toggleSpotAnchor();
  };

  /** @param {{ userLandmarks: readonly import("../../core/types.js").JointPoint[] | null, mirrorCamera: boolean }} frame */
  function evaluateSpotAnchorFrame(frame) {
    latestUserLandmarks = frame.userLandmarks;
    latestMirrorCamera = frame.mirrorCamera;
    return spotAnchor.evaluateFrame(frame);
  }

  function cleanup() {
    latestUserLandmarks = null;
    latestMirrorCamera = false;
    isPlaylistCompleted = false;
    spotAnchor.cleanup();
    guides.cleanup();
    seriesBar.cleanup();
    captureFx.cleanup();
  }

  return {
    guides,
    seriesBar,
    captureFx,
    spotAnchor,
    syncFromState,
    syncGuidesPitch,
    setBurstStatus,
    setPlaylistBanner,
    setBurstRingState: captureFx.setBurstRingState,
    setBurstThumbCount: captureFx.setBurstThumbCount,
    toggleSpotAnchor,
    evaluateSpotAnchorFrame,
    getPitchSnapshot: guides.getPitchSnapshot,
    cleanup
  };
}
