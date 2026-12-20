import { CALIBRATION_FRAMING_SELECTOR_OPTIONS } from "../../core/calibrationLoupeLogic.js";
import { createUiIcon } from "../uiIcons.js";
import { createCalibrationModeDom } from "./calibrationModeDom.js";
import {
  CALIBRATION_LAYER_MODES,
  createCalibrationLayerDock,
  createCalibrationLoupeDom,
  createCalibrationToolbarDock
} from "./calibrationToolbarDom.js";

export { CALIBRATION_LAYER_MODES };

/**
 * @typedef {Object} CalibrationDomRefs
 * @property {HTMLElement} noticeEl
 * @property {HTMLButtonElement} backBtn
 * @property {HTMLElement} backLabelEl
 * @property {HTMLButtonElement} qrBtn
 * @property {HTMLElement} titleEl
 * @property {HTMLElement} subtitleEl
 * @property {HTMLElement} stageEl
 * @property {HTMLElement} canvasSlotEl
 * @property {HTMLCanvasElement} canvas
 * @property {HTMLElement} framingBarEl
 * @property {HTMLElement} framingThumbEl
 * @property {Record<import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection, HTMLButtonElement>} framingButtons
 * @property {HTMLElement} framingHintEl
 * @property {HTMLElement} framingHintTextEl
 * @property {HTMLElement} loupeEl
 * @property {HTMLCanvasElement} loupeCanvas
 * @property {HTMLElement} hiddenBoxEl
 * @property {HTMLElement} hiddenCountEl
 * @property {HTMLButtonElement} restoreAllBtn
 * @property {HTMLElement} hiddenChipsEl
 * @property {HTMLElement} layerDockEl
 * @property {Record<import("./calibrationSilhouetteHelper.js").CalibrationLayerMode, HTMLButtonElement>} layerButtons
 * @property {HTMLElement} dockEl
 * @property {HTMLButtonElement} undoBtn
 * @property {HTMLButtonElement} swapLrBtn
 * @property {HTMLButtonElement} mirrorBtn
 * @property {HTMLButtonElement} resetBtn
 * @property {HTMLInputElement} nameInput
 * @property {HTMLButtonElement} confirmBtn
 * @property {import("./calibrationModeDom.js").CalibrationModeDomRefs} modeUi
 */

/**
 * Программно монтирует экран Калибровки в чистый контейнер #screen-calibration.
 * @param {HTMLElement} root
 * @returns {CalibrationDomRefs}
 */
