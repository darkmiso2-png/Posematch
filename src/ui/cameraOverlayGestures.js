import {
  OVERLAY_SCALE_MAX,
  OVERLAY_SCALE_MIN,
  clampOverlayOffsetToStage
} from "../core/overlayTransformLogic.js";
import { clamp } from "../core/poseMath.js";
import { getState, setOverlayTransform } from "../state/store.js";

const CTRL_CLASSES = [
  "cam-top",
  "cam-bottom",
  "morph-dock-wrap",
  "cam-queue-pill-wrap",
  "cam-denied-overlay",
  "cam-nopose-stage",
  "cam-nopose-card",
  "countdown-overlay"
];

/** @param {EventTarget | null} target @returns {boolean} */
function isControlTarget(target) {
  let cur = /** @type {any} */ (target);
  while (cur && typeof cur === "object") {
    const tag = String(cur.tagName || "").toUpperCase();
    if (tag === "BUTTON" || tag === "INPUT" || tag === "SELECT" || tag === "A") return true;
    const role = typeof cur.getAttribute === "function" ? cur.getAttribute("role") : null;
    if (role === "button" || role === "slider" || role === "radio" || role === "tab") return true;
    if (CTRL_CLASSES.some((c) => cur.classList?.contains?.(c))) return true;
    cur = cur.parentElement || null;
  }
  return false;
}

/**
 * Контроллер pointer-жестов «Вид → Подгонка»: drag, pinch-to-zoom и подсказка «Тяни кадр».
 * @param {{ viewportBox: HTMLElement, isAdjustActive: () => boolean }} options
 */
