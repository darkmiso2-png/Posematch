/**
 * Координатор интеграции нативной оболочки Android Capacitor (`v1.4 Core`, Шаг 3):
 * связывает Haptics, фоновую очистку `cacheDir`, жизненный цикл + 11-уровневый Back,
 * sync-веб / bounded-async-натив холодный старт и warm-start слушатели deep-link / Share Intent.
 */
import { getCapacitorPlugin, isNativeCapacitorRuntime } from "../services/capacitorRuntime.js";
import {
  installNativeEntryListeners,
  resolveNativeColdStartEntry
} from "../services/nativeEntryService.js";
import {
  installNativeHapticsBridge,
  uninstallNativeHapticsBridge
} from "../services/nativeHapticsBridge.js";
import { purgeNativeShotCache } from "../services/nativeMediaBridge.js";
import { installNativeAppLifecycleAndBack } from "./nativeBackHandler.js";

/**
 * @typedef {Object} AppNativeWiringDeps
 * @property {() => import("../core/types.js").AppState} getState
 * @property {(screen: import("../core/types.js").ScreenId) => void} navigateTo
 * @property {() => void} clearSeriesSelection
 * @property {() => void} cancelCalibrationDraft
 * @property {() => void} clearShots
 * @property {{ isOpen: () => boolean, hasPrevStep: () => boolean, goBackStep: () => boolean, exitFromBack: () => boolean, pauseTransient: () => void, close: () => void } | null} welcomeWiring
 * @property {import("../core/types.js").MistLoaderController | null} mistLoader
 * @property {{ isOpen: () => boolean, close: (explicit?: boolean) => void } | null} bottomSheet
 * @property {{ isPreCropOpen: () => boolean, closePreCrop: (explicit?: boolean) => void } | null} importFlow
 * @property {{ isMoreMenuOpen?: () => boolean, closeMoreMenu?: () => void, isDockOpen?: () => boolean, closeDock?: () => void, isFocusMode?: () => boolean, setFocusMode?: (next: boolean) => void }} cameraView
 * @property {{ hasOpenShelf: () => boolean, closeShelf: () => void }} ideasView
 * @property {{ isDialogOpen?: () => boolean, closeDialog?: () => void }} settingsView
 * @property {() => void} activateCamera
 * @property {() => void} deactivateCamera
 * @property {() => boolean} [isCameraAwaitingPermission]
 * @property {() => void} [onResumeWhileAwaitingPermission]
 * @property {(url: string) => void} handleIncomingDeepLinkUrl
 * @property {(result: import("../services/nativeEntryService.js").NativeSharedPhotosResult | null | undefined) => void} handleNativeSharedPhotos
 * @property {(text: string, opts?: { tone?: "default" | "error", star?: boolean }) => void} [onToast]
 */

const WIFI_PREFETCH_IDLE_DELAY_MS = 1500;

