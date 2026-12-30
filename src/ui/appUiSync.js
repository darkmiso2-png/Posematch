/**
 * Синхронизация состояния приложения с DOM экранов, статус-баром MediaPipe,
 * темой покрытия и таб-баром (вынесено из `src/main.js` в Pre-Echelon Шага 4).
 */
import { AudioFX } from "../services/audioFx.js";
import { getMediaPipeStatusText } from "../services/mediapipeService.js";
import { applyCoatingTheme } from "./appLifecycleWiring.js";
import { syncDocumentLang } from "./i18nDom.js";

/**
 * @typedef {Object} AppUiSyncDeps
 * @property {HTMLElement | null} appShell
 * @property {HTMLElement} mpDot
 * @property {HTMLElement} mpText
 * @property {Record<import("../core/types.js").ScreenId, HTMLElement>} screens
 * @property {(prevScreen: import("../core/types.js").ScreenId, state: import("../core/types.js").AppState) => void} onScreenChange
 * @property {{ syncSettings: (settings: import("../core/types.js").AppSettings) => void } | null} camController
 * @property {(screen: import("../core/types.js").ScreenId) => void} routeToScreen
 * @property {{ render: (state: import("../core/types.js").AppState) => void } | null} tabBar
 * @property {Record<import("../core/types.js").ScreenId, { render: (state: import("../core/types.js").AppState) => void }>} views
 * @property {import("../core/types.js").ScreenId} initialScreen
 */

/** @param {AppUiSyncDeps} deps */
export function createAppUiSync(deps) {
  let lastSyncedScreen = deps.initialScreen;

  /** @param {import("../core/types.js").AppState} state */
  return function syncUI(state) {
    if (state.currentScreen !== lastSyncedScreen) {
      const prevScreen = lastSyncedScreen;
      lastSyncedScreen = state.currentScreen;
      deps.onScreenChange(prevScreen, state);
    }
    syncDocumentLang(state.settings.lang, deps.screens);
    deps.mpDot.className = "dot";
    if (state.runtime.mpStatus === "gpu" || state.runtime.mpStatus === "cpu") {
      deps.mpDot.classList.add("ready");
    } else if (state.runtime.mpStatus === "error") {
      deps.mpDot.classList.add("error");
    }
    deps.mpText.textContent =
      getMediaPipeStatusText(state.runtime.mpStatus, state.settings.lang) ||
      state.runtime.mpMessage;

    applyCoatingTheme(deps.appShell, state.settings.coating);
    if (deps.appShell) {
      const isCamera = state.currentScreen === "camera";
      const isGallery = state.currentScreen === "gallery";
      deps.appShell.classList.toggle("is-camera-screen", isCamera);
      deps.appShell.classList.toggle(
        "is-calibration-screen",
        state.currentScreen === "calibration"
      );
      deps.appShell.classList.toggle("is-gallery-screen", isGallery);
      deps.appShell.classList.toggle("has-gallery-shots", isGallery && state.shots.length > 0);
      if (!isCamera) deps.appShell.classList.remove("has-morph-open");
    }
    AudioFX.setEnabled(state.settings.audioFxEnabled);
    AudioFX.setSoundProfile(state.settings.soundProfile);
    AudioFX.setShutterSoundId(state.settings.shutterSoundId);
    deps.camController?.syncSettings(state.settings);

    deps.routeToScreen(state.currentScreen);
    deps.tabBar?.render(state);
    deps.views[state.currentScreen]?.render(state);
  };
}