export function mountCalibrationScreenDom(root) {
  const wrap = document.createElement("div");
  wrap.className = "calib-wrap";

  const noticeEl = document.createElement("div");
  noticeEl.id = "calib-notice";
  noticeEl.className = "app-notice";
  noticeEl.setAttribute("role", "status");
  noticeEl.setAttribute("aria-live", "polite");
  noticeEl.hidden = true;

  const head = document.createElement("div");
  head.className = "calib-head";

  const backBtn = document.createElement("button");
  backBtn.id = "calib-btn-cancel";
  backBtn.type = "button";
  backBtn.className = "calib-pill-nav glass opal";
  const backLabel = document.createElement("span");
  backLabel.textContent = "Позы";
  backBtn.append(createUiIcon("back", 15, 2), backLabel);

  const titles = document.createElement("div");
  titles.className = "calib-titles";
  const titleEl = document.createElement("b");
  titleEl.id = "calib-title";
  titleEl.textContent = "Калибровка";
  const subtitleEl = document.createElement("span");
  subtitleEl.id = "calib-subtitle";
  subtitleEl.textContent = "Полный рост";
  titles.append(titleEl, subtitleEl);

  const qrBtn = document.createElement("button");
  qrBtn.id = "calib-btn-qr";
  qrBtn.type = "button";
  qrBtn.className = "calib-pill-nav calib-qr-btn glass opal";
  const qrLabel = document.createElement("span");
  qrLabel.textContent = "QR-поза";
  qrBtn.append(createUiIcon("qr", 14, 1.9), qrLabel);

  head.append(backBtn, titles, qrBtn);

  const stageEl = document.createElement("div");
  stageEl.id = "calib-stage";
  stageEl.className = "calib-stage";

  const framingBarEl = document.createElement("div");
  framingBarEl.className = "calib-framing-bar";
  framingBarEl.setAttribute("role", "tablist");
  framingBarEl.setAttribute("aria-label", "Кадрирование позы");

  const framingThumbEl = document.createElement("span");
  framingThumbEl.className = "calib-framing-thumb";
  framingThumbEl.setAttribute("aria-hidden", "true");
  framingBarEl.appendChild(framingThumbEl);

  /** @type {Record<string, HTMLButtonElement>} */
  const framingButtonsMap = {};
  for (const opt of CALIBRATION_FRAMING_SELECTOR_OPTIONS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "calib-framing-btn";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", "false");
    btn.dataset.framing = opt.key;
    btn.textContent = opt.label;
    framingButtonsMap[opt.key] = btn;
    framingBarEl.appendChild(btn);
  }

  const canvasSlotEl = document.createElement("div");
  canvasSlotEl.className = "calib-canvas-slot";
  const canvas = document.createElement("canvas");
  canvas.id = "calib-canvas";
  canvas.width = 320;
  canvas.height = 420;
  canvasSlotEl.appendChild(canvas);

  const { loupeEl, loupeCanvas } = createCalibrationLoupeDom();

  const hiddenBoxEl = document.createElement("div");
  hiddenBoxEl.className = "calib-hidden-box clear-glass is-collapsed";
  hiddenBoxEl.hidden = false;
  hiddenBoxEl.setAttribute("aria-hidden", "true");
  const hiddenHead = document.createElement("div");
  hiddenHead.className = "calib-hidden-head";
  const hiddenTitle = document.createElement("span");
  hiddenTitle.className = "calib-hidden-title";
  const hiddenPrefix = document.createElement("span");
  hiddenPrefix.textContent = "Скрытые точки: ";
  const hiddenCountEl = document.createElement("span");
  hiddenCountEl.id = "calib-hidden-count";
  hiddenCountEl.textContent = "0";
  hiddenTitle.append(hiddenPrefix, hiddenCountEl);
  const restoreAllBtn = document.createElement("button");
  restoreAllBtn.id = "calib-btn-restore-all";
  restoreAllBtn.type = "button";
  restoreAllBtn.className = "calib-restore-all";
  restoreAllBtn.hidden = true;
  restoreAllBtn.textContent = "Вернуть все";
  hiddenHead.append(hiddenTitle, restoreAllBtn);

  const hiddenChipsEl = document.createElement("div");
  hiddenChipsEl.id = "calib-hidden-chips";
  hiddenChipsEl.className = "calib-hidden-chips";
  hiddenBoxEl.append(hiddenHead, hiddenChipsEl);

  const { layerDockEl, layerButtons } = createCalibrationLayerDock();
  const { dockEl, undoBtn, swapLrBtn, mirrorBtn, resetBtn } = createCalibrationToolbarDock();
  const modeUi = createCalibrationModeDom(layerDockEl, dockEl);

  const framingHintEl = document.createElement("p");
  framingHintEl.id = "calib-info-label";
  framingHintEl.className = "calib-framing-hint";
  framingHintEl.setAttribute("aria-live", "polite");
  const framingHintTextEl = document.createElement("span");
  framingHintTextEl.id = "calib-framing-hint-text";
  framingHintTextEl.className = "calib-framing-hint-text";
  framingHintTextEl.textContent = "Потяни точку или нажми дважды, чтобы скрыть";
  framingHintEl.append(modeUi.hintPozyEl, framingHintTextEl);

  stageEl.append(
    framingBarEl,
    modeUi.pitchBtn,
    modeUi.statusChipEl,
    modeUi.unclumpPillEl,
    canvasSlotEl,
    modeUi.sparseCardEl,
    modeUi.faceErrorCardEl,
    framingHintEl,
    loupeEl
  );

  const actions = document.createElement("div");
  actions.className = "calib-actions";
  const nameInput = document.createElement("input");
  nameInput.id = "calib-name-input";
  nameInput.className = "calib-name-input";
  nameInput.type = "text";
  nameInput.maxLength = 40;
  nameInput.placeholder = "Название позы";
  nameInput.setAttribute("aria-label", "Название позы");

  const confirmBtn = document.createElement("button");
  confirmBtn.id = "calib-btn-confirm";
  confirmBtn.type = "button";
  confirmBtn.className = "btn-pearl btn-pearl--pill calib-save-btn";
  const confirmLabel = document.createElement("span");
  confirmLabel.textContent = "Снимать эту позу";
  confirmBtn.append(createUiIcon("camera", 16, 1.9), confirmLabel);
  actions.append(nameInput, confirmBtn);

  wrap.append(noticeEl, head, modeUi.modeTrackEl, stageEl, hiddenBoxEl, modeUi.controlsEl, actions);
  root.replaceChildren(wrap);

  return {
    noticeEl,
    backBtn,
    backLabelEl: backLabel,
    qrBtn,
    titleEl,
    subtitleEl,
    stageEl,
    canvasSlotEl,
    canvas,
    framingBarEl,
    framingThumbEl,
    framingButtons:
      /** @type {Record<import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection, HTMLButtonElement>} */ (
        framingButtonsMap
      ),
    framingHintEl,
    framingHintTextEl,
    loupeEl,
    loupeCanvas,
    hiddenBoxEl,
    hiddenCountEl,
    restoreAllBtn,
    hiddenChipsEl,
    layerDockEl,
    layerButtons,
    dockEl,
    undoBtn,
    swapLrBtn,
    mirrorBtn,
    resetBtn,
    nameInput,
    confirmBtn,
    modeUi
  };
}
