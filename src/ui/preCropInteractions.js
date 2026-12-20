/**
 * Контроллер pointer-, pan-, window- и кнопочных взаимодействий для Pre-Crop одной позы.
 */
import {
  computeCropPixelRect,
  createFullCropRect,
  fitAspectCropRect,
  panCropRect,
  resizeCropRectByCorner
} from "../core/preCropLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playMentorTip } from "../services/audioFxBasket2.js";
import { Haptics } from "../services/hapticsService.js";
import { syncPreCropFrames, togglePreCropPointerCapture } from "./preCropDomSync.js";

/**
 * @typedef {{
 *   open: boolean,
 *   sessionSeq: number,
 *   busy: boolean,
 *   loaded: import("../services/imageFileService.js").LoadedImageResult | null,
 *   ratioId: import("../core/preCropLogic.js").PreCropRatioId,
 *   cropRect: import("../core/preCropLogic.js").NormCropRect,
 *   cropTouched: boolean,
 *   whisperExpanded: boolean,
 *   errMsg: string,
 *   dragging: boolean,
 *   dragMode: "corner" | "pan" | null,
 *   corner: import("../core/preCropLogic.js").CropCornerId | null,
 *   captureEl: HTMLElement | null,
 *   pointerId: number | null,
 *   panStartX: number,
 *   panStartY: number,
 *   panStartRect: import("../core/preCropLogic.js").NormCropRect | null,
 *   winBound: boolean,
 *   ro: ResizeObserver | null
 * }} PreCropInternalState
 */

/**
 * Привязывает обработчики жестов (4 уголка + pan рамки), кнопок, ResizeObserver и window-слушателей Pre-Crop.
 * @param {{
 *   dom: import("./preCropDomBuilder.js").PreCropDom,
 *   st: PreCropInternalState,
 *   getDims: () => { nw: number, nh: number, aspect: number },
 *   clearAlerts: () => void,
 *   render: () => void,
 *   close: (explicit?: boolean) => void,
 *   callbacks: import("./preCropOverlay.js").PreCropOverlayCallbacks,
 *   snapFx: () => void,
 *   errFx: () => void
 * }} deps
 */
