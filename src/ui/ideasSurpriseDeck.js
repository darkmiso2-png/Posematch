import {
  SURPRISE_FLICK_VELOCITY_PX_MS,
  SURPRISE_SWIPE_AXIS_LOCK_PX,
  SURPRISE_SWIPE_THRESHOLD_PX,
  classifySurpriseSwipeRelease,
  computeSwipeVisuals
} from "../core/ideaSurpriseLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { surpriseCardFlick } from "../services/audioFxV13.js";
import { Haptics } from "../services/hapticsService.js";

const INTERACTIVE_TAGS = new Set(["BUTTON", "INPUT", "TEXTAREA", "SELECT", "A"]);

/** @returns {number} */
function nowMs() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/**
 * @param {EventTarget | null} target
 * @returns {boolean}
 */
function isControlTarget(target) {
  if (!target || typeof target !== "object") return false;
  const el = /** @type {{ tagName?: string, isContentEditable?: boolean }} */ (target);
  const tag = String(el.tagName || "").toUpperCase();
  return INTERACTIVE_TAGS.has(tag) || Boolean(el.isContentEditable);
}

/**
 * @typedef {Object} SurpriseDeckOptions
 * @property {HTMLElement} cardEl
 * @property {HTMLElement} nextCardEl
 * @property {HTMLElement} skipStampEl
 * @property {HTMLElement} saveStampEl
 * @property {() => void} onSwipeLeft
 * @property {() => void} onSwipeRight
 * @property {() => void} onTap
 * @property {() => void} [onBeforeLeftThrow]
 * @property {() => void} [onBeforeRightThrow]
 * @property {() => number} [getFlickIndex]
 */

/**
 * Контроллер воздушной Tinder-колоды «Подкинь идею» (pointer drag, axis lock,
 * pointercancel/lostpointercapture, keyboard guards, reduced motion и отмена таймеров).
 * @param {SurpriseDeckOptions} options
 */
