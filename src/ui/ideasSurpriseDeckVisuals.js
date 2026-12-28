/**
 * Визуальные и DOM-хелперы контроллера Tinder-колоды «Подкинь идею»
 * (pre-extract из `src/ui/ideasSurpriseDeck.js` для соблюдения бюджета строк).
 */
const INTERACTIVE_TAGS = new Set(["BUTTON", "INPUT", "TEXTAREA", "SELECT", "A"]);

/**
 * Проверяет, пришёл ли ввод клавиатуры от интерактивного контрола.
 * @param {EventTarget | null} target
 * @returns {boolean}
 */
export function isControlTarget(target) {
  if (!target || typeof target !== "object") return false;
  const el = /** @type {{ tagName?: string, isContentEditable?: boolean }} */ (target);
  return (
    INTERACTIVE_TAGS.has(String(el.tagName || "").toUpperCase()) || Boolean(el.isContentEditable)
  );
}

/**
 * Создаёт набор DOM-операций для синхронизации штампов, сдвига карточек и сброса стилей колоды.
 * @param {{
 *   dragHost: HTMLElement,
 *   cardEl: HTMLElement,
 *   nextCardEl: HTMLElement,
 *   skipStampEl: HTMLElement,
 *   saveStampEl: HTMLElement
 * }} refs
 */
export function createDeckVisualHelpers(refs) {
  const { dragHost, cardEl, nextCardEl, skipStampEl, saveStampEl } = refs;

  /**
   * @param {"left" | "right"} dir
   * @param {number} alpha
   * @param {boolean} armed
   */
  function syncDirectionVisuals(dir, alpha, armed) {
    const isLeft = dir === "left";
    const activeStamp = isLeft ? skipStampEl : saveStampEl;
    const otherStamp = isLeft ? saveStampEl : skipStampEl;
    activeStamp.style.opacity = alpha.toFixed(3);
    otherStamp.style.opacity = "0";
    activeStamp.classList.toggle("is-armed", armed);
    otherStamp.classList.remove("is-armed");
    cardEl.classList.toggle(isLeft ? "is-swipe-left" : "is-swipe-right", alpha > 0.05);
    cardEl.classList.remove(isLeft ? "is-swipe-right" : "is-swipe-left");
  }

  function resetVisuals() {
    cardEl.style.transform = "";
    cardEl.classList.remove("is-dragging", "is-swipe-left", "is-swipe-right");
    dragHost.classList.remove("is-dragging");
    skipStampEl.style.opacity = "0";
    saveStampEl.style.opacity = "0";
    skipStampEl.classList.remove("is-armed");
    saveStampEl.classList.remove("is-armed");
    nextCardEl.style.transform = "";
    nextCardEl.style.opacity = "";
    nextCardEl.classList.remove("is-dragging", "is-promoting");
  }

  function prepareThrowVisuals() {
    cardEl.style.transform = "";
    cardEl.classList.remove("is-dragging", "is-nudging");
    dragHost.classList.remove("is-dragging");
    nextCardEl.style.transform = "";
    nextCardEl.style.opacity = "";
    nextCardEl.classList.remove("is-dragging");
    nextCardEl.classList.add("is-promoting");
  }

  /**
   * @param {number} dx
   * @param {number} dy
   * @param {{ rotateDeg: number, nextOffsetX: number, nextRotateDeg: number, nextScale: number, nextOpacity: number, armed: boolean }} vis
   */
  function applyDragTransform(dx, dy, vis) {
    const followY = Math.max(-44, Math.min(44, dy * 0.35));
    cardEl.style.transform = `translate3d(${dx.toFixed(1)}px, ${followY.toFixed(1)}px, 0) rotate(${vis.rotateDeg.toFixed(2)}deg)`;
    nextCardEl.style.transform = `translate3d(${vis.nextOffsetX.toFixed(1)}px, 0, 0) rotate(${vis.nextRotateDeg.toFixed(2)}deg) scale(${vis.nextScale.toFixed(3)})`;
    nextCardEl.style.opacity = vis.nextOpacity.toFixed(3);
    const stampAlpha = Math.max(0, Math.min(1, (Math.abs(dx) - 12) / 42));
    syncDirectionVisuals(dx < 0 ? "left" : "right", stampAlpha, vis.armed);
  }

  return {
    syncDirectionVisuals,
    resetVisuals,
    prepareThrowVisuals,
    applyDragTransform
  };
}
