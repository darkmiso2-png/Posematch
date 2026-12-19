import { formatExportToastText, serializePosesCollection } from "./core/poseTransferLogic.js";
import { AudioFX } from "./services/audioFx.js";
import { installAudioUnlockListener } from "./services/audioVoiceService.js";
import { copyTextSafe } from "./services/clipboardService.js";
import { clearCutoutMemoryCache } from "./services/cutoutCacheService.js";
import { installGlobalErrorCapture, recordDiagnosticError } from "./services/diagnosticsService.js";
import { Haptics } from "./services/hapticsService.js";
import { initPoseLandmarker } from "./services/mediapipeService.js";
import { registerPwaServiceWorker } from "./services/pwaService.js";
import {
  addIdeaPack,
  clearShots,
  deleteCustomPose,
  getState,
  importPosesCollection,
  importSharedPose,
  navigateTo,
  openCalibrationDraft,
  removeUserPack,
  renameCustomPose,
  startPoseQueue,
  subscribe,
  updateRuntime,
  updateSettings
} from "./state/store.js";
import { createBottomSheetController } from "./ui/bottomSheet.js";
import { createCameraController } from "./ui/cameraController.js";
import { createFloatingTabBar } from "./ui/floatingTabBar.js";
import { clearGhostSilhouetteCache } from "./ui/ghostSilhouetteRenderer.js";
import { createIdeasSheetHandlers } from "./ui/ideasSheetHandlers.js";
import { registerIdeasSheetViews } from "./ui/ideasSheetViews.js";
import { createDeepEveningMistLoader } from "./ui/mistLoader.js";
import { installOpalGlint } from "./ui/opalGlint.js";
import { handleStartupQrPoseImport, registerPoseQrSheetView } from "./ui/poseQrSheetView.js";
import { registerPosesSheetViews } from "./ui/posesSheetViews.js";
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
const sheetEl = /** @type {HTMLElement | null} */ (document.querySelector("#bottom-sheet-root"));
const mistLoaderEl = /** @type {HTMLElement | null} */ (
  document.querySelector("#deep-mist-loader")
);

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
/** @type {ReturnType<typeof createBottomSheetController> | null} */
let bottomSheet = null;
/** @type {import("./core/types.js").MistLoaderController | null} */
let mistLoader = null;

const toast = toastEl
  ? createToastController(toastEl, {
      isBlocked: () =>
        Boolean(bottomSheet?.isOpen() || mistLoader?.isActive() || cameraView?.isDockOpen?.())
    })
  : null;

mistLoader = mistLoaderEl
  ? createDeepEveningMistLoader(mistLoaderEl, {
      onVisibilityChange: (visible) => {
        if (visible) toast?.dismiss();
      }
    })
  : null;

bottomSheet = sheetEl
  ? createBottomSheetController({
      container: sheetEl,
      getUiLang: () => getState().settings.lang,
      onBeforeOpen: () => (toast?.dismiss(), tabBar?.cancelLaunch()),
      onSelectUiLang: (lang) => {
        AudioFX.playTick();
        Haptics.tick();
        updateSettings({ lang });
        bottomSheet?.close(false);
      },
      onImportPosesJson: (rawJson) => {
        const res = importPosesCollection(rawJson);
        if (!res.ok) return false;
        AudioFX.opticalDroplet(true);
        Haptics.tap();
        bottomSheet?.close(false);
        toast?.show(`Импортировано поз: ${res.importedCount}`, { star: true });
        return true;
      }
    })
  : null;

const cameraView = createCameraScreen(screens.camera, {
  onSelectCamera: (id) => camController?.selectCamera(id),
  onSwitchCamera: () => camController?.switchCamera(),
  onRetryCamera: () => camController?.connectCamera(""),
  onManualShutter: () => camController?.takeManualShot(),
  onRecordPose: () => camController?.recordPose3Sec(),
  onCancelRecordPose: () => camController?.cancelRecordPose(),
  onResetSmoothing: () => camController?.resetSmoothing(),
  onDockOpenChange: (open) => {
    appShell?.classList.toggle("has-morph-open", open);
    if (open) toast?.dismiss();
  },
  onSeriesPoseStep: () => camController?.onSeriesPoseStep(),
  onFlashModeChange: (mode) => camController?.setFlashMode(mode),
  onOpenUploadPhoto: () => bottomSheet?.open("uploadPhoto"),
  onCancelToasts: () => toast?.dismiss()
});

const ideasSheetHandlers = createIdeasSheetHandlers({
  getState,
  addIdeaPack,
  removeUserPack,
  startPoseQueue,
  navigateTo,
  closeSheet: () => bottomSheet?.close(false),
  onToast: (text, opts) => toast?.show(text, opts)
});

if (bottomSheet) {
  registerPosesSheetViews(bottomSheet, {
    getState,
    openCalibrationDraft,
    renameCustomPose,
    deleteCustomPose,
    onOpenShareQr: (poseId) => bottomSheet?.open("poseQr", { poseId }),
    onToast: (text) => toast?.show(text),
    mistLoader
  });
  registerPoseQrSheetView(bottomSheet, {
    getState,
    onToast: (text, opts) => toast?.show(text, opts)
  });
  registerIdeasSheetViews(bottomSheet, {
    getState,
    onAddIdeaPack: (pack) => ideasSheetHandlers.handleAddIdeaPack(pack, false),
    onShootIdeaPack: ideasSheetHandlers.handleShootIdeaPack,
    onShootUserPack: ideasSheetHandlers.handleShootUserPack,
    onRemoveUserPack: ideasSheetHandlers.handleRemoveUserPack
  });
}

