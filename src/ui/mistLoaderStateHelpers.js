import { t } from "../core/i18n.js";
import { MIST_EYE_CHOREOGRAPHY, MIST_TIMINGS } from "../core/mistLoaderLogic.js";

/**
 * Управляет таймерами хореографии глаз, растворения и анимацией смены текста Mist Loader.
 * @param {{
 *   mascot: { update: (patch: Record<string, unknown>) => void },
 *   textEl: HTMLElement,
 *   isScanning: () => boolean,
 *   isReducedMotion: () => boolean
 * }} opts
 */
export function createMistLoaderTimers(opts) {
  /** @type {Set<number>} */
  const choreoTimers = new Set();
  /** @type {number | null} */
  let cycleTimer = null;
  /** @type {number | null} */
  let readyTimer = null;
  /** @type {number | null} */
  let dissolveTimer = null;
  let textAnimRafId = 0;

  function clearChoreoTimers() {
    for (const id of choreoTimers) {
      window.clearTimeout(id);
    }
    choreoTimers.clear();
    if (cycleTimer !== null) {
      window.clearTimeout(cycleTimer);
      cycleTimer = null;
    }
  }

  function clearAll() {
    clearChoreoTimers();
    if (readyTimer !== null) {
      window.clearTimeout(readyTimer);
      readyTimer = null;
    }
    if (dissolveTimer !== null) {
      window.clearTimeout(dissolveTimer);
      dissolveTimer = null;
    }
    if (textAnimRafId && typeof window.cancelAnimationFrame === "function") {
      window.cancelAnimationFrame(textAnimRafId);
      textAnimRafId = 0;
    }
  }

  function pulseTextSwap() {
    opts.textEl.classList.remove("is-swapping");
    if (typeof window.requestAnimationFrame === "function") {
      if (textAnimRafId && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(textAnimRafId);
      }
      textAnimRafId = window.requestAnimationFrame(() => {
        textAnimRafId = 0;
        opts.textEl.classList.add("is-swapping");
      });
    } else {
      opts.textEl.classList.add("is-swapping");
    }
  }

  function scheduleEyeChoreography() {
    clearChoreoTimers();
    if (!opts.isScanning()) return;

    opts.mascot.update({
      active: true,
      fixedExpression: "idle",
      eyeShiftX: 0,
      blinkingOverride: false
    });

    if (opts.isReducedMotion()) return;

    for (const step of MIST_EYE_CHOREOGRAPHY) {
      const id = window.setTimeout(() => {
        choreoTimers.delete(id);
        if (!opts.isScanning()) return;
        opts.mascot.update({
          eyeShiftX: step.eyeShiftX,
          blinkingOverride: step.blinking
        });
      }, step.delayMs);
      choreoTimers.add(id);
    }

    cycleTimer = window.setTimeout(() => {
      cycleTimer = null;
      scheduleEyeChoreography();
    }, MIST_TIMINGS.CHOREOGRAPHY_CYCLE_MS);
  }

  /**
   * @param {number} readyHoldMs
   * @param {number} dissolveMs
   * @param {() => void} onDissolveStart
   * @param {() => void} onHideDone
   */
  function scheduleReadyDissolve(readyHoldMs, dissolveMs, onDissolveStart, onHideDone) {
    readyTimer = window.setTimeout(() => {
      readyTimer = null;
      onDissolveStart();
      dissolveTimer = window.setTimeout(() => {
        dissolveTimer = null;
        onHideDone();
      }, dissolveMs);
    }, readyHoldMs);
  }

  return {
    clearAll,
    pulseTextSwap,
    scheduleEyeChoreography,
    scheduleReadyDissolve
  };
}

/**
 * Управляет кнопкой отмены и клавишей Escape для активного сканирования Mist Loader.
 * @param {{
 *   cancelBtn: HTMLButtonElement,
 *   isScanning: () => boolean,
 *   onBeforeCancel: () => void,
 *   getLang?: () => unknown
 * }} opts
 */
export function createMistCancelController(opts) {
  /** @type {(() => void) | null} */
  let activeOnCancel = null;
  let cancelLabel = t("common.cancel", opts.getLang?.());
  let keydownBound = false;

  function triggerCancel() {
    if (!opts.isScanning() || !activeOnCancel) return;
    const cb = activeOnCancel;
    opts.onBeforeCancel();
    cb();
  }

  /** @param {KeyboardEvent} ev */
  function handleKeyDown(ev) {
    if (ev.key !== "Escape") return;
    if (!opts.isScanning() || !activeOnCancel) return;
    ev.preventDefault?.();
    triggerCancel();
  }

  function bindKeydown() {
    if (
      keydownBound ||
      typeof window === "undefined" ||
      typeof window.addEventListener !== "function"
    ) {
      return;
    }
    window.addEventListener("keydown", handleKeyDown);
    keydownBound = true;
  }

  function clear() {
    activeOnCancel = null;
    if (
      keydownBound &&
      typeof window !== "undefined" &&
      typeof window.removeEventListener === "function"
    ) {
      window.removeEventListener("keydown", handleKeyDown);
    }
    keydownBound = false;
  }

  opts.cancelBtn.addEventListener("click", triggerCancel);

  return {
    /** @param {(() => void) | undefined} cb @param {string | undefined} label */
    configure(cb, label) {
      clear();
      activeOnCancel = typeof cb === "function" ? cb : null;
      cancelLabel = label || t("common.cancel", opts.getLang?.());
      if (activeOnCancel) bindKeydown();
    },
    clear,
    triggerCancel,
    hasHandler: () => Boolean(activeOnCancel),
    getLabel: () => cancelLabel,
    destroy() {
      clear();
      opts.cancelBtn.removeEventListener("click", triggerCancel);
    }
  };
}
