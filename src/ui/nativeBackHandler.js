/**
 * Нативные слушатели Android Capacitor `App.appStateChange` и `App.backButton`
 * с `disposed`-защитой `Promise<PluginListenerHandle>` и 11-уровневой лестницей Back.
 */
import { t } from "../core/i18n.js";
import { resolveNativeBackAction } from "../core/nativePlatformLogic.js";
import { getCapacitorPlugin, isNativeCapacitorRuntime } from "../services/capacitorRuntime.js";

/**
 * @typedef {Object} NativeAppLifecycleAndBackDeps
 * @property {() => Pick<import("../core/types.js").AppState, "currentScreen" | "seriesMode" | "settings">} [getState]
 * @property {() => boolean} [isWelcomeOpen]
 * @property {() => boolean} [welcomeHasPrevStep]
 * @property {() => boolean | void} [welcomeGoBack]
 * @property {() => boolean | void} [welcomeExit]
 * @property {() => void} [pauseWelcome]
 * @property {() => boolean} [isMistActive]
 * @property {() => boolean} [isMistCancellable]
 * @property {() => boolean | void} [cancelMist]
 * @property {() => void} [hideMistImmediate]
 * @property {() => boolean} [isSettingsDialogOpen]
 * @property {() => void} [closeSettingsDialog]
 * @property {() => boolean} [isPreCropOpen]
 * @property {() => void} [closePreCrop]
 * @property {() => boolean} [isSheetOpen]
 * @property {() => void} [closeSheet]
 * @property {() => boolean} [isCameraMoreOpen]
 * @property {() => void} [closeCameraMore]
 * @property {() => boolean} [isCameraDockOpen]
 * @property {() => void} [closeCameraDock]
 * @property {() => boolean} [isCameraFocusMode]
 * @property {() => void} [exitCameraFocusMode]
 * @property {() => boolean} [isIdeasShelfOpen]
 * @property {() => void} [closeIdeasShelf]
 * @property {() => void} [exitSeriesMode]
 * @property {() => void} [exitCalibration]
 * @property {(screen: import("../core/types.js").ScreenId) => void} [navigateTo]
 * @property {() => void} [activateCamera]
 * @property {() => void} [deactivateCamera]
 * @property {() => boolean} [isCameraAwaitingPermission]
 * @property {() => void} [onResumeWhileAwaitingPermission]
 * @property {() => boolean} [isDocumentHidden]
 * @property {(text: string, opts?: { tone?: "default" | "error", star?: boolean }) => void} [onToast]
 * @property {() => void} [onBeforeExit]
 * @property {() => number} [now]
 */

/**
 * Подключает `appStateChange` и `backButton` в нативном Android Capacitor.
 * @param {NativeAppLifecycleAndBackDeps} deps
 * @returns {() => void}
 */
