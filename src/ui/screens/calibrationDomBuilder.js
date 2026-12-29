import { getCalibrationFramingSelectorOptions } from "../../core/calibrationLoupeLogic.js";
import { t } from "../../core/i18n.js";
import { markI18n } from "../i18nDom.js";
import { createUiIcon } from "../uiIcons.js";

/** @type {Readonly<Record<import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection, string>>} */
const FRAMING_I18N_KEYS = Object.freeze({
  auto: "common.auto",
  full: "calib.fr.full",
  waist: "calib.fr.waist",
  closeup: "calib.fr.closeup"
});
import { createCalibrationMentorView } from "./calibrationMentorView.js";
import { createCalibrationModeDom } from "./calibrationModeDom.js";
import {
  createCalibrationLoupeDom,
  createCalibrationToolbarDock
} from "./calibrationToolbarDom.js";

/**
 * @typedef {Object} CalibrationDomRefs
 * @property {HTMLElement} noticeEl
 * @property {HTMLButtonElement} backBtn
 * @property {HTMLElement} backLabelEl
 * @property {HTMLButtonElement} qrBtn
 * @property {HTMLButtonElement} titleBtn
 * @property {HTMLElement} titleEl
 * @property {HTMLElement} subtitleEl
 * @property {HTMLElement} stageEl
 * @property {HTMLElement} hudTopEl
 * @property {HTMLElement} canvasSlotEl
 * @property {HTMLCanvasElement} canvas
 * @property {HTMLElement} framingBarEl
 * @property {HTMLElement} framingThumbEl
 * @property {Record<import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection, HTMLButtonElement>} framingButtons
 * @property {HTMLButtonElement} framingHintEl
 * @property {HTMLElement} framingHintTextEl
 * @property {HTMLElement} loupeEl
 * @property {HTMLCanvasElement} loupeCanvas
 * @property {HTMLElement} hiddenBoxEl
 * @property {HTMLElement} hiddenCountEl
 * @property {HTMLButtonElement} restoreAllBtn
 * @property {HTMLElement} hiddenChipsEl
 * @property {HTMLElement} dockEl
 * @property {HTMLButtonElement} undoBtn
 * @property {HTMLButtonElement} swapLrBtn
 * @property {HTMLButtonElement} mirrorBtn
 * @property {HTMLButtonElement} resetBtn
 * @property {HTMLInputElement} nameInput
 * @property {HTMLButtonElement} confirmBtn
 * @property {import("./calibrationModeDom.js").CalibrationModeDomRefs} modeUi
 * @property {import("./calibrationMentorView.js").CalibrationMentorViewRefs} mentorUi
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
  backLabel.textContent = t("tab.poses", "RU");
  backBtn.append(createUiIcon("back", 15, 2), backLabel);

  const titles = document.createElement("div");
  titles.className = "calib-titles";

  const titleBtn = document.createElement("button");
  titleBtn.id = "calib-title-btn";
  titleBtn.type = "button";
  titleBtn.className = "calib-title-btn";
  markI18n(titleBtn, "calib.editName", "aria");

  const titleEl = document.createElement("b");
  titleEl.id = "calib-title";
  titleEl.textContent = t("screen.calibration", "RU");
  const editIcon = document.createElement("span");
  editIcon.className = "calib-title-edit-ic";
  editIcon.setAttribute("aria-hidden", "true");
  editIcon.appendChild(createUiIcon("pencil", 12, 2));
  titleBtn.append(titleEl, editIcon);

  const nameInput = document.createElement("input");
  nameInput.id = "calib-name-input";
  nameInput.className = "calib-name-input";
  nameInput.type = "text";
  nameInput.maxLength = 40;
  markI18n(markI18n(nameInput, "calib.namePh", "placeholder"), "calib.namePh", "aria");
  nameInput.hidden = true;

  const subtitleEl = document.createElement("span");
  subtitleEl.id = "calib-subtitle";
  subtitleEl.textContent = t("calib.fr.subFull", "RU");
  titles.append(titleBtn, nameInput, subtitleEl);

  const qrBtn = document.createElement("button");
  qrBtn.id = "calib-btn-qr";
  qrBtn.type = "button";
  qrBtn.className = "calib-pill-nav calib-qr-btn glass opal";
  const qrLabel = markI18n(document.createElement("span"), "calib.qrPose");
  qrBtn.append(createUiIcon("qr", 14, 1.9), qrLabel);

  head.append(backBtn, titles, qrBtn);

  const stageEl = document.createElement("div");
  stageEl.id = "calib-stage";
  stageEl.className = "calib-stage";

  const framingBarEl = document.createElement("div");
  framingBarEl.className = "calib-framing-bar";
  framingBarEl.setAttribute("role", "tablist");
  markI18n(framingBarEl, "calib.framingAria", "aria");

  const framingThumbEl = document.createElement("span");
  framingThumbEl.className = "calib-framing-thumb";
  framingThumbEl.setAttribute("aria-hidden", "true");
  framingBarEl.appendChild(framingThumbEl);

  /** @type {Record<string, HTMLButtonElement>} */
  const framingButtonsMap = {};
  for (const opt of getCalibrationFramingSelectorOptions("RU")) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "calib-framing-btn";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", "false");
    btn.dataset.framing = opt.key;
    markI18n(btn, FRAMING_I18N_KEYS[opt.key]);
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
  const hiddenPrefix = markI18n(document.createElement("span"), "calib.hiddenPrefix");
  const hiddenCountEl = document.createElement("span");
  hiddenCountEl.id = "calib-hidden-count";
  hiddenCountEl.textContent = "0";
  hiddenTitle.append(hiddenPrefix, hiddenCountEl);
  const restoreAllBtn = document.createElement("button");
  restoreAllBtn.id = "calib-btn-restore-all";
  restoreAllBtn.type = "button";
  restoreAllBtn.className = "calib-restore-all";
  restoreAllBtn.hidden = true;
  markI18n(restoreAllBtn, "calib.restoreAll");
  hiddenHead.append(hiddenTitle, restoreAllBtn);

  const hiddenChipsEl = document.createElement("div");
  hiddenChipsEl.id = "calib-hidden-chips";
  hiddenChipsEl.className = "calib-hidden-chips";
  hiddenBoxEl.append(hiddenHead, hiddenChipsEl);

  const { dockEl, undoBtn, swapLrBtn, mirrorBtn, resetBtn } = createCalibrationToolbarDock();
  const modeUi = createCalibrationModeDom(dockEl);
  const mentorUi = createCalibrationMentorView();

  const hudTopEl = document.createElement("div");
  hudTopEl.className = "calib-hud-top";
  hudTopEl.append(framingBarEl, modeUi.pitchBtn);

  stageEl.append(
    hudTopEl,
    canvasSlotEl,
    modeUi.unclumpPillEl,
    modeUi.sparseCardEl,
    modeUi.faceErrorCardEl,
    mentorUi.noHumanCardEl,
    mentorUi.pozyStripEl,
    loupeEl
  );

  const actions = document.createElement("div");
  actions.className = "calib-actions";

  const confirmBtn = document.createElement("button");
  confirmBtn.id = "calib-btn-confirm";
  confirmBtn.type = "button";
  confirmBtn.className = "btn-pearl btn-pearl--pill calib-save-btn";
  const confirmLabel = markI18n(document.createElement("span"), "calib.shootPose");
  confirmBtn.append(createUiIcon("camera", 16, 1.9), confirmLabel);
  actions.append(confirmBtn);

  wrap.append(noticeEl, head, modeUi.modeTrackEl, stageEl, hiddenBoxEl, modeUi.controlsEl, actions);
  root.replaceChildren(wrap);

  return {
    noticeEl,
    backBtn,
    backLabelEl: backLabel,
    qrBtn,
    titleBtn,
    titleEl,
    subtitleEl,
    stageEl,
    hudTopEl,
    canvasSlotEl,
    canvas,
    framingBarEl,
    framingThumbEl,
    framingButtons:
      /** @type {Record<import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection, HTMLButtonElement>} */ (
        framingButtonsMap
      ),
    framingHintEl: mentorUi.pozyStripEl,
    framingHintTextEl: mentorUi.pozyTextEl,
    loupeEl,
    loupeCanvas,
    hiddenBoxEl,
    hiddenCountEl,
    restoreAllBtn,
    hiddenChipsEl,
    dockEl,
    undoBtn,
    swapLrBtn,
    mirrorBtn,
    resetBtn,
    nameInput,
    confirmBtn,
    modeUi,
    mentorUi
  };
}
