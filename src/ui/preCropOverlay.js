/**
 * Полноэкранный darkroom-контроллер `[0.12]` Pre-Crop + сплиттер коллажей `AI-35` (`z-index: 54`).
 */
import {
  computeCropPixelRect,
  createFullCropRect,
  fitAspectCropRect,
  getCollageCells,
  isFullCropRect,
  resizeCropRectByCorner
} from "../core/preCropLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playApertureSnap, playErrorThud } from "../services/audioFxV13.js";
import { Haptics } from "../services/hapticsService.js";
import { createQuotaAlertCard } from "./importAlertCard.js";
import {
  buildPreCropDom,
  syncPreCropCropDom,
  syncPreCropFrames,
  syncPreCropSplitterDom,
  togglePreCropPointerCapture
} from "./preCropDomBuilder.js";

/**
 * @typedef {{ loaded: import("../services/imageFileService.js").LoadedImageResult, detection?: import("../core/preCropLogic.js").CollageDetectionResult | null, initialMode?: "crop" | "splitter" }} PreCropOpenInput
 * @typedef {{ loaded: import("../services/imageFileService.js").LoadedImageResult, mode: "crop" | "splitter", rects: import("../core/preCropLogic.js").NormCropRect[], sessionSeq: number }} PreCropConfirmPayload
 * @typedef {{ onConfirm: (payload: PreCropConfirmPayload) => Promise<void> | void, onBack?: () => void, onOpenMyPoses?: () => void, onVisibilityChange?: (visible: boolean) => void }} PreCropOverlayCallbacks
 */

