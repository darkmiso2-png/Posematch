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
import { clamp } from "../../core/poseMath.js";
import { DEFAULT_SILHOUETTE_OPACITY } from "../../core/trackingModeLogic.js";
import {
  sanitizeFaceGuideStyle,
  sanitizeTargetPitchDeg
} from "../../core/waveBSanitizerHelpers.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState } from "../../state/store.js";
import { clearGhostSilhouetteCache } from "../ghostSilhouetteRenderer.js";
import { resolvePosePhotoSrc } from "../poseRefMedia.js";
import { createScreenNotice } from "../screenNotice.js";
import { createCalibrationCutoutLoader } from "./calibrationCutoutLoader.js";
import { mountCalibrationScreenDom } from "./calibrationDomBuilder.js";
import {
  createCalibrationImageLoader,
  initializeCalibrationDraftSession,
  mirrorDraftFacePose
} from "./calibrationDraftSession.js";
import { createCalibrationFaceLoader } from "./calibrationFaceLoader.js";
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
 * @property {(img: HTMLImageElement | HTMLCanvasElement) => Promise<{ found: boolean, faceData: import("../../core/faceTypes.js").FaceReferencePose | null, error?: string }>} [detectFaceOnImage]
 * @property {() => Promise<void> | void} [disposeFaceImageLandmarker]
 * @property {import("../../core/types.js").MistLoaderController | null} [mistLoader]
 * @property {number} [mistDeferMs]
 */

/**
 * Экран 2: Калибровка позы (`Скелет | Силуэт | Портрет`, `[AI-40]`, `[AI-45]`, `[2.7]` целевой ракурс).
 * @param {HTMLElement} root
 * @param {CalibrationScreenCallbacks} [callbacks]
 * @returns {{ render: (state: import("../../core/types.js").AppState) => void, cleanup: () => void }}
 */
