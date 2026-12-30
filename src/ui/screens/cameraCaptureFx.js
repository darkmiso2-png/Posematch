import { computeShutterRingProgress } from "../../core/cameraHudLogic.js";
import { AUTO_SHUTTER_HOLD_MS } from "../../core/constants.js";
import { getState } from "../../state/store.js";
import { createCameraBurstRing } from "./cameraBurstRing.js";
import { isCameraControlTarget } from "./cameraDockHelpers.js";
import { createViewportPointerBinder } from "./cameraPointerBinder.js";
import { createCameraShotFlight } from "./cameraShotFlight.js";

const SHUTTER_RING_RADIUS = 33;
const TAP_MAX_DIST = 8;

/**
 * Контроллер дуги удержания 0.8s, 3-сегментного кольца серии, полёта снимка в миниатюру и Focus Mode.
 * @param {{
 *   screenRoot: HTMLElement,
 *   viewportBox: HTMLElement,
 *   btnShutter: HTMLButtonElement,
 *   ringProgress: SVGCircleElement,
 *   btnGallery: HTMLButtonElement,
 *   isDockOpen?: () => boolean,
 *   onFocusModeChange?: (active: boolean) => void
 * }} options
 */
export function createCameraCaptureFx(options) {
  const { screenRoot, viewportBox, btnShutter, ringProgress, btnGallery, isDockOpen } = options;

  let focusMode = false;
  let lastHoldKey = "";
  /** @type {{ sx: number, sy: number, dx: number, dy: number } | null} */
  let tapStart = null;

  const shotFlight = createCameraShotFlight({ viewportBox, btnGallery });
  const burstRing = createCameraBurstRing(btnShutter);

  /**
   * Управляет дугой удержания 0.8s вокруг затвора.
   * Активна строго в `auto`/`burst` при состоянии `locked`.
   * @param {{
   *   holdMs: number,
   *   trackingState: import("../../core/types.js").CameraTrackingState,
   *   captureMode: import("../../core/types.js").CaptureMode,
   *   hasCameraError: boolean
   * }} p
   */
  function updateHoldArc(p) {
    const allowedMode = p.captureMode === "auto" || p.captureMode === "burst";
    const active = !p.hasCameraError && allowedMode && p.trackingState === "locked" && p.holdMs > 0;
    const ring = computeShutterRingProgress(
      active ? p.holdMs : 0,
      AUTO_SHUTTER_HOLD_MS,
      SHUTTER_RING_RADIUS
    );
    const dashOffset = `${ring.dashOffset.toFixed(2)}`;
    const stroke = active ? "#34D399" : "";
    const isVisible = active && ring.progress > 0.02;
    const key = `${dashOffset}|${stroke}|${+isVisible}`;
    if (key === lastHoldKey) return;
    lastHoldKey = key;
    ringProgress.style.strokeDashoffset = dashOffset;
    ringProgress.style.stroke = stroke;
    btnShutter.classList.toggle("is-holding", isVisible);
    btnShutter.classList.toggle("is-locking", isVisible);
  }

  /** @param {boolean} next */
  function setFocusMode(next) {
    const resolved = Boolean(next);
    if (focusMode === resolved) return;
    focusMode = resolved;
    screenRoot.classList.toggle("cam-focus-mode", focusMode);
    options.onFocusModeChange?.(focusMode);
  }

  /** @param {PointerEvent} e */
  function handlePointerDown(e) {
    const st = getState();
    if (
      isDockOpen?.() ||
      Boolean(st.runtime.cameraError) ||
      (typeof e.button === "number" && e.button > 0) ||
      isCameraControlTarget(e.target)
    ) {
      tapStart = null;
      return;
    }
    tapStart = {
      sx: Number(e.clientX || 0),
      sy: Number(e.clientY || 0),
      dx: 0,
      dy: 0
    };
  }

  /** @param {PointerEvent} e */
  function handlePointerMove(e) {
    if (!tapStart) return;
    tapStart.dx = Number(e.clientX || 0) - tapStart.sx;
    tapStart.dy = Number(e.clientY || 0) - tapStart.sy;
  }

  function handlePointerUp() {
    const cur = tapStart;
    tapStart = null;
    if (!cur || isDockOpen?.()) return;
    const st = getState();
    if (st.runtime.cameraError) return;
    if (Math.hypot(cur.dx, cur.dy) < TAP_MAX_DIST) {
      setFocusMode(!focusMode);
    }
  }

  function handlePointerCancel() {
    tapStart = null;
  }

  const pointerBinder = createViewportPointerBinder(viewportBox, [
    ["pointerdown", handlePointerDown],
    ["pointermove", handlePointerMove],
    ["pointerup", handlePointerUp],
    ["pointercancel", handlePointerCancel]
  ]);
  pointerBinder.setBound(true);

  return {
    updateHoldArc,
    syncGalleryThumb: shotFlight.syncGalleryThumb,
    triggerShotFlight: shotFlight.triggerShotFlight,
    setBurstRingState: burstRing.setState,
    setBurstThumbCount: shotFlight.setBurstThumbCount,
    setFocusMode,
    ensureListeners: () => pointerBinder.setBound(true),
    isFocusMode: () => focusMode,
    getActiveFlyCount: shotFlight.getActiveFlyCount,
    cleanup() {
      tapStart = null;
      setFocusMode(false);
      shotFlight.cleanup();
      burstRing.cleanup();
      lastHoldKey = "";
      updateHoldArc({
        holdMs: 0,
        trackingState: "free",
        captureMode: "manual",
        hasCameraError: false
      });
      pointerBinder.setBound(false);
    }
  };
}
