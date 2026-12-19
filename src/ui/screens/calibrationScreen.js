import {
  computeCalibrationCanvasSize,
  toggleJointVisibility
} from "../../core/calibrationLogic.js";
import {
  createCalibrationSnapshot,
  popCalibrationHistory,
  pushCalibrationHistory,
  resolveCalibrationFraming
} from "../../core/calibrationLoupeLogic.js";
import { resolvePoseFraming } from "../../core/poseCatalogLogic.js";
import { clamp } from "../../core/poseMath.js";
import {
  DEFAULT_SILHOUETTE_OPACITY,
  resolveInitialCalibrationTrackingMode
} from "../../core/trackingModeLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState } from "../../state/store.js";
import { clearGhostSilhouetteCache } from "../ghostSilhouetteRenderer.js";
import { resolvePosePhotoSrc } from "../poseRefMedia.js";
import { createScreenNotice } from "../screenNotice.js";
import { createCalibrationCutoutLoader } from "./calibrationCutoutLoader.js";
import { mountCalibrationScreenDom } from "./calibrationDomBuilder.js";
import { bindCalibrationScreenEvents } from "./calibrationScreenBindings.js";
import {
  renderCalibrationFrame,
  syncCalibrationFramingUi,
  syncCalibrationLayerUi
} from "./calibrationStageSync.js";

/**
 * @typedef {Object} CalibrationScreenCallbacks
 * @property {(poseId: string) => void} [onOpenShareQr]
 * @property {(poseId: string, photoSrc: string) => Promise<string | null>} [getCutoutUrl]
 * @property {import("../../core/types.js").MistLoaderController | null} [mistLoader]
 * @property {number} [mistDeferMs]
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
 * Экран 2: Калибровка позы (Lens Coating Liquid Glass, режимы `Скелет | Силуэт`).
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
  /** @type {HTMLImageElement | null} */
  let pendingImg = null;
  let loadedSrc = "";
  let imageLoadSeq = 0;
  /** @type {import("../../core/types.js").PoseReference | null} */
  let activeDraftObj = null;
  let isMirrored = false;
  /** @type {import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection} */
  let currentFraming = "full";
  /** @type {import("./calibrationSilhouetteHelper.js").CalibrationLayerMode} */
  let currentLayerMode = "skeleton";
  /** @type {import("../../core/types.js").TrackingMode} */
  let trackingMode = "skeleton";
  let silOpacity = DEFAULT_SILHOUETTE_OPACITY;
  /** @type {import("../../core/calibrationLoupeLogic.js").CalibrationHistoryEntry[]} */
  let historyStack = [];

  const { show: showNotice, clear: clearNotice } = createScreenNotice(root, "calib", {
    defaultTone: "error"
  });

  const cutoutLoader = createCalibrationCutoutLoader({
    getCutoutUrl: callbacks.getCutoutUrl,
    mistLoader: callbacks.mistLoader,
    mistDeferMs: callbacks.mistDeferMs,
    onChange: () => {
      if (getState().draftCalibration) draw();
    }
  });

  function clearPendingImg() {
    if (!pendingImg) return;
    pendingImg.onload = null;
    pendingImg.onerror = null;
    pendingImg = null;
  }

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

  /** @param {import("../../core/types.js").PoseReference | null} [draftOverride] */
  function ensureCutoutLoaded(draftOverride = null) {
    const draft = draftOverride || getState().draftCalibration;
    if (!draft) return;
    if (trackingMode !== "silhouette" && currentLayerMode !== "ghost") {
      if (cutoutLoader.getStatus() === "loading") cutoutLoader.cancel();
      return;
    }
    cutoutLoader.load(draft.id, resolvePosePhotoSrc(draft));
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
    syncCalibrationFramingUi({
      dom,
      draft: getState().draftCalibration,
      currentFraming,
      resolvedFraming: getEffectiveFraming(),
      trackingMode
    });
  }

  function updateLayerUi() {
    syncCalibrationLayerUi(dom, currentLayerMode);
  }

  function hideLoupe() {
    dom.loupeEl.hidden = true;
    dom.stageEl.classList.remove("is-dragging");
  }

  function draw() {
    const draft = getState().draftCalibration;
    if (!draft) return;
    const isSilhouette = trackingMode === "silhouette";
    const activeJointIdx = isSilhouette ? -1 : gestures.getDraggedJointIndex();
    const effectiveFraming = getEffectiveFraming();
    if (!isSilhouette && currentFraming === "auto" && activeJointIdx < 0) {
      updateFramingUi();
    }
    syncUndoButton();
    renderCalibrationFrame({
      root,
      dom,
      ctx,
      loupeCtx,
      draft,
      trackingMode,
      currentFraming,
      effectiveFraming,
      currentLayerMode,
      isMirrored,
      silOpacity,
      activeJointIdx,
      loadedImg,
      cutoutImg: cutoutLoader.getImage(),
      cutoutStatus: cutoutLoader.getStatus()
    });
  }

  /** @param {number} idx */
  function toggleJoint(idx) {
    const draft = getState().draftCalibration;
    if (!draft || idx < 0 || trackingMode === "silhouette") return;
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
    getTrackingMode: () => trackingMode,
    setTrackingMode: (next) => {
      trackingMode = next;
    },
    getSilOpacity: () => silOpacity,
    setSilOpacity: (next) => {
      silOpacity = clamp(Math.round(next), 0, 100);
    },
    ensureCutoutLoaded: () => ensureCutoutLoaded(),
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

  /** @param {number} w @param {number} h */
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
      cutoutLoader.cancel();
      isMirrored = false;
      historyStack = [];
      currentFraming = resolvePoseFraming(draft);
      currentLayerMode = normalizeInitialLayerMode(state.settings?.overlayStyle);
      trackingMode = resolveInitialCalibrationTrackingMode(draft);
      const savedOp = state.settings?.overlayOpacity;
      silOpacity =
        typeof savedOp === "number" && Number.isFinite(savedOp)
          ? clamp(Math.round(savedOp), 0, 100)
          : DEFAULT_SILHOUETTE_OPACITY;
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
      ensureCutoutLoaded(draft);
      draw();
      return;
    }

    loadedSrc = photoSrc;
    loadedImg = null;
    clearPendingImg();
    const seq = ++imageLoadSeq;
    ensureCutoutLoaded(draft);
    if (!photoSrc) {
      resizeCanvasAndDraw(360, 480);
      return;
    }
    const img = new Image();
    pendingImg = img;
    img.onload = () => {
      if (pendingImg === img) pendingImg = null;
      img.onload = img.onerror = null;
      if (seq !== imageLoadSeq) return;
      loadedImg = img;
      resizeCanvasAndDraw(img.naturalWidth, img.naturalHeight);
    };
    img.onerror = () => {
      if (pendingImg === img) pendingImg = null;
      img.onload = img.onerror = null;
      if (seq !== imageLoadSeq) return;
      loadedImg = null;
      resizeCanvasAndDraw(360, 480);
    };
    img.src = photoSrc;
    draw();
  }

  function cleanup() {
    imageLoadSeq += 1;
    clearPendingImg();
    loadedSrc = "";
    loadedImg = null;
    cutoutLoader.cancel();
    gestures.cleanup();
    hideLoupe();
    dom.modeUi.destroy();
    clearGhostSilhouetteCache();
  }

  return { render, cleanup };
}
