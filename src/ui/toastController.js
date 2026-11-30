/**
 * @typedef {Object} ToastShowOptions
 * @property {boolean} [star] - Показать нейтральную искру ✦ перед текстом (без зелёной точки)
 * @property {"default" | "error"} [tone]
 * @property {number} [durationMs]
 */

/**
 * Единый контроллер системных тостов в безопасной нижней зоне.
 * Соблюдает гигиену тостов: не рисует тост поверх открытой шторки.
 * @param {HTMLElement} container
 * @param {{ isBlocked?: () => boolean }} [options]
 */
export function createToastController(container, options = {}) {
  const { isBlocked } = options;
  /** @type {number | null} */
  let hideTimerId = null;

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

  function clearTimer() {
    if (hideTimerId !== null) {
      window.clearTimeout(hideTimerId);
      hideTimerId = null;
    }
  }

  function dismiss() {
    clearTimer();
    container.classList.remove("is-show", "is-error");
  }

  /**
   * @param {string} text
   * @param {ToastShowOptions} [opts]
   * @returns {boolean}
   */
  function show(text, opts = {}) {
    if (!text || isBlocked?.()) return false;
    clearTimer();
    const { star = false, tone = "default", durationMs = 2400 } = opts;
    starEl.hidden = !star;
    textEl.textContent = text;
    container.classList.toggle("is-error", tone === "error");
    container.classList.add("is-show");
    hideTimerId = window.setTimeout(() => {
      hideTimerId = null;
      container.classList.remove("is-show");
    }, durationMs);
    return true;
  }

  return {
    show,
    dismiss,
    isVisible() {
      return container.classList.contains("is-show");
    },
    destroy() {
      clearTimer();
    }
  };
}
