/**
 * @typedef {Object} NativeHapticsProvider
 * @property {(style: "light" | "medium" | "heavy") => void} impact
 * @property {() => void} selection
 */

/** @type {NativeHapticsProvider | null} */
let nativeProvider = null;

/**
 * Позволяет подключить нативный провайдер (например, Capacitor Haptics) без прямой привязки к браузерному DOM.
 * @param {NativeHapticsProvider | null} provider
 * @returns {void}
 */
export function setNativeHapticsProvider(provider) {
  nativeProvider = provider;
}

/**
 * Безопасная вибрация через navigator.vibrate (no-op на десктопах и iOS Safari).
 * @param {number | number[]} pattern
 * @returns {void}
 */
function vibrateSafe(pattern) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(pattern);
    }
  } catch {
    // Vibration API недоступен или заблокирован политикой жестов
  }
}

export const Haptics = {
  /** 8 мс микро-отклик: бегунки, фильтры, переключение вкладок */
  tick() {
    if (nativeProvider) {
      nativeProvider.selection();
      return;
    }
    vibrateSafe(8);
  },

  /** 14 мс мягкий тап: переключатели, выбор оттенка, тап по Пози */
  tap() {
    if (nativeProvider) {
      nativeProvider.impact("light");
      return;
    }
    vibrateSafe(14);
  },

  /** Двойной импульс [10, 35, 16]: фиксация позы в зоне совпадения */
  focusLock() {
    if (nativeProvider) {
      nativeProvider.impact("medium");
      return;
    }
    vibrateSafe([10, 35, 16]);
  },

  /** 22 мс механический отклик: синхронизирован со звуком затвора */
  shutter() {
    if (nativeProvider) {
      nativeProvider.impact("heavy");
      return;
    }
    vibrateSafe(22);
  }
};
