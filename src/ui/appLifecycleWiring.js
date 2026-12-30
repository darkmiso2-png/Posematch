/**
 * Применение оттенка покрытия (`data-coating` на `<html>` и `.app-shell`) и жизненный цикл вкладки.
 * Вынесено из `src/main.js` (`pre-extract` Wave 2).
 */

/**
 * Синхронно применяет выбранную тему покрытия к `document.documentElement` и `.app-shell`.
 * @param {HTMLElement | null} appShell
 * @param {import("../core/types.js").CoatingTheme} coating
 */
export function applyCoatingTheme(appShell, coating) {
  if (typeof document !== "undefined" && document.documentElement) {
    if (document.documentElement.dataset.coating !== coating) {
      document.documentElement.dataset.coating = coating;
    }
  }
  if (appShell && appShell.dataset.coating !== coating) {
    appShell.dataset.coating = coating;
  }
}

/**
 * Подключает слушатели `visibilitychange`, `pagehide` и `beforeunload` для безопасного освобождения ресурсов.
 * @param {{
 *   getState: () => import("../core/types.js").AppState,
 *   isWelcomeOpen: () => boolean,
 *   isCameraAwaitingPermission?: () => boolean,
 *   onResumeWhileAwaitingPermission?: () => void,
 *   pauseWelcome: () => void,
 *   destroyWelcome: () => void,
 *   hideMistImmediate: () => void,
 *   activateCamera: () => void,
 *   deactivateCamera: () => void,
 *   cleanupImportFlow: () => void,
 *   disposeFaceImageLandmarker: () => Promise<void> | void,
 *   clearShots: () => void,
 *   clearCutoutMemoryCache: () => void,
 *   clearGhostSilhouetteCache: () => void,
 *   onTeardown?: () => void
 * }} deps
 */
export function installAppLifecycleListeners(deps) {
  const teardownPersistent = () => {
    deps.onTeardown?.();
    deps.destroyWelcome();
    deps.hideMistImmediate();
    deps.deactivateCamera();
    deps.cleanupImportFlow();
    void deps.disposeFaceImageLandmarker();
    deps.clearShots();
    deps.clearCutoutMemoryCache();
    deps.clearGhostSilhouetteCache();
  };

  document.addEventListener("visibilitychange", () => {
    if (deps.isCameraAwaitingPermission?.()) {
      if (!document.hidden) deps.onResumeWhileAwaitingPermission?.();
      return;
    }
    if (document.hidden) {
      deps.pauseWelcome();
      deps.hideMistImmediate();
      deps.deactivateCamera();
    } else if (deps.getState().currentScreen === "camera" && !deps.isWelcomeOpen()) {
      deps.activateCamera();
    }
  });

  window.addEventListener("pagehide", (event) => {
    deps.pauseWelcome();
    deps.hideMistImmediate();
    deps.deactivateCamera();
    if (!event.persisted) teardownPersistent();
  });

  window.addEventListener("beforeunload", teardownPersistent);
}