/** @param {AppNativeWiringDeps} deps */
export function createAppNativeWiring(deps) {
  let tornDown = false;
  let deliveredWarmEntry = false;
  let cleanupBack = () => {};
  let cleanupEntry = () => {};
  /** @type {ReturnType<typeof setTimeout> | null} */
  let wifiPrefetchTimer = null;

  const scheduleWifiHeavyPrefetch = () => {
    if (tornDown || !isNativeCapacitorRuntime() || wifiPrefetchTimer !== null) return;
    wifiPrefetchTimer = setTimeout(() => {
      wifiPrefetchTimer = null;
      if (tornDown || !isNativeCapacitorRuntime()) return;
      try {
        const vision = getCapacitorPlugin("PozyNativeVision");
        void Promise.resolve(vision?.maybePrefetchHeavyOnWifi?.()).catch(() => {});
      } catch {
        // Тихая Wi-Fi предзагрузка не должна прерывать работу приложения
      }
    }, WIFI_PREFETCH_IDLE_DELAY_MS);
  };

  const closeOverlaysBeforeNativeEntry = () => {
    const wasWelcomeOpen = Boolean(deps.welcomeWiring?.isOpen());
    if (wasWelcomeOpen) deps.welcomeWiring?.close();
    deps.mistLoader?.hideImmediate();
    deps.settingsView.closeDialog?.();
    if (deps.importFlow?.isPreCropOpen()) deps.importFlow.closePreCrop(false);
    deps.bottomSheet?.close(false);
    deps.cameraView.closeMoreMenu?.();
    deps.cameraView.closeDock?.();
    return wasWelcomeOpen;
  };

  /** @param {string} url @param {boolean} wasWelcomeOpen */
  const deliverDeepLink = (url, wasWelcomeOpen) => {
    deps.handleIncomingDeepLinkUrl(url);
    if (
      wasWelcomeOpen &&
      deps.getState().currentScreen === "camera" &&
      !deps.welcomeWiring?.isOpen()
    ) {
      deps.activateCamera();
    }
  };

  /** @param {import("../services/nativeEntryService.js").NativeColdStartEntryResult} entry */
  const deliverNativeEntry = (entry) => {
    if (tornDown || !entry.hasEntry) return;
    const wasWelcomeOpen = closeOverlaysBeforeNativeEntry();
    if (entry.launchUrl) {
      deliverDeepLink(entry.launchUrl, wasWelcomeOpen);
    } else if (entry.sharedPhotos) {
      deps.handleNativeSharedPhotos(entry.sharedPhotos);
    }
  };

  if (isNativeCapacitorRuntime()) {
    installNativeHapticsBridge();
    void purgeNativeShotCache();

    const backDeps = {
      getState: deps.getState,
      isWelcomeOpen: () => Boolean(deps.welcomeWiring?.isOpen()),
      welcomeHasPrevStep: () => Boolean(deps.welcomeWiring?.hasPrevStep()),
      welcomeGoBack: () => deps.welcomeWiring?.goBackStep(),
      welcomeExit: () => deps.welcomeWiring?.exitFromBack(),
      pauseWelcome: () => deps.welcomeWiring?.pauseTransient(),
      isMistActive: () => Boolean(deps.mistLoader?.isActive()),
      isMistCancellable: () => Boolean(deps.mistLoader?.isCancellable?.()),
      cancelMist: () => deps.mistLoader?.cancelActive?.(),
      hideMistImmediate: () => deps.mistLoader?.hideImmediate(),
      isSettingsDialogOpen: () => Boolean(deps.settingsView.isDialogOpen?.()),
      closeSettingsDialog: () => deps.settingsView.closeDialog?.(),
      isPreCropOpen: () => Boolean(deps.importFlow?.isPreCropOpen()),
      closePreCrop: () => deps.importFlow?.closePreCrop(false),
      isSheetOpen: () => Boolean(deps.bottomSheet?.isOpen()),
      closeSheet: () => deps.bottomSheet?.close(true),
      isCameraMoreOpen: () => Boolean(deps.cameraView.isMoreMenuOpen?.()),
      closeCameraMore: () => deps.cameraView.closeMoreMenu?.(),
      isCameraDockOpen: () => Boolean(deps.cameraView.isDockOpen?.()),
      closeCameraDock: () => deps.cameraView.closeDock?.(),
      isCameraFocusMode: () => Boolean(deps.cameraView.isFocusMode?.()),
      exitCameraFocusMode: () => deps.cameraView.setFocusMode?.(false),
      isIdeasShelfOpen: () => deps.ideasView.hasOpenShelf(),
      closeIdeasShelf: () => deps.ideasView.closeShelf(),
      exitSeriesMode: deps.clearSeriesSelection,
      exitCalibration: deps.cancelCalibrationDraft,
      navigateTo: deps.navigateTo,
      activateCamera: deps.activateCamera,
      deactivateCamera: deps.deactivateCamera,
      isCameraAwaitingPermission: deps.isCameraAwaitingPermission,
      onResumeWhileAwaitingPermission: deps.onResumeWhileAwaitingPermission,
      onToast: deps.onToast,
      onBeforeExit: () => {
        deps.deactivateCamera();
        deps.clearShots();
      }
    };
    cleanupBack = installNativeAppLifecycleAndBack(backDeps);

    let warmWelcomeWasOpen = false;
    cleanupEntry = installNativeEntryListeners({
      onBeforeDeliver: () => {
        warmWelcomeWasOpen = closeOverlaysBeforeNativeEntry();
      },
      onDeepLinkUrl: (url) => {
        deliveredWarmEntry = true;
        const wasOpen = warmWelcomeWasOpen;
        warmWelcomeWasOpen = false;
        deliverDeepLink(url, wasOpen);
      },
      onSharedPhotos: (result) => {
        deliveredWarmEntry = true;
        warmWelcomeWasOpen = false;
        deps.handleNativeSharedPhotos(result);
      }
    });
  }

  /**
   * Запускает холодный старт синхронно на вебе и через bounded `800ms` проверку на Android.
   * @param {(opts: { skipWelcome: boolean }) => void} finishBoot
   */
  function bootAppWithNativeEntry(finishBoot) {
    if (!isNativeCapacitorRuntime()) {
      finishBoot({ skipWelcome: false });
      return;
    }
    void resolveNativeColdStartEntry({
      timeoutMs: 800,
      onLateEntry: (lateEntry) => deliverNativeEntry(lateEntry)
    })
      .then((entry) => {
        if (tornDown) return;
        if (entry.hasEntry) deliverNativeEntry(entry);
        finishBoot({ skipWelcome: entry.hasEntry || deliveredWarmEntry });
        scheduleWifiHeavyPrefetch();
      })
      .catch(() => {
        if (!tornDown) {
          finishBoot({ skipWelcome: deliveredWarmEntry });
          scheduleWifiHeavyPrefetch();
        }
      });
  }

  function teardown() {
    if (tornDown) return;
    tornDown = true;
    if (wifiPrefetchTimer !== null) {
      clearTimeout(wifiPrefetchTimer);
      wifiPrefetchTimer = null;
    }
    cleanupBack();
    cleanupEntry();
    uninstallNativeHapticsBridge();
    try {
      const vision = getCapacitorPlugin("PozyNativeVision");
      void Promise.resolve(vision?.disposeImageModels?.()).catch(() => {});
    } catch {
      // Игнорируем ошибку освобождения нативных моделей при закрытии
    }
  }

  return { bootAppWithNativeEntry, teardown };
}
