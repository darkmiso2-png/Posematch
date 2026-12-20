/**
 * Контроллер pointer-, window- и кнопочных взаимодействий для Pre-Crop и сплиттера коллажей.
 * Выделено из `preCropOverlay.js` для соблюдения бюджета строк.
 */
import {
  computeCropPixelRect,
  createFullCropRect,
  fitAspectCropRect,
  getCollageCells,
  resizeCropRectByCorner
} from "../core/preCropLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { syncPreCropFrames, togglePreCropPointerCapture } from "./preCropDomSync.js";

/**
 * @typedef {{
 *   open: boolean,
 *   sessionSeq: number,
 *   busy: boolean,
 *   loaded: import("../services/imageFileService.js").LoadedImageResult | null,
 *   mode: "crop" | "splitter",
 *   ratioId: import("../core/preCropLogic.js").PreCropRatioId,
 *   cropRect: import("../core/preCropLogic.js").NormCropRect,
 *   cropTouched: boolean,
 *   grid: import("../core/preCropLogic.js").CollageLayoutId,
 *   defGrid: import("../core/preCropLogic.js").CollageLayoutId,
 *   seamX: number,
 *   seamY: number,
 *   defSX: number,
 *   defSY: number,
 *   excluded: Set<number>,
 *   errMsg: string,
 *   dragging: boolean,
 *   corner: import("../core/preCropLogic.js").CropCornerId | null,
 *   handleEl: HTMLElement | null,
 *   pointerId: number | null,
 *   winBound: boolean,
 *   ro: ResizeObserver | null
 * }} PreCropInternalState
 */

/**
 * Привязывает обработчики жестов, кнопок, ResizeObserver и window-слушателей Pre-Crop.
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
    if (st.handleEl) {
      st.handleEl.classList.remove("is-active");
      togglePreCropPointerCapture(st.handleEl, st.pointerId, false);
    }
    Object.assign(st, { corner: null, handleEl: null, pointerId: null });
    if (st.dragging) ((st.dragging = false), (dom.sizePill.hidden = true));
  }

  const onWinUp = () => st.corner && (releasePointer(), render());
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
      if (st.busy || st.mode !== "crop" || !c) return;
      const pe = /** @type {PointerEvent} */ (ev);
      ev.preventDefault?.();
      const pid = typeof pe.pointerId === "number" ? pe.pointerId : null;
      Object.assign(st, { corner: c, handleEl: btn, pointerId: pid, dragging: true });
      btn.classList.add("is-active");
      togglePreCropPointerCapture(btn, pid, true);
      snapFx();
      render();
    });
  }

  dom.stage.addEventListener("pointermove", (ev) => {
    const pe = /** @type {PointerEvent} */ (ev);
    if (!st.corner || !st.open || (st.pointerId !== null && pe.pointerId !== st.pointerId)) return;
    const box = dom.photoFrame.getBoundingClientRect?.();
    if (!box || !box.width || !box.height) return;
    st.cropRect = resizeCropRectByCorner(
      st.cropRect,
      st.corner,
      (pe.clientX - box.left) / box.width,
      (pe.clientY - box.top) / box.height,
      { ratioId: st.ratioId, imgAspect: getDims().aspect, minNorm: 0.04 }
    );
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
        cropTouched: r !== "free"
      });
      clearAlerts();
      snapFx();
      render();
    });
  }

  for (const b of dom.gridButtons) {
    b.addEventListener("click", () => {
      const next = /** @type {import("../core/preCropLogic.js").CollageLayoutId} */ (
        b.dataset.grid || "2x2"
      );
      if (st.busy || next === st.grid) return;
      Object.assign(st, { grid: next, seamX: 0.5, seamY: 0.5 });
      st.excluded.clear();
      clearAlerts();
      snapFx();
      render();
    });
  }

  for (const tab of dom.modeTabs) {
    tab.addEventListener("click", () => {
      const next = tab.dataset.precropMode === "splitter" ? "splitter" : "crop";
      if (st.busy || next === st.mode) return;
      releasePointer();
      st.mode = next;
      clearAlerts();
      AudioFX.tabClick(1.04);
      Haptics.tick();
      render();
      syncPreCropFrames(dom, getDims().aspect);
    });
  }

  dom.resetBtn.addEventListener("click", () => {
    if (st.busy || dom.resetBtn.disabled) return;
    clearAlerts();
    if (st.mode === "splitter") {
      const cells = getCollageCells(st.grid, st.seamX, st.seamY);
      const active = cells.filter((c) => !st.excluded.has(c.num)).length;
      st.excluded.clear();
      if (active > 0) {
        Object.assign(st, { grid: st.defGrid, seamX: st.defSX, seamY: st.defSY });
      }
    } else {
      Object.assign(st, { ratioId: "free", cropRect: createFullCropRect(), cropTouched: false });
    }
    AudioFX.softDismiss();
    Haptics.tick();
    render();
  });

  dom.backBtn.addEventListener("click", () => !st.busy && (close(true), callbacks.onBack?.()));

  dom.ctaBtn.addEventListener("click", () => {
    if (st.busy || !st.open || !st.loaded) return;
    clearAlerts();
    const rects =
      st.mode === "crop"
        ? computeCropPixelRect(st.cropRect, getDims().nw, getDims().nh).tooSmall
          ? []
          : [{ ...st.cropRect }]
        : getCollageCells(st.grid, st.seamX, st.seamY)
            .filter((c) => !st.excluded.has(c.num))
            .map(({ x, y, w, h }) => ({ x, y, w, h }));
    if (!rects.length) return (errFx(), render());
    AudioFX.playTick(1.06);
    Haptics.tap();
    void callbacks.onConfirm({
      loaded: st.loaded,
      mode: st.mode,
      rects,
      sessionSeq: st.sessionSeq
    });
  });

  return { releasePointer, setWinListeners };
}
