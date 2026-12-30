import {
  createMistLoaderState,
  reduceMistLoaderState,
  resolveMistDurations
} from "../core/mistLoaderLogic.js";
import { playMistAppearChime, playMistReadyChord } from "../services/mistLoaderAudio.js";
import { getState } from "../state/store.js";
import { mountMistLoaderDom } from "./mistLoaderDom.js";
import { createMistCancelController, createMistLoaderTimers } from "./mistLoaderStateHelpers.js";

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
 *   playReadySound?: () => boolean,
 *   getLang?: () => unknown
 * }} [options]
 * @returns {import("../core/types.js").MistLoaderController}
 */
export function createDeepEveningMistLoader(container, options = {}) {
  const getLang = () => options.getLang?.() ?? getState().settings.lang;
  let state = createMistLoaderState(getLang());
  let lastNotifiedVisible = false;

  const { overlay, pill, miniWrap, mascot, textEl, cancelBtn } = mountMistLoaderDom(
    container,
    state.text
  );

  const reducedMotionQuery =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;

  let reducedMotion = Boolean(reducedMotionQuery?.matches);
  const isScanning = () => state.active && state.phase === "scanning";

  const timers = createMistLoaderTimers({
    mascot,
    textEl,
    isScanning,
    isReducedMotion: () => reducedMotion
  });

  const cancelCtrl = createMistCancelController({
    cancelBtn,
    isScanning,
    onBeforeCancel: () => hideImmediate(),
    getLang
  });

  function notifyVisibility(visible) {
    if (lastNotifiedVisible === visible) return;
    lastNotifiedVisible = visible;
    options.onVisibilityChange?.(visible);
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
    const showCancel = isScanning() && cancelCtrl.hasHandler();
    cancelBtn.hidden = !showCancel;
    const label = cancelCtrl.getLabel();
    if (showCancel && cancelBtn.textContent !== label) {
      cancelBtn.textContent = label;
    }
    if (textEl.textContent !== state.text) {
      textEl.textContent = state.text;
      timers.pulseTextSwap();
    }
  }

  function handleReducedMotionChange(ev) {
    reducedMotion = Boolean(ev.matches);
    if (isScanning()) {
      timers.scheduleEyeChoreography();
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
    timers.clearAll();
    cancelCtrl.configure(opts.onCancel, opts.cancelLabel);
    state = reduceMistLoaderState(state, {
      type: "start",
      mode: opts.mode,
      text: opts.text,
      lang: getLang()
    });
    applyDomState();
    timers.scheduleEyeChoreography();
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
    if (!isScanning() || token !== state.sessionId) {
      return false;
    }
    timers.clearAll();
    cancelCtrl.clear();
    state = reduceMistLoaderState(state, {
      type: "ready",
      text: opts.readyText,
      token,
      lang: getLang()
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
    timers.scheduleReadyDissolve(
      readyHoldMs,
      dissolveMs,
      () => {
        if (state.sessionId !== token || state.phase !== "ready") return;
        state = reduceMistLoaderState(state, { type: "dissolve", token });
        applyDomState();
      },
      () => {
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
      }
    );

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
    timers.clearAll();
    cancelCtrl.clear();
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
    cancelCtrl.destroy();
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
    isCancellable: () => isScanning() && cancelCtrl.hasHandler(),
    cancelActive: () => {
      if (!isScanning() || !cancelCtrl.hasHandler()) return false;
      cancelCtrl.triggerCancel();
      return true;
    },
    getState: () => ({ ...state }),
    destroy
  };
}
