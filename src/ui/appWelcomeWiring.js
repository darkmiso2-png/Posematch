import { resolveWelcomeExitRoute, shouldAutoShowWelcome } from "../core/welcomeLogic.js";
import {
  hasStartupDeepLink,
  isWelcomeSeen,
  markWelcomeSeen
} from "../services/welcomeStorageService.js";
import { applyCoatingTheme } from "./appLifecycleWiring.js";
import { createWelcomeOverlay } from "./welcomeOverlay.js";

/**
 * @typedef {Object} AppWelcomeWiringDeps
 * @property {HTMLElement | null} welcomeRoot
 * @property {HTMLElement | null} appShell
 * @property {HTMLElement | null} tabBarWrap
 * @property {Record<import("../core/types.js").ScreenId, HTMLElement>} screens
 * @property {import("../core/types.js").MistLoaderController | null} mistLoader
 * @property {{ open: (view: string, opts?: Record<string, unknown>) => void, close: (animate?: boolean) => void } | null} bottomSheet
 * @property {() => import("../core/types.js").AppState} getState
 * @property {(screen: import("../core/types.js").ScreenId) => void} navigateTo
 * @property {(patch: Partial<import("../core/types.js").AppSettings>) => import("../services/storageService.js").StorageWriteResult | void} updateSettings
 * @property {(text: string, opts?: { tone?: "default" | "error" }) => void} [onToast]
 * @property {() => void} onActivateCamera
 * @property {() => void} onResumeSettings
 * @property {() => void} [onBeforeOpen]
 */

/**
 * Изолированная обвязка 9-шагового приветственного онбординга Pozy (`[WELCOME-V13]`).
 * Управляет cold-start гейтом до первого `syncUI`, `inert`/`aria-hidden` фоновых слоёв,
 * живой синхронизацией настроек Шага 3 и безопасной маршрутизацией выхода без старта камеры.
 * @param {AppWelcomeWiringDeps} deps
 */
export function createAppWelcomeWiring(deps) {
  const {
    welcomeRoot,
    appShell,
    tabBarWrap,
    screens,
    mistLoader,
    bottomSheet,
    getState,
    navigateTo,
    updateSettings,
    onToast,
    onActivateCamera,
    onResumeSettings,
    onBeforeOpen
  } = deps;

  /** @param {boolean} locked */
  function setBackgroundInert(locked) {
    /** @type {Array<HTMLElement | null>} */
    const targets = [tabBarWrap, ...Object.values(screens)];
    for (const el of targets) {
      if (!el) continue;
      if ("inert" in el) {
        /** @type {HTMLElement & { inert?: boolean }} */ (el).inert = locked;
      }
      if (locked) {
        el.setAttribute("inert", "");
        el.setAttribute("aria-hidden", "true");
      } else {
        el.removeAttribute("inert");
        el.removeAttribute("aria-hidden");
      }
    }
  }

  /**
   * @param {import("../core/welcomeLogic.js").WelcomeExitAction} action
   * @param {import("../core/welcomeLogic.js").WelcomeOpenMode} mode
   */
  function handleExit(action, mode) {
    setBackgroundInert(false);
    const route = resolveWelcomeExitRoute(action, mode);
    if (route.persistSeen) {
      markWelcomeSeen();
    }
    if (!route.targetScreen) {
      onResumeSettings();
      return;
    }
    const wasCamera = getState().currentScreen === "camera";
    navigateTo(route.targetScreen);
    if (route.openSheet === "ideaSurprise") {
      bottomSheet?.open("ideaSurprise");
      return;
    }
    if (route.openSheet === "uploadPhoto") {
      bottomSheet?.open("uploadPhoto");
      return;
    }
    if (route.activateCamera && wasCamera) {
      onActivateCamera();
    }
  }

  const overlay = welcomeRoot
    ? createWelcomeOverlay(welcomeRoot, {
        onExit: handleExit,
        getSettings: () => {
          const s = getState().settings;
          return {
            coating: s.coating,
            audioFxEnabled: s.audioFxEnabled,
            soundProfile: s.soundProfile,
            shutterSoundId: s.shutterSoundId
          };
        },
        onUpdateSettings: (patch) => {
          const prevCoating = getState().settings.coating;
          const res = updateSettings(patch);
          if (res && !res.ok && res.quotaExceeded) {
            applyCoatingTheme(appShell, prevCoating);
            onToast?.(res.error || "Не удалось сохранить настройку", { tone: "error" });
            return res;
          }
          if (patch.coating) {
            applyCoatingTheme(appShell, patch.coating);
          }
          return res;
        },
        getCoating: () => getState().settings.coating,
        isAudioEnabled: () => getState().settings.audioFxEnabled
      })
    : null;

  /** @param {Parameters<ReturnType<typeof createWelcomeOverlay>["open"]>[0]} [opts] */
  function openWelcome(opts = {}) {
    if (!overlay) return false;
    onBeforeOpen?.();
    mistLoader?.hideImmediate();
    setBackgroundInert(true);
    overlay.open(opts);
    return true;
  }

  /**
   * Автозапуск Welcome на первом холодном старте (строго до первого `syncUI`).
   * @param {Location | { search?: string, hash?: string } | null} [loc]
   * @returns {boolean}
   */
  function maybeOpenOnColdStart(loc = window.location) {
    const shouldShow = shouldAutoShowWelcome({
      seenValue: isWelcomeSeen() ? "1" : null,
      hasStartupImport: hasStartupDeepLink(loc)
    });
    if (!shouldShow) return false;
    return openWelcome({ mode: "firstRun" });
  }

  return {
    maybeOpenOnColdStart,
    openReplay: () => openWelcome({ mode: "replay" }),
    isOpen: () => Boolean(overlay?.isOpen()),
    pauseTransient: () => overlay?.pauseTransient(),
    close: () => {
      overlay?.close();
      setBackgroundInert(false);
    },
    destroy: () => {
      overlay?.destroy();
      setBackgroundInert(false);
    }
  };
}
