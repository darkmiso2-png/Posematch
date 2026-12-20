import { DEFAULT_SILHOUETTE_OPACITY } from "../../core/trackingModeLogic.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createCalibrationPortraitDom } from "./calibrationPortraitDom.js";

/** @type {readonly [import("../../core/types.js").TrackingMode, string][]} */
export const CALIBRATION_TRACKING_MODES = [
  ["skeleton", "Скелет"],
  ["silhouette", "Силуэт"],
  ["face", "Портрет"]
];

/**
 * @typedef {Object} CalibrationModeDomRefs
 * @property {HTMLElement} modeTrackEl
 * @property {Record<import("../../core/types.js").TrackingMode, HTMLButtonElement>} modeButtons
 * @property {HTMLElement} statusChipEl
 * @property {(visible: boolean, expression?: "idle" | "puzzled", text?: string) => void} setStatusChip
 * @property {HTMLElement} unclumpPillEl
 * @property {HTMLButtonElement} unclumpCloseBtn
 * @property {(visible: boolean) => void} setUnclumpPill
 * @property {HTMLElement} hintPozyEl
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
 * Создаёт встроенную тихую пилюлю авто-раздвижки `.calib-unclump-pill` (0 `.app-toast`).
 * @returns {{
 *   unclumpPillEl: HTMLElement,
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
  textEl.textContent = "Развёл близкие точки";

  const unclumpCloseBtn = document.createElement("button");
  unclumpCloseBtn.id = "calib-unclump-close";
  unclumpCloseBtn.type = "button";
  unclumpCloseBtn.className = "calib-unclump-close";
  unclumpCloseBtn.setAttribute("aria-label", "Скрыть уведомление");
  unclumpCloseBtn.textContent = "×";

  unclumpPillEl.append(mascotWrap, textEl, unclumpCloseBtn);

  return {
    unclumpPillEl,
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
 * статус-чипа и пилюли раздвижки с мини-сквирклом Pozy, карточки `< 2` сегментов,
 * бара видимости силуэта, портретных контролов `[AI-40]` и кнопки ракурса `[2.7]`.
 * @param {HTMLElement} layerDockEl
 * @param {HTMLElement} dockEl
 * @returns {CalibrationModeDomRefs}
 */
export function createCalibrationModeDom(layerDockEl, dockEl) {
  const modeTrackEl = document.createElement("div");
  modeTrackEl.id = "calib-mode-track";
  modeTrackEl.className = "calib-mode-track seg-track seg-track--3 glass opal";
  modeTrackEl.setAttribute("role", "tablist");
  modeTrackEl.setAttribute("aria-label", "Режим трекинга позы");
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
    btn.textContent = label;
    modeButtonsMap[modeKey] = btn;
    modeTrackEl.appendChild(btn);
  }

  const statusChipEl = document.createElement("div");
  statusChipEl.id = "calib-status-chip";
  statusChipEl.className = "calib-status-chip clear-glass";
  statusChipEl.setAttribute("role", "status");
  statusChipEl.setAttribute("aria-live", "polite");
  statusChipEl.hidden = true;

  const mascotWrap = document.createElement("span");
  mascotWrap.className = "pozy-squircle--chip";
  const mascot = createSquircleMascot({
    size: "mini",
    interactive: false,
    active: false,
    fixedExpression: "idle"
  });
  mascotWrap.appendChild(mascot.el);

  const statusTextEl = document.createElement("span");
  statusTextEl.className = "calib-status-chip-text";
  statusChipEl.append(mascotWrap, statusTextEl);

  /** @type {"idle" | "puzzled"} */
  let lastExpr = "idle";
  let lastText = "";

  /**
   * @param {boolean} visible
   * @param {"idle" | "puzzled"} [expression]
   * @param {string} [text]
   */
  function setStatusChip(visible, expression = "idle", text = "") {
    statusChipEl.hidden = !visible;
    if (!visible) return;
    if (expression !== lastExpr) {
      lastExpr = expression;
      mascot.update({ fixedExpression: expression });
    }
    if (text !== lastText) {
      lastText = text;
      statusTextEl.textContent = text;
    }
  }

  const unclumpDom = createUnclumpPillDom();

  const hintPozyEl = document.createElement("span");
  hintPozyEl.id = "calib-hint-pozy";
  hintPozyEl.className = "pozy-squircle--inline";
  hintPozyEl.setAttribute("aria-hidden", "true");
  hintPozyEl.hidden = true;
  const hintMascot = createSquircleMascot({
    size: "mini",
    interactive: false,
    active: false,
    fixedExpression: "idle"
  });
  hintPozyEl.appendChild(hintMascot.el);

  const sparseCardEl = document.createElement("div");
  sparseCardEl.id = "calib-sparse-card";
  sparseCardEl.className = "calib-sparse-card clear-glass";
  sparseCardEl.setAttribute("role", "status");
  sparseCardEl.hidden = true;

  const sparseText = document.createElement("span");
  sparseText.textContent = "Мало точек для скелета";
  const sparseSwitchBtn = document.createElement("button");
  sparseSwitchBtn.id = "calib-btn-switch-silhouette";
  sparseSwitchBtn.type = "button";
  sparseSwitchBtn.className = "calib-sparse-btn";
  sparseSwitchBtn.textContent = "В «Силуэт»";
  sparseCardEl.append(sparseText, sparseSwitchBtn);

  const silOpacityBarEl = document.createElement("div");
  silOpacityBarEl.id = "calib-sil-opacity-bar";
  silOpacityBarEl.className = "calib-sil-opacity-bar glass opal";
  silOpacityBarEl.hidden = true;

  const silLabel = document.createElement("label");
  silLabel.className = "calib-sil-opacity-label";
  silLabel.htmlFor = "calib-sil-opacity";
  silLabel.textContent = "Видимость";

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
  silOpacityInput.setAttribute("aria-label", "Видимость силуэта");
  rangeWrap.append(rangeTrack, silOpacityInput);

  const silOpacityValEl = document.createElement("span");
  silOpacityValEl.id = "calib-sil-opacity-val";
  silOpacityValEl.className = "calib-sil-opacity-val tabnum";
  silOpacityValEl.textContent = `${DEFAULT_SILHOUETTE_OPACITY}%`;
  silOpacityBarEl.append(silLabel, rangeWrap, silOpacityValEl);

  const portraitDom = createCalibrationPortraitDom();

  const controlsEl = document.createElement("div");
  controlsEl.className = "calib-mode-controls";
  controlsEl.append(layerDockEl, silOpacityBarEl, portraitDom.faceStyleTrackEl, dockEl);

  return {
    modeTrackEl,
    modeButtons:
      /** @type {Record<import("../../core/types.js").TrackingMode, HTMLButtonElement>} */ (
        modeButtonsMap
      ),
    statusChipEl,
    setStatusChip,
    unclumpPillEl: unclumpDom.unclumpPillEl,
    unclumpCloseBtn: unclumpDom.unclumpCloseBtn,
    setUnclumpPill: unclumpDom.setUnclumpPill,
    hintPozyEl,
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
      mascot.destroy();
      unclumpDom.destroyMascot();
      hintMascot.destroy();
      portraitDom.destroy();
    }
  };
}
