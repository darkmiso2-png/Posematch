import { AudioFX } from "./services/audioFx.js";
import { installAudioUnlockListener } from "./services/audioVoiceService.js";
import { isNativeCapacitorRuntime } from "./services/capacitorRuntime.js";
import { clearCutoutMemoryCache } from "./services/cutoutCacheService.js";
import { installGlobalErrorCapture, recordDiagnosticError } from "./services/diagnosticsService.js";
import { disposeFaceImageLandmarker } from "./services/faceImageService.js";
import { Haptics } from "./services/hapticsService.js";
import { registerNativeCoreRuntime } from "./services/nativeCoreRegistration.js";
import { registerPwaServiceWorker } from "./services/pwaService.js";
import {
  cancelCalibrationDraft,
  clearSeriesSelection,
  clearShots,
  getState,
  navigateTo,
  subscribe,
  updateRuntime,
  updateSettings
} from "./state/store.js";
import { applyCoatingTheme, installAppLifecycleListeners } from "./ui/appLifecycleWiring.js";
import { createAppNativeWiring } from "./ui/appNativeWiring.js";
import { createAppSheetsWiring } from "./ui/appSheetsWiring.js";
import { createAppUiSync } from "./ui/appUiSync.js";
import { createAppWelcomeWiring } from "./ui/appWelcomeWiring.js";
import { createCameraController } from "./ui/cameraController.js";
import { createFloatingTabBar } from "./ui/floatingTabBar.js";
import { clearGhostSilhouetteCache } from "./ui/ghostSilhouetteRenderer.js";
import { createDeepEveningMistLoader } from "./ui/mistLoader.js";
import { installOpalGlint } from "./ui/opalGlint.js";
import { createScreenRouter } from "./ui/router.js";
import { createCalibrationScreen } from "./ui/screens/calibrationScreen.js";
import { createCameraScreen } from "./ui/screens/cameraScreen.js";
import { createGalleryScreen } from "./ui/screens/galleryScreen.js";
import { createIdeasScreen } from "./ui/screens/ideasScreen.js";
import { createPosesScreen } from "./ui/screens/posesScreen.js";
import { createSettingsScreen } from "./ui/screens/settingsScreen.js";
import { createToastController } from "./ui/toastController.js";

const appShell = /** @type {HTMLElement | null} */ (document.querySelector(".app-shell"));
const mpDot = /** @type {HTMLElement} */ (document.querySelector("#mp-status-dot"));
const mpText = /** @type {HTMLElement} */ (document.querySelector("#mp-status-text"));
const tabBarWrap = /** @type {HTMLElement | null} */ (document.querySelector("#floating-tab-bar"));
const tabScrim = /** @type {HTMLElement | null} */ (document.querySelector("#tab-bottom-scrim"));
const toastEl = /** @type {HTMLElement | null} */ (document.querySelector("#app-toast"));
const preCropEl = /** @type {HTMLElement | null} */ (document.querySelector("#precrop-root"));
const sheetEl = /** @type {HTMLElement | null} */ (document.querySelector("#bottom-sheet-root"));
const mistLoaderEl = /** @type {HTMLElement | null} */ (
  document.querySelector("#deep-mist-loader")
);
const welcomeRootEl = /** @type {HTMLElement | null} */ (document.querySelector("#welcome-root"));

/** @type {Record<import("./core/types.js").ScreenId, HTMLElement>} */
const screens = {
  hub: /** @type {HTMLElement} */ (document.querySelector("#screen-hub")),
  ideas: /** @type {HTMLElement} */ (document.querySelector("#screen-ideas")),
  calibration: /** @type {HTMLElement} */ (document.querySelector("#screen-calibration")),
  camera: /** @type {HTMLElement} */ (document.querySelector("#screen-camera")),
  gallery: /** @type {HTMLElement} */ (document.querySelector("#screen-gallery")),
  settings: /** @type {HTMLElement} */ (document.querySelector("#screen-settings"))
};

/** @type {ReturnType<typeof createCameraController> | null} */
let camController = null;
/** @type {ReturnType<typeof createAppSheetsWiring> | null} */
let sheets = null;
/** @type {import("./core/types.js").MistLoaderController | null} */
let mistLoader = null;
/** @type {ReturnType<typeof createAppWelcomeWiring> | null} */
let welcomeWiring = null;

const toast = toastEl
  ? createToastController(toastEl, {
      isBlocked: () =>
        Boolean(
          sheets?.bottomSheet?.isOpen() ||
          sheets?.importFlow?.isPreCropOpen() ||
          mistLoader?.isActive() ||
          cameraView?.isDockOpen?.() ||
          welcomeWiring?.isOpen()
        )
    })
  : null;

