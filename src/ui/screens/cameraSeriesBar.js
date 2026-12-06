import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, setPoseQueueIndex } from "../../state/store.js";
import { createCameraSeriesPeek } from "./cameraSeriesPeek.js";

const SWIPE_MIN_X = 52;
const SWIPE_CAPTURE_PX = 8;

/**
 * Безопасный обход предков без опоры на `Element.closest` (совместимость с DOM-моками).
 * @param {EventTarget | null} target
 * @returns {boolean}
 */
function isInteractiveControlTarget(target) {
  let cur = /** @type {any} */ (target);
  while (cur && typeof cur === "object") {
    const tag = String(cur.tagName || "").toUpperCase();
    if (tag === "BUTTON" || tag === "INPUT" || tag === "SELECT" || tag === "A") return true;
    const role = typeof cur.getAttribute === "function" ? cur.getAttribute("role") : null;
    if (role === "button" || role === "slider" || role === "radio" || role === "tab") return true;
    const cls = cur.classList;
    if (
      cls?.contains?.("cam-top") ||
      cls?.contains?.("cam-bottom") ||
      cls?.contains?.("morph-dock-wrap") ||
      cls?.contains?.("cam-queue-pill-wrap") ||
      cls?.contains?.("cam-denied-overlay") ||
      cls?.contains?.("cam-nopose-stage") ||
      cls?.contains?.("cam-nopose-card") ||
      cls?.contains?.("countdown-overlay")
    ) {
      return true;
    }
    cur = cur.parentElement || null;
  }
  return false;
}

/**
 * Находит `.app-shell` предка без опоры на `Element.closest` (совместимость с DOM-моками).
 * @param {HTMLElement | undefined} root
 * @returns {HTMLElement | null}
 */
function resolveAppShell(root) {
  let cur = /** @type {any} */ (root || null);
  while (cur && typeof cur === "object") {
    if (cur.classList?.contains?.("app-shell")) return cur;
    cur = cur.parentElement || null;
  }
  return null;
}

/**
 * Плашка серий `1 / N` и горизонтальный свайп по видоискателю с живым превью.
 * @param {{
 *   screenRoot?: HTMLElement,
 *   viewportBox: HTMLElement,
 *   bottomEl: HTMLElement,
 *   dockEl: HTMLElement,
 *   isDockOpen?: () => boolean,
 *   onStepPose?: (nextIndex: number, dir: 1 | -1) => void,
 *   onInteraction?: () => void
 * }} options
 */
