import {
  computeCalibrationCanvasSize,
  mirrorCalibrationLandmarks,
  moveJoint,
  resetCalibrationLandmarks,
  restoreAllJoints,
  setJointVisibility,
  toggleJointVisibility,
  validateCalibrationSkeleton
} from "../../core/calibrationLogic.js";
import {
  CALIBRATION_FRAMING_OPTIONS,
  createCalibrationSnapshot,
  getCalibrationFramingOption,
  popCalibrationHistory,
  pushCalibrationHistory
} from "../../core/calibrationLoupeLogic.js";
import { FRAMING_LABELS } from "../../core/constants.js";
import { resolvePoseFraming } from "../../core/poseCatalogLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { cancelCalibrationDraft, commitCalibrationDraft, getState } from "../../state/store.js";
import { resolvePosePhotoSrc } from "../poseRefMedia.js";
import { createScreenNotice } from "../screenNotice.js";
import {
  readCalibrationCoatingPalette,
  renderCalibrationStageCanvas,
  updateCalibrationLoupeOverlay
} from "./calibrationCanvasRenderer.js";
import { mountCalibrationScreenDom } from "./calibrationDomBuilder.js";
import {
  bakeMirroredImageDataUrl,
  bindCalibrationCanvasGestures,
  renderHiddenJointChips
} from "./calibrationViewHelpers.js";

/**
 * Экран 2: Калибровка позы v1.2 (Lens Coating Liquid Glass).
 * @param {HTMLElement} root
 * @returns {{ render: (state: import("../../core/types.js").AppState) => void }}
 */
