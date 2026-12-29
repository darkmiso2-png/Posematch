import { t } from "../../core/i18n.js";
import { getConditionLabel } from "../../core/ideasConditions.js";
import { DEFAULT_SILHOUETTE_OPACITY } from "../../core/trackingModeLogic.js";
import { markI18n } from "../i18nDom.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createCalibrationPortraitDom } from "./calibrationPortraitDom.js";

/** @type {readonly [import("../../core/types.js").TrackingMode, string][]} */
export const CALIBRATION_TRACKING_MODES = [
  ["skeleton", t("cam.dock.skeleton", "RU")],
  ["silhouette", getConditionLabel("silhouette", "RU")],
  ["face", t("poses.filterCloseup", "RU")]
];

/**
 * @typedef {Object} CalibrationModeDomRefs
 * @property {HTMLElement} modeTrackEl
 * @property {Record<import("../../core/types.js").TrackingMode, HTMLButtonElement>} modeButtons
 * @property {HTMLElement} unclumpPillEl
 * @property {HTMLButtonElement} unclumpBodyBtn
 * @property {HTMLButtonElement} unclumpCloseBtn
 * @property {(visible: boolean) => void} setUnclumpPill
 * @property {HTMLElement} sparseCardEl
 * @property {HTMLButtonElement} sparseSwitchBtn
 * @property {HTMLElement} controlsEl
 * @property {HTMLElement} silOpacityBarEl
 * @property {HTMLInputElement} silOpacityInput
 * @property {HTMLElement} silOpacityFillEl
 * @property {HTMLElement} silOpacityValEl
 * @property {HTMLElement} faceStyleTrackEl
 * @property {Record<import("../../core/faceTypes.js").FaceGuideStyle, HTMLButtonElement>} faceStyleButtons
 * @property {HTMLElement} faceErrorCardEl
 * @property {HTMLButtonElement} faceSwitchSkeletonBtn
 * @property {(visible: boolean) => void} setFaceErrorVisible
 * @property {HTMLButtonElement} pitchBtn
 * @property {HTMLElement} pitchLabelEl
 * @property {() => void} destroy
 */

/**
 * Создаёт интерактивную пилюлю авто-раздвижки `.calib-unclump-pill` (тап объясняет через Пози, 0 `.app-toast`).
 * @returns {{
 *   unclumpPillEl: HTMLElement,
 *   unclumpBodyBtn: HTMLButtonElement,
 *   unclumpCloseBtn: HTMLButtonElement,
 *   setUnclumpPill: (visible: boolean) => void,
 *   destroyMascot: () => void
 * }}
 */
function createUnclumpPillDom() {
  const unclumpPillEl = document.createElement("div");
  unclumpPillEl.id = "calib-unclump-pill";
  unclumpPillEl.className = "calib-unclump-pill";
  unclumpPillEl.setAttribute("role", "status");
  unclumpPillEl.setAttribute("aria-live", "polite");
  unclumpPillEl.hidden = true;

  const unclumpBodyBtn = document.createElement("button");
  unclumpBodyBtn.id = "calib-unclump-body";
  unclumpBodyBtn.type = "button";
  unclumpBodyBtn.className = "calib-unclump-body";
  markI18n(unclumpBodyBtn, "calib.unclumpAria", "aria");

  const mascotWrap = document.createElement("span");
  mascotWrap.className = "pozy-squircle--chip";
  mascotWrap.setAttribute("aria-hidden", "true");
  const unclumpMascot = createSquircleMascot({
    size: "mini",
    interactive: false,
    active: false,
    fixedExpression: "happy"
  });
  mascotWrap.appendChild(unclumpMascot.el);

  const textEl = document.createElement("span");
  textEl.className = "calib-unclump-text";
  markI18n(textEl, "calib.unclumpBadge");
  unclumpBodyBtn.append(mascotWrap, textEl);

  const unclumpCloseBtn = document.createElement("button");
  unclumpCloseBtn.id = "calib-unclump-close";
  unclumpCloseBtn.type = "button";
  unclumpCloseBtn.className = "calib-unclump-close";
  markI18n(unclumpCloseBtn, "common.closeNotice", "aria");
  unclumpCloseBtn.textContent = "×";

  unclumpPillEl.append(unclumpBodyBtn, unclumpCloseBtn);

  return {
    unclumpPillEl,
    unclumpBodyBtn,
    unclumpCloseBtn,
    setUnclumpPill: (visible) => {
      unclumpPillEl.hidden = !visible;
    },
    destroyMascot: () => {
      unclumpMascot.destroy();
    }
  };
}

/**
 * Создаёт DOM-элементы 3-вкладочного переключения режимов (`Скелет | Силуэт | Портрет`),
 * интерактивной пилюли раздвижки с мини-сквирклом Pozy, карточки `< 2` сегментов,
 * бара видимости силуэта, портретных контролов `[AI-40]` и кнопки ракурса `[2.7]`.
 * @param {HTMLElement} dockEl
 * @returns {CalibrationModeDomRefs}
 */