export function bindPreCropInteractions(deps) {
  const { dom, st, getDims, clearAlerts, render, close, callbacks, snapFx, errFx } = deps;

  function releasePointer() {
    if (st.captureEl) {
      st.captureEl.classList.remove("is-active", "is-panning");
      togglePreCropPointerCapture(st.captureEl, st.pointerId, false);
    }
    Object.assign(st, {
      dragMode: null,
      corner: null,
      captureEl: null,
      pointerId: null,
      panStartRect: null
    });
    if (st.dragging) ((st.dragging = false), (dom.sizePill.hidden = true));
  }

  const onWinUp = () => st.dragMode && (releasePointer(), render());
  const onWinResize = () => st.open && st.loaded && syncPreCropFrames(dom, getDims().aspect);
  /** @param {KeyboardEvent} ev */
  const onWinKeyDown = (ev) => {
    if (ev.key !== "Escape" || !st.open || st.busy) return;
    ev.preventDefault?.();
    close(true);
  };

  /** @param {boolean} bound */
  function setWinListeners(bound) {
    if (typeof window !== "undefined" && st.winBound !== bound) {
      const op = bound ? "addEventListener" : "removeEventListener";
      window[op]?.("pointerup", onWinUp);
      window[op]?.("pointercancel", onWinUp);
      window[op]?.("resize", onWinResize);
      window[op]?.("keydown", onWinKeyDown);
      st.winBound = bound;
    }
    if (bound && typeof ResizeObserver === "function" && !st.ro) {
      st.ro = new ResizeObserver(onWinResize);
      st.ro.observe(dom.stage);
    } else if (!bound) {
      st.ro?.disconnect();
      st.ro = null;
    }
  }

  for (const btn of dom.handleButtons) {
    btn.addEventListener("pointerdown", (ev) => {
      const c = /** @type {import("../core/preCropLogic.js").CropCornerId} */ (btn.dataset.corner);
      if (st.busy || !st.open || !c) return;
      const pe = /** @type {PointerEvent} */ (ev);
      ev.stopPropagation?.();
      ev.preventDefault?.();
      const pid = typeof pe.pointerId === "number" ? pe.pointerId : null;
      Object.assign(st, {
        dragMode: "corner",
        corner: c,
        captureEl: btn,
        pointerId: pid,
        dragging: true,
        panStartRect: null
      });
      btn.classList.add("is-active");
      togglePreCropPointerCapture(btn, pid, true);
      snapFx();
      render();
    });
  }

  dom.handlesWrap.addEventListener("pointerdown", (ev) => {
    if (st.busy || !st.open) return;
    const target = /** @type {HTMLElement | null} */ (ev.target);
    if (target && target !== dom.handlesWrap && target.classList?.contains("precrop-handle")) {
      return;
    }
    const pe = /** @type {PointerEvent} */ (ev);
    ev.preventDefault?.();
    const pid = typeof pe.pointerId === "number" ? pe.pointerId : null;
    Object.assign(st, {
      dragMode: "pan",
      corner: null,
      captureEl: dom.handlesWrap,
      pointerId: pid,
      dragging: true,
      panStartX: pe.clientX ?? 0,
      panStartY: pe.clientY ?? 0,
      panStartRect: { ...st.cropRect }
    });
    dom.handlesWrap.classList.add("is-panning");
    togglePreCropPointerCapture(dom.handlesWrap, pid, true);
    snapFx();
    render();
  });

  dom.stage.addEventListener("pointermove", (ev) => {
    const pe = /** @type {PointerEvent} */ (ev);
    if (!st.dragMode || !st.open || (st.pointerId !== null && pe.pointerId !== st.pointerId)) {
      return;
    }
    const box = dom.photoFrame.getBoundingClientRect?.();
    if (!box || !box.width || !box.height) return;
    if (st.dragMode === "corner" && st.corner) {
      st.cropRect = resizeCropRectByCorner(
        st.cropRect,
        st.corner,
        (pe.clientX - box.left) / box.width,
        (pe.clientY - box.top) / box.height,
        { ratioId: st.ratioId, imgAspect: getDims().aspect, minNorm: 0.04 }
      );
    } else if (st.dragMode === "pan" && st.panStartRect) {
      st.cropRect = panCropRect(
        st.panStartRect,
        (pe.clientX - st.panStartX) / box.width,
        (pe.clientY - st.panStartY) / box.height
      );
    }
    st.cropTouched = true;
    clearAlerts();
    render();
  });

  for (const b of dom.ratioButtons) {
    b.addEventListener("click", () => {
      if (st.busy) return;
      const r = /** @type {import("../core/preCropLogic.js").PreCropRatioId} */ (
        b.dataset.ratio || "free"
      );
      Object.assign(st, {
        ratioId: r,
        cropRect: fitAspectCropRect(getDims().aspect, r),
        cropTouched: r !== "free",
        whisperExpanded: false
      });
      clearAlerts();
      snapFx();
      render();
    });
  }

  dom.pozyWhisperBtn.addEventListener("click", () => {
    if (st.busy || !st.open) return;
    st.whisperExpanded = !st.whisperExpanded;
    playMentorTip(true);
    Haptics.tick();
    render();
  });

  dom.resetBtn.addEventListener("click", () => {
    if (st.busy || dom.resetBtn.disabled) return;
    clearAlerts();
    Object.assign(st, {
      ratioId: "free",
      cropRect: createFullCropRect(),
      cropTouched: false,
      whisperExpanded: false
    });
    AudioFX.softDismiss();
    Haptics.tick();
    render();
  });

  dom.backBtn.addEventListener("click", () => !st.busy && (close(true), callbacks.onBack?.()));

  dom.ctaBtn.addEventListener("click", () => {
    if (st.busy || !st.open || !st.loaded) return;
    clearAlerts();
    if (computeCropPixelRect(st.cropRect, getDims().nw, getDims().nh).tooSmall) {
      errFx();
      render();
      return;
    }
    AudioFX.playTick(1.06);
    Haptics.tap();
    void callbacks.onConfirm({
      loaded: st.loaded,
      rect: { ...st.cropRect },
      sessionSeq: st.sessionSeq
    });
  });

  return { releasePointer, setWinListeners };
}
