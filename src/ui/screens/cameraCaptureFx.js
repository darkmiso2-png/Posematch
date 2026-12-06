import { computeShutterRingProgress } from "../../core/cameraHudLogic.js";
import { AUTO_SHUTTER_HOLD_MS } from "../../core/constants.js";
import { getShotImageSrc } from "../../core/galleryLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState } from "../../state/store.js";
import { createUiIcon } from "../uiIcons.js";

const SHUTTER_RING_RADIUS = 33;
const MAX_ACTIVE_FLIGHTS = 3;
const FLY_DURATION_MS = 430;
const FLY_IMAGE_READY_TIMEOUT_MS = 220;
const LANDING_MS = 335;
const POP_DURATION_MS = 440;
const TAP_MAX_DIST = 8;
const CONTROL_CLASSES = [
  "cam-top",
  "cam-bottom",
  "morph-dock-wrap",
  "cam-queue-pill-wrap",
  "cam-denied-overlay",
  "cam-nopose-stage",
  "cam-nopose-card",
  "countdown-overlay"
];

/** @param {any} node */
function removeDomNode(node) {
  if (!node) return;
  if (typeof node.remove === "function") {
    node.remove();
  } else if (node.parentElement && Array.isArray(node.parentElement.children)) {
    node.parentElement.children = node.parentElement.children.filter((c) => c !== node);
    node.parentElement = null;
  }
}

/**
 * Безопасный обход предков без опоры на `Element.closest` (совместимость с DOM-моками).
 * @param {EventTarget | null} target
 * @returns {boolean}
 */
function isControlTarget(target) {
  let cur = /** @type {any} */ (target);
  while (cur && typeof cur === "object") {
    const tag = String(cur.tagName || "").toUpperCase();
    if (tag === "BUTTON" || tag === "INPUT" || tag === "SELECT" || tag === "A") return true;
    const role = typeof cur.getAttribute === "function" ? cur.getAttribute("role") : null;
    if (role === "button" || role === "slider" || role === "radio" || role === "tab") return true;
    if (CONTROL_CLASSES.some((c) => cur.classList?.contains?.(c))) return true;
    cur = cur.parentElement || null;
  }
  return false;
}

/**
 * @param {HTMLElement} el
 * @returns {{ left: number, top: number, width: number, height: number } | null}
 */
function safeRect(el) {
  if (typeof el.getBoundingClientRect !== "function") return null;
  const r = el.getBoundingClientRect();
  if (!r || !Number.isFinite(r.width) || !Number.isFinite(r.height)) return null;
  return r;
}

/**
 * Контроллер дуги удержания 0.8s, полёта снимка в миниатюру, прыжка миниатюры и Focus Mode.
 * @param {{
 *   screenRoot: HTMLElement,
 *   viewportBox: HTMLElement,
 *   btnShutter: HTMLButtonElement,
 *   ringProgress: SVGCircleElement,
 *   btnGallery: HTMLButtonElement,
 *   isDockOpen?: () => boolean
 * }} options
 */