export function createCalibrationScreen(root, callbacks = {}) {
  const dom = mountCalibrationScreenDom(root);
  const ctx = dom.canvas.getContext("2d");
  const loupeCtx = dom.loupeCanvas.getContext("2d");

  /** @type {import("../../core/types.js").PoseReference | null} */
  let activeDraftObj = null;
  /** @type {import("./calibrationDraftSession.js").InitialCalibrationSessionState & { isMirrored: boolean, isSwappedLr: boolean, showSwapHint: boolean }} */
  const s = {
    isMirrored: false,
    isSwappedLr: false,
    showSwapHint: false,
    currentFraming: "full",
    currentLayerMode: "skeleton",
    trackingMode: "skeleton",
    silOpacity: DEFAULT_SILHOUETTE_OPACITY,
    faceGuideStyle: "oval",
    initialFaceGuideStyle: "oval",
    targetPitchDeg: null,
    initialTargetPitchDeg: null,
    initialFaceData: null,
    faceData: null,
    historyStack: [],
    unclumpedJointIndices: [],
    unclumpPillVisible: false
  };

  const { show: showNotice, clear: clearNotice } = createScreenNotice(root, "calib", {
    defaultTone: "error"
  });

  const syncUndoButton = () => {
    dom.undoBtn.disabled = s.historyStack.length === 0;
  };
  const dismissUnclump = () => {
    s.unclumpPillVisible = false;
    s.unclumpedJointIndices = [];
  };
  const syncDraftFaceForMirror = () => {
    s.faceData = s.initialFaceData
      ? s.isMirrored
        ? mirrorDraftFacePose(s.initialFaceData)
        : { ...s.initialFaceData }
      : null;
    const draft = getState().draftCalibration;
    if (draft) draft.faceData = s.faceData;
  };

  const cutoutLoader = createCalibrationCutoutLoader({
    getCutoutUrl: callbacks.getCutoutUrl,
    mistLoader: callbacks.mistLoader,
    mistDeferMs: callbacks.mistDeferMs,
    onChange: () => {
      if (getState().draftCalibration) draw();
    }
  });

  const faceLoader = createCalibrationFaceLoader({
    detectFaceOnImage: callbacks.detectFaceOnImage,
    disposeFaceImageLandmarker: callbacks.disposeFaceImageLandmarker,
    mistLoader: callbacks.mistLoader,
    mistDeferMs: callbacks.mistDeferMs,
    onChange: (detected, status) => {
      if (status === "ready" && detected) {
        if (!s.initialFaceData) s.initialFaceData = { ...detected };
        syncDraftFaceForMirror();
      } else if ((status === "missing" || status === "error") && !s.initialFaceData) {
        s.faceData = null;
      }
      if (getState().draftCalibration) draw();
    }
  });

  const imageLoader = createCalibrationImageLoader({
    onResizeAndDraw: (w, h) => {
      const size = computeCalibrationCanvasSize(w, h);
      dom.canvas.width = size.width;
      dom.canvas.height = size.height;
      ensureFaceLoaded();
      draw();
    },
    onDraw: () => draw()
  });

  /** @returns {import("../../core/types.js").PoseFraming} */
  function getEffectiveFraming() {
    const draft = getState().draftCalibration;
    return resolveCalibrationFraming(s.currentFraming, draft?.landmarks, {
      aspect: draft?.aspect,
      worldLandmarks: draft?.worldLandmarks
    });
  }

  /** @param {import("../../core/types.js").PoseReference | null} [draftOverride] */
  function ensureCutoutLoaded(draftOverride = null) {
    const draft = draftOverride || getState().draftCalibration;
    if (!draft) return;
    if (s.trackingMode !== "silhouette" && s.currentLayerMode !== "ghost") {
      if (cutoutLoader.getStatus() === "loading") cutoutLoader.cancel();
      return;
    }
    cutoutLoader.load(draft.id, resolvePosePhotoSrc(draft));
  }

  /** @param {import("../../core/types.js").PoseReference | null} [draftOverride] */
  function ensureFaceLoaded(draftOverride = null) {
    const draft = draftOverride || getState().draftCalibration;
    if (!draft) return;
    if (s.trackingMode !== "face") {
      if (faceLoader.getStatus() === "loading") faceLoader.cancel();
      return;
    }
    faceLoader.ensureLoaded(draft, imageLoader.getImage(), {
      imagePending: imageLoader.isLoading(),
      imageFailed: imageLoader.hasFailed()
    });
  }

  /** @param {import("../../core/types.js").PoseReference} draft */
  const pushHistory = (draft) => {
    s.historyStack = pushCalibrationHistory(
      s.historyStack,
      createCalibrationSnapshot(draft.landmarks, s.isMirrored, s.isSwappedLr)
    );
    syncUndoButton();
  };
  /** @param {import("../../core/calibrationLoupeLogic.js").CalibrationHistoryEntry} entry */
  const commitHistorySnapshot = (entry) => {
    s.historyStack = pushCalibrationHistory(s.historyStack, entry);
    syncUndoButton();
  };
  const popHistory = () => {
    const popped = popCalibrationHistory(s.historyStack);
    s.historyStack = popped.stack;
    return popped.entry;
  };
  const updateFramingUi = () =>
    syncCalibrationFramingUi({
      dom,
      draft: getState().draftCalibration,
      currentFraming: s.currentFraming,
      resolvedFraming: getEffectiveFraming(),
      trackingMode: s.trackingMode
    });
  const updateLayerUi = () => syncCalibrationLayerUi(dom, s.currentLayerMode);
  const hideLoupe = () => {
    dom.loupeEl.hidden = true;
    dom.stageEl.classList.remove("is-dragging");
  };

  function draw() {
    const draft = getState().draftCalibration;
    if (!draft) return;
    const isSkeleton = s.trackingMode === "skeleton";
    const activeJointIdx = isSkeleton ? gestures.getDraggedJointIndex() : -1;
    const effectiveFraming = getEffectiveFraming();
    if (isSkeleton && s.currentFraming === "auto" && activeJointIdx < 0) updateFramingUi();
    syncUndoButton();
    renderCalibrationFrame({
      ...s,
      root,
      dom,
      ctx,
      loupeCtx,
      draft,
      effectiveFraming,
      activeJointIdx,
      loadedImg: imageLoader.getImage(),
      cutoutImg: cutoutLoader.getImage(),
      cutoutStatus: cutoutLoader.getStatus(),
      faceStatus: faceLoader.getStatus()
    });
  }

  /** @param {number} idx */
  function toggleJoint(idx) {
    const draft = getState().draftCalibration;
    if (!draft || idx < 0 || s.trackingMode !== "skeleton") return;
    const snap = createCalibrationSnapshot(draft.landmarks, s.isMirrored, s.isSwappedLr);
    if (toggleJointVisibility(draft.landmarks, idx) === null) return;
    dismissUnclump();
    commitHistorySnapshot(snap);
    clearNotice();
    draw();
  }

  const gestures = bindCalibrationScreenEvents({
    dom,
    getDraft: () => getState().draftCalibration,
    getIsMirrored: () => s.isMirrored,
    setIsMirrored: (next) => (s.isMirrored = next),
    getIsSwappedLr: () => s.isSwappedLr,
    setIsSwappedLr: (next) => (s.isSwappedLr = next),
    setSwapHintVisible: (visible) => (s.showSwapHint = visible),
    dismissUnclump,
    getCurrentFraming: () => s.currentFraming,
    setCurrentFraming: (next) => (s.currentFraming = next),
    getEffectiveFraming,
    getLayerMode: () => s.currentLayerMode,
    setLayerMode: (next) => (s.currentLayerMode = next),
    getTrackingMode: () => s.trackingMode,
    setTrackingMode: (next) => (s.trackingMode = next),
    getSilOpacity: () => s.silOpacity,
    setSilOpacity: (next) => (s.silOpacity = clamp(Math.round(next), 0, 100)),
    getFaceGuideStyle: () => s.faceGuideStyle,
    setFaceGuideStyle: (next) => (s.faceGuideStyle = sanitizeFaceGuideStyle(next)),
    getInitialFaceGuideStyle: () => s.initialFaceGuideStyle,
    getFaceData: () => s.faceData,
    syncDraftFaceForMirror,
    getTargetPitchDeg: () => s.targetPitchDeg,
    setTargetPitchDeg: (next) => (s.targetPitchDeg = sanitizeTargetPitchDeg(next)),
    getInitialTargetPitchDeg: () => s.initialTargetPitchDeg,
    ensureCutoutLoaded: () => ensureCutoutLoaded(),
    ensureFaceLoaded: () => ensureFaceLoaded(),
    getLoadedImg: () => imageLoader.getImage(),
    hasHistory: () => s.historyStack.length > 0,
    pushHistory,
    commitHistorySnapshot,
    popHistory,
    resetEditorSession: () => {
      s.isMirrored = false;
      s.isSwappedLr = false;
      s.showSwapHint = false;
      dismissUnclump();
      s.historyStack = [];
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

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    const draft = state.draftCalibration;
    if (!draft) return;
    if (draft !== activeDraftObj) {
      activeDraftObj = draft;
      clearGhostSilhouetteCache();
      cutoutLoader.cancel();
      faceLoader.cancel();
      Object.assign(s, initializeCalibrationDraftSession(draft, state.settings), {
        isMirrored: false,
        isSwappedLr: false,
        showSwapHint: false
      });
      dom.nameInput.value = draft.name || "";
      dom.titleEl.textContent = draft.name || "Калибровка";
      dom.stageEl.style.background = draft.bg || "";
      clearNotice();
      gestures.reset(draft);
      hideLoupe();
      updateFramingUi();
      updateLayerUi();
    }
    ensureCutoutLoaded(draft);
    const startedImg = imageLoader.load(resolvePosePhotoSrc(draft));
    ensureFaceLoaded(draft);
    if (!startedImg) draw();
  }

  function cleanup() {
    imageLoader.cleanup();
    cutoutLoader.cancel();
    void faceLoader.dispose();
    gestures.cleanup();
    hideLoupe();
    dom.modeUi.destroy();
    clearGhostSilhouetteCache();
  }

  return { render, cleanup };
}
