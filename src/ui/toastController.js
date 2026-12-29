import { t } from "../core/i18n.js";
import { getState } from "../state/store.js";

/**
 * @typedef {Object} ToastShowOptions
 * @property {boolean} [star] - Устаревшая совместимая опция (в Wave 2 ✦ не рендерится)
 * @property {"default" | "error"} [tone]
 * @property {number} [durationMs]
 * @property {boolean} [queue] - Поставить в очередь, если тост уже виден (без наслоения)
 * @property {{ label: string, onClick: () => void, onBindDismiss?: (dismiss: () => void) => void }} [action] - Опциональная кнопка действия
 */

const MANUAL_CAPTURE_KEYS = Object.freeze(Array.from({ length: 16 }, (_, i) => `toast.shot.${i}`));

const AUTO_CAPTURE_KEYS = Object.freeze([
  "toast.shot.16",
  "toast.shot.17",
  "toast.shot.1",
  "toast.shot.18",
  "toast.shot.19",
  "toast.shot.20"
]);

/**
 * Выбирает фразу из пула без повтора последних `historyLimit` значений.
 * @param {readonly string[]} pool
 * @param {string[]} history
 * @param {number} historyLimit
 * @returns {string}
 */
function pickNonRepeating(pool, history, historyLimit) {
  const recentSet = new Set(history);
  const candidates = pool.filter((item) => !recentSet.has(item));
  const source = candidates.length > 0 ? candidates : pool;
  const picked = source[Math.floor(Math.random() * source.length)] ?? pool[0];
  history.push(picked);
  if (history.length > historyLimit) {
    history.splice(0, history.length - historyLimit);
  }
  return picked;
}

/**
 * Единый контроллер системных тостов в безопасной нижней зоне.
 * Соблюдает гигиену тостов: не рисует тост поверх открытой шторки и не наслаивает тосты.
 * @param {HTMLElement} container
 * @param {{
 *   isBlocked?: () => boolean,
 *   onVisibilityChange?: (visible: boolean) => void,
 *   getLang?: () => unknown
 * }} [options]
 */
export function createToastController(container, options = {}) {
  const { isBlocked, onVisibilityChange } = options;
  const getLang = () => options.getLang?.() ?? getState().settings.lang;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let hideTimerId = null;
  /** @type {Array<{ text: string, opts: ToastShowOptions }>} */
  const pendingQueue = [];
  /** @type {string[]} */
  const recentManual = [];
  /** @type {string[]} */
  const recentAuto = [];
  /** @type {HTMLButtonElement | null} */
  let actionBtn = null;
  /** @type {((e: Event) => void) | null} */
  let actionHandler = null;

  container.className = "app-toast glass glass--strong opal";
  container.setAttribute("role", "status");
  container.setAttribute("aria-live", "polite");

  const textEl = document.createElement("span");
  textEl.className = "tabnum";

  container.replaceChildren(textEl);

  /** @returns {HTMLButtonElement} */
  function ensureActionButton() {
    if (actionBtn) return actionBtn;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-action-btn";
    btn.hidden = true;
    container.appendChild(btn);
    actionBtn = btn;
    return btn;
  }

  function clearAction() {
    if (actionBtn && actionHandler) {
      actionBtn.removeEventListener?.("click", actionHandler);
    }
    actionHandler = null;
    if (actionBtn) {
      actionBtn.hidden = true;
      actionBtn.textContent = "";
    }
    container.classList.remove("is-interactive");
  }

  function clearTimer() {
    if (hideTimerId !== null) {
      clearTimeout(hideTimerId);
      hideTimerId = null;
    }
  }

  function notifyVisibility(visible) {
    onVisibilityChange?.(visible);
  }

  function dismiss() {
    clearTimer();
    clearAction();
    pendingQueue.length = 0;
    const wasVisible = container.classList.contains("is-show");
    container.classList.remove("is-show", "is-error");
    if (wasVisible) notifyVisibility(false);
  }

  /**
   * @param {string} text
   * @param {ToastShowOptions} [opts]
   * @returns {boolean}
   */
  function showNow(text, opts = {}) {
    if (!text || isBlocked?.()) return false;
    clearTimer();
    clearAction();
    const { tone = "default", durationMs = 2400, action } = opts;
    textEl.textContent = text;
    if (action && typeof action.onClick === "function" && action.label) {
      const btn = ensureActionButton();
      btn.textContent = action.label;
      btn.hidden = false;
      let consumed = false;
      /** @param {Event} e */
      const handler = (e) => {
        e?.stopPropagation?.();
        if (consumed || actionHandler !== handler) return;
        consumed = true;
        try {
          action.onClick();
        } finally {
          if (actionHandler === handler) dismiss();
        }
      };
      actionHandler = handler;
      btn.addEventListener("click", handler);
      container.classList.add("is-interactive");
      action.onBindDismiss?.(() => {
        if (actionHandler === handler) dismiss();
      });
      if (actionHandler !== handler) return false;
    }
    container.classList.toggle("is-error", tone === "error");
    container.classList.add("is-show");
    notifyVisibility(true);
    hideTimerId = setTimeout(() => {
      hideTimerId = null;
      const next = pendingQueue.shift();
      if (next && !isBlocked?.()) {
        showNow(next.text, next.opts);
        return;
      }
      pendingQueue.length = 0;
      clearAction();
      container.classList.remove("is-show", "is-error");
      notifyVisibility(false);
    }, durationMs);
    return true;
  }

  /**
   * @param {string} text
   * @param {ToastShowOptions} [opts]
   * @returns {boolean}
   */
  function show(text, opts = {}) {
    if (!text || isBlocked?.()) return false;
    if (opts.queue && container.classList.contains("is-show")) {
      if (pendingQueue.length < 3) {
        pendingQueue.push({ text, opts });
      }
      return true;
    }
    pendingQueue.length = 0;
    return showNow(text, opts);
  }

  /**
   * Показывает ротируемый тост сохранения кадра (без зелёной точки).
   * @param {{ mode: import("../core/types.js").CaptureMode, score?: number, burstCount?: number }} info
   * @returns {boolean}
   */
  function showCaptureToast(info) {
    const lang = getLang();
    if (info.burstCount && info.burstCount > 1) {
      return show(t("toast.burst", lang, { count: info.burstCount }), {
        star: true,
        durationMs: 2200
      });
    }
    if (info.mode === "manual") {
      const key = pickNonRepeating(MANUAL_CAPTURE_KEYS, recentManual, 6);
      return show(t(key, lang), { star: false, durationMs: 2200 });
    }
    const key = pickNonRepeating(AUTO_CAPTURE_KEYS, recentAuto, 3);
    const prefix = t(key, lang);
    const suffix = typeof info.score === "number" && info.score > 0 ? `, ${info.score}%` : "";
    return show(`${prefix}${suffix}`, { star: true, durationMs: 2200 });
  }

  return {
    show,
    showCaptureToast,
    dismiss,
    isVisible() {
      return container.classList.contains("is-show");
    },
    destroy() {
      dismiss();
    }
  };
}
