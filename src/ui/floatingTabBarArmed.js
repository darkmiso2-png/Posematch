import { t } from "../core/i18n.js";
import { playKalimbaNote } from "../services/audioFx.js";

const ARMED_REACT_MS = 1150;
const SLEEP_BASE_MS = 35000;
const SLEEP_JITTER_MS = 5000;
const GLANCE_THROTTLE_MS = 1500;
const GLANCE_DURATION_MS = 700;

/** @type {Record<string, number>} */
const GLANCE_SHIFTS = { hub: -1.85, ideas: -1.35, gallery: 1.35, settings: 1.85 };

/**
 * @typedef {ReturnType<typeof import("./squircleMascot.js").createSquircleMascot>} PozyMascot
 *
 * @typedef {Object} TabBarArmedOptions
 * @property {HTMLElement} camSlot
 * @property {HTMLButtonElement} camBtn
 * @property {HTMLElement} camLabel
 * @property {PozyMascot} pozy
 * @property {() => boolean} isLaunching
 *
 * @typedef {Object} TabBarArmedSyncResult
 * @property {boolean} isArmed
 * @property {boolean} isReacting
 * @property {number} pulseSeq
 */

/**
 * Определяет, заряжен ли маскот Pozy для съёмки выбранной позы на хабе «Позы».
 * @param {import("../core/types.js").AppState} state
 * @returns {boolean}
 */
export function computeIsPozyArmed(state) {
  return state.currentScreen === "hub" && Boolean(state.activeReference?.id) && !state.seriesMode;
}

/**
 * Управляет armed-хореографией Pozy, подписью «Камера» / «Снять» и таймером 1150ms.
 * @param {TabBarArmedOptions} options
 */
export function createTabBarArmedController({ camSlot, camBtn, camLabel, pozy, isLaunching }) {
  let wasArmed = false;
  /** @type {string | null} */
  let lastArmedRefId = null;
  let isReacting = false;
  let pulseSeq = 0;
  /** @type {number | null} */
  let reactTimerId = null;

  const clearReactTimer = () => {
    if (reactTimerId !== null) window.clearTimeout(reactTimerId);
    reactTimerId = null;
  };

  const cancelReaction = () => {
    clearReactTimer();
    isReacting = false;
    camBtn.classList.remove("is-reacting");
  };

  /**
   * Синхронизирует armed-состояние и запускает реакцию при выборе/смене позы.
   * @param {import("../core/types.js").AppState} state
   * @param {boolean} visible
   * @returns {TabBarArmedSyncResult}
   */
  function sync(state, visible) {
    const lang = state.settings?.lang || "RU";
    const isArmed = computeIsPozyArmed(state);
    const activeRefId = state.activeReference?.id || null;

    camSlot.classList.toggle("is-armed", isArmed);
    camBtn.classList.toggle("is-armed", isArmed);
    camLabel.classList.add("is-visible");
    camLabel.classList.toggle("is-armed", isArmed);
    camLabel.textContent = t("tab.shoot", lang);
    camBtn.setAttribute("aria-label", t(isArmed ? "tab.shootSelected" : "tab.shoot", lang));

    const armedTriggered =
      isArmed && (!wasArmed || (activeRefId !== null && activeRefId !== lastArmedRefId));

    if (visible && armedTriggered) {
      pulseSeq += 1;
      camSlot.dataset.pulseSeq = String(pulseSeq);
      camBtn.classList.remove("is-reacting");
      void camBtn.offsetWidth;
      camBtn.classList.add("is-reacting");
      isReacting = true;
      pozy.update({ sleeping: false, fixedExpression: "happy", eyeShiftX: 0 });
      pozy.pulse();
      clearReactTimer();
      reactTimerId = window.setTimeout(() => {
        reactTimerId = null;
        isReacting = false;
        camBtn.classList.remove("is-reacting");
        if (!isLaunching()) pozy.update({ fixedExpression: "idle" });
      }, ARMED_REACT_MS);
    } else if (!isArmed || !visible) {
      cancelReaction();
      if (!isLaunching()) pozy.update({ fixedExpression: "idle" });
    }

    wasArmed = isArmed;
    lastArmedRefId = activeRefId;
    return { isArmed, isReacting, pulseSeq };
  }

  return { sync, cancelReaction, destroy: clearReactTimer };
}

/**
 * Управляет таймерами сна, взгляда на активную вкладку и запуска камеры для Pozy.
 * @param {{ pozy: PozyMascot, isArmed: () => boolean }} options
 */
export function createTabPozyActivity({ pozy, isArmed }) {
  let isSleeping = false;
  let lastGlanceAt = 0;
  /** @type {number | null} */
  let sleepTimerId = null;
  /** @type {number | null} */
  let glanceTimerId = null;

  /** @param {number | null} id */
  const drop = (id) => {
    if (id !== null) window.clearTimeout(id);
    return null;
  };
  const clearSleepTimer = () => {
    sleepTimerId = drop(sleepTimerId);
  };

  function scheduleSleepTimer() {
    clearSleepTimer();
    const delayMs = SLEEP_BASE_MS + Math.floor(Math.random() * SLEEP_JITTER_MS);
    sleepTimerId = window.setTimeout(() => {
      sleepTimerId = null;
      isSleeping = true;
      pozy.update({ sleeping: isArmed() ? false : true, eyeShiftX: 0 });
    }, delayMs);
  }

  function registerActivity() {
    const wasSleeping = isSleeping;
    if (wasSleeping) {
      isSleeping = false;
      pozy.update({ sleeping: false });
      pozy.triggerWakeBlink();
    }
    scheduleSleepTimer();
    return wasSleeping;
  }

  /** @param {string} tabId */
  function triggerGlance(tabId) {
    const shift = GLANCE_SHIFTS[tabId] || 0;
    const now = Date.now();
    if (!shift || now - lastGlanceAt < GLANCE_THROTTLE_MS) return;
    lastGlanceAt = now;
    glanceTimerId = drop(glanceTimerId);
    pozy.update({ eyeShiftX: shift });
    glanceTimerId = window.setTimeout(() => {
      glanceTimerId = null;
      pozy.update({ eyeShiftX: 0 });
    }, GLANCE_DURATION_MS);
  }

  return {
    getSleeping: () => isSleeping,
    setAwake: () => {
      isSleeping = false;
    },
    clearSleepTimer,
    scheduleSleepTimer,
    registerActivity,
    triggerGlance,
    resetForLaunch() {
      clearSleepTimer();
      glanceTimerId = drop(glanceTimerId);
      isSleeping = false;
    },
    triggerSleepForTest() {
      isSleeping = true;
      pozy.update({ sleeping: isArmed() ? false : true });
    },
    playLaunchNote: playKalimbaNote,
    destroy() {
      clearSleepTimer();
      glanceTimerId = drop(glanceTimerId);
    }
  };
}