export function createSurpriseDeckController(options) {
  const {
    cardEl,
    nextCardEl,
    skipStampEl,
    saveStampEl,
    onSwipeLeft,
    onSwipeRight,
    onTap,
    onBeforeLeftThrow,
    onBeforeRightThrow,
    getFlickIndex
  } = options;

  const prefersReduced =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let isDisposed = false;
  let isCommitting = false;
  let dragActive = false;
  /** @type {"h" | "v" | null} */
  let dragLock = null;
  let activePointerId = -1;
  let startX = 0;
  let startY = 0;
  let startTs = 0;
  let dx = 0;
  let dy = 0;
  let armedDetent = false;
  /** @type {number | null} */
  let throwTimerId = null;

  function resetVisuals() {
    cardEl.style.transform = "";
    cardEl.classList.remove("is-dragging", "is-swipe-left", "is-swipe-right");
    skipStampEl.style.opacity = "0";
    saveStampEl.style.opacity = "0";
    skipStampEl.classList.remove("is-armed");
    saveStampEl.classList.remove("is-armed");
    nextCardEl.style.transform = "";
    nextCardEl.style.opacity = "";
    nextCardEl.classList.remove("is-dragging", "is-promoting");
  }

  function cancelPendingThrow() {
    if (throwTimerId !== null) {
      window.clearTimeout(throwTimerId);
      throwTimerId = null;
    }
    isCommitting = false;
    dragActive = false;
    dragLock = null;
    activePointerId = -1;
    cardEl.classList.remove("is-throwing-left", "is-throwing-right");
    resetVisuals();
  }

  /** @param {"left" | "right"} dir */
  function commitSwipe(dir) {
    if (isDisposed || isCommitting) return;
    isCommitting = true;
    dragActive = false;
    dragLock = null;
    activePointerId = -1;

    cardEl.style.transform = "";
    cardEl.classList.remove("is-dragging", "is-nudging");
    nextCardEl.style.transform = "";
    nextCardEl.style.opacity = "";
    nextCardEl.classList.remove("is-dragging");
    nextCardEl.classList.add("is-promoting");

    if (dir === "left") {
      surpriseCardFlick(getFlickIndex ? getFlickIndex() : 0, true);
      onBeforeLeftThrow?.();
      skipStampEl.style.opacity = "1";
      skipStampEl.classList.add("is-armed");
      saveStampEl.style.opacity = "0";
      cardEl.classList.remove("is-swipe-right");
      cardEl.classList.add("is-swipe-left", "is-throwing-left");
    } else {
      onBeforeRightThrow?.();
      saveStampEl.style.opacity = "1";
      saveStampEl.classList.add("is-armed");
      skipStampEl.style.opacity = "0";
      cardEl.classList.remove("is-swipe-left");
      cardEl.classList.add("is-swipe-right", "is-throwing-right");
    }

    const delayMs = prefersReduced ? 0 : 195;
    throwTimerId = window.setTimeout(() => {
      throwTimerId = null;
      if (isDisposed) return;
      isCommitting = false;
      if (dir === "left") onSwipeLeft();
      else onSwipeRight();
    }, delayMs);
  }

  /** @param {PointerEvent} e */
  function handlePointerDown(e) {
    if (isDisposed || isCommitting) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    dragActive = true;
    dragLock = null;
    activePointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    startTs = nowMs();
    dx = 0;
    dy = 0;
    armedDetent = false;
    cardEl.classList.remove("is-nudging");
  }

  /** @param {PointerEvent} e */
  function handlePointerMove(e) {
    if (!dragActive || isDisposed || isCommitting) return;
    if (activePointerId >= 0 && e.pointerId !== activePointerId) return;

    dx = e.clientX - startX;
    dy = e.clientY - startY;

    if (!dragLock) {
      if (
        Math.abs(dx) < SURPRISE_SWIPE_AXIS_LOCK_PX &&
        Math.abs(dy) < SURPRISE_SWIPE_AXIS_LOCK_PX
      ) {
        return;
      }
      if (Math.abs(dx) >= Math.abs(dy)) {
        dragLock = "h";
        try {
          cardEl.setPointerCapture?.(e.pointerId);
        } catch {
          // ignore capture failure on synthetic pointers
        }
        cardEl.classList.add("is-dragging");
        nextCardEl.classList.add("is-dragging");
      } else {
        dragLock = "v";
        return;
      }
    }

    if (dragLock !== "h") return;
    e.preventDefault();

    const vis = computeSwipeVisuals(dx, SURPRISE_SWIPE_THRESHOLD_PX);
    const liftY = Math.abs(dx) * 0.05;
    cardEl.style.transform = `translate3d(${dx.toFixed(1)}px, ${liftY.toFixed(1)}px, 0) rotate(${vis.rotateDeg.toFixed(2)}deg)`;
    nextCardEl.style.transform = `translate3d(${vis.nextOffsetX.toFixed(1)}px, 0, 0) rotate(${vis.nextRotateDeg.toFixed(2)}deg) scale(${vis.nextScale.toFixed(3)})`;
    nextCardEl.style.opacity = vis.nextOpacity.toFixed(3);

    const stampAlpha = Math.max(0, Math.min(1, (Math.abs(dx) - 16) / 56));
    if (dx < 0) {
      skipStampEl.style.opacity = stampAlpha.toFixed(3);
      saveStampEl.style.opacity = "0";
      cardEl.classList.toggle("is-swipe-left", stampAlpha > 0.05);
      cardEl.classList.remove("is-swipe-right");
      skipStampEl.classList.toggle("is-armed", vis.armed);
      saveStampEl.classList.remove("is-armed");
    } else {
      saveStampEl.style.opacity = stampAlpha.toFixed(3);
      skipStampEl.style.opacity = "0";
      cardEl.classList.toggle("is-swipe-right", stampAlpha > 0.05);
      cardEl.classList.remove("is-swipe-left");
      saveStampEl.classList.toggle("is-armed", vis.armed);
      skipStampEl.classList.remove("is-armed");
    }

    if (vis.armed && !armedDetent) {
      armedDetent = true;
      AudioFX.playTick(1.16);
      Haptics.tick();
    } else if (!vis.armed && armedDetent) {
      armedDetent = false;
    }
  }

  /** @param {PointerEvent} e */
  function finishDrag(e) {
    if (!dragActive) return;
    if (activePointerId >= 0 && e.pointerId !== undefined && e.pointerId !== activePointerId) {
      return;
    }
    const wasLockedH = dragLock === "h";
    dragActive = false;
    dragLock = null;
    activePointerId = -1;

    try {
      if (e.pointerId !== undefined && cardEl.hasPointerCapture?.(e.pointerId)) {
        cardEl.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore already released pointer capture
    }

    if (e.type === "pointercancel" || e.type === "lostpointercapture") {
      resetVisuals();
      return;
    }

    if (isDisposed || isCommitting) return;

    const elapsed = Math.max(16, nowMs() - startTs);
    const vx = dx / elapsed;
    const action = classifySurpriseSwipeRelease(
      dx,
      vx,
      wasLockedH,
      SURPRISE_SWIPE_THRESHOLD_PX,
      SURPRISE_FLICK_VELOCITY_PX_MS
    );

    if (action === "left") commitSwipe("left");
    else if (action === "right") commitSwipe("right");
    else if (action === "tap") onTap();
    else resetVisuals();
  }

  /** @param {KeyboardEvent} e */
  function handleCardKeyDown(e) {
    if (isDisposed || isCommitting || isControlTarget(e.target)) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onTap();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      commitSwipe("left");
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      commitSwipe("right");
    }
  }

  /** @param {KeyboardEvent} e */
  function handleDocumentKeyDown(e) {
    if (isDisposed || isCommitting || !cardEl.isConnected) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target === cardEl || isControlTarget(e.target)) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      commitSwipe("left");
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      commitSwipe("right");
    }
  }

  cardEl.addEventListener("pointerdown", handlePointerDown);
  cardEl.addEventListener("pointermove", handlePointerMove);
  cardEl.addEventListener("pointerup", finishDrag);
  cardEl.addEventListener("pointercancel", finishDrag);
  cardEl.addEventListener("lostpointercapture", finishDrag);
  cardEl.addEventListener("keydown", handleCardKeyDown);
  document.addEventListener("keydown", handleDocumentKeyDown);

  return {
    cancelPendingThrow,
    triggerSwipeLeft: () => commitSwipe("left"),
    triggerSwipeRight: () => commitSwipe("right"),
    isCommitting: () => isCommitting,
    isDisposed: () => isDisposed,
    dispose() {
      isDisposed = true;
      cancelPendingThrow();
      cardEl.removeEventListener("pointerdown", handlePointerDown);
      cardEl.removeEventListener("pointermove", handlePointerMove);
      cardEl.removeEventListener("pointerup", finishDrag);
      cardEl.removeEventListener("pointercancel", finishDrag);
      cardEl.removeEventListener("lostpointercapture", finishDrag);
      cardEl.removeEventListener("keydown", handleCardKeyDown);
      document.removeEventListener("keydown", handleDocumentKeyDown);
    }
  };
}