export function installNativeAppLifecycleAndBack(deps) {
  if (!isNativeCapacitorRuntime()) return () => {};
  const appPlugin = getCapacitorPlugin("App");
  if (!appPlugin || typeof appPlugin.addListener !== "function") return () => {};

  let disposed = false;
  let lastRootBackMs = 0;
  /** @type {Array<import("../services/capacitorRuntime.js").CapacitorListenerHandle>} */
  const handles = [];

  /** @param {string} eventName @param {(ev: any) => void} handler */
  const registerListener = (eventName, handler) => {
    try {
      void Promise.resolve(appPlugin.addListener?.(eventName, handler))
        .then((handle) => {
          if (!handle || typeof handle.remove !== "function") return;
          if (disposed) return Promise.resolve(handle.remove()).catch(() => {});
          handles.push(handle);
        })
        .catch(() => {});
    } catch {
      // Нативный слушатель недоступен
    }
  };

  registerListener("appStateChange", (event) => {
    if (disposed) return;
    if (deps.isCameraAwaitingPermission?.()) {
      if (event?.isActive) deps.onResumeWhileAwaitingPermission?.();
      return;
    }
    if (!event?.isActive) {
      lastRootBackMs = 0;
      deps.pauseWelcome?.();
      deps.hideMistImmediate?.();
      deps.deactivateCamera?.();
      return;
    }
    const hidden =
      typeof deps.isDocumentHidden === "function"
        ? Boolean(deps.isDocumentHidden())
        : typeof document !== "undefined" && Boolean(document.hidden);
    if (deps.getState?.()?.currentScreen === "camera" && !deps.isWelcomeOpen?.() && !hidden) {
      deps.activateCamera?.();
    }
  });

  /** @type {Record<import("../core/nativePlatformLogic.js").NativeBackAction, (lang: import("../core/types.js").UiLang) => void>} */
  const actionHandlers = {
    close_settings_dialog: () => deps.closeSettingsDialog?.(),
    cancel_mist: () => deps.cancelMist?.(),
    swallow_mist: () => {},
    welcome_prev: () => deps.welcomeGoBack?.(),
    welcome_close: () => deps.welcomeExit?.(),
    close_precrop: () => deps.closePreCrop?.(),
    close_sheet: () => deps.closeSheet?.(),
    close_camera_more: () => deps.closeCameraMore?.(),
    close_camera_dock: () => deps.closeCameraDock?.(),
    exit_focus_mode: () => deps.exitCameraFocusMode?.(),
    close_ideas_shelf: () => deps.closeIdeasShelf?.(),
    exit_series_mode: () => deps.exitSeriesMode?.(),
    exit_calibration: () =>
      typeof deps.exitCalibration === "function"
        ? deps.exitCalibration()
        : deps.navigateTo?.("hub"),
    go_camera: () => deps.navigateTo?.("camera"),
    toast_exit_confirm: (lang) => deps.onToast?.(t("nav.backExitHint", lang)),
    exit_app: () => {
      deps.onBeforeExit?.();
      try {
        void Promise.resolve(appPlugin.exitApp?.()).catch(() => {});
      } catch {
        // Игнорируем сбой выхода из нативного приложения
      }
    }
  };

  registerListener("backButton", () => {
    if (disposed) return;
    const state = deps.getState?.();
    const currentScreen = state?.currentScreen || "camera";
    const lang = state?.settings?.lang || "RU";
    const nowMs = typeof deps.now === "function" ? deps.now() : Date.now();
    const decision = resolveNativeBackAction({
      settingsDialogOpen: Boolean(deps.isSettingsDialogOpen?.()),
      mistActive: Boolean(deps.isMistActive?.()),
      mistCancellable: Boolean(deps.isMistCancellable?.()),
      welcomeOpen: Boolean(deps.isWelcomeOpen?.()),
      welcomeHasPrevStep: Boolean(deps.welcomeHasPrevStep?.()),
      preCropOpen: Boolean(deps.isPreCropOpen?.()),
      sheetOpen: Boolean(deps.isSheetOpen?.()),
      cameraMoreOpen: Boolean(deps.isCameraMoreOpen?.()),
      cameraDockOpen: Boolean(deps.isCameraDockOpen?.()),
      cameraFocusMode: Boolean(deps.isCameraFocusMode?.()),
      ideasShelfOpen: Boolean(deps.isIdeasShelfOpen?.()),
      posesSeriesMode: Boolean(state?.seriesMode),
      currentScreen,
      nowMs,
      lastRootBackMs
    });
    lastRootBackMs =
      decision.action === "toast_exit_confirm" ? (decision.nextRootBackMs ?? nowMs) : 0;
    actionHandlers[decision.action]?.(lang);
  });

  return () => {
    if (disposed) return;
    disposed = true;
    for (const handle of handles.splice(0, handles.length)) {
      try {
        void Promise.resolve(handle.remove()).catch(() => {});
      } catch {
        // Игнорируем сбой снятия слушателя
      }
    }
  };
}
