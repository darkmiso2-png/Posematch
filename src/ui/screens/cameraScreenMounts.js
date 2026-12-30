import { createCameraOverlayGestures } from "../cameraOverlayGestures.js";
import { createCameraSoloTipsCoachHint } from "../welcomeCoachHints.js";
import { mountCameraDeniedOverlay } from "./cameraDeniedOverlay.js";
import { mountCameraFreeShotView } from "./cameraFreeShotView.js";
import {
  createCameraMoreMenuController,
  createCameraRefPipCard
} from "./cameraHeaderRoleAndPip.js";
import { createCameraHudMentor } from "./cameraHudMentor.js";
import { createCameraLensRail } from "./cameraLensRail.js";
import { createCameraTopControls } from "./cameraTopControls.js";
import { createCameraWaveBSlot } from "./cameraWaveBSlot.js";

/**
 * Монтирует дочерние контроллеры экрана Камеры (free-shot 3-action bar, denied, Wave B slot, hudMentor, topControls, gestures).
 * Вынесено из `cameraScreen.js` (`pre-extract`) для удержания бюджета строк.
 * @param {{
 *   root: HTMLElement,
 *   viewport: ReturnType<import("./cameraViewHelpers.js").mountCameraViewport>,
 *   header: ReturnType<import("./cameraViewHelpers.js").mountCameraHeader>,
 *   bottom: ReturnType<import("./cameraViewHelpers.js").mountShutterRow>,
 *   dock: ReturnType<import("./cameraDock.js").createCameraDock>,
 *   getState: () => import("../../core/types.js").AppState,
 *   getHudSnapshot: () => { score: number, trackingState: import("../../core/types.js").CameraTrackingState },
 *   openHub: () => void,
 *   onOpenIdeas: () => void,
 *   clearNotice: () => void,
 *   onOpenUploadPhoto: () => void,
 *   onSeriesPoseStep?: (index: number, dir: 1 | -1) => void,
 *   onFlashModeChange?: (mode: import("../../core/types.js").FlashMode) => void,
 *   onMirrorChange?: (mirrored: boolean) => void,
 *   onSpotAnchorActiveChange?: (active: boolean) => void
 * }} deps
 */
export function mountCameraScreenSubcomponents(deps) {
  const denied = mountCameraDeniedOverlay();
  const freePoseView = mountCameraFreeShotView({
    bottomEl: deps.bottom.bottom,
    shutterRowEl: deps.bottom.btnShutter.parentElement,
    onOpenIdeas: deps.onOpenIdeas,
    onChoosePose: deps.openHub,
    onUploadPhoto: deps.onOpenUploadPhoto
  });
  const soloTipsSlot = document.createElement("div");
  soloTipsSlot.id = "cam-solo-tips-slot";
  soloTipsSlot.className = "cam-solo-tips-slot cam-dimmable";
  soloTipsSlot.hidden = true;
  soloTipsSlot.setAttribute("aria-hidden", "true");
  deps.bottom.bottom.insertBefore(soloTipsSlot, deps.dock.el);
  const soloTipsHint = createCameraSoloTipsCoachHint(soloTipsSlot);

  /** @type {ReturnType<typeof createCameraTopControls> | null} */
  let topControlsRef = null;
  /** @type {ReturnType<typeof createCameraHudMentor> | null} */
  let hudMentorRef = null;
  /** @type {ReturnType<typeof createCameraLensRail> | null} */
  let lensRailRef = null;
  const waveB = createCameraWaveBSlot({
    screenRoot: deps.root,
    viewport: deps.viewport,
    bottom: deps.bottom,
    dock: deps.dock,
    headerEl: deps.header.header,
    deniedOverlayEl: denied.overlay,
    isDockOpen: () => deps.dock.isOpen(),
    getActiveFacingMode: () => topControlsRef?.getActiveFacingMode?.() || "",
    clearNotice: deps.clearNotice,
    onSeriesPoseStep: (idx, dir) => deps.onSeriesPoseStep?.(idx, dir),
    onPlaylistInfo: (snap) => hudMentorRef?.showPlaylistTip(snap),
    onSpotAnchorActiveChange: (active) => deps.onSpotAnchorActiveChange?.(active),
    onFocusModeChange: (active) => lensRailRef?.setVisibilityContext({ isFocusMode: active })
  });

  const hudMentor = createCameraHudMentor({
    hintStack: deps.header.hintStack,
    hudPill: deps.header.hudPill,
    parkMuted: deps.header.parkMuted,
    viewportBox: deps.viewport.viewportBox,
    getState: deps.getState,
    getHudSnapshot: deps.getHudSnapshot,
    getPitchSnapshot: () => waveB.getPitchSnapshot(),
    isDockOpen: () => deps.dock.isOpen(),
    onInteraction: () => waveB.captureFx.setFocusMode(false)
  });
  hudMentorRef = hudMentor;

  const gestures = createCameraOverlayGestures({
    viewportBox: deps.viewport.viewportBox,
    isAdjustActive: () => deps.dock.isAdjustActive()
  });

  const moreMenu = createCameraMoreMenuController({
    moreWrap: deps.header.moreWrap,
    btnMore: deps.header.btnMore,
    moreDot: deps.header.moreDot,
    moreMenu: deps.header.moreMenu,
    activeFlagsEl: deps.header.activeFlagsEl,
    onBeforeOpen: () => {
      waveB.captureFx.setFocusMode(false);
      deps.dock.close();
      hudMentor.hide();
    }
  });

  const refPip = createCameraRefPipCard(deps.viewport.viewportBox);
  const lensRail = createCameraLensRail(deps.viewport.viewportBox);
  lensRailRef = lensRail;

  const topControls = createCameraTopControls({
    header: deps.header,
    bottom: deps.bottom,
    viewport: deps.viewport,
    onFlashModeChange: (mode) => deps.onFlashModeChange?.(mode),
    onFacingModeChange: () => waveB.syncGuidesPitch(deps.getState()),
    onMirrorChange: (mirrored) => deps.onMirrorChange?.(mirrored),
    onFlagsChange: (flags) => moreMenu.syncActiveFlags(flags)
  });
  topControlsRef = topControls;

  return {
    denied,
    freePoseView,
    soloTipsHint,
    waveB,
    hudMentor,
    gestures,
    topControls,
    moreMenu,
    refPip,
    lensRail
  };
}
