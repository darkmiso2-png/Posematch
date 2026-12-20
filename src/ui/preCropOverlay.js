/**
 * Полноэкранный darkroom-контроллер `[0.12]` Pre-Crop + сплиттер коллажей `AI-35` (`z-index: 54`).
 */
import {
  computeCropPixelRect,
  createFullCropRect,
  getCollageCells,
  isFullCropRect
} from "../core/preCropLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playApertureSnap, playErrorThud } from "../services/audioFxV13.js";
import { Haptics } from "../services/hapticsService.js";
import { createQuotaAlertCard } from "./importAlertCard.js";
import { buildPreCropDom } from "./preCropDomBuilder.js";
import { syncPreCropCropDom, syncPreCropFrames, syncPreCropSplitterDom } from "./preCropDomSync.js";
import { bindPreCropInteractions } from "./preCropInteractions.js";

/**
 * @typedef {{ loaded: import("../services/imageFileService.js").LoadedImageResult, detection?: import("../core/preCropLogic.js").CollageDetectionResult | null, initialMode?: "crop" | "splitter" }} PreCropOpenInput
 * @typedef {{ loaded: import("../services/imageFileService.js").LoadedImageResult, mode: "crop" | "splitter", rects: import("../core/preCropLogic.js").NormCropRect[], sessionSeq: number }} PreCropConfirmPayload
 * @typedef {{ onConfirm: (payload: PreCropConfirmPayload) => Promise<void> | void, onBack?: () => void, onOpenMyPoses?: () => void, onVisibilityChange?: (visible: boolean) => void }} PreCropOverlayCallbacks
 */

/** @param {HTMLElement} container @param {PreCropOverlayCallbacks} callbacks */
export function createPreCropOverlay(container, callbacks) {
  const dom = buildPreCropDom(container);
  /** @type {import("./preCropInteractions.js").PreCropInternalState} */
  const st = {
    open: false,
    sessionSeq: 0,
    busy: false,
    loaded: null,
    mode: "crop",
    ratioId: "free",
    cropRect: createFullCropRect(),
    cropTouched: false,
    grid: "2x2",
    defGrid: "2x2",
    seamX: 0.5,
    seamY: 0.5,
    defSX: 0.5,
    defSY: 0.5,
    excluded: new Set(),
    errMsg: "",
    dragging: false,
    corner: null,
    handleEl: null,
    pointerId: null,
    winBound: false,
    ro: null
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
      resetDisabled:
        active === cells.length &&
        st.grid === st.defGrid &&
        st.seamX === st.defSX &&
        st.seamY === st.defSY,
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

  const interactions = bindPreCropInteractions({
    dom,
    st,
    getDims,
    clearAlerts,
    render,
    close,
    callbacks,
    snapFx,
    errFx
  });

  /** @param {PreCropOpenInput} input */
  function open(input) {
    interactions.releasePointer();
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
    interactions.setWinListeners(true);
    render();
    syncPreCropFrames(dom, getDims().aspect);
    callbacks.onVisibilityChange?.(true);
  }

  /** @param {boolean} [explicit] */
  function close(explicit = false) {
    interactions.releasePointer();
    interactions.setWinListeners(false);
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
