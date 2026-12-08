import {
  computePortraitZoomOrigin,
  formatCalibrationHeaderSubtitle
} from "../../core/calibrationFramingLogic.js";
import {
  computeCalibrationCanvasSize,
  toggleJointVisibility
} from "../../core/calibrationLogic.js";
import {
  CALIBRATION_FRAMING_SELECTOR_OPTIONS,
  createCalibrationSnapshot,
  getCalibrationFramingDisplay,
  popCalibrationHistory,
  pushCalibrationHistory,
  resolveCalibrationFraming
} from "../../core/calibrationLoupeLogic.js";
import { resolvePoseFraming } from "../../core/poseCatalogLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState } from "../../state/store.js";
import { clearGhostSilhouetteCache } from "../ghostSilhouetteRenderer.js";
import { resolvePosePhotoSrc } from "../poseRefMedia.js";
import { createScreenNotice } from "../screenNotice.js";
import {
  readCalibrationCoatingPalette,
  renderCalibrationStageCanvas,
  updateCalibrationLoupeOverlay
} from "./calibrationCanvasRenderer.js";
import { CALIBRATION_LAYER_MODES, mountCalibrationScreenDom } from "./calibrationDomBuilder.js";
import { bindCalibrationScreenEvents } from "./calibrationScreenBindings.js";
import { renderHiddenJointChips } from "./calibrationViewHelpers.js";

/**
 * @typedef {Object} CalibrationScreenCallbacks
 * @property {(poseId: string) => void} [onOpenShareQr]
 */

/**
 * @param {string | undefined} style
 * @returns {import("./calibrationSilhouetteHelper.js").CalibrationLayerMode}
 */
function normalizeInitialLayerMode(style) {
  if (style === "outline" || style === "skeleton" || style === "ghost") return style;
  return "skeleton";
}

/**
 * Экран 2: Калибровка позы (Lens Coating Liquid Glass).
 * @param {HTMLElement} root
 * @param {CalibrationScreenCallbacks} [callbacks]
 * @returns {{ render: (state: import("../../core/types.js").AppState) => void, cleanup: () => void }}
 */
