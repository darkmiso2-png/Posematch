/**
 * Контроллер горизонтального свайпа и стрелок клавиатуры для карточки позы `ideaPoseDetail`.
 * Использует axis-lock (сохраняя вертикальный скролл через `touch-action: pan-y`) и чисто снимает слушатели.
 */
import { isControlTarget } from "./ideasSurpriseDeckVisuals.js";

const SWIPE_THRESHOLD_PX = 38;
const AXIS_LOCK_RATIO = 1.15;

/**
 * @param {{
 *   stageEl: HTMLElement,
 *   onPrev: () => void,
 *   onNext: () => void
 * }} opts
 * @returns {{ dispose: () => void }}
 */
export function createPoseDetailSwipeController(opts) {
  const { stageEl, onPrev, onNext } = opts;
  let disposed = false;
  let tracking = false;
  let pointerId = -1;
  let startX = 0;
  let startY = 0;
  let dx = 0;
  let dy = 0;
  let lockedAxis = /** @type {"none" | "x" | "y"} */ ("none");

  const resetVisual = () => {
    stageEl.classList.remove("is-swiping");
    stageEl.style.transform = "";
  };

  /** @param {number} pid */
  const releaseSafe = (pid) => {
    if (pid < 0) return;
    try {
      if (stageEl.hasPointerCapture?.(pid)) stageEl.releasePointerCapture(pid);
    } catch {
      // ignore synthetic mock pointer capture
    }
  };

  /** @param {PointerEvent} e */
  function onPointerDown(e) {
    if (disposed || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (isControlTarget(e.target)) return;
    tracking = true;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    dx = 0;
    dy = 0;
    lockedAxis = "none";
    try {
      stageEl.setPointerCapture?.(pointerId);
    } catch {
      // ignore synthetic mock pointer capture
    }
  }

  /** @param {PointerEvent} e */
  function onPointerMove(e) {
    if (!tracking || disposed || (pointerId >= 0 && e.pointerId !== pointerId)) return;
    dx = e.clientX - startX;
    dy = e.clientY - startY;
    if (lockedAxis === "none") {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dx) > Math.abs(dy) * AXIS_LOCK_RATIO) {
        lockedAxis = "x";
        stageEl.classList.add("is-swiping");
      } else {
        lockedAxis = "y";
        return;
      }
    }
    if (lockedAxis !== "x") return;
    e.preventDefault?.();
    const clamped = Math.max(-72, Math.min(72, dx * 0.42));
    stageEl.style.transform = `translate3d(${clamped.toFixed(1)}px, 0, 0)`;
  }

  /** @param {PointerEvent} e */
  function onPointerEnd(e) {
    if (!tracking || (pointerId >= 0 && e.pointerId !== undefined && e.pointerId !== pointerId)) {
      return;
    }
    const pid = pointerId;
    const axis = lockedAxis;
    const finalDx = dx;
    tracking = false;
    pointerId = -1;
    lockedAxis = "none";
    releaseSafe(pid);
    resetVisual();
    if (disposed || e.type === "pointercancel" || e.type === "lostpointercapture") return;
    if (axis === "x" && Math.abs(finalDx) >= SWIPE_THRESHOLD_PX) {
      if (finalDx < 0) onNext();
      else onPrev();
    }
  }

  /** @param {KeyboardEvent} e */
  function onKeyDown(e) {
    if (disposed || !stageEl.isConnected || e.altKey || e.ctrlKey || e.metaKey) return;
    if (isControlTarget(e.target)) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      onPrev();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      onNext();
    }
  }

  stageEl.addEventListener("pointerdown", onPointerDown);
  stageEl.addEventListener("pointermove", onPointerMove);
  stageEl.addEventListener("pointerup", onPointerEnd);
  stageEl.addEventListener("pointercancel", onPointerEnd);
  stageEl.addEventListener("lostpointercapture", onPointerEnd);
  document.addEventListener("keydown", onKeyDown);

  return {
    dispose() {
      disposed = true;
      releaseSafe(pointerId);
      tracking = false;
      pointerId = -1;
      resetVisual();
      stageEl.removeEventListener("pointerdown", onPointerDown);
      stageEl.removeEventListener("pointermove", onPointerMove);
      stageEl.removeEventListener("pointerup", onPointerEnd);
      stageEl.removeEventListener("pointercancel", onPointerEnd);
      stageEl.removeEventListener("lostpointercapture", onPointerEnd);
      document.removeEventListener("keydown", onKeyDown);
    }
  };
}