camController = createCameraController(cameraView, {
  onShotSaved: (info) => toast?.showCaptureToast(info),
  onCancelToasts: () => toast?.dismiss(),
  onToast: (text, opts) => toast?.show(text, opts),
  mistLoader
});
const posesView = createPosesScreen(screens.hub, {
  onOpenUploadPhoto: () => bottomSheet?.open("uploadPhoto"),
  onOpenPoseOptions: (poseId) => bottomSheet?.open("poseOptions", { poseId }),
  onOpenMyPack: (packId) => bottomSheet?.open("userPack", { packId })
});
const ideasView = createIdeasScreen(screens.ideas, {
  onOpenPack: (packId) => {
    AudioFX.playTick();
    Haptics.tap();
    bottomSheet?.open("ideaPack", { packId });
  },
  onQuickAddPack: (pack) => ideasSheetHandlers.handleAddIdeaPack(pack, true),
  onShootPack: ideasSheetHandlers.handleShootIdeaPack,
  onSuggestPack: () => {
    AudioFX.playTick();
    Haptics.tap();
    toast?.show("Приём авторских подборок откроется совсем скоро");
  }
});
const calibView = createCalibrationScreen(screens.calibration, {
  onOpenShareQr: (poseId) => bottomSheet?.open("poseQr", { poseId }),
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
  onApplyCoating: (coating) => {
    if (appShell) appShell.dataset.coating = coating;
  },
  onExportPoses: () => {
    const s = getState();
    const collection = [...s.presets, ...s.savedCalibrations];
    const json = serializePosesCollection(collection);
    void copyTextSafe(json).then((ok) => {
      if (ok) {
        AudioFX.opticalDroplet(true);
        Haptics.tick();
        toast?.show(formatExportToastText(collection.length), { star: true });
      } else {
        toast?.show("Не удалось скопировать коллекцию в буфер обмена", { tone: "error" });
      }
    });
  }
});

const tabBar = tabBarWrap
  ? createFloatingTabBar({
      container: tabBarWrap,
      scrimEl: tabScrim,
      canLaunchCamera: () => !bottomSheet?.isOpen(),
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
    camera: () => camController?.activate()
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
      mistLoader?.hideImmediate();
    },
    gallery: () => galleryView.cleanup()
  }
});

/** @type {import("./core/types.js").ScreenId} */
let lastSyncedScreen = getState().currentScreen;

/** @param {import("./core/types.js").AppState} state */
function syncUI(state) {
  if (state.currentScreen !== lastSyncedScreen) {
    const prevScreen = lastSyncedScreen;
    lastSyncedScreen = state.currentScreen;
    bottomSheet?.close(false);
    if (prevScreen !== "hub" || state.currentScreen !== "calibration") {
      mistLoader?.hideImmediate();
    }
  }
  mpDot.className = "dot";
  if (state.runtime.mpStatus === "gpu" || state.runtime.mpStatus === "cpu") {
    mpDot.classList.add("ready");
  } else if (state.runtime.mpStatus === "error") {
    mpDot.classList.add("error");
  }
  mpText.textContent = state.runtime.mpMessage;

  if (appShell) {
    if (appShell.dataset.coating !== state.settings.coating) {
      appShell.dataset.coating = state.settings.coating;
    }
    const isCamera = state.currentScreen === "camera";
    const isGallery = state.currentScreen === "gallery";
    appShell.classList.toggle("is-camera-screen", isCamera);
    appShell.classList.toggle("is-calibration-screen", state.currentScreen === "calibration");
    appShell.classList.toggle("is-gallery-screen", isGallery);
    appShell.classList.toggle("has-gallery-shots", isGallery && state.shots.length > 0);
    if (!isCamera) appShell.classList.remove("has-morph-open");
  }
  AudioFX.setEnabled(state.settings.audioFxEnabled);
  AudioFX.setSoundProfile(state.settings.soundProfile);
  AudioFX.setShutterSoundId(state.settings.shutterSoundId);
  camController?.syncSettings(state.settings);

  routeToScreen(state.currentScreen);
  tabBar?.render(state);

  if (state.currentScreen === "hub") posesView.render(state);
  if (state.currentScreen === "ideas") ideasView.render(state);
  if (state.currentScreen === "calibration") calibView.render(state);
  if (state.currentScreen === "camera") cameraView.render(state);
  if (state.currentScreen === "gallery") galleryView.render(state);
  if (state.currentScreen === "settings") settingsView.render(state);
}

subscribe(syncUI);
syncUI(getState());
handleStartupQrPoseImport({
  locationHref: window.location.href,
  replaceUrl: (nextUrl) => window.history.replaceState(null, "", nextUrl),
  importSharedPose,
  setMirrorRef: (mirrored) => updateSettings({ mirrorRef: mirrored }),
  onToast: (text, opts) => toast?.show(text, opts)
});
installOpalGlint(appShell);
installAudioUnlockListener();
installGlobalErrorCapture();

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    mistLoader?.hideImmediate();
    camController?.deactivate();
  } else if (getState().currentScreen === "camera") {
    camController?.activate();
  }
});

window.addEventListener("pagehide", (event) => {
  mistLoader?.hideImmediate();
  camController?.deactivate();
  if (!event.persisted) {
    clearShots();
    clearCutoutMemoryCache();
    clearGhostSilhouetteCache();
  }
});

window.addEventListener("beforeunload", () => {
  mistLoader?.hideImmediate();
  camController?.deactivate();
  clearShots();
  clearCutoutMemoryCache();
  clearGhostSilhouetteCache();
});

initPoseLandmarker((mpStatus, mpMessage) => {
  if (mpStatus === "error") recordDiagnosticError("mediapipe", mpMessage);
  updateRuntime({ mpStatus, mpMessage });
});
void registerPwaServiceWorker();
