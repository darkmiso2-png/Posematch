/**
 * @typedef {Object} ToastShowOptions
 * @property {boolean} [star] - Показать нейтральную искру ✦ перед текстом (без зелёной точки)
 * @property {"default" | "error"} [tone]
 * @property {number} [durationMs]
 * @property {boolean} [queue] - Поставить в очередь, если тост уже виден (без наслоения)
 * @property {{ label: string, onClick: () => void, onBindDismiss?: (dismiss: () => void) => void }} [action] - Опциональная кнопка действия
 */

const MANUAL_CAPTURE_TOASTS = [
  "Есть кадр",
  "Снято",
  "Готово",
  "В галерее",
  "В коллекцию",
  "В копилку",
  "Момент сохранён",
  "На память",
  "Хорошо вышло",
  "Удачный дубль",
  "Отличный дубль",
  "Получилось",
  "Красиво",
  "Живой кадр",
  "Чистый кадр",
  "Точно в цель"
];

const AUTO_CAPTURE_TOAST_PREFIXES = ["Поймали", "Точно", "Снято", "В цель", "Чисто", "Есть"];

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
 *   onVisibilityChange?: (visible: boolean) => void
 * }} [options]
 */
export function createToastController(container, options = {}) {
  const { isBlocked, onVisibilityChange } = options;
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

  const starEl = document.createElement("span");
  starEl.className = "toast-star";
  starEl.setAttribute("aria-hidden", "true");
  starEl.textContent = "✦";
  starEl.hidden = true;

  const textEl = document.createElement("span");
  textEl.className = "tabnum";

  container.replaceChildren(starEl, textEl);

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
    const { star = false, tone = "default", durationMs = 2400, action } = opts;
    starEl.hidden = !star;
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
    if (info.burstCount && info.burstCount > 1) {
      return show(`Серия из ${info.burstCount} кадров`, { star: true, durationMs: 2200 });
    }
    if (info.mode === "manual") {
      const text = pickNonRepeating(MANUAL_CAPTURE_TOASTS, recentManual, 6);
      return show(text, { star: false, durationMs: 2200 });
    }
    const prefix = pickNonRepeating(AUTO_CAPTURE_TOAST_PREFIXES, recentAuto, 3);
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