export function createCameraSeriesBar(options) {
  const { screenRoot, viewportBox, bottomEl, dockEl, isDockOpen, onStepPose, onInteraction } =
    options;

  const wrap = document.createElement("div");
  wrap.id = "cam-series-bar";
  wrap.className = "cam-queue-pill-wrap cam-dimmable";
  wrap.hidden = true;
  bottomEl.insertBefore(wrap, dockEl);

  const peek = createCameraSeriesPeek(viewportBox);
  let renderedKey = "";
  /** @type {{ sx: number, sy: number, dx: number, dy: number, pointerId: number | null, captured: boolean } | null} */
  let swipeDrag = null;

  /** @param {import("../../core/types.js").AppState} [st] */
  function canSwipe(st = getState()) {
    return Boolean(
      st.activeReference &&
      !st.runtime.cameraError &&
      !st.runtime.isRecordingPose &&
      Array.isArray(st.poseQueue) &&
      st.poseQueue.length >= 2
    );
  }

  /** @param {1 | -1} dir */
  function stepQueue(dir) {
    const st = getState();
    if (!canSwipe(st)) return false;
    const len = st.poseQueue.length;
    const curIdx = Math.max(0, Math.min(len - 1, st.poseQueueIndex));
    const nextIdx = curIdx + dir;
    if (nextIdx < 0 || nextIdx >= len) return false;
    AudioFX.playTick();
    Haptics.tick();
    onInteraction?.();
    setPoseQueueIndex(nextIdx);
    onStepPose?.(nextIdx, dir);
    return true;
  }

  /**
   * @param {string} cls
   * @param {string} text
   * @param {boolean} [ariaHidden]
   */
  function makeSpan(cls, text, ariaHidden = false) {
    const el = document.createElement("span");
    el.className = cls;
    el.textContent = text;
    if (ariaHidden) el.setAttribute("aria-hidden", "true");
    return el;
  }

  /** @param {boolean} active */
  function syncSeriesBarClasses(active) {
    screenRoot?.classList.toggle("has-series-bar", active);
    resolveAppShell(screenRoot || viewportBox)?.classList.toggle("has-series-bar", active);
  }

  /** @param {import("../../core/types.js").AppState} [state] */
  function syncSwipeable(state = getState()) {
    const swipeable = canSwipe(state) && !isDockOpen?.();
    viewportBox.classList.toggle("is-series-swipeable", swipeable);
  }

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    const show = Boolean(
      state.activeReference &&
      !state.runtime.cameraError &&
      Array.isArray(state.poseQueue) &&
      state.poseQueue.length >= 2
    );
    wrap.hidden = !show;
    syncSeriesBarClasses(show);
    syncSwipeable(state);
    if (!show) {
      peek.reset();
      if (renderedKey) {
        renderedKey = "";
        wrap.replaceChildren();
      }
      return;
    }

    const len = state.poseQueue.length;
    const idx = Math.max(0, Math.min(len - 1, state.poseQueueIndex));
    const mode = idx <= 0 ? "first" : idx >= len - 1 ? "last" : "mid";
    const key = `${idx}:${len}:${mode}`;
    if (key === renderedKey) return;
    renderedKey = key;

    if (mode === "first") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cam-queue-pill cam-queue-pill--single clear-glass";
      btn.setAttribute("aria-label", `Поза 1 из ${len}. Следующая поза`);
      btn.append(
        makeSpan("queue-pill-count tabnum", `1 / ${len}`),
        makeSpan("queue-pill-sep", "·", true),
        makeSpan("queue-pill-next", "Дальше"),
        makeSpan("queue-pill-arrow", "›", true)
      );
      btn.addEventListener("click", () => {
        stepQueue(1);
      });
      wrap.replaceChildren(btn);
      return;
    }

    if (mode === "last") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cam-queue-pill cam-queue-pill--single clear-glass";
      btn.setAttribute("aria-label", `Поза ${len} из ${len}. Вернуться к предыдущей`);
      btn.append(
        makeSpan("queue-pill-arrow", "‹", true),
        makeSpan("queue-pill-count tabnum", `${len} / ${len}`)
      );
      btn.addEventListener("click", () => {
        stepQueue(-1);
      });
      wrap.replaceChildren(btn);
      return;
    }

    const pill = document.createElement("div");
    pill.className = "cam-queue-pill cam-queue-pill--dual clear-glass";
    pill.setAttribute("role", "group");
    pill.setAttribute("aria-label", `Поза ${idx + 1} из ${len}`);

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "queue-pill-side";
    prevBtn.setAttribute("aria-label", "Предыдущая поза");
    prevBtn.textContent = "‹";
    prevBtn.addEventListener("click", () => {
      stepQueue(-1);
    });

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "queue-pill-side";
    nextBtn.setAttribute("aria-label", "Следующая поза");
    nextBtn.textContent = "›";
    nextBtn.addEventListener("click", () => {
      stepQueue(1);
    });

    pill.append(prevBtn, makeSpan("queue-pill-count tabnum", `${idx + 1} / ${len}`), nextBtn);
    wrap.replaceChildren(pill);
  }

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
    if (isInteractiveControlTarget(e.target)) return;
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
      const dir = cur.dx < 0 ? 1 : -1;
      stepQueue(dir);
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

  viewportBox.addEventListener("pointerdown", handlePointerDown);
  viewportBox.addEventListener("pointermove", handlePointerMove);
  viewportBox.addEventListener("pointerup", handlePointerUp);
  viewportBox.addEventListener("pointercancel", handlePointerCancel);

  return {
    el: wrap,
    render,
    stepQueue,
    syncSwipeable,
    /** @param {boolean} _hidden - BUG-48: серия остаётся видимой, тост поднимается выше */
    setToastHidden(_hidden) {
      wrap.classList.remove("is-toast-hidden");
      wrap.removeAttribute("aria-hidden");
    },
    cleanup() {
      swipeDrag = null;
      peek.cleanup();
      syncSeriesBarClasses(false);
      viewportBox.classList.remove("is-series-swipeable");
      viewportBox.removeEventListener("pointerdown", handlePointerDown);
      viewportBox.removeEventListener("pointermove", handlePointerMove);
      viewportBox.removeEventListener("pointerup", handlePointerUp);
      viewportBox.removeEventListener("pointercancel", handlePointerCancel);
    }
  };
}
