import { toggleJointVisibility } from "../../core/calibrationLogic.js";
import {
  createCalibrationSnapshot,
  popCalibrationHistory,
  pushCalibrationHistory,
  resolveCalibrationFraming
} from "../../core/calibrationLoupeLogic.js";
import { FRAMING_LABELS } from "../../core/constants.js";
import { clamp } from "../../core/poseMath.js";
import { DEFAULT_SILHOUETTE_OPACITY, isDraftNoHumanBlocked } from "../../core/trackingModeLogic.js";
import {
  sanitizeFaceGuideStyle,
  sanitizeTargetPitchDeg
} from "../../core/waveBSanitizerHelpers.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getCalibrationReturnScreen, getState } from "../../state/store.js";
import { clearGhostSilhouetteCache } from "../ghostSilhouetteRenderer.js";
import { createScreenNotice } from "../screenNotice.js";
import { mountCalibrationScreenDom } from "./calibrationDomBuilder.js";
import {
  initializeCalibrationDraftSession,
  mirrorDraftFacePose
} from "./calibrationDraftSession.js";
import { createCalibrationLoaders } from "./calibrationLoaders.js";
import { bindCalibrationScreenEvents } from "./calibrationScreenBindings.js";
import {
  renderCalibrationFrame,
  syncCalibrationFramingUi,
  syncCalibrationLayerUi
} from "./calibrationStageSync.js";