export function createCalibrationScreen(root, callbacks = {}) {
  const dom = mountCalibrationScreenDom(root);
  const ctx = dom.canvas.getContext("2d");
  const loupeCtx = dom.loupeCanvas.getContext("2d");

  /** @type {HTMLImageElement | null} */
  let loadedImg = null;
  let loadedSrc = "";
  let imageLoadSeq = 0;
  /** @type {import("../../core/types.js").PoseReference | null} */
  let activeDraftObj = null;
  let isMirrored = false;
  /** @type {import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection} */
  let currentFraming = "full";
  /** @type {import("./calibrationSilhouetteHelper.js").CalibrationLayerMode} */
  let currentLayerMode = "skeleton";
  /** @type {import("../../core/calibrationLoupeLogic.js").CalibrationHistoryEntry[]} */
  let historyStack = [];

  const { show: showNotice, clear: clearNotice } = createScreenNotice(root, "calib", {
    defaultTone: "error"
  });

  function syncUndoButton() {
    dom.undoBtn.disabled = historyStack.length === 0;
  }

  /** @returns {import("../../core/types.js").PoseFraming} */
  function getEffectiveFraming() {
    const draft = getState().draftCalibration;
    return resolveCalibrationFraming(currentFraming, draft?.landmarks, {
      aspect: draft?.aspect,
      worldLandmarks: draft?.worldLandmarks
    });
  }

  /** @param {import("../../core/types.js").PoseReference} draft */
  function pushHistory(draft) {
    historyStack = pushCalibrationHistory(
      historyStack,
      createCalibrationSnapshot(draft.landmarks, isMirrored)
    );
    syncUndoButton();
  }

  /** @param {import("../../core/calibrationLoupeLogic.js").CalibrationHistoryEntry} entry */
  function commitHistorySnapshot(entry) {
    historyStack = pushCalibrationHistory(historyStack, entry);
    syncUndoButton();
  }

  function popHistory() {
    const popped = popCalibrationHistory(historyStack);
    historyStack = popped.stack;
    return popped.entry;
  }

  function updateFramingUi() {
    const resolved = getEffectiveFraming();
    const display = getCalibrationFramingDisplay(currentFraming, resolved);
    const draft = getState().draftCalibration;
    for (const item of CALIBRATION_FRAMING_SELECTOR_OPTIONS) {
      const btn = dom.framingButtons[item.key];
      if (!btn) continue;
      const selected = item.key === currentFraming;
      btn.classList.toggle("is-active", selected);
      btn.setAttribute("aria-selected", String(selected));
    }
    const isCloseup = resolved === "closeup";
    dom.canvasSlotEl.classList.toggle("is-closeup-zoom", isCloseup);
    if (isCloseup) {
      const origin = computePortraitZoomOrigin(draft?.landmarks);
      dom.canvasSlotEl.style.transformOrigin = `${origin.xPct}% ${origin.yPct}%`;
    } else {
      dom.canvasSlotEl.style.transformOrigin = "";
    }
    dom.subtitleEl.textContent = formatCalibrationHeaderSubtitle(currentFraming, resolved);
    dom.framingHintEl.textContent = display.hint;
    const activeBtn = dom.framingButtons[currentFraming];
    if (activeBtn && activeBtn.offsetWidth > 0) {
      dom.framingThumbEl.style.width = `${activeBtn.offsetWidth}px`;
      dom.framingThumbEl.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
      dom.framingThumbEl.classList.add("is-ready");
    }
  }

  function updateLayerUi() {
    const activeIdx = Math.max(
      0,
      CALIBRATION_LAYER_MODES.findIndex(([key]) => key === currentLayerMode)
    );
    dom.layerDockEl.style.setProperty("--layer-idx", String(activeIdx));
    for (const [key] of CALIBRATION_LAYER_MODES) {
      const btn = dom.layerButtons[key];
      if (!btn) continue;
      const selected = key === currentLayerMode;
      btn.classList.toggle("is-active", selected);
      btn.setAttribute("aria-selected", String(selected));
    }
  }

  function hideLoupe() {
    dom.loupeEl.hidden = true;
    dom.stageEl.classList.remove("is-dragging");
  }

  function draw() {
    const draft = getState().draftCalibration;
    if (!draft) return;
    const activeJointIdx = gestures.getDraggedJointIndex();
    const effectiveFraming = getEffectiveFraming();
    if (currentFraming === "auto" && activeJointIdx < 0) {
      updateFramingUi();
    }
    dom.mirrorBtn.classList.toggle("is-active", isMirrored);
    dom.mirrorBtn.setAttribute("aria-pressed", String(isMirrored));
    syncUndoButton();
    const hiddenCount = renderHiddenJointChips(
      dom.hiddenChipsEl,
      dom.hiddenCountEl,
      dom.restoreAllBtn,
      draft.landmarks,
      effectiveFraming
    );
    const isCollapsed = hiddenCount === 0;
    dom.hiddenBoxEl.hidden = false;
    dom.hiddenBoxEl.classList.toggle("is-collapsed", isCollapsed);
    dom.hiddenBoxEl.setAttribute("aria-hidden", String(isCollapsed));
    if (effectiveFraming === "closeup" && activeJointIdx < 0) {
      const origin = computePortraitZoomOrigin(draft.landmarks);
      dom.canvasSlotEl.style.transformOrigin = `${origin.xPct}% ${origin.yPct}%`;
    }
    const palette = readCalibrationCoatingPalette(root);
    const shared = {
      img: loadedImg,
      landmarks: draft.landmarks,
      activeJointIdx,
      isMirrored,
      palette,
      framing: effectiveFraming,
      layerMode: currentLayerMode
    };
    if (ctx) {
      renderCalibrationStageCanvas(ctx, {
        ...shared,
        width: dom.canvas.width,
        height: dom.canvas.height
      });
    }
    updateCalibrationLoupeOverlay({
      ...shared,
      loupeEl: dom.loupeEl,
      stageEl: dom.stageEl,
      canvas: dom.canvas,
      loupeCtx
    });
  }

  /** @param {number} idx */
  function toggleJoint(idx) {
    const draft = getState().draftCalibration;
    if (!draft || idx < 0) return;
    const snap = createCalibrationSnapshot(draft.landmarks, isMirrored);
    if (toggleJointVisibility(draft.landmarks, idx) === null) return;
    commitHistorySnapshot(snap);
    clearNotice();
    draw();
  }

  const gestures = bindCalibrationScreenEvents({
    dom,
    getDraft: () => getState().draftCalibration,
    getIsMirrored: () => isMirrored,
    setIsMirrored: (next) => {
      isMirrored = next;
    },
    getCurrentFraming: () => currentFraming,
    setCurrentFraming: (next) => {
      currentFraming = next;
    },
    getEffectiveFraming,
    getLayerMode: () => currentLayerMode,
    setLayerMode: (next) => {
      currentLayerMode = next;
    },
    getLoadedImg: () => loadedImg,
    hasHistory: () => historyStack.length > 0,
    pushHistory,
    commitHistorySnapshot,
    popHistory,
    resetEditorSession: () => {
      isMirrored = false;
      historyStack = [];
      syncUndoButton();
    },
    hideLoupe,
    updateFramingUi,
    updateLayerUi,
    finishToolEdit: (tickPitch = 1) => {
      clearNotice();
      AudioFX.playTick(tickPitch);
      Haptics.tick();
      draw();
    },
    draw,
    toggleJoint,
    showNotice,
    clearNotice,
    onOpenShareQr: callbacks.onOpenShareQr
  });

  /**
   * @param {number} w
   * @param {number} h
   */
  function resizeCanvasAndDraw(w, h) {
    const size = computeCalibrationCanvasSize(w, h);
    dom.canvas.width = size.width;
    dom.canvas.height = size.height;
    draw();
  }

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    const draft = state.draftCalibration;
    if (!draft) return;

    if (draft !== activeDraftObj) {
      activeDraftObj = draft;
      clearGhostSilhouetteCache();
      isMirrored = false;
      historyStack = [];
      currentFraming = resolvePoseFraming(draft);
      currentLayerMode = normalizeInitialLayerMode(state.settings?.overlayStyle);
      dom.nameInput.value = draft.name || "";
      dom.titleEl.textContent = draft.name || "Калибровка";
      dom.stageEl.style.background = draft.bg || "";
      clearNotice();
      gestures.reset(draft);
      hideLoupe();
      updateFramingUi();
      updateLayerUi();
    }

    const photoSrc = resolvePosePhotoSrc(draft);
    if (loadedSrc === photoSrc) {
      draw();
      return;
    }

    loadedSrc = photoSrc;
    loadedImg = null;
    const seq = ++imageLoadSeq;
    if (!photoSrc) {
      resizeCanvasAndDraw(360, 480);
      return;
    }
    const img = new Image();
    img.onload = () => {
      if (seq !== imageLoadSeq) return;
      loadedImg = img;
      resizeCanvasAndDraw(img.naturalWidth, img.naturalHeight);
    };
    img.onerror = () => {
      if (seq !== imageLoadSeq) return;
      loadedImg = null;
      resizeCanvasAndDraw(360, 480);
    };
    img.src = photoSrc;
    draw();
  }

  function cleanup() {
    gestures.cleanup();
    hideLoupe();
    clearGhostSilhouetteCache();
  }

  return { render, cleanup };
}