mistLoader = mistLoaderEl
  ? createDeepEveningMistLoader(mistLoaderEl, {
      onVisibilityChange: (visible) => {
        if (visible) toast?.dismiss();
      }
    })
  : null;

sheets = createAppSheetsWiring({
  sheetEl,
  preCropEl,
  mistLoader,
  onBeforeOpenSheet: () => {
    toast?.dismiss();
    tabBar?.cancelLaunch();
  },
  onToast: (text, opts) => toast?.show(text, opts)
});

const {
  bottomSheet,
  importFlow,
  ideasSheetHandlers,
  exportPosesToClipboard,
  runStartupImports,
  handleIncomingDeepLinkUrl,
  handleNativeSharedPhotos
} = sheets;

const cameraView = createCameraScreen(screens.camera, {
  onSelectCamera: (id) => camController?.selectCamera(id),
  onSwitchCamera: () => camController?.switchCamera(),
  onRetryCamera: () => camController?.connectCamera(""),
  onManualShutter: () => camController?.takeManualShot(),
  onResetSmoothing: () => camController?.resetSmoothing(),
  onDockOpenChange: (open) => {
    appShell?.classList.toggle("has-morph-open", open);
    if (open) toast?.dismiss();
  },
  onSeriesPoseStep: () => camController?.onSeriesPoseStep(),
  onFlashModeChange: (mode) => camController?.setFlashMode(mode),
  onOpenIdeas: () => bottomSheet?.open("ideaSurprise"),
  onOpenUploadPhoto: () => bottomSheet?.open("uploadPhoto"),
  onCancelToasts: () => toast?.dismiss()
});

registerNativeCoreRuntime();

camController = createCameraController(cameraView, {
  onShotSaved: (info) => {
    if (info.mode !== "burst") toast?.showCaptureToast(info);
  },
  onCancelToasts: () => toast?.dismiss(),
  onToast: (text, opts) => toast?.show(text, opts),
  mistLoader
});
const posesView = createPosesScreen(screens.hub, {
  onOpenUploadPhoto: () => bottomSheet?.open("uploadPhoto"),
  onOpenPoseOptions: (poseId) => bottomSheet?.open("poseOptions", { poseId }),
  onOpenMyPack: (packId) => bottomSheet?.open("userPack", { packId }),
  onToast: (text, opts) => toast?.show(text, opts)
});
const ideasView = createIdeasScreen(screens.ideas, {
  onOpenPack: (packId) => {
    AudioFX.playTick();
    Haptics.tap();
    bottomSheet?.open("ideaPack", { packId });
  },
  onQuickAddPack: (pack) => ideasSheetHandlers.handleAddIdeaPack(pack, true),
  onShootPack: ideasSheetHandlers.handleShootIdeaPack,
  onOpenSurprise: () => bottomSheet?.open("ideaSurprise")
});
const calibView = createCalibrationScreen(screens.calibration, {
  onOpenShareQr: (poseId) => bottomSheet?.open("poseQr", { poseId }),
  onOpenUploadPhoto: () => bottomSheet?.open("uploadPhoto"),
  mistLoader
});
const galleryView = createGalleryScreen(screens.gallery, {
  onToast: (text, opts) => toast?.show(text, opts)
});
const settingsView = createSettingsScreen(screens.settings, {
  onOpenPrivacySheet: () => bottomSheet?.open("privacy"),
  onOpenLangSheet: () => bottomSheet?.open("uiLang"),
  onImportPoses: () => bottomSheet?.open("importPoses"),
  onToast: (text, opts) => toast?.show(text, opts),
  onApplyCoating: (coating) => applyCoatingTheme(appShell, coating),
  onExportPoses: exportPosesToClipboard,
  onClearShots: clearShots,
  onReplayWelcome: () => welcomeWiring?.openReplay(),
  onOpenTour: () => welcomeWiring?.openTour()
});

const tabBar = tabBarWrap
  ? createFloatingTabBar({
      container: tabBarWrap,
      scrimEl: tabScrim,
      canLaunchCamera: () =>
        !bottomSheet?.isOpen() && !importFlow?.isPreCropOpen() && !welcomeWiring?.isOpen(),
      onNavigate: (target) => navigateTo(target),
      onReselectTab: (target) => {
        if (target === "ideas" && ideasView.hasOpenShelf()) {
          toast?.dismiss();
          ideasView.closeShelf();
        }
      }
    })
  : null;

