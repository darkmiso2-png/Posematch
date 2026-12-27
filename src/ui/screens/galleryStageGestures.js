const XRAY_HOLD_MS = 180;
const CLICK_SUPPRESS_FALLBACK_MS = 400;
const TAP_DEDUP_WINDOW_MS = 150;
const IGNORED_STAGE_TARGETS =
  ".gal-stage-tools, #gal-ref-pip, .gal-xray-joint-hit, .gal-xray-whisper, #gal-unrecognized-pill";

/**
 * Подключает Hold-to-X-Ray, шторку 50/50, тап по сцене и горизонтальный свайп кадров на сцене Галереи.
 * @param {HTMLElement} stage
 * @param {HTMLElement} stageInner
 * @param {{
 *   isBlocked: () => boolean,
 *   isSplitActive?: () => boolean,
 *   onSplitDrag?: (ratio: number) => void,
 *   canXrayHold: () => boolean,
 *   getSwipeBounds: () => { index: number, total: number },
 *   onHoldStart: () => void,
 *   onHoldEnd: () => void,
 *   onTap?: () => void,
 *   onStepShot: (delta: -1 | 1) => void
 * }} handlers
 * @returns {{ reset: () => void }}
 */
export function bindGalleryStageGestures(stage, stageInner, handlers) {
  /** @type {{ pointerId: number, startX: number, startY: number | null, dx: number, dist: number, swiping: boolean, splitDragging: boolean, movedBeyondTap: boolean, downAt: number, xrayHoldTriggered: boolean, longHoldFired: boolean } | null} */
  let gesture = null;
  /** @type {number | null} */
  let holdTimerId = null;
  /** @type {number | null} */
  let suppressClickTimerId = null;
  let suppressNextClick = false;
  let lastPointerTapAt = -1;

  /** @param {number | null} id @returns {null} */
  const clearTimer = (id) => {
    if (id !== null) window.clearTimeout(id);
    return null;
  };

  function clearSuppressClick() {
    suppressNextClick = false;
    suppressClickTimerId = clearTimer(suppressClickTimerId);
  }

  function armSuppressNextClick() {
    clearSuppressClick();
    suppressNextClick = true;
    suppressClickTimerId = window.setTimeout(clearSuppressClick, CLICK_SUPPRESS_FALLBACK_MS);
  }

  function resetVisual() {
    stage.classList.remove("is-swiping");
    stageInner.style.transform = "";
    stageInner.style.opacity = "";
  }

  /** @param {PointerEvent} e */
  function onDown(e) {
    if (handlers.isBlocked() || (e.pointerType === "mouse" && e.button !== 0)) return;
    const target = /** @type {Element | null} */ (e.target);
    if (target?.closest?.(IGNORED_STAGE_TARGETS)) return;
    holdTimerId = clearTimer(holdTimerId);
    clearSuppressClick();
    lastPointerTapAt = -1;
    const isSplit = Boolean(handlers.isSplitActive?.());
    const canHold = !isSplit && handlers.canXrayHold();
    const pointerId = e.pointerId;
    const startY = typeof e.clientY === "number" ? e.clientY : null;
    gesture = {
      pointerId,
      startX: e.clientX,
      startY,
      dx: 0,
      dist: 0,
      swiping: false,
      splitDragging: isSplit,
      movedBeyondTap: false,
      downAt: Date.now(),
      xrayHoldTriggered: false,
      longHoldFired: false
    };
    if (canHold) {
      holdTimerId = window.setTimeout(() => {
        holdTimerId = null;
        if (
          gesture?.pointerId === pointerId &&
          !gesture.movedBeyondTap &&
          !gesture.swiping &&
          !handlers.isBlocked() &&
          handlers.canXrayHold()
        ) {
          gesture.xrayHoldTriggered = true;
          gesture.longHoldFired = true;
          handlers.onHoldStart();
        }
      }, XRAY_HOLD_MS);
    }
    resetVisual();
    try {
      stage.setPointerCapture(pointerId);
    } catch {
      // ignore when pointer capture is unavailable (e.g., jsdom)
    }
  }

  /** @param {PointerEvent} e */
  function onMove(e) {
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    const dx = e.clientX - gesture.startX;
    const dy =
      typeof e.clientY === "number" && gesture.startY !== null ? e.clientY - gesture.startY : 0;
    const dist = Math.hypot(dx, dy);
    gesture.dx = dx;
    gesture.dist = dist;

    if (gesture.splitDragging) {
      if (Math.abs(dx) >= 6) {
        gesture.movedBeyondTap = true;
        e.preventDefault?.();
        const rect = stage.getBoundingClientRect?.();
        if (rect && rect.width > 0) {
          handlers.onSplitDrag?.((e.clientX - rect.left) / rect.width);
        }
      }
      return;
    }

    if (dist > 10) {
      gesture.movedBeyondTap = true;
      holdTimerId = clearTimer(holdTimerId);
      if (gesture.xrayHoldTriggered) {
        gesture.xrayHoldTriggered = false;
        handlers.onHoldEnd();
      }
    }
    if (Math.abs(dx) > 15) {
      gesture.swiping = true;
      const { index, total } = handlers.getSwipeBounds();
      const canMove = (dx > 0 && index > 0) || (dx < 0 && index >= 0 && index < total - 1);
      const clamped = Math.max(-130, Math.min(130, dx * (canMove ? 0.46 : 0.16)));
      stage.classList.add("is-swiping");
      stageInner.style.transform = `translate3d(${clamped}px, 0, 0)`;
      stageInner.style.opacity = String(Math.max(0.74, 1 - Math.abs(clamped) / 360));
    }
  }

  /** @param {number | undefined} pointerId */
  function releaseCaptureSafe(pointerId) {
    if (typeof pointerId !== "number") return;
    try {
      if (stage.hasPointerCapture?.(pointerId)) {
        stage.releasePointerCapture?.(pointerId);
      }
    } catch {
      // ignore when pointer capture is unavailable (e.g., jsdom)
    }
  }

  /**
   * @param {PointerEvent | undefined} e
   * @param {boolean} allowSwitch
   */
  function finish(e, allowSwitch) {
    const g = gesture;
    if (e && g && g.pointerId !== e.pointerId) return;
    holdTimerId = clearTimer(holdTimerId);
    gesture = null;
    releaseCaptureSafe(g?.pointerId);
    if (g?.xrayHoldTriggered) {
      handlers.onHoldEnd();
    }
    resetVisual();
    if (!g || !allowSwitch) return;
    if (g.splitDragging) {
      if (g.movedBeyondTap) armSuppressNextClick();
      return;
    }

    if (g.swiping && Math.abs(g.dx) >= 42) {
      const { index, total } = handlers.getSwipeBounds();
      if (g.dx < 0 && index >= 0 && index < total - 1) handlers.onStepShot(1);
      else if (g.dx > 0 && index > 0) handlers.onStepShot(-1);
      armSuppressNextClick();
      return;
    }

    if (g.xrayHoldTriggered || g.longHoldFired) {
      armSuppressNextClick();
      return;
    }
    if (g.swiping || g.movedBeyondTap) {
      armSuppressNextClick();
      return;
    }
    if (g.dist <= 10) {
      lastPointerTapAt = Date.now();
      handlers.onTap?.();
    }
  }

  /** @param {MouseEvent} e */
  function onClick(e) {
    if (suppressNextClick) {
      e.stopPropagation();
      clearSuppressClick();
      return;
    }
    if (lastPointerTapAt >= 0 && Date.now() - lastPointerTapAt < TAP_DEDUP_WINDOW_MS) {
      lastPointerTapAt = -1;
      return;
    }
    lastPointerTapAt = -1;
    const target = /** @type {Element | null} */ (e.target);
    if (!target?.closest?.(IGNORED_STAGE_TARGETS) && !handlers.isBlocked()) {
      handlers.onTap?.();
    }
  }

  stage.addEventListener("pointerdown", onDown);
  stage.addEventListener("pointermove", onMove);
  stage.addEventListener("pointerup", (e) => finish(e, true));
  stage.addEventListener("pointercancel", (e) => finish(e, false));
  stage.addEventListener("click", onClick);
  stage.addEventListener("contextmenu", (e) => e.preventDefault());

  return {
    reset() {
      const pid = gesture?.pointerId;
      holdTimerId = clearTimer(holdTimerId);
      clearSuppressClick();
      lastPointerTapAt = -1;
      gesture = null;
      releaseCaptureSafe(pid);
      resetVisual();
    }
  };
}