export function createCalibrationModeDom(dockEl) {
  const modeTrackEl = document.createElement("div");
  modeTrackEl.id = "calib-mode-track";
  modeTrackEl.className = "calib-mode-track seg-track seg-track--3 glass opal";
  modeTrackEl.setAttribute("role", "tablist");
  markI18n(modeTrackEl, "calib.modeAria", "aria");
  modeTrackEl.style.setProperty("--seg-count", "3");
  modeTrackEl.style.setProperty("--seg-index", "0");

  const modeThumb = document.createElement("span");
  modeThumb.className = "seg-sliding-thumb";
  modeThumb.setAttribute("aria-hidden", "true");
  modeTrackEl.appendChild(modeThumb);

  /** @type {Record<string, HTMLButtonElement>} */
  const modeButtonsMap = {};
  for (const [modeKey, label] of CALIBRATION_TRACKING_MODES) {
    const btn = document.createElement("button");
    btn.id = `calib-mode-${modeKey}`;
    btn.type = "button";
    btn.className =
      modeKey === "skeleton" ? "seg-item calib-mode-btn is-active" : "seg-item calib-mode-btn";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", modeKey === "skeleton" ? "true" : "false");
    btn.dataset.trackingMode = modeKey;
    btn.setAttribute("data-tracking-mode", modeKey);
    if (modeKey === "skeleton") markI18n(btn, "cam.dock.skeleton");
    else if (modeKey === "face") markI18n(btn, "poses.filterCloseup");
    else btn.textContent = label;
    modeButtonsMap[modeKey] = btn;
    modeTrackEl.appendChild(btn);
  }

  const unclumpDom = createUnclumpPillDom();

  const sparseCardEl = document.createElement("div");
  sparseCardEl.id = "calib-sparse-card";
  sparseCardEl.className = "calib-sparse-card clear-glass";
  sparseCardEl.setAttribute("role", "status");
  sparseCardEl.hidden = true;

  const sparseText = markI18n(document.createElement("span"), "calib.tooFew");
  const sparseSwitchBtn = document.createElement("button");
  sparseSwitchBtn.id = "calib-btn-switch-silhouette";
  sparseSwitchBtn.type = "button";
  sparseSwitchBtn.className = "calib-sparse-btn";
  markI18n(sparseSwitchBtn, "calib.toSil");
  sparseCardEl.append(sparseText, sparseSwitchBtn);

  const silOpacityBarEl = document.createElement("div");
  silOpacityBarEl.id = "calib-sil-opacity-bar";
  silOpacityBarEl.className = "calib-sil-opacity-bar glass opal";
  silOpacityBarEl.hidden = true;

  const silLabel = document.createElement("label");
  silLabel.className = "calib-sil-opacity-label";
  silLabel.htmlFor = "calib-sil-opacity";
  markI18n(silLabel, "cam.dock.opacity");

  const rangeWrap = document.createElement("div");
  rangeWrap.className = "set-range-wrap calib-sil-range-wrap";
  const rangeTrack = document.createElement("div");
  rangeTrack.className = "set-range-track";
  const silOpacityFillEl = document.createElement("div");
  silOpacityFillEl.className = "set-range-fill";
  silOpacityFillEl.style.setProperty("--range-pct", `${DEFAULT_SILHOUETTE_OPACITY}%`);
  rangeTrack.appendChild(silOpacityFillEl);

  const silOpacityInput = document.createElement("input");
  silOpacityInput.id = "calib-sil-opacity";
  silOpacityInput.className = "set-range-input";
  silOpacityInput.type = "range";
  silOpacityInput.min = "0";
  silOpacityInput.max = "100";
  silOpacityInput.step = "1";
  silOpacityInput.value = String(DEFAULT_SILHOUETTE_OPACITY);
  markI18n(silOpacityInput, "calib.silOpacityAria", "aria");
  rangeWrap.append(rangeTrack, silOpacityInput);

  const silOpacityValEl = document.createElement("span");
  silOpacityValEl.id = "calib-sil-opacity-val";
  silOpacityValEl.className = "calib-sil-opacity-val tabnum";
  silOpacityValEl.textContent = `${DEFAULT_SILHOUETTE_OPACITY}%`;
  silOpacityBarEl.append(silLabel, rangeWrap, silOpacityValEl);

  const portraitDom = createCalibrationPortraitDom();

  const controlsEl = document.createElement("div");
  controlsEl.className = "calib-mode-controls";
  controlsEl.append(silOpacityBarEl, portraitDom.faceStyleTrackEl, dockEl);

  return {
    modeTrackEl,
    modeButtons:
      /** @type {Record<import("../../core/types.js").TrackingMode, HTMLButtonElement>} */ (
        modeButtonsMap
      ),
    unclumpPillEl: unclumpDom.unclumpPillEl,
    unclumpBodyBtn: unclumpDom.unclumpBodyBtn,
    unclumpCloseBtn: unclumpDom.unclumpCloseBtn,
    setUnclumpPill: unclumpDom.setUnclumpPill,
    sparseCardEl,
    sparseSwitchBtn,
    controlsEl,
    silOpacityBarEl,
    silOpacityInput,
    silOpacityFillEl,
    silOpacityValEl,
    faceStyleTrackEl: portraitDom.faceStyleTrackEl,
    faceStyleButtons: portraitDom.faceStyleButtons,
    faceErrorCardEl: portraitDom.faceErrorCardEl,
    faceSwitchSkeletonBtn: portraitDom.faceSwitchSkeletonBtn,
    setFaceErrorVisible: portraitDom.setFaceErrorVisible,
    pitchBtn: portraitDom.pitchBtn,
    pitchLabelEl: portraitDom.pitchLabelEl,
    destroy: () => {
      unclumpDom.destroyMascot();
      portraitDom.destroy();
    }
  };
}
