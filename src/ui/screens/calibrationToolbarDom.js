import { CALIBRATION_LOUPE_SIZE } from "../../core/calibrationLoupeLogic.js";
import { createUiIcon } from "../uiIcons.js";

/** @type {readonly [import("./calibrationSilhouetteHelper.js").CalibrationLayerMode, string][]} */
export const CALIBRATION_LAYER_MODES = [
  ["outline", "Контур"],
  ["skeleton", "Линии"],
  ["ghost", "Призрак"]
];

/**
 * Создаёт стандартную кнопку тулбара Калибровки (иконка 13px + подпись в 1 строку).
 * @param {string} id
 * @param {import("../uiIcons.js").UiIconName} iconName
 * @param {string} label
 * @returns {HTMLButtonElement}
 */
function createToolButton(id, iconName, label) {
  const btn = document.createElement("button");
  btn.id = id;
  btn.type = "button";
  btn.className = "calib-tool-btn";
  const span = document.createElement("span");
  span.textContent = label;
  btn.append(createUiIcon(iconName, 13, 1.9), span);
  return btn;
}

/**
 * Создаёт 1-Tap кнопку свопа сторон `Л ↔ П` с цветовой кодировкой `--coat-c1` / `--coat-c2`.
 * @returns {HTMLButtonElement}
 */
function createSwapLrButton() {
  const btn = document.createElement("button");
  btn.id = "calib-btn-swap-lr";
  btn.type = "button";
  btn.className = "calib-tool-btn calib-tool-btn--swap";
  btn.setAttribute("aria-pressed", "false");
  btn.setAttribute("aria-disabled", "false");
  btn.setAttribute("aria-label", "Поменять левую и правую стороны скелета");
  btn.title = "Поменять левую и правую стороны скелета";

  const glyph = document.createElement("span");
  glyph.className = "calib-lr-glyph";
  const leftSpan = document.createElement("span");
  leftSpan.className = "calib-lr-l";
  leftSpan.textContent = "Л";
  const arrowSpan = document.createElement("span");
  arrowSpan.className = "calib-lr-arrow";
  arrowSpan.textContent = "↔";
  const rightSpan = document.createElement("span");
  rightSpan.className = "calib-lr-r";
  rightSpan.textContent = "П";

  glyph.append(leftSpan, arrowSpan, rightSpan);
  btn.appendChild(glyph);
  return btn;
}

/**
 * Создаёт DOM оптической лупы `112px` (`.calib-loupe`).
 * @returns {{ loupeEl: HTMLElement, loupeCanvas: HTMLCanvasElement }}
 */
export function createCalibrationLoupeDom() {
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
 * Создаёт слайдинг-сегмент слоёв `Контур | Линии | Призрак` в стиле Opal Layer 2.
 * @returns {{
 *   layerDockEl: HTMLElement,
 *   layerButtons: Record<import("./calibrationSilhouetteHelper.js").CalibrationLayerMode, HTMLButtonElement>
 * }}
 */
export function createCalibrationLayerDock() {
  const layerDockEl = document.createElement("div");
  layerDockEl.className = "calib-layer-dock glass opal";
  layerDockEl.setAttribute("role", "tablist");
  layerDockEl.setAttribute("aria-label", "Стиль наложения");
  layerDockEl.style.setProperty("--layer-idx", "1");

  const thumb = document.createElement("span");
  thumb.className = "calib-layer-thumb";
  thumb.setAttribute("aria-hidden", "true");
  layerDockEl.appendChild(thumb);

  /** @type {Record<string, HTMLButtonElement>} */
  const buttons = {};
  for (const [key, label] of CALIBRATION_LAYER_MODES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "calib-layer-btn";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", key === "skeleton" ? "true" : "false");
    btn.dataset.layer = key;
    btn.textContent = label;
    buttons[key] = btn;
    layerDockEl.appendChild(btn);
  }

  return {
    layerDockEl,
    layerButtons:
      /** @type {Record<import("./calibrationSilhouetteHelper.js").CalibrationLayerMode, HTMLButtonElement>} */ (
        buttons
      )
  };
}

/**
 * Создаёт 4-кнопочный тулбар Калибровки `.calib-dock.calib-dock--4.glass.opal`:
 * `Отменить | Л ↔ П | Отразить | Сброс` (в режиме `Силуэт` переключается на `.calib-dock--2`).
 * @returns {{
 *   dockEl: HTMLElement,
 *   undoBtn: HTMLButtonElement,
 *   swapLrBtn: HTMLButtonElement,
 *   mirrorBtn: HTMLButtonElement,
 *   resetBtn: HTMLButtonElement
 * }}
 */
export function createCalibrationToolbarDock() {
  const dockEl = document.createElement("div");
  dockEl.className = "calib-dock calib-dock--4 glass opal";

  const undoBtn = createToolButton("calib-btn-undo", "undo", "Отменить");
  undoBtn.disabled = true;
  const swapLrBtn = createSwapLrButton();
  const mirrorBtn = createToolButton("calib-btn-mirror", "flip", "Отразить");
  const resetBtn = createToolButton("calib-btn-reset", "reset", "Сброс");
  resetBtn.disabled = true;

  dockEl.append(undoBtn, swapLrBtn, mirrorBtn, resetBtn);
  return { dockEl, undoBtn, swapLrBtn, mirrorBtn, resetBtn };
}
