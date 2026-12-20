import { createCameraOverlayGestures } from "../cameraOverlayGestures.js";
import { mountCameraDeniedOverlay } from "./cameraDeniedOverlay.js";
import { mountCameraFreeShotView } from "./cameraFreeShotView.js";
import { mountCameraNoPoseCard } from "./cameraNoPoseCard.js";
import { createCameraTopControls } from "./cameraTopControls.js";
import { createCameraWaveBSlot } from "./cameraWaveBSlot.js";

/**
 * Монтирует дочерние контроллеры экрана Камеры (free-shot, noPose, denied, Wave B slot, topControls, gestures).
 * Вынесено из `cameraScreen.js` (`pre-extract`) для удержания бюджета строк.
 * @param {{
 *   root: HTMLElement,
 *   viewport: ReturnType<import("./cameraViewHelpers.js").mountCameraViewport>,
 *   header: ReturnType<import("./cameraViewHelpers.js").mountCameraHeader>,
 *   bottom: ReturnType<import("./cameraViewHelpers.js").mountShutterRow>,
 *   dock: ReturnType<import("./cameraDock.js").createCameraDock>,
 *   getState: () => import("../../core/types.js").AppState,
 *   openHub: () => void,
 *   clearNotice: () => void,
 *   onOpenUploadPhoto: () => void,
 *   onDismissNoPose: () => void,
 *   onSeriesPoseStep?: (index: number, dir: 1 | -1) => void,
 *   onFlashModeChange?: (mode: import("../../core/types.js").FlashMode) => void
 * }} deps
 */
export function mountCameraScreenSubcomponents(deps) {
  const denied = mountCameraDeniedOverlay();
  const freePoseView = mountCameraFreeShotView({
    bottomEl: deps.bottom.bottom,
    shutterRowEl: deps.bottom.btnShutter.parentElement,
    onChoosePose: deps.openHub
  });
  const noPoseCard = mountCameraNoPoseCard({
    onChoosePose: deps.openHub,
    onUploadPhoto: deps.onOpenUploadPhoto,
    onDismissNoPose: deps.onDismissNoPose
  });

  /** @type {ReturnType<typeof createCameraTopControls> | null} */
  let topControlsRef = null;
  const waveB = createCameraWaveBSlot({
    screenRoot: deps.root,
    viewport: deps.viewport,
    bottom: deps.bottom,
    dock: deps.dock,
    headerEl: deps.header.header,
    noPoseStageEl: noPoseCard.stage,
    deniedOverlayEl: denied.overlay,
    isDockOpen: () => deps.dock.isOpen(),
    getActiveFacingMode: () => topControlsRef?.getActiveFacingMode?.() || "",
    clearNotice: deps.clearNotice,
    onSeriesPoseStep: (idx, dir) => deps.onSeriesPoseStep?.(idx, dir)
  });

  const gestures = createCameraOverlayGestures({
    viewportBox: deps.viewport.viewportBox,
    isAdjustActive: () => deps.dock.isAdjustActive()
  });

  const topControls = createCameraTopControls({
    header: deps.header,
    bottom: deps.bottom,
    viewport: deps.viewport,
    onFlashModeChange: (mode) => deps.onFlashModeChange?.(mode),
    onFacingModeChange: () => waveB.syncGuidesPitch(deps.getState())
  });
  topControlsRef = topControls;

  return { denied, freePoseView, noPoseCard, waveB, gestures, topControls };
}
