import {
  MIST_EYE_CHOREOGRAPHY,
  MIST_TIMINGS,
  createMistLoaderState,
  reduceMistLoaderState,
  resolveMistDurations
} from "../core/mistLoaderLogic.js";
import { playMistAppearChime, playMistReadyChord } from "../services/mistLoaderAudio.js";
import { mountMistLoaderDom } from "./mistLoaderDom.js";

/**
 * Создаёт единый полноэкранный Deep Evening Ambient Mist Loader:
 * - 3 GPU-слоя тумана + микро-зерно и виньетка
 * - объёмная пилюля .mist-pill со слоем блика .mist-pill-sheen
 * - мини-Pozy с хореографией глаз и жемчужно-опаловая точка с кольцом .mist-dot-ring
 * - гарантированный cleanup всех таймеров, RAF и слушателей при скрытии / unmount
 *
 * @param {HTMLElement} container
 * @param {{
 *   onVisibilityChange?: (visible: boolean) => void,
 *   playAppearSound?: () => boolean,
 *   playReadySound?: () => boolean
 * }} [options]
 * @returns {import("../core/types.js").MistLoaderController}
 */
export function createDeepEveningMistLoader(container, options = {}) {
  let state = createMistLoaderState();
  let lastNotifiedVisible = false;

  /** @type {Set<number>} */
  const choreoTimers = new Set();
  /** @type {number | null} */
  let cycleTimer = null;
  /** @type {number | null} */
  let readyTimer = null;
  /** @type {number | null} */
  let dissolveTimer = null;
  let textAnimRafId = 0;
  /** @type {(() => void) | null} */
  let activeOnCancel = null;
  let cancelLabel = "Отмена";
  let keydownBound = false;

  const { overlay, pill, miniWrap, mascot, textEl, cancelBtn } = mountMistLoaderDom(
    container,
    state.text
  );

  const reducedMotionQuery =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;

  let reducedMotion = Boolean(reducedMotionQuery?.matches);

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

  function clearTimers() {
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

  function bindCancelKeydown() {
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

  function clearCancelBinding() {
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

  function triggerCancel() {
    if (!state.active || state.phase !== "scanning" || !activeOnCancel) return;
    const cb = activeOnCancel;
    hideImmediate();
    cb();
  }

  /** @param {KeyboardEvent} ev */
  function handleKeyDown(ev) {
    if (ev.key !== "Escape") return;
    if (!state.active || state.phase !== "scanning" || !activeOnCancel) return;
    ev.preventDefault?.();
    triggerCancel();
  }

  cancelBtn.addEventListener("click", triggerCancel);

  function notifyVisibility(visible) {
    if (lastNotifiedVisible === visible) return;
    lastNotifiedVisible = visible;
    options.onVisibilityChange?.(visible);
  }

  function pulseTextSwap() {
    textEl.classList.remove("is-swapping");
    if (typeof window.requestAnimationFrame === "function") {
      if (textAnimRafId && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(textAnimRafId);
      }
      textAnimRafId = window.requestAnimationFrame(() => {
        textAnimRafId = 0;
        textEl.classList.add("is-swapping");
      });
    } else {
      textEl.classList.add("is-swapping");
    }
  }

  function applyDomState() {
    const isActive = state.active;
    const isReady = state.phase === "ready" || state.phase === "dissolving";

    overlay.dataset.phase = state.phase;
    overlay.dataset.mode = state.mode;
    overlay.classList.toggle("is-active", isActive);
    overlay.classList.toggle("is-ready", isReady);
    overlay.setAttribute("aria-hidden", String(!isActive && state.phase !== "dissolving"));

    pill.classList.toggle("is-ready", isReady);
    miniWrap.classList.toggle("is-ready", isReady);
    const showCancel = isActive && state.phase === "scanning" && Boolean(activeOnCancel);
    cancelBtn.hidden = !showCancel;
    if (showCancel && cancelBtn.textContent !== cancelLabel) {
      cancelBtn.textContent = cancelLabel;
    }
    if (textEl.textContent !== state.text) {
      textEl.textContent = state.text;
      pulseTextSwap();
    }
  }

  function scheduleEyeChoreography() {
    clearChoreoTimers();
    if (!state.active || state.phase !== "scanning") return;

    mascot.update({
      active: true,
      fixedExpression: "idle",
      eyeShiftX: 0,
      blinkingOverride: false
    });

    if (reducedMotion) return;

    for (const step of MIST_EYE_CHOREOGRAPHY) {
      const id = window.setTimeout(() => {
        choreoTimers.delete(id);
        if (!state.active || state.phase !== "scanning") return;
        mascot.update({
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

  function handleReducedMotionChange(ev) {
    reducedMotion = Boolean(ev.matches);
    if (state.active && state.phase === "scanning") {
      scheduleEyeChoreography();
    }
  }

  if (reducedMotionQuery && typeof reducedMotionQuery.addEventListener === "function") {
    reducedMotionQuery.addEventListener("change", handleReducedMotionChange);
  }

  /**
   * Запускает или переключает оверлей в фазу `scanning` и возвращает токен сессии.
   * @param {import("../core/types.js").MistLoaderStartOptions} opts
   * @returns {number}
   */
  function start(opts) {
    clearTimers();
    clearCancelBinding();
    activeOnCancel = typeof opts.onCancel === "function" ? opts.onCancel : null;
    cancelLabel = opts.cancelLabel || "Отмена";
    state = reduceMistLoaderState(state, {
      type: "start",
      mode: opts.mode,
      text: opts.text
    });
    if (activeOnCancel) {
      bindCancelKeydown();
    }
    applyDomState();
    scheduleEyeChoreography();
    notifyVisibility(true);
    if (opts.playAppearSound !== false) {
      (options.playAppearSound ?? playMistAppearChime)();
    }
    return state.sessionId;
  }

  /**
   * Завершает активную загрузку плавным переходом в `ready` и последующим растворением.
   * @param {number} token
   * @param {import("../core/types.js").MistLoaderCompleteOptions} [opts]
   * @returns {boolean}
   */
  function complete(token, opts = {}) {
    if (!state.active || state.phase !== "scanning" || token !== state.sessionId) {
      return false;
    }
    clearTimers();
    clearCancelBinding();
    state = reduceMistLoaderState(state, {
      type: "ready",
      text: opts.readyText,
      token
    });
    applyDomState();
    mascot.update({
      active: true,
      fixedExpression: "happy",
      eyeShiftX: 0,
      blinkingOverride: false
    });

    if (opts.playReadySound !== false) {
      (options.playReadySound ?? playMistReadyChord)();
    }

    const { readyHoldMs, dissolveMs } = resolveMistDurations(reducedMotion);
    readyTimer = window.setTimeout(() => {
      readyTimer = null;
      if (state.sessionId !== token || state.phase !== "ready") return;
      state = reduceMistLoaderState(state, { type: "dissolve", token });
      applyDomState();

      dissolveTimer = window.setTimeout(() => {
        dissolveTimer = null;
        if (state.sessionId !== token || state.phase !== "dissolving") return;
        state = reduceMistLoaderState(state, { type: "hide", token });
        applyDomState();
        mascot.update({
          active: false,
          fixedExpression: "idle",
          eyeShiftX: 0,
          blinkingOverride: false
        });
        notifyVisibility(false);
      }, dissolveMs);
    }, readyHoldMs);

    return true;
  }

  /**
   * Мгновенно скрывает оверлей (ошибка камеры/фото, отмена, уход с экрана/вкладки) без фазы `ready`.
   * @param {number} [expectedToken]
   * @returns {void}
   */
  function hideImmediate(expectedToken) {
    if (expectedToken !== undefined && expectedToken !== state.sessionId) {
      return;
    }
    const wasVisible = state.active || state.phase !== "idle";
    clearTimers();
    clearCancelBinding();
    state = reduceMistLoaderState(state, { type: "hide", token: expectedToken });
    applyDomState();
    mascot.update({
      active: false,
      fixedExpression: "idle",
      eyeShiftX: 0,
      blinkingOverride: false
    });
    if (wasVisible) notifyVisibility(false);
  }

  function destroy() {
    hideImmediate();
    clearCancelBinding();
    cancelBtn.removeEventListener("click", triggerCancel);
    mascot.destroy();
    if (reducedMotionQuery && typeof reducedMotionQuery.removeEventListener === "function") {
      reducedMotionQuery.removeEventListener("change", handleReducedMotionChange);
    }
  }

  return {
    el: overlay,
    start,
    complete,
    hideImmediate,
    isActive: () => state.active,
    isCurrentToken: (token) => token === state.sessionId && state.active,
    getState: () => ({ ...state }),
    destroy
  };
}