export function createCalibrationScreen(root) {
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
  /** @type {import("../../core/types.js").PoseFraming} */
  let currentFraming = "full";
  /** @type {import("../../core/calibrationLoupeLogic.js").CalibrationHistoryEntry[]} */
  let historyStack = [];

  const { show: showNotice, clear: clearNotice } = createScreenNotice(root, "calib", {
    defaultTone: "error"
  });

  function syncUndoButton() {
    dom.undoBtn.disabled = historyStack.length === 0;
  }

  /** @param {import("../../core/types.js").PoseReference} draft */
  function pushHistory(draft) {
    historyStack = pushCalibrationHistory(
      historyStack,
      createCalibrationSnapshot(draft.landmarks, isMirrored)
    );
    syncUndoButton();
  }

  function updateFramingUi() {
    const opt = getCalibrationFramingOption(currentFraming);
    for (const item of CALIBRATION_FRAMING_OPTIONS) {
      const btn = dom.framingButtons[item.key];
      const selected = item.key === currentFraming;
      btn.classList.toggle("is-active", selected);
      btn.setAttribute("aria-selected", String(selected));
    }
    dom.subtitleEl.textContent = `Калибровка · ${opt.label}`;
    dom.framingHintEl.textContent = opt.hint;
    const activeBtn = dom.framingButtons[currentFraming];
    if (activeBtn && activeBtn.offsetWidth > 0) {
      dom.framingThumbEl.style.width = `${activeBtn.offsetWidth}px`;
      dom.framingThumbEl.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
      dom.framingThumbEl.classList.add("is-ready");
    }
  }

  function hideLoupe() {
    dom.loupeEl.hidden = true;
    dom.stageEl.classList.remove("is-dragging");
  }

  /** @param {number} [tickPitch] */
  function finishToolEdit(tickPitch = 1) {
    clearNotice();
    AudioFX.playTick(tickPitch);
    Haptics.tick();
    draw();
  }

  function draw() {
    const draft = getState().draftCalibration;
    if (!draft) return;
    dom.mirrorBtn.classList.toggle("is-active", isMirrored);
    dom.mirrorBtn.setAttribute("aria-pressed", String(isMirrored));
    syncUndoButton();
    dom.hiddenBoxEl.hidden =
      renderHiddenJointChips(
        dom.hiddenChipsEl,
        dom.hiddenCountEl,
        dom.restoreAllBtn,
        draft.landmarks
      ) === 0;
    const activeJointIdx = gestures.getDraggedJointIndex();
    const palette = readCalibrationCoatingPalette(root);
    const shared = {
      img: loadedImg,
      landmarks: draft.landmarks,
      activeJointIdx,
      isMirrored,
      palette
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
    pushHistory(draft);
    if (toggleJointVisibility(draft.landmarks, idx) === null) return;
    clearNotice();
    draw();
  }

  const gestures = bindCalibrationCanvasGestures(dom.canvas, {
    getLandmarks: () => getState().draftCalibration?.landmarks || null,
    onDragStart: () => {
      const draft = getState().draftCalibration;
      if (draft) pushHistory(draft);
      clearNotice();
      AudioFX.playTick(1.1);
      Haptics.tick();
    },
    onDragMove: (jointIdx, normX, normY) => {
      const draft = getState().draftCalibration;
      if (!draft) return;
      draft.landmarks = moveJoint(draft.landmarks, jointIdx, normX, normY);
      draw();
    },
    onDragEnd: () => {
      hideLoupe();
      draw();
    },
    onSingleTap: draw,
    onToggleJoint: toggleJoint,
    onRedraw: draw
  });

  for (const opt of CALIBRATION_FRAMING_OPTIONS) {
    dom.framingButtons[opt.key].addEventListener("click", () => {
      if (currentFraming === opt.key) return;
      currentFraming = opt.key;
      const draft = getState().draftCalibration;
      if (draft) {
        draft.framing = opt.key;
        draft.framingLabel = FRAMING_LABELS[opt.key];
      }
      AudioFX.tabClick();
      Haptics.tick();
      updateFramingUi();
    });
  }

  dom.hiddenChipsEl.addEventListener("click", (e) => {
    const chip = /** @type {HTMLElement | null} */ (e.target)?.closest("[data-joint-index]");
    const draft = getState().draftCalibration;
    if (!chip || !draft) return;
    pushHistory(draft);
    if (
      setJointVisibility(
        draft.landmarks,
        Number(/** @type {HTMLElement} */ (chip).dataset.jointIndex),
        true
      )
    ) {
      clearNotice();
      draw();
    }
  });

  dom.restoreAllBtn.addEventListener("click", () => {
    const draft = getState().draftCalibration;
    if (!draft) return;
    pushHistory(draft);
    restoreAllJoints(draft.landmarks);
    clearNotice();
    draw();
  });

  dom.undoBtn.addEventListener("click", () => {
    const draft = getState().draftCalibration;
    if (!draft || historyStack.length === 0) return;
    const popped = popCalibrationHistory(historyStack);
    historyStack = popped.stack;
    if (popped.entry) {
      draft.landmarks = popped.entry.landmarks;
      isMirrored = popped.entry.isMirrored;
    }
    finishToolEdit(0.95);
  });

  dom.mirrorBtn.addEventListener("click", () => {
    const draft = getState().draftCalibration;
    if (!draft) return;
    pushHistory(draft);
    isMirrored = !isMirrored;
    draft.landmarks = mirrorCalibrationLandmarks(draft.landmarks);
    finishToolEdit(1);
  });

  dom.resetBtn.addEventListener("click", () => {
    const draft = getState().draftCalibration;
    if (!draft) return;
    pushHistory(draft);
    draft.landmarks = resetCalibrationLandmarks(draft.autoLandmarks);
    isMirrored = false;
    finishToolEdit(0.9);
  });

  dom.backBtn.addEventListener("click", () => {
    gestures.reset();
    hideLoupe();
    clearNotice();
    cancelCalibrationDraft();
  });

  dom.confirmBtn.addEventListener("click", () => {
    const draft = getState().draftCalibration;
    if (!draft) return;
    const skelCheck = validateCalibrationSkeleton(draft.landmarks);
    if (!skelCheck.ok) {
      showNotice(skelCheck.error, "error");
      return;
    }
    const payload = {
      ...draft,
      name: dom.nameInput.value,
      framing: currentFraming,
      framingLabel: FRAMING_LABELS[currentFraming],
      imageDataUrl:
        isMirrored && loadedImg
          ? bakeMirroredImageDataUrl(loadedImg, dom.canvas.width, dom.canvas.height)
          : draft.imageDataUrl,
      autoLandmarks: isMirrored
        ? mirrorCalibrationLandmarks(draft.autoLandmarks)
        : draft.autoLandmarks
    };
    const res = commitCalibrationDraft(payload, true);
    if (!res.ok) {
      showNotice(res.error, "error");
      if (res.error.toLowerCase().includes("название")) dom.nameInput.focus();
      return;
    }
    gestures.reset();
    hideLoupe();
    isMirrored = false;
    historyStack = [];
    syncUndoButton();
    clearNotice();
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
      isMirrored = false;
      historyStack = [];
      currentFraming = resolvePoseFraming(draft);
      dom.nameInput.value = draft.name || "";
      dom.titleEl.textContent = draft.name || "Калибровка";
      dom.stageEl.style.background = draft.bg || "";
      clearNotice();
      gestures.reset();
      hideLoupe();
      updateFramingUi();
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

  return { render };
}