const routeToScreen = createScreenRouter(screens, {
  onEnter: {
    camera: () => {
      if (!welcomeWiring?.isOpen()) camController?.activate();
    },
    settings: () => settingsView.setActive?.(true)
  },
  onLeave: {
    hub: () => posesView.cleanup(),
    ideas: () => ideasView.cleanup(),
    camera: () => {
      cameraView.cleanup();
      appShell?.classList.remove("has-morph-open");
      camController?.deactivate();
    },
    calibration: () => {
      calibView.cleanup?.();
      void disposeFaceImageLandmarker();
      mistLoader?.hideImmediate();
    },
    gallery: () => galleryView.cleanup(),
    settings: () => settingsView.cleanup()
  }
});

const syncUI = createAppUiSync({
  appShell,
  mpDot,
  mpText,
  screens,
  onScreenChange: (prevScreen, state) => {
    bottomSheet?.close(false);
    if (!(
      (prevScreen === "hub" || prevScreen === "camera") &&
      state.currentScreen === "calibration" &&
      mistLoader?.isActive?.() &&
      mistLoader?.getState?.()?.mode === "photo"
    )) {
      mistLoader?.hideImmediate?.();
    }
  },
  camController,
  routeToScreen,
  tabBar,
  views: {
    hub: posesView,
    ideas: ideasView,
    calibration: calibView,
    camera: cameraView,
    gallery: galleryView,
    settings: settingsView
  },
  initialScreen: getState().currentScreen
});

welcomeWiring = createAppWelcomeWiring({
  welcomeRoot: welcomeRootEl,
  appShell,
  tabBarWrap,
  screens,
  mistLoader,
  bottomSheet,
  getState,
  navigateTo,
  updateSettings,
  onActivateCamera: () => camController?.activate(),
  onResumeSettings: () => settingsView.setActive?.(true),
  onBeforeOpen: () => {
    toast?.dismiss();
    tabBar?.cancelLaunch();
    camController?.deactivate();
  },
  onClosed: () => void camController?.ensurePoseEngineInit()
});

const isCameraAwaitingPermission = () =>
  Boolean(camController?.getCameraAdapter?.()?.isAwaitingPermission?.());
const onResumeWhileAwaitingPermission = () => camController?.noteResumeWhilePending?.();

const nativeWiring = createAppNativeWiring({
  getState,
  navigateTo,
  clearSeriesSelection,
  cancelCalibrationDraft,
  clearShots,
  welcomeWiring,
  mistLoader,
  bottomSheet,
  importFlow,
  cameraView,
  ideasView,
  settingsView,
  activateCamera: () => camController?.activate(),
  deactivateCamera: () => camController?.deactivate(),
  isCameraAwaitingPermission,
  onResumeWhileAwaitingPermission,
  handleIncomingDeepLinkUrl,
  handleNativeSharedPhotos,
  onToast: (text, opts) => toast?.show(text, opts)
});

subscribe(syncUI);
installOpalGlint(appShell);
installAudioUnlockListener();
installGlobalErrorCapture();
installAppLifecycleListeners({
  getState,
  isWelcomeOpen: () => Boolean(welcomeWiring?.isOpen()),
  isCameraAwaitingPermission,
  onResumeWhileAwaitingPermission,
  pauseWelcome: () => welcomeWiring?.pauseTransient(),
  destroyWelcome: () => welcomeWiring?.destroy(),
  hideMistImmediate: () => mistLoader?.hideImmediate(),
  activateCamera: () => camController?.activate(),
  deactivateCamera: () => camController?.deactivate(),
  cleanupImportFlow: () => importFlow?.cleanup(),
  disposeFaceImageLandmarker,
  clearShots,
  clearCutoutMemoryCache,
  clearGhostSilhouetteCache,
  onTeardown: nativeWiring.teardown
});

nativeWiring.bootAppWithNativeEntry(({ skipWelcome }) => {
  if (!skipWelcome) welcomeWiring?.maybeOpenOnColdStart(window.location);
  runStartupImports();
  syncUI(getState());
  const onMpStatus = (
    /** @type {"loading" | "gpu" | "cpu" | "error"} */ mpStatus,
    /** @type {string} */ mpMessage
  ) => {
    if (mpStatus === "error" && !isNativeCapacitorRuntime()) {
      recordDiagnosticError("mediapipe", mpMessage);
    }
    updateRuntime({ mpStatus, mpMessage });
  };
  if (isNativeCapacitorRuntime() && welcomeWiring?.isOpen()) {
    camController?.deferPoseEngineInit(onMpStatus);
  } else {
    void camController?.initPoseEngine(onMpStatus);
  }
  void registerPwaServiceWorker();
});
