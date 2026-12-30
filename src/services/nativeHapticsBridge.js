/**
 * Мост между `hapticsService.js` и нативным плагином Capacitor `Haptics`.
 * Подключается один раз при старте в нативном Android-рантайме и гарантирует `0` `unhandledrejection`.
 */
import { getCapacitorPlugin, isNativeCapacitorRuntime } from "./capacitorRuntime.js";
import { setNativeHapticsProvider } from "./hapticsService.js";

/** @type {Record<"light" | "medium" | "heavy", "LIGHT" | "MEDIUM" | "HEAVY">} */
const IMPACT_STYLE_MAP = {
  light: "LIGHT",
  medium: "MEDIUM",
  heavy: "HEAVY"
};

/**
 * Регистрирует нативный провайдер тактильного отклика поверх `Capacitor.Plugins.Haptics`.
 * @returns {boolean} `true`, если нативный провайдер успешно подключён
 */
export function installNativeHapticsBridge() {
  if (!isNativeCapacitorRuntime()) return false;
  const haptics = getCapacitorPlugin("Haptics");
  if (
    !haptics ||
    (typeof haptics.impact !== "function" && typeof haptics.selectionChanged !== "function")
  ) {
    return false;
  }

  setNativeHapticsProvider({
    impact(style) {
      try {
        if (typeof haptics.impact === "function") {
          void Promise.resolve(haptics.impact({ style: IMPACT_STYLE_MAP[style] || "LIGHT" })).catch(
            () => {}
          );
        }
      } catch {
        // Нативный Haptics недоступен — игнорируем без падения UI
      }
    },
    selection() {
      try {
        if (typeof haptics.selectionChanged === "function") {
          void Promise.resolve(haptics.selectionChanged()).catch(() => {});
        }
      } catch {
        // Нативный Haptics недоступен — игнорируем без падения UI
      }
    }
  });
  return true;
}

/**
 * Снимает нативный провайдер тактильного отклика и возвращает web-режим `navigator.vibrate`.
 * @returns {void}
 */
export function uninstallNativeHapticsBridge() {
  setNativeHapticsProvider(null);
}
