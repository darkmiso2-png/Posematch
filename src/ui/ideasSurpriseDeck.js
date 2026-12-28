import {
  SURPRISE_DRAG_FLICK_VELOCITY_PX_MS,
  SURPRISE_DRAG_THRESHOLD_PX,
  SURPRISE_TAP_SLOP_PX,
  classifySurpriseSwipeRelease,
  computeRecentFlickVelocity,
  computeSwipeVisuals
} from "../core/ideaSurpriseLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { surpriseCardFlick } from "../services/audioFxV13.js";
import { Haptics } from "../services/hapticsService.js";
import { createDeckVisualHelpers, isControlTarget } from "./ideasSurpriseDeckVisuals.js";

const DRAG_START_PX = 4;
const MAX_VELOCITY_SAMPLES = 8;
const THROW_DELAY_MS = 145;

/** @returns {number} */
const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/**
 * @typedef {Object} SurpriseDeckOptions
 * @property {HTMLElement} [stageEl]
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
 * Контроллер Tinder-колоды «Подкинь идею»: вся ширина сцены (`touch-action: none`),
 * 2D-следование, скорость флика за 85 мс и быстрый повторный сброс.
 * @param {SurpriseDeckOptions} options
 */
export function createSurpriseDeckController(options) {
  const {
    stageEl,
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

  const dragHost = stageEl || cardEl;
  const prefersReduced =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let isDisposed = false;
  let isCommitting = false;
  let dragActive = false;
  let hasDragged = false;
  let startedOnCard = false;
  let activePointerId = -1;
  let startX = 0;
  let startY = 0;
  let dx = 0;
  let dy = 0;
  let armedDetent = false;
  /** @type {Array<{ x: number, t: number }>} */
  let moveSamples = [];
  /** @type {number | null} */
  let throwTimerId = null;
  /** @type {"left" | "right" | null} */
  let pendingThrowDir = null;

  const { syncDirectionVisuals, resetVisuals, prepareThrowVisuals, applyDragTransform } =
    createDeckVisualHelpers({ dragHost, cardEl, nextCardEl, skipStampEl, saveStampEl });

  function clearThrowTimer() {
    if (throwTimerId !== null) window.clearTimeout(throwTimerId);
    throwTimerId = null;
  }

  function cancelPendingThrow() {
    clearThrowTimer();
    pendingThrowDir = null;
    isCommitting = false;
    dragActive = false;
    hasDragged = false;
    activePointerId = -1;
    moveSamples = [];
    cardEl.classList.remove("is-throwing-left", "is-throwing-right");
    resetVisuals();
  }

  function flushPendingThrow() {
    if (!isCommitting || !pendingThrowDir || isDisposed) return false;
    const dir = pendingThrowDir;
    clearThrowTimer();
    pendingThrowDir = null;
    isCommitting = false;
    if (dir === "left") onSwipeLeft();
    else onSwipeRight();
    return true;
  }

  /** @param {"left" | "right"} dir */
  function commitSwipe(dir) {
    if (isDisposed) return;
    if (isCommitting) {
      flushPendingThrow();
      return;
    }
    isCommitting = true;
    pendingThrowDir = dir;
    dragActive = false;
    hasDragged = false;
    activePointerId = -1;
    moveSamples = [];

    prepareThrowVisuals();

    if (dir === "left") {
      surpriseCardFlick(getFlickIndex ? getFlickIndex() : 0, true);
      onBeforeLeftThrow?.();
    } else {
      onBeforeRightThrow?.();
    }
    syncDirectionVisuals(dir, 1, true);
    cardEl.classList.add(dir === "left" ? "is-throwing-left" : "is-throwing-right");

    throwTimerId = window.setTimeout(
      () => {
        throwTimerId = null;
        const doneDir = pendingThrowDir || dir;
        pendingThrowDir = null;
        if (isDisposed) return;
        isCommitting = false;
        if (doneDir === "left") onSwipeLeft();
        else onSwipeRight();
      },
      prefersReduced ? 0 : THROW_DELAY_MS
    );
  }

  /** @param {PointerEvent} e */
  function handlePointerDown(e) {
    if (isDisposed || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (isCommitting) {
      flushPendingThrow();
      return;
    }
    const target = /** @type {Node | null} */ (e.target);
    startedOnCard = target === cardEl || Boolean(target && cardEl.contains?.(target));
    dragActive = true;
    hasDragged = false;
    activePointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    dx = 0;
    dy = 0;
    armedDetent = false;
    moveSamples = [{ x: e.clientX, t: nowMs() }];
    cardEl.classList.remove("is-nudging");
    try {
      dragHost.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore synthetic pointer capture failure
    }
  }

  /** @param {PointerEvent} e */
  function handlePointerMove(e) {
    if (!dragActive || isDisposed || isCommitting) return;
    if (activePointerId >= 0 && e.pointerId !== activePointerId) return;

    dx = e.clientX - startX;
    dy = e.clientY - startY;
    moveSamples.push({ x: e.clientX, t: nowMs() });
    if (moveSamples.length > MAX_VELOCITY_SAMPLES) moveSamples.shift();

    if (!hasDragged) {
      if (Math.hypot(dx, dy) < DRAG_START_PX) return;
      hasDragged = true;
      cardEl.classList.add("is-dragging");
      dragHost.classList.add("is-dragging");
      nextCardEl.classList.add("is-dragging");
    }

    e.preventDefault();

    const vis = computeSwipeVisuals(dx, SURPRISE_DRAG_THRESHOLD_PX);
    applyDragTransform(dx, dy, vis);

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
    const wasDragged = hasDragged;
    const onCard = startedOnCard;
    const samples = moveSamples;
    dragActive = false;
    hasDragged = false;
    activePointerId = -1;
    moveSamples = [];

    try {
      if (e.pointerId !== undefined && dragHost.hasPointerCapture?.(e.pointerId)) {
        dragHost.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore already released pointer capture
    }

    if (e.type === "pointercancel" || e.type === "lostpointercapture") {
      resetVisuals();
      return;
    }
    if (isDisposed || isCommitting) return;

    if (!wasDragged && Math.hypot(dx, dy) < SURPRISE_TAP_SLOP_PX) {
      resetVisuals();
      if (onCard) onTap();
      return;
    }

    const vx = computeRecentFlickVelocity(samples, nowMs());
    const action = classifySurpriseSwipeRelease(
      dx,
      vx,
      true,
      SURPRISE_DRAG_THRESHOLD_PX,
      SURPRISE_DRAG_FLICK_VELOCITY_PX_MS
    );
    if (action === "left") commitSwipe("left");
    else if (action === "right") commitSwipe("right");
    else resetVisuals();
  }

  /** @param {KeyboardEvent} e @param {boolean} allowEnter */
  function handleKey(e, allowEnter) {
    if (isDisposed || e.altKey || e.ctrlKey || e.metaKey || isControlTarget(e.target)) return;
    if (allowEnter && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      if (!isCommitting) onTap();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      commitSwipe(e.key === "ArrowLeft" ? "left" : "right");
    }
  }

  /** @param {KeyboardEvent} e */
  const handleCardKeyDown = (e) => handleKey(e, true);
  /** @param {KeyboardEvent} e */
  const handleDocumentKeyDown = (e) => {
    if (!cardEl.isConnected || e.target === cardEl) return;
    handleKey(e, false);
  };

  dragHost.addEventListener("pointerdown", handlePointerDown);
  dragHost.addEventListener("pointermove", handlePointerMove);
  dragHost.addEventListener("pointerup", finishDrag);
  dragHost.addEventListener("pointercancel", finishDrag);
  dragHost.addEventListener("lostpointercapture", finishDrag);
  cardEl.addEventListener("keydown", handleCardKeyDown);
  document.addEventListener("keydown", handleDocumentKeyDown);

  return {
    cancelPendingThrow,
    flushPendingThrow,
    triggerSwipeLeft: () => commitSwipe("left"),
    triggerSwipeRight: () => commitSwipe("right"),
    isCommitting: () => isCommitting,
    isDisposed: () => isDisposed,
    dispose() {
      isDisposed = true;
      cancelPendingThrow();
      dragHost.removeEventListener("pointerdown", handlePointerDown);
      dragHost.removeEventListener("pointermove", handlePointerMove);
      dragHost.removeEventListener("pointerup", finishDrag);
      dragHost.removeEventListener("pointercancel", finishDrag);
      dragHost.removeEventListener("lostpointercapture", finishDrag);
      cardEl.removeEventListener("keydown", handleCardKeyDown);
      document.removeEventListener("keydown", handleDocumentKeyDown);
    }
  };
}