export function createCameraCaptureFx(options) {
  const { screenRoot, viewportBox, btnShutter, ringProgress, btnGallery, isDockOpen } = options;

  let focusMode = false;
  let flightSeq = 0;
  let flyGen = 0;
  let renderedThumbKey = "";
  /** @type {Set<ReturnType<typeof setTimeout>>} */
  const flyTimers = new Set();
  /** @type {HTMLElement[]} */
  const activeFlyNodes = [];
  /** @type {ReturnType<typeof setTimeout> | null} */
  let catchTimer = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let popClearTimer = null;
  /** @type {{ sx: number, sy: number, dx: number, dy: number } | null} */
  let tapStart = null;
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
    ringProgress.style.strokeDashoffset = `${ring.dashOffset.toFixed(2)}`;
    ringProgress.style.stroke = active ? "#34D399" : "";
    const isVisible = active && ring.progress > 0.02;
    btnShutter.classList.toggle("is-holding", isVisible);
    btnShutter.classList.toggle("is-locking", isVisible);
  }

  /** @param {boolean} next */
  function setFocusMode(next) {
    const resolved = Boolean(next);
    if (focusMode === resolved) return;
    focusMode = resolved;
    screenRoot.classList.toggle("cam-focus-mode", focusMode);
  }

  /** @param {import("../../core/types.js").CapturedShot[]} shots */
  function syncGalleryThumb(shots) {
    const count = Array.isArray(shots) ? shots.length : 0;
    const latest = count > 0 ? shots[0] : null;
    const src = latest ? getShotImageSrc(latest) : "";
    const key = `${count}:${latest?.id || ""}:${src}`;
    if (key === renderedThumbKey) return;
    renderedThumbKey = key;

    if (!latest || !src) {
      btnGallery.replaceChildren(createUiIcon("gallery", 18, 1.9));
      btnGallery.setAttribute("aria-label", "Открыть галерею");
      return;
    }

    const img = document.createElement("img");
    img.className = "thumb-preview-img";
    img.src = src;
    img.alt = "";
    img.setAttribute("aria-hidden", "true");

    btnGallery.replaceChildren(img);
    btnGallery.setAttribute("aria-label", `Открыть галерею (${count})`);
  }

  function clearActiveFlights() {
    flyGen += 1;
    for (const id of flyTimers) clearTimeout(id);
    flyTimers.clear();
    while (activeFlyNodes.length > 0) {
      removeDomNode(activeFlyNodes.pop());
    }
    if (catchTimer !== null) {
      clearTimeout(catchTimer);
      catchTimer = null;
    }
    if (popClearTimer !== null) {
      clearTimeout(popClearTimer);
      popClearTimer = null;
    }
    btnGallery.classList.remove("is-shot-pop-a", "is-shot-pop-b");
  }

  /** @param {HTMLImageElement} img @param {string} src @param {number} gen @param {() => void} onReady */
  function whenFlyImageReady(img, src, gen, onReady) {
    const hasDecode = typeof img.decode === "function";
    const hasComplete = typeof img.complete === "boolean";
    if (!hasDecode && !hasComplete) {
      img.src = src;
      onReady();
      return;
    }
    let settled = false;
    const done = () => {
      if (settled || gen !== flyGen) return;
      settled = true;
      clearTimeout(fallbackId);
      flyTimers.delete(fallbackId);
      onReady();
    };
    const fallbackId = setTimeout(done, FLY_IMAGE_READY_TIMEOUT_MS);
    flyTimers.add(fallbackId);
    img.addEventListener?.("error", done, { once: true });
    if (!hasDecode) img.addEventListener?.("load", done, { once: true });
    img.src = src;
    if (hasDecode) {
      try {
        Promise.resolve(img.decode()).then(done, done);
      } catch {
        done();
      }
    } else if (img.complete && img.naturalWidth > 0) {
      done();
    }
  }

  /**
   * Запускает анимацию полёта снимка в миниатюру Галереи после готовности кадра.
   * @param {import("../../core/types.js").CapturedShot | null} [shot]
   * @param {import("../../core/types.js").CapturedShot[]} [shots]
   */
  function triggerShotFlight(shot = null, shots = getState().shots) {
    syncGalleryThumb(shots);
    const gen = flyGen;
    const sRect = safeRect(viewportBox);
    const tRect = safeRect(btnGallery);
    const stageW = sRect && sRect.width > 0 ? sRect.width : 390;
    const stageH = sRect && sRect.height > 0 ? sRect.height : 844;
    const endX =
      sRect && tRect && sRect.width > 0 && tRect.width > 0
        ? tRect.left - sRect.left + tRect.width * 0.5
        : stageW - 55;
    const endY =
      sRect && tRect && sRect.height > 0 && tRect.height > 0
        ? tRect.top - sRect.top + tRect.height * 0.5
        : stageH - 68;
    const flyEl = document.createElement("div");
    flyEl.className = "cam-fly-shot";
    flyEl.setAttribute("aria-hidden", "true");
    flyEl.style.left = `${endX.toFixed(1)}px`;
    flyEl.style.top = `${endY.toFixed(1)}px`;
    flyEl.style.setProperty("--fly-dx", `${(stageW * 0.5 - endX).toFixed(1)}px`);
    flyEl.style.setProperty("--fly-dy", `${(stageH * 0.43 - endY).toFixed(1)}px`);

    const launchFly = () => {
      if (gen !== flyGen) return;
      flightSeq += 1;
      const parity = flightSeq % 2 === 1;
      while (activeFlyNodes.length >= MAX_ACTIVE_FLIGHTS) {
        removeDomNode(activeFlyNodes.shift());
      }
      viewportBox.appendChild(flyEl);
      activeFlyNodes.push(flyEl);

      const removeTimer = setTimeout(() => {
        flyTimers.delete(removeTimer);
        const idx = activeFlyNodes.indexOf(flyEl);
        if (idx >= 0) activeFlyNodes.splice(idx, 1);
        removeDomNode(flyEl);
      }, FLY_DURATION_MS);
      flyTimers.add(removeTimer);

      if (catchTimer !== null) clearTimeout(catchTimer);
      if (popClearTimer !== null) clearTimeout(popClearTimer);
      catchTimer = setTimeout(() => {
        catchTimer = null;
        AudioFX.photoLandDroplet(false);
        Haptics.tick();
        btnGallery.classList.remove("is-shot-pop-a", "is-shot-pop-b");
        btnGallery.classList.add(parity ? "is-shot-pop-a" : "is-shot-pop-b");
        popClearTimer = setTimeout(() => {
          popClearTimer = null;
          btnGallery.classList.remove("is-shot-pop-a", "is-shot-pop-b");
        }, POP_DURATION_MS);
      }, LANDING_MS);
    };

    const previewSrc = shot ? getShotImageSrc(shot) : "";
    if (!previewSrc) {
      launchFly();
      return;
    }
    const img = document.createElement("img");
    img.alt = "";
    img.decoding = "async";
    flyEl.appendChild(img);
    whenFlyImageReady(img, previewSrc, gen, launchFly);
  }

  /** @param {PointerEvent} e */
  function handlePointerDown(e) {
    const st = getState();
    if (
      isDockOpen?.() ||
      Boolean(st.runtime.cameraError) ||
      st.runtime.isRecordingPose ||
      (typeof e.button === "number" && e.button > 0) ||
      isControlTarget(e.target)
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
    if (st.runtime.cameraError || st.runtime.isRecordingPose) return;
    if (Math.hypot(cur.dx, cur.dy) < TAP_MAX_DIST) {
      setFocusMode(!focusMode);
    }
  }

  function handlePointerCancel() {
    tapStart = null;
  }

  viewportBox.addEventListener("pointerdown", handlePointerDown);
  viewportBox.addEventListener("pointermove", handlePointerMove);
  viewportBox.addEventListener("pointerup", handlePointerUp);
  viewportBox.addEventListener("pointercancel", handlePointerCancel);

  return {
    updateHoldArc,
    syncGalleryThumb,
    triggerShotFlight,
    setFocusMode,
    isFocusMode: () => focusMode,
    getActiveFlyCount: () => activeFlyNodes.length,
    cleanup() {
      tapStart = null;
      setFocusMode(false);
      clearActiveFlights();
      updateHoldArc({
        holdMs: 0,
        trackingState: "free",
        captureMode: "manual",
        hasCameraError: false
      });
      viewportBox.removeEventListener("pointerdown", handlePointerDown);
      viewportBox.removeEventListener("pointermove", handlePointerMove);
      viewportBox.removeEventListener("pointerup", handlePointerUp);
      viewportBox.removeEventListener("pointercancel", handlePointerCancel);
    }
  };
}
