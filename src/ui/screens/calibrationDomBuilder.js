import {
  CALIBRATION_FRAMING_OPTIONS,
  CALIBRATION_LOUPE_SIZE
} from "../../core/calibrationLoupeLogic.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * @typedef {Object} CalibrationDomRefs
 * @property {HTMLElement} noticeEl
 * @property {HTMLButtonElement} backBtn
 * @property {HTMLElement} titleEl
 * @property {HTMLElement} subtitleEl
 * @property {HTMLElement} stageEl
 * @property {HTMLCanvasElement} canvas
 * @property {HTMLElement} framingBarEl
 * @property {HTMLElement} framingThumbEl
 * @property {Record<import("../../core/types.js").PoseFraming, HTMLButtonElement>} framingButtons
 * @property {HTMLElement} framingHintEl
 * @property {HTMLElement} loupeEl
 * @property {HTMLCanvasElement} loupeCanvas
 * @property {HTMLElement} hiddenBoxEl
 * @property {HTMLElement} hiddenCountEl
 * @property {HTMLButtonElement} restoreAllBtn
 * @property {HTMLElement} hiddenChipsEl
 * @property {HTMLButtonElement} undoBtn
 * @property {HTMLButtonElement} mirrorBtn
 * @property {HTMLButtonElement} resetBtn
 * @property {HTMLInputElement} nameInput
 * @property {HTMLButtonElement} confirmBtn
 */

/**
 * @param {string} id
 * @param {import("../uiIcons.js").UiIconName} iconName
 * @param {string} label
 */
function createToolButton(id, iconName, label) {
  const btn = document.createElement("button");
  btn.id = id;
  btn.type = "button";
  btn.className = "calib-tool-btn";
  const span = document.createElement("span");
  span.textContent = label;
  btn.append(createUiIcon(iconName, 14, 1.9), span);
  return btn;
}

/**
 * @returns {{ loupeEl: HTMLElement, loupeCanvas: HTMLCanvasElement }}
 */
function createLoupeDom() {
  const loupeEl = document.createElement("div");
  loupeEl.id = "calib-loupe";
  loupeEl.className = "calib-loupe";
  loupeEl.hidden = true;
  loupeEl.setAttribute("aria-hidden", "true");

  const loupeLens = document.createElement("div");
  loupeLens.className = "calib-loupe-lens";
  const loupeCanvas = document.createElement("canvas");
  loupeCanvas.className = "calib-loupe-canvas";
  loupeCanvas.width = CALIBRATION_LOUPE_SIZE;
  loupeCanvas.height = CALIBRATION_LOUPE_SIZE;

  const crosshair = document.createElement("div");
  crosshair.className = "calib-loupe-crosshair";
  const axisH = document.createElement("span");
  axisH.className = "calib-loupe-axis calib-loupe-axis--h";
  const axisV = document.createElement("span");
  axisV.className = "calib-loupe-axis calib-loupe-axis--v";
  crosshair.append(axisH, axisV);

  const sheen = document.createElement("div");
  sheen.className = "calib-loupe-sheen";
  loupeLens.append(loupeCanvas, crosshair, sheen);
  loupeEl.appendChild(loupeLens);
  return { loupeEl, loupeCanvas };
}

/**
 * Программно монтирует экран Калибровки v1.2 в чистый контейнер #screen-calibration.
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
  backLabel.textContent = "Назад";
  backBtn.append(createUiIcon("back", 15, 2), backLabel);

  const titles = document.createElement("div");
  titles.className = "calib-titles";
  const titleEl = document.createElement("b");
  titleEl.id = "calib-title";
  titleEl.textContent = "Калибровка";
  const subtitleEl = document.createElement("span");
  subtitleEl.id = "calib-subtitle";
  subtitleEl.textContent = "Калибровка · Полный";
  titles.append(titleEl, subtitleEl);

  const spacer = document.createElement("span");
  spacer.className = "calib-head-spacer";
  spacer.setAttribute("aria-hidden", "true");
  head.append(backBtn, titles, spacer);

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
  for (const opt of CALIBRATION_FRAMING_OPTIONS) {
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

  const canvasSlot = document.createElement("div");
  canvasSlot.className = "calib-canvas-slot";
  const canvas = document.createElement("canvas");
  canvas.id = "calib-canvas";
  canvas.width = 320;
  canvas.height = 420;
  canvasSlot.appendChild(canvas);

  const framingHintEl = document.createElement("p");
  framingHintEl.id = "calib-info-label";
  framingHintEl.className = "calib-framing-hint";
  framingHintEl.setAttribute("aria-live", "polite");
  framingHintEl.textContent = "Перетяни сустав или сделай 2×тап, чтобы скрыть точку";

  const { loupeEl, loupeCanvas } = createLoupeDom();
  stageEl.append(framingBarEl, canvasSlot, framingHintEl, loupeEl);

  const hiddenBoxEl = document.createElement("div");
  hiddenBoxEl.className = "calib-hidden-box clear-glass";
  hiddenBoxEl.hidden = true;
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

  const dock = document.createElement("div");
  dock.className = "calib-dock glass opal";
  const undoBtn = createToolButton("calib-btn-undo", "undo", "Отменить");
  undoBtn.disabled = true;
  const mirrorBtn = createToolButton("calib-btn-mirror", "flip", "Отразить");
  const resetBtn = createToolButton("calib-btn-reset", "reset", "Сброс");
  dock.append(undoBtn, mirrorBtn, resetBtn);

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
  confirmBtn.textContent = "Сохранить";
  actions.append(nameInput, confirmBtn);

  wrap.append(noticeEl, head, stageEl, hiddenBoxEl, dock, actions);
  root.replaceChildren(wrap);

  return {
    noticeEl,
    backBtn,
    titleEl,
    subtitleEl,
    stageEl,
    canvas,
    framingBarEl,
    framingThumbEl,
    framingButtons:
      /** @type {Record<import("../../core/types.js").PoseFraming, HTMLButtonElement>} */ (
        framingButtonsMap
      ),
    framingHintEl,
    loupeEl,
    loupeCanvas,
    hiddenBoxEl,
    hiddenCountEl,
    restoreAllBtn,
    hiddenChipsEl,
    undoBtn,
    mirrorBtn,
    resetBtn,
    nameInput,
    confirmBtn
  };
}
