import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";

/** @type {readonly [import("../../core/faceTypes.js").FaceGuideStyle, string][]} */
export const CALIBRATION_FACE_STYLES = [
  ["oval", "Овал"],
  ["axes", "Оси"]
];

/**
 * @typedef {Object} CalibrationPortraitDomRefs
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
 * Создаёт DOM-элементы портретного режима `[AI-40]` (`Овал | Оси`, карточка ошибки лица с Pozy)
 * и компактную кнопку выбора целевого ракурса камеры `[2.7]` (`#calib-btn-pitch`).
 * @returns {CalibrationPortraitDomRefs}
 */
export function createCalibrationPortraitDom() {
  const faceStyleTrackEl = document.createElement("div");
  faceStyleTrackEl.id = "calib-face-style-track";
  faceStyleTrackEl.className = "calib-face-style seg-track seg-track--2 glass opal";
  faceStyleTrackEl.setAttribute("role", "tablist");
  faceStyleTrackEl.setAttribute("aria-label", "Стиль портретной направляющей");
  faceStyleTrackEl.style.setProperty("--seg-count", "2");
  faceStyleTrackEl.style.setProperty("--seg-index", "0");
  faceStyleTrackEl.hidden = true;

  const styleThumb = document.createElement("span");
  styleThumb.className = "seg-sliding-thumb";
  styleThumb.setAttribute("aria-hidden", "true");
  faceStyleTrackEl.appendChild(styleThumb);

  /** @type {Record<string, HTMLButtonElement>} */
  const styleButtonsMap = {};
  for (const [styleKey, label] of CALIBRATION_FACE_STYLES) {
    const btn = document.createElement("button");
    btn.id = styleKey === "oval" ? "calib-face-style-oval" : "calib-face-style-axes";
    btn.type = "button";
    btn.className =
      styleKey === "oval"
        ? "seg-item calib-face-style-btn is-active"
        : "seg-item calib-face-style-btn";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", styleKey === "oval" ? "true" : "false");
    btn.dataset.faceStyle = styleKey;
    btn.setAttribute("data-face-style", styleKey);
    btn.textContent = label;
    styleButtonsMap[styleKey] = btn;
    faceStyleTrackEl.appendChild(btn);
  }

  const faceErrorCardEl = document.createElement("div");
  faceErrorCardEl.id = "calib-face-error-card";
  faceErrorCardEl.className = "calib-face-error-card clear-glass";
  faceErrorCardEl.setAttribute("role", "status");
  faceErrorCardEl.setAttribute("aria-live", "polite");
  faceErrorCardEl.hidden = true;

  const mascotWrap = document.createElement("span");
  mascotWrap.className = "pozy-squircle--chip";
  mascotWrap.setAttribute("aria-hidden", "true");

  /** @type {ReturnType<typeof createSquircleMascot> | null} */
  let errorMascot = null;

  const errorTextEl = document.createElement("span");
  errorTextEl.className = "calib-face-error-text";
  errorTextEl.textContent = "Лицо не видно в кадре";

  const faceSwitchSkeletonBtn = document.createElement("button");
  faceSwitchSkeletonBtn.id = "calib-btn-switch-skeleton";
  faceSwitchSkeletonBtn.type = "button";
  faceSwitchSkeletonBtn.className = "calib-sparse-btn calib-face-switch-btn";
  faceSwitchSkeletonBtn.textContent = "В «Скелет»";

  faceErrorCardEl.append(mascotWrap, errorTextEl, faceSwitchSkeletonBtn);

  /** @param {boolean} visible */
  function setFaceErrorVisible(visible) {
    faceErrorCardEl.hidden = !visible;
    if (visible && !errorMascot) {
      errorMascot = createSquircleMascot({
        size: "mini",
        interactive: false,
        active: false,
        fixedExpression: "puzzled"
      });
      mascotWrap.replaceChildren(errorMascot.el);
    }
  }

  const pitchBtn = document.createElement("button");
  pitchBtn.id = "calib-btn-pitch";
  pitchBtn.type = "button";
  pitchBtn.className = "calib-pitch-btn clear-glass";
  pitchBtn.setAttribute("aria-pressed", "false");
  pitchBtn.setAttribute("aria-label", "Целевой ракурс камеры: любой");

  const pitchLabelEl = document.createElement("span");
  pitchLabelEl.id = "calib-pitch-label";
  pitchLabelEl.className = "calib-pitch-label tabnum";
  pitchLabelEl.textContent = "Ракурс";

  pitchBtn.append(createUiIcon("tiltAngle", 13, 1.8), pitchLabelEl);

  return {
    faceStyleTrackEl,
    faceStyleButtons:
      /** @type {Record<import("../../core/faceTypes.js").FaceGuideStyle, HTMLButtonElement>} */ (
        styleButtonsMap
      ),
    faceErrorCardEl,
    faceSwitchSkeletonBtn,
    setFaceErrorVisible,
    pitchBtn,
    pitchLabelEl,
    destroy: () => {
      if (errorMascot) {
        errorMascot.destroy();
        errorMascot = null;
      }
      mascotWrap.replaceChildren();
    }
  };
}
