/**
 * Полноэкранный darkroom-контроллер Pre-Crop одной позы (`z-index: 54`).
 */
import { t } from "../core/i18n.js";
import { computeCropPixelRect, createFullCropRect, isFullCropRect } from "../core/preCropLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playApertureSnap, playErrorThud } from "../services/audioFxV13.js";
import { Haptics } from "../services/hapticsService.js";
import { getState } from "../state/store.js";
import { createImportAlertCard } from "./importAlertCard.js";
import { buildPreCropDom } from "./preCropDomBuilder.js";
import { syncPreCropCropDom, syncPreCropFrames } from "./preCropDomSync.js";
import { bindPreCropInteractions } from "./preCropInteractions.js";

/**
 * @typedef {{ loaded: import("../services/imageFileService.js").LoadedImageResult }} PreCropOpenInput
 * @typedef {{ loaded: import("../services/imageFileService.js").LoadedImageResult, rect: import("../core/preCropLogic.js").NormCropRect, sessionSeq: number }} PreCropConfirmPayload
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
    ratioId: "free",
    cropRect: createFullCropRect(),
    cropTouched: false,
    whisperExpanded: false,
    errMsg: "",
    dragging: false,
    dragMode: null,
    corner: null,
    captureEl: null,
    pointerId: null,
    panStartX: 0,
    panStartY: 0,
    panStartRect: null,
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
    const { nw, nh } = getDims();
    syncPreCropCropDom(dom, {
      rect: st.cropRect,
      ratioId: st.ratioId,
      dragging: st.dragging,
      panning: st.dragMode === "pan",
      tooSmall: computeCropPixelRect(st.cropRect, nw, nh).tooSmall,
      resetDisabled: !st.cropTouched && st.ratioId === "free" && isFullCropRect(st.cropRect),
      busy: st.busy,
      errMsg: st.errMsg,
      whisperExpanded: st.whisperExpanded,
      lang: getState().settings.lang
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
    Object.assign(st, {
      sessionSeq: st.sessionSeq + 1,
      busy: false,
      loaded: input.loaded,
      ratioId: "free",
      cropRect: createFullCropRect(),
      cropTouched: false,
      whisperExpanded: false,
      open: true
    });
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
      const lang = getState().settings.lang;
      dom.quotaSlot.replaceChildren(
        createImportAlertCard({
          tone: "danger",
          title: t("imp.quotaTitle", lang),
          desc: t("imp.quotaDesc", lang),
          ...(openMy ? { actionLabel: t("imp.quotaOpenMine", lang), onAction: openMy } : {})
        })
      );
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
      ratioId: st.ratioId,
      cropRect: { ...st.cropRect }
    }),
    cleanup() {
      close(false);
      dom.destroyMascot();
    }
  };
}