export function createCameraOverlayGestures(options) {
  const { viewportBox, isAdjustActive } = options;

  const hintEl = document.createElement("div");
  hintEl.id = "cam-drag-hint";
  hintEl.className = "drag-center-hint";
  hintEl.setAttribute("aria-hidden", "true");
  const hintText = document.createElement("span");
  hintText.textContent = "Тяни кадр";
  hintEl.appendChild(hintText);
  viewportBox.appendChild(hintEl);

  /** @type {Map<number, { x: number, y: number }>} */
  const pointers = new Map();
  let listenersBound = false;
  let isDragging = false;
  let hasDragged = false;
  let startX = 0;
  let startY = 0;
  let baseX = 0;
  let baseY = 0;
  let pinchDist = 0;
  let pinchScale = 1;

  function getStageSize() {
    if (typeof viewportBox.getBoundingClientRect === "function") {
      const r = viewportBox.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) return { w: r.width, h: r.height };
    }
    return { w: viewportBox.clientWidth || 0, h: viewportBox.clientHeight || 0 };
  }

  function syncHint() {
    const st = getState();
    const on = Boolean(isAdjustActive() && st.activeReference && !st.runtime.cameraError);
    if (on && !listenersBound) bindListeners();
    hintEl.classList.toggle("is-show", on && !isDragging && !hasDragged);
    viewportBox.classList.toggle("is-adjust-active", on);
  }

  /** @param {number} nextScale */
  function applyScaleWithReclamp(nextScale) {
    const cur = getState().overlayTransform;
    const { w, h } = getStageSize();
    const c = clampOverlayOffsetToStage(cur.offsetX, cur.offsetY, w, h, nextScale);
    setOverlayTransform({ scale: nextScale, offsetX: c.offsetX, offsetY: c.offsetY });
  }

  function resetDragHint() {
    hasDragged = false;
    syncHint();
  }

  /** @param {PointerEvent} e */
  function onDown(e) {
    if (!isAdjustActive() || !getState().activeReference || getState().runtime.cameraError) return;
    if ((typeof e.button === "number" && e.button > 0) || isControlTarget(e.target)) return;
    const pid = typeof e.pointerId === "number" ? e.pointerId : 1;
    try {
      viewportBox.setPointerCapture?.(pid);
    } catch {
      // Синтетические pointer-события в jsdom/тестовых моках могут не иметь активного pointerId
    }
    const x = Number(e.clientX || 0);
    const y = Number(e.clientY || 0);
    pointers.set(pid, { x, y });
    const t = getState().overlayTransform;
    if (pointers.size === 1) {
      isDragging = true;
      startX = x;
      startY = y;
      baseX = t.offsetX;
      baseY = t.offsetY;
    } else if (pointers.size === 2) {
      const [p1, p2] = Array.from(pointers.values());
      pinchDist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      pinchScale = t.scale;
    }
    syncHint();
  }

  /** @param {PointerEvent} e */
  function onMove(e) {
    const pid = typeof e.pointerId === "number" ? e.pointerId : 1;
    if (!pointers.has(pid) || !isAdjustActive()) return;
    const x = Number(e.clientX || 0);
    const y = Number(e.clientY || 0);
    pointers.set(pid, { x, y });
    const t = getState().overlayTransform;
    const { w, h } = getStageSize();
    if (pointers.size >= 2 && pinchDist > 0) {
      const [p1, p2] = Array.from(pointers.values());
      const ratio = Math.hypot(p2.x - p1.x, p2.y - p1.y) / pinchDist;
      const s =
        Math.round(clamp(pinchScale * ratio, OVERLAY_SCALE_MIN, OVERLAY_SCALE_MAX) * 100) / 100;
      const c = clampOverlayOffsetToStage(t.offsetX, t.offsetY, w, h, s);
      hasDragged = true;
      setOverlayTransform({ scale: s, offsetX: c.offsetX, offsetY: c.offsetY });
      syncHint();
      return;
    }
    if (isDragging && pointers.size === 1) {
      const dx = x - startX;
      const dy = y - startY;
      if (Math.hypot(dx, dy) > 2) hasDragged = true;
      const c = clampOverlayOffsetToStage(baseX + dx, baseY + dy, w, h, t.scale);
      setOverlayTransform({ offsetX: c.offsetX, offsetY: c.offsetY });
      syncHint();
    }
  }

  /** @param {PointerEvent} e */
  function onUp(e) {
    const pid = typeof e.pointerId === "number" ? e.pointerId : 1;
    try {
      if (viewportBox.hasPointerCapture?.(pid)) {
        viewportBox.releasePointerCapture?.(pid);
      }
    } catch {
      // Игнорируем ошибку releasePointerCapture на синтетических событиях
    }
    pointers.delete(pid);
    if (pointers.size < 2) pinchDist = 0;
    if (pointers.size === 1) {
      const [rem] = Array.from(pointers.values());
      const t = getState().overlayTransform;
      startX = rem.x;
      startY = rem.y;
      baseX = t.offsetX;
      baseY = t.offsetY;
    } else if (pointers.size === 0) {
      isDragging = false;
    }
    syncHint();
  }

  function bindListeners() {
    if (listenersBound) return;
    listenersBound = true;
    viewportBox.addEventListener("pointerdown", onDown);
    viewportBox.addEventListener("pointermove", onMove);
    viewportBox.addEventListener("pointerup", onUp);
    viewportBox.addEventListener("pointercancel", onUp);
  }

  bindListeners();

  return {
    el: hintEl,
    syncHint,
    applyScaleWithReclamp,
    resetDragHint,
    cleanup() {
      for (const pid of pointers.keys()) {
        try {
          if (viewportBox.hasPointerCapture?.(pid)) {
            viewportBox.releasePointerCapture?.(pid);
          }
        } catch {
          // noop
        }
      }
      pointers.clear();
      isDragging = false;
      hasDragged = false;
      pinchDist = 0;
      hintEl.classList.remove("is-show");
      viewportBox.classList.remove("is-adjust-active");
      if (listenersBound) {
        listenersBound = false;
        viewportBox.removeEventListener("pointerdown", onDown);
        viewportBox.removeEventListener("pointermove", onMove);
        viewportBox.removeEventListener("pointerup", onUp);
        viewportBox.removeEventListener("pointercancel", onUp);
      }
    }
  };
}