/** @param {HTMLElement} container @param {PreCropOverlayCallbacks} callbacks */
export function createPreCropOverlay(container, callbacks) {
  const dom = buildPreCropDom(container);
  const st = {
    open: false,
    sessionSeq: 0,
    busy: false,
    loaded: /** @type {import("../services/imageFileService.js").LoadedImageResult | null} */ (
      null
    ),
    mode: /** @type {"crop" | "splitter"} */ ("crop"),
    ratioId: /** @type {import("../core/preCropLogic.js").PreCropRatioId} */ ("free"),
    cropRect: createFullCropRect(),
    cropTouched: false,
    grid: /** @type {import("../core/preCropLogic.js").CollageLayoutId} */ ("2x2"),
    defGrid: /** @type {import("../core/preCropLogic.js").CollageLayoutId} */ ("2x2"),
    seamX: 0.5,
    seamY: 0.5,
    defSX: 0.5,
    defSY: 0.5,
    excluded: /** @type {Set<number>} */ (new Set()),
    errMsg: "",
    dragging: false,
    corner: /** @type {import("../core/preCropLogic.js").CropCornerId | null} */ (null),
    handleEl: /** @type {HTMLElement | null} */ (null),
    pointerId: /** @type {number | null} */ (null),
    winBound: false,
    ro: /** @type {ResizeObserver | null} */ (null)
  };

  const snapFx = () => (playApertureSnap(true), Haptics.tick());
  const errFx = () => (playErrorThud(true), Haptics.tick());
  const clearAlerts = () => {
    st.errMsg = "";
    dom.quotaSlot.hidden = true;
    dom.quotaSlot.replaceChildren();
  };
  const getDims = () => {
    const img = st.loaded?.img;
    const nw = st.loaded?.width || img?.naturalWidth || img?.width || 480;
    const nh = st.loaded?.height || img?.naturalHeight || img?.height || 640;
    return {
      nw,
      nh,
      aspect: st.loaded?.aspect && st.loaded.aspect > 0 ? st.loaded.aspect : nw / nh
    };
  };

  function releasePointer() {
    if (st.handleEl) {
      st.handleEl.classList.remove("is-active");
      togglePreCropPointerCapture(st.handleEl, st.pointerId, false);
    }
    Object.assign(st, { corner: null, handleEl: null, pointerId: null });
    if (st.dragging) ((st.dragging = false), (dom.sizePill.hidden = true));
  }

  function render() {
    if (!st.open || !st.loaded) return;
    const isSplit = st.mode === "splitter";
    dom.modeTrack.style.setProperty("--seg-index", isSplit ? "1" : "0");
    dom.modeTabs.forEach((t) => {
      const act = t.dataset.precropMode === st.mode;
      t.classList.toggle("is-active", act);
      t.setAttribute("aria-selected", String(act));
    });
    [dom.ratioBar.hidden, dom.gridBar.hidden] = [isSplit, !isSplit];
    [dom.cropView.hidden, dom.splitterWrap.hidden] = [isSplit, !isSplit];
    if (!isSplit) {
      const { nw, nh } = getDims();
      return syncPreCropCropDom(dom, {
        rect: st.cropRect,
        ratioId: st.ratioId,
        dragging: st.dragging,
        tooSmall: computeCropPixelRect(st.cropRect, nw, nh).tooSmall,
        resetDisabled: !st.cropTouched && st.ratioId === "free" && isFullCropRect(st.cropRect),
        busy: st.busy,
        errMsg: st.errMsg
      });
    }
    const cells = getCollageCells(st.grid, st.seamX, st.seamY);
    const active = cells.filter((c) => !st.excluded.has(c.num)).length;
    syncPreCropSplitterDom(dom, {
      photoSrc: st.loaded.dataUrl,
      layout: st.grid,
      cells,
      excluded: st.excluded,
      seamX: st.seamX,
      seamY: st.seamY,
      resetDisabled: active === cells.length && st.grid === st.defGrid && st.seamX === st.defSX,
      busy: st.busy,
      errMsg: st.errMsg,
      onToggleCell: (num) => {
        if (st.busy) return;
        clearAlerts();
        const on = st.excluded.has(num);
        if (on) st.excluded.delete(num);
        else st.excluded.add(num);
        AudioFX.toggleSwitch(on);
        Haptics.tick();
        render();
      }
    });
  }

  const onWinUp = () => st.corner && (releasePointer(), render());
  const onWinResize = () => st.open && st.loaded && syncPreCropFrames(dom, getDims().aspect);
  function setWinListeners(/** @type {boolean} */ bound) {
    if (typeof window !== "undefined" && st.winBound !== bound) {
      const op = bound ? "addEventListener" : "removeEventListener";
      window[op]?.("pointerup", onWinUp);
      window[op]?.("pointercancel", onWinUp);
      window[op]?.("resize", onWinResize);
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
      st.excluded.clear();
      Object.assign(st, { grid: st.defGrid, seamX: st.defSX, seamY: st.defSY });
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
    AudioFX.opticalDroplet(true);
    Haptics.tap();
    void callbacks.onConfirm({
      loaded: st.loaded,
      mode: st.mode,
      rects,
      sessionSeq: st.sessionSeq
    });
  });

  /** @param {PreCropOpenInput} input */
  function open(input) {
    releasePointer();
    const det = input.detection || null;
    const dg = det?.isCollage && det.layout ? det.layout : "2x2";
    const [dx, dy] = [det?.isCollage ? det.seamX : 0.5, det?.isCollage ? det.seamY : 0.5];
    Object.assign(st, {
      sessionSeq: st.sessionSeq + 1,
      busy: false,
      loaded: input.loaded,
      defGrid: dg,
      defSX: dx,
      defSY: dy,
      grid: dg,
      seamX: dx,
      seamY: dy,
      mode: input.initialMode || (det?.isCollage ? "splitter" : "crop"),
      ratioId: "free",
      cropRect: createFullCropRect(),
      cropTouched: false,
      open: true
    });
    st.excluded.clear();
    clearAlerts();
    dom.photoImg.src = input.loaded.dataUrl;
    dom.screen.hidden = false;
    setWinListeners(true);
    syncPreCropFrames(dom, getDims().aspect);
    render();
    callbacks.onVisibilityChange?.(true);
  }

  /** @param {boolean} [explicit] */
  function close(explicit = false) {
    releasePointer();
    setWinListeners(false);
    const wasOpen = st.open;
    Object.assign(st, { sessionSeq: st.sessionSeq + 1, busy: false, open: false, loaded: null });
    clearAlerts();
    dom.inlineErr.hidden = true;
    dom.splitterGrid.replaceChildren();
    dom.photoImg.src = "";
    dom.screen.hidden = true;
    if (explicit && wasOpen) (AudioFX.softDismiss(), Haptics.tick());
    if (wasOpen) callbacks.onVisibilityChange?.(false);
  }

  return {
    open,
    close,
    showQuotaError() {
      if (!st.open) return;
      st.busy = false;
      const openMy = callbacks.onOpenMyPoses
        ? () => (close(false), callbacks.onOpenMyPoses?.())
        : null;
      dom.quotaSlot.replaceChildren(createQuotaAlertCard(openMy));
      dom.quotaSlot.hidden = false;
      errFx();
      render();
    },
    showInlineError: (/** @type {string} */ msg) => {
      st.busy = false;
      if (st.open) ((st.errMsg = msg), errFx(), render());
    },
    setBusy: (/** @type {boolean} */ next) => {
      st.busy = Boolean(next);
      if (st.open) render();
    },
    isOpen: () => st.open,
    getSessionSeq: () => st.sessionSeq,
    getStateSnapshot: () => ({
      open: st.open,
      mode: st.mode,
      ratioId: st.ratioId,
      cropRect: { ...st.cropRect },
      gridLayout: st.grid,
      excludedCells: [...st.excluded]
    }),
    cleanup: () => close(false)
  };
}