/**
 * @typedef {Object} CalibrationScreenCallbacks
 * @property {(poseId: string) => void} [onOpenShareQr]
 * @property {() => void} [onOpenUploadPhoto]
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
  /** @type {import("./calibrationDraftSession.js").InitialCalibrationSessionState & { isMirrored: boolean, isSwappedLr: boolean, showSwapHint: boolean, initialFraming: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection }} */
  const s = {
    isMirrored: false,
    isSwappedLr: false,
    showSwapHint: false,
    currentFraming: "full",
    initialFraming: "full",
    currentLayerMode: "skeleton",
    trackingMode: "skeleton",
    silOpacity: DEFAULT_SILHOUETTE_OPACITY,
    initialSilOpacity: DEFAULT_SILHOUETTE_OPACITY,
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
    const blocked = isDraftNoHumanBlocked(getState().draftCalibration);
    dom.undoBtn.disabled = blocked || s.historyStack.length === 0;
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

  const loaders = createCalibrationLoaders({
    canvas: dom.canvas,
    callbacks,
    getTrackingMode: () =>
      isDraftNoHumanBlocked(getState().draftCalibration) ? "skeleton" : s.trackingMode,
    getLayerMode: () =>
      isDraftNoHumanBlocked(getState().draftCalibration) ? "skeleton" : s.currentLayerMode,
    onFaceDetected: (detected, status) => {
      if (status === "ready" && detected) {
        if (!s.initialFaceData) s.initialFaceData = { ...detected };
        syncDraftFaceForMirror();
      } else if ((status === "missing" || status === "error") && !s.initialFaceData) {
        s.faceData = null;
        dom.mentorUi.clearExplanation();
      }
    },
    draw: () => draw()
  });

  /** @returns {import("../../core/types.js").PoseFraming} */
  function getEffectiveFraming() {
    const draft = getState().draftCalibration;
    return resolveCalibrationFraming(s.currentFraming, draft?.landmarks, {
      aspect: draft?.aspect,
      worldLandmarks: draft?.worldLandmarks
    });
  }

  /** @param {import("../../core/types.js").PoseReference} draft */
  const pushHistory = (draft) => {
    s.historyStack = pushCalibrationHistory(
      s.historyStack,
      createCalibrationSnapshot(
        draft.landmarks,
        s.isMirrored,
        s.isSwappedLr,
        s.targetPitchDeg,
        s.currentFraming
      )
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
      hasHistory: s.historyStack.length > 0,
      root,
      dom,
      ctx,
      loupeCtx,
      draft,
      effectiveFraming,
      activeJointIdx,
      ...loaders.getRenderAssets()
    });
  }

  /** @param {number} idx */
  function toggleJoint(idx) {
    const draft = getState().draftCalibration;
    if (!draft || idx < 0 || s.trackingMode !== "skeleton" || isDraftNoHumanBlocked(draft)) return;
    const snap = createCalibrationSnapshot(
      draft.landmarks,
      s.isMirrored,
      s.isSwappedLr,
      s.targetPitchDeg,
      s.currentFraming
    );
    if (toggleJointVisibility(draft.landmarks, idx) === null) return;
    dismissUnclump();
    dom.mentorUi.clearExplanation();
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
    getInitialFraming: () => s.initialFraming,
    setInitialFraming: (next) => (s.initialFraming = next),
    getEffectiveFraming,
    getLayerMode: () => s.currentLayerMode,
    setLayerMode: (next) => (s.currentLayerMode = next),
    getTrackingMode: () => s.trackingMode,
    setTrackingMode: (next) => (s.trackingMode = next),
    getSilOpacity: () => s.silOpacity,
    setSilOpacity: (next) => (s.silOpacity = clamp(Math.round(next), 0, 100)),
    getInitialSilOpacity: () => s.initialSilOpacity,
    getFaceGuideStyle: () => s.faceGuideStyle,
    setFaceGuideStyle: (next) => (s.faceGuideStyle = sanitizeFaceGuideStyle(next)),
    getInitialFaceGuideStyle: () => s.initialFaceGuideStyle,
    getFaceData: () => s.faceData,
    syncDraftFaceForMirror,
    getTargetPitchDeg: () => s.targetPitchDeg,
    setTargetPitchDeg: (next) => (s.targetPitchDeg = sanitizeTargetPitchDeg(next)),
    getInitialTargetPitchDeg: () => s.initialTargetPitchDeg,
    ensureCutoutLoaded: () => loaders.ensureCutoutLoaded(),
    ensureFaceLoaded: () => loaders.ensureFaceLoaded(),
    getLoadedImg: () => loaders.getLoadedImg(),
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
    explainMentor: (key, opts) => dom.mentorUi.explain(key, opts),
    clearMentorTip: () => dom.mentorUi.clearExplanation(),
    onOpenShareQr: callbacks.onOpenShareQr,
    onOpenUploadPhoto: callbacks.onOpenUploadPhoto
  });

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    const draft = state.draftCalibration;
    if (!draft) return;
    dom.backLabelEl.textContent = getCalibrationReturnScreen() === "camera" ? "Камера" : "Позы";
    if (draft !== activeDraftObj) {
      activeDraftObj = draft;
      clearGhostSilhouetteCache();
      loaders.cancelActive();
      const session = initializeCalibrationDraftSession(draft, state.settings);
      const blocked = isDraftNoHumanBlocked(draft);
      Object.assign(s, session, {
        isMirrored: false,
        isSwappedLr: false,
        showSwapHint: false,
        initialFraming: session.currentFraming,
        ...(blocked
          ? { historyStack: [], unclumpedJointIndices: [], unclumpPillVisible: false }
          : {})
      });
      draft.trackingMode = s.trackingMode;
      if (!blocked && s.trackingMode !== "face") {
        const effFraming = getEffectiveFraming();
        draft.framing = effFraming;
        draft.framingLabel = FRAMING_LABELS[effFraming];
      }
      dom.mentorUi.reset();
      dom.nameInput.value = draft.name || "";
      dom.titleEl.textContent = draft.name || "Калибровка";
      dom.stageEl.style.background = draft.bg || "";
      clearNotice();
      gestures.reset(draft);
      hideLoupe();
      updateFramingUi();
      updateLayerUi();
    }
    if (!loaders.loadForDraft(draft)) draw();
  }

  function cleanup() {
    activeDraftObj = null;
    loaders.cleanup();
    gestures.cleanup();
    hideLoupe();
    dom.mentorUi.destroy();
    dom.modeUi.destroy();
    clearGhostSilhouetteCache();
  }

  return { render, cleanup };
}
