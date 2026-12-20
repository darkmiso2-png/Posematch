/** Горизонтальный свайп по видоискателю с pointerCapture и живым превью соседней позы. */
import { getState } from "../../state/store.js";
import { isCameraControlTarget } from "./cameraDockHelpers.js";
import { createViewportPointerBinder } from "./cameraPointerBinder.js";
import { createCameraSeriesPeek } from "./cameraSeriesPeek.js";

const SWIPE_MIN_X = 52;
const SWIPE_CAPTURE_PX = 8;

/**
 * Контроллер горизонтального свайпа очереди поз (4 pointer-слушателя на `viewportBox`).
 * @param {{
 *   viewportBox: HTMLElement,
 *   canSwipe: (state?: import("../../core/types.js").AppState) => boolean,
 *   isDockOpen?: () => boolean,
 *   onStep: (dir: 1 | -1) => void
 * }} options
 */
export function createCameraSeriesSwipe(options) {
  const { viewportBox, canSwipe, isDockOpen, onStep } = options;
  const peek = createCameraSeriesPeek(viewportBox);
  /** @type {{ sx: number, sy: number, dx: number, dy: number, pointerId: number | null, captured: boolean } | null} */
  let swipeDrag = null;

  /** @param {number | null} pointerId */
  function releaseCaptureSafe(pointerId) {
    if (pointerId === null || typeof viewportBox.releasePointerCapture !== "function") return;
    try {
      viewportBox.releasePointerCapture(pointerId);
    } catch {
      /* ignore if capture was not active */
    }
  }

  /** @param {PointerEvent} e */
  function handlePointerDown(e) {
    if (isDockOpen?.() || !canSwipe()) return;
    if (typeof e.button === "number" && e.button > 0) return;
    if (isCameraControlTarget(e.target)) return;
    swipeDrag = {
      sx: Number(e.clientX || 0),
      sy: Number(e.clientY || 0),
      dx: 0,
      dy: 0,
      pointerId: typeof e.pointerId === "number" ? e.pointerId : null,
      captured: false
    };
  }

  /** @param {PointerEvent} e */
  function handlePointerMove(e) {
    if (!swipeDrag) return;
    if (
      swipeDrag.pointerId !== null &&
      typeof e.pointerId === "number" &&
      e.pointerId !== swipeDrag.pointerId
    ) {
      return;
    }
    swipeDrag.dx = Number(e.clientX || 0) - swipeDrag.sx;
    swipeDrag.dy = Number(e.clientY || 0) - swipeDrag.sy;
    const absX = Math.abs(swipeDrag.dx);
    const absY = Math.abs(swipeDrag.dy);
    if (
      !swipeDrag.captured &&
      swipeDrag.pointerId !== null &&
      absX > SWIPE_CAPTURE_PX &&
      absX > absY &&
      typeof viewportBox.setPointerCapture === "function"
    ) {
      swipeDrag.captured = true;
      try {
        viewportBox.setPointerCapture(swipeDrag.pointerId);
      } catch {
        /* ignore unsupported pointer capture */
      }
    }
    peek.update(swipeDrag.dx, swipeDrag.dy, getState());
  }

  /** @param {PointerEvent} e */
  function handlePointerUp(e) {
    const cur = swipeDrag;
    if (!cur) return;
    if (
      cur.pointerId !== null &&
      typeof e?.pointerId === "number" &&
      e.pointerId !== cur.pointerId
    ) {
      return;
    }
    swipeDrag = null;
    if (cur.captured) releaseCaptureSafe(cur.pointerId);
    peek.reset();
    if (isDockOpen?.() || !canSwipe()) return;
    const absX = Math.abs(cur.dx);
    const absY = Math.abs(cur.dy);
    if (absX >= SWIPE_MIN_X && absX > absY * 1.15) {
      onStep(cur.dx < 0 ? 1 : -1);
    }
  }

  /** @param {PointerEvent} e */
  function handlePointerCancel(e) {
    const cur = swipeDrag;
    if (!cur) return;
    if (
      cur.pointerId !== null &&
      typeof e?.pointerId === "number" &&
      e.pointerId !== cur.pointerId
    ) {
      return;
    }
    swipeDrag = null;
    if (cur.captured) releaseCaptureSafe(cur.pointerId);
    peek.reset();
  }

  const pointerBinder = createViewportPointerBinder(viewportBox, [
    ["pointerdown", handlePointerDown],
    ["pointermove", handlePointerMove],
    ["pointerup", handlePointerUp],
    ["pointercancel", handlePointerCancel]
  ]);
  pointerBinder.setBound(true);

  /** @param {import("../../core/types.js").AppState} [state] */
  function syncSwipeable(state = getState()) {
    pointerBinder.setBound(true);
    const swipeable = canSwipe(state) && !isDockOpen?.();
    viewportBox.classList.toggle("is-series-swipeable", swipeable);
  }

  return {
    syncSwipeable,
    resetPeek: () => peek.reset(),
    cleanup() {
      if (swipeDrag?.captured) releaseCaptureSafe(swipeDrag.pointerId);
      swipeDrag = null;
      peek.cleanup();
      viewportBox.classList.remove("is-series-swipeable");
      pointerBinder.setBound(false);
    }
  };
}
