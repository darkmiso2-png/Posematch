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
import { JOINT_NAMES } from "../../core/constants.js";
import { cancelCalibrationDraft, commitCalibrationDraft, getState } from "../../state/store.js";
import { drawCalibrationCanvas } from "../overlayRenderer.js";
import {
  bakeMirroredImageDataUrl,
  bindCalibrationCanvasGestures,
  renderHiddenJointChips
} from "./calibrationViewHelpers.js";
import { createScreenNotice } from "../screenNotice.js";

/**
 * Экран 2: ручная калибровка суставов эталона на Canvas.
 * @param {HTMLElement} root
 * @returns {{ render: (state: import("../../core/types.js").AppState) => void }}
 */
export function createCalibrationScreen(root) {
  const banner = /** @type {HTMLElement} */ (root.querySelector("#calib-banner"));
  const canvas = /** @type {HTMLCanvasElement} */ (root.querySelector("#calib-canvas"));
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
  const infoLabel = /** @type {HTMLElement} */ (root.querySelector("#calib-info-label"));
  const hiddenCountEl = /** @type {HTMLElement} */ (root.querySelector("#calib-hidden-count"));
  const restoreAllBtn = /** @type {HTMLButtonElement} */ (
    root.querySelector("#calib-btn-restore-all")
  );
  const hiddenChipsEl = /** @type {HTMLElement} */ (root.querySelector("#calib-hidden-chips"));
  const mirrorBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#calib-btn-mirror"));
  const resetBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#calib-btn-reset"));
  const nameInput = /** @type {HTMLInputElement} */ (root.querySelector("#calib-name-input"));
  const cancelBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#calib-btn-cancel"));
  const confirmBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#calib-btn-confirm"));

  /** @type {HTMLImageElement | null} */
  let loadedImg = null;
  let loadedSrc = "";
  let imageLoadSeq = 0;
  /** @type {import("../../core/types.js").PoseReference | null} */
  let activeDraftObj = null;
  let isMirrored = false;

  const { show: showNotice, clear: clearNotice } = createScreenNotice(root, "calib", {
    defaultTone: "error"
  });

  function draw() {
    const draft = getState().draftCalibration;
    if (!draft) return;
    mirrorBtn.classList.toggle("active-cyan", isMirrored);
    renderHiddenJointChips(hiddenChipsEl, hiddenCountEl, restoreAllBtn, draft.landmarks);
    if (!loadedImg) return;
    drawCalibrationCanvas(
      ctx,
      loadedImg,
      canvas.width,
      canvas.height,
      draft.landmarks,
      gestures.getDraggedJointIndex(),
      isMirrored
    );
  }

  /** @param {number} idx */
  function toggleJoint(idx) {
    const draft = getState().draftCalibration;
    if (!draft || idx < 0) return;
    const nextState = toggleJointVisibility(draft.landmarks, idx);
    if (nextState === null) return;
    clearNotice();
    infoLabel.textContent = `${JOINT_NAMES[idx] || "Точка"}: ${nextState ? "вкл." : "выкл."}`;
    draw();
  }

  const gestures = bindCalibrationCanvasGestures(canvas, {
    getLandmarks: () => getState().draftCalibration?.landmarks || null,
    onDragStart: (jointIdx) => {
      clearNotice();
      infoLabel.textContent = `Перемещение: ${JOINT_NAMES[jointIdx] || "Сустав"}`;
    },
    onDragMove: (jointIdx, normX, normY) => {
      const draft = getState().draftCalibration;
      if (!draft) return;
      draft.landmarks = moveJoint(draft.landmarks, jointIdx, normX, normY);
      draw();
    },
    onSingleTap: (jointIdx) => {
      infoLabel.textContent = `${JOINT_NAMES[jointIdx] || "Сустав"} (2×тап или ПКМ — выкл.)`;
      draw();
    },
    onToggleJoint: toggleJoint,
    onRedraw: draw
  });

  hiddenChipsEl.addEventListener("click", (e) => {
    const target = /** @type {HTMLElement | null} */ (e.target);
    const chip = target?.closest("[data-joint-index]");
    if (!chip) return;
    const draft = getState().draftCalibration;
    if (!draft) return;
    const idx = Number(/** @type {HTMLElement} */ (chip).dataset.jointIndex);
    if (setJointVisibility(draft.landmarks, idx, true)) {
      clearNotice();
      infoLabel.textContent = `${JOINT_NAMES[idx] || "Точка"}: вкл.`;
      draw();
    }
  });

  restoreAllBtn.addEventListener("click", () => {
    const draft = getState().draftCalibration;
    if (!draft) return;
    const count = restoreAllJoints(draft.landmarks);
    clearNotice();
    if (count > 0) {
      infoLabel.textContent = `Восстановлено точек: ${count}`;
    }
    draw();
  });

  mirrorBtn.addEventListener("click", () => {
    const draft = getState().draftCalibration;
    if (!draft) return;
    isMirrored = !isMirrored;
    draft.landmarks = mirrorCalibrationLandmarks(draft.landmarks);
    clearNotice();
    infoLabel.textContent = isMirrored ? "Поза отзеркалена" : "Исходная ориентация";
    draw();
  });

  resetBtn.addEventListener("click", () => {
    const draft = getState().draftCalibration;
    if (!draft) return;
    draft.landmarks = resetCalibrationLandmarks(draft.autoLandmarks);
    isMirrored = false;
    clearNotice();
    infoLabel.textContent = "Точки и ориентация сброшены к исходному снимку";
    draw();
  });

  cancelBtn.addEventListener("click", () => {
    gestures.reset();
    clearNotice();
    cancelCalibrationDraft();
  });

  confirmBtn.addEventListener("click", () => {
    const draft = getState().draftCalibration;
    if (!draft) return;

    const skelCheck = validateCalibrationSkeleton(draft.landmarks);
    if (!skelCheck.ok) {
      showNotice(skelCheck.error, "error");
      return;
    }

    const bakedImage =
      isMirrored && loadedImg
        ? bakeMirroredImageDataUrl(loadedImg, canvas.width, canvas.height)
        : draft.imageDataUrl;
    const bakedAutoLandmarks = isMirrored
      ? mirrorCalibrationLandmarks(draft.autoLandmarks)
      : draft.autoLandmarks;

    const payload = {
      ...draft,
      name: nameInput.value,
      imageDataUrl: bakedImage,
      autoLandmarks: bakedAutoLandmarks
    };

    const res = commitCalibrationDraft(payload, true);
    if (!res.ok) {
      showNotice(res.error, "error");
      if (res.error.toLowerCase().includes("название")) {
        nameInput.focus();
      }
      return;
    }

    gestures.reset();
    isMirrored = false;
    clearNotice();
  });

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    const draft = state.draftCalibration;
    if (!draft) return;

    if (draft !== activeDraftObj) {
      activeDraftObj = draft;
      isMirrored = false;
      nameInput.value = draft.name || "";
      clearNotice();
      gestures.reset();
      infoLabel.textContent = "Перетащите сустав или 2×тап (ПКМ) для вкл/выкл";
    }

    banner.textContent = draft.autoDetected
      ? "Поза распознана автоматически"
      : "Человек не найден — выставлен стартовый скелет";

    if (loadedSrc !== draft.imageDataUrl) {
      loadedSrc = draft.imageDataUrl;
      loadedImg = null;
      const seq = ++imageLoadSeq;
      const img = new Image();
      img.onload = () => {
        if (seq !== imageLoadSeq) return;
        loadedImg = img;
        const size = computeCalibrationCanvasSize(img.naturalWidth, img.naturalHeight);
        canvas.width = size.width;
        canvas.height = size.height;
        draw();
      };
      img.onerror = () => {
        if (seq !== imageLoadSeq) return;
        loadedSrc = "";
        loadedImg = null;
        showNotice("Не удалось загрузить изображение эталона для калибровки.", "error");
      };
      img.src = draft.imageDataUrl;
    } else {
      draw();
    }
  }

  return { render };
}
