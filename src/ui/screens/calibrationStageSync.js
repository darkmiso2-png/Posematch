import {
  computePortraitZoomOrigin,
  formatCalibrationHeaderSubtitle,
  haveLandmarksChanged
} from "../../core/calibrationFramingLogic.js";
import { countActiveSegments } from "../../core/calibrationLogic.js";
import {
  CALIBRATION_FRAMING_SELECTOR_OPTIONS,
  getCalibrationFramingDisplay
} from "../../core/calibrationLoupeLogic.js";
import { DEFAULT_SILHOUETTE_OPACITY } from "../../core/trackingModeLogic.js";
import {
  readCalibrationCoatingPalette,
  renderCalibrationStageCanvas,
  updateCalibrationLoupeOverlay
} from "./calibrationCanvasRenderer.js";
import { CALIBRATION_LAYER_MODES } from "./calibrationDomBuilder.js";
import { CALIBRATION_TRACKING_MODES } from "./calibrationModeDom.js";
import { renderHiddenJointChips } from "./calibrationViewHelpers.js";

const MIN_SKELETON_SEGMENTS = 2;

/**
 * Формирует лаконичную подсказку под сценой без склеек через `·`.
 * @param {{
 *   trackingMode: import("../../core/types.js").TrackingMode,
 *   currentFraming: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *   resolvedFraming: import("../../core/types.js").PoseFraming,
 *   currentLayerMode: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode,
 *   silOpacity: number,
 *   isSparse: boolean,
 *   autoDetected: boolean
 * }} p
 * @returns {string}
 */
function resolveCalibrationStageHint(p) {
  if (p.trackingMode === "silhouette") {
    if (p.silOpacity <= 0) return "Силуэт скрыт — сдвинь ползунок вправо";
    if (!p.autoDetected) return "Можно снимать по силуэту или расставить точки вручную";
    return "Повторяй позу по мягкому силуэту";
  }
  if (p.isSparse) return "Верни точки или перейди в режим «Силуэт»";
  if (p.currentLayerMode === "ghost") return "Полупрозрачный силуэт поверх кадра";
  return getCalibrationFramingDisplay(p.currentFraming, p.resolvedFraming).hint;
}

/**
 * Синхронизирует UI-капсулу кадрирования, портретный зум и подзаголовок Калибровки.
 * @param {{
 *   dom: import("./calibrationDomBuilder.js").CalibrationDomRefs,
 *   draft: import("../../core/types.js").PoseReference | null,
 *   currentFraming: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *   resolvedFraming: import("../../core/types.js").PoseFraming,
 *   trackingMode?: import("../../core/types.js").TrackingMode
 * }} params
 */
export function syncCalibrationFramingUi({
  dom,
  draft,
  currentFraming,
  resolvedFraming,
  trackingMode = "skeleton"
}) {
  const isSilhouette = trackingMode === "silhouette";
  for (const item of CALIBRATION_FRAMING_SELECTOR_OPTIONS) {
    const btn = dom.framingButtons[item.key];
    if (!btn) continue;
    const selected = item.key === currentFraming;
    btn.classList.toggle("is-active", selected);
    btn.setAttribute("aria-selected", String(selected));
  }
  const isCloseup = !isSilhouette && resolvedFraming === "closeup";
  dom.canvasSlotEl.classList.toggle("is-closeup-zoom", isCloseup);
  if (isCloseup) {
    const origin = computePortraitZoomOrigin(draft?.landmarks);
    dom.canvasSlotEl.style.transformOrigin = `${origin.xPct}% ${origin.yPct}%`;
  } else {
    dom.canvasSlotEl.style.transformOrigin = "";
  }
  dom.subtitleEl.textContent = isSilhouette
    ? "По силуэту"
    : formatCalibrationHeaderSubtitle(currentFraming, resolvedFraming);

  const activeBtn = dom.framingButtons[currentFraming];
  if (activeBtn && activeBtn.offsetWidth > 0) {
    dom.framingThumbEl.style.width = `${activeBtn.offsetWidth}px`;
    dom.framingThumbEl.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
    dom.framingThumbEl.classList.add("is-ready");
  }
}

/**
 * Синхронизирует слайдинг-сегмент слоёв `Контур | Скелет | Призрак`.
 * @param {import("./calibrationDomBuilder.js").CalibrationDomRefs} dom
 * @param {import("./calibrationSilhouetteHelper.js").CalibrationLayerMode} currentLayerMode
 */
export function syncCalibrationLayerUi(dom, currentLayerMode) {
  const activeIdx = Math.max(
    0,
    CALIBRATION_LAYER_MODES.findIndex(([key]) => key === currentLayerMode)
  );
  dom.layerDockEl.style.setProperty("--layer-idx", String(activeIdx));
  for (const [key] of CALIBRATION_LAYER_MODES) {
    const btn = dom.layerButtons[key];
    if (!btn) continue;
    const selected = key === currentLayerMode;
    btn.classList.toggle("is-active", selected);
    btn.setAttribute("aria-selected", String(selected));
  }
}

/**
 * Синхронизирует весь UI режимов `Скелет | Силуэт`, Zero-CLS панель `88px`,
 * статус-чип Pozy, карточку `< 2` сегментов, состояние QR / Reset / CTA и подсказку.
 * @param {{
 *   dom: import("./calibrationDomBuilder.js").CalibrationDomRefs,
 *   draft: import("../../core/types.js").PoseReference | null,
 *   trackingMode: import("../../core/types.js").TrackingMode,
 *   currentFraming: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *   resolvedFraming: import("../../core/types.js").PoseFraming,
 *   currentLayerMode: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode,
 *   isMirrored: boolean,
 *   silOpacity: number,
 *   cutoutStatus: import("./calibrationCutoutLoader.js").CutoutLoadStatus
 * }} params
 */
function syncCalibrationModeUi(params) {
  const {
    dom,
    draft,
    trackingMode,
    currentFraming,
    resolvedFraming,
    currentLayerMode,
    isMirrored,
    silOpacity,
    cutoutStatus
  } = params;
  const isSilhouette = trackingMode === "silhouette";
  const activeSegments = draft ? countActiveSegments(draft.landmarks) : 0;
  const isSparse = !isSilhouette && activeSegments < MIN_SKELETON_SEGMENTS;
  const modeIdx = isSilhouette ? 1 : 0;

  dom.modeUi.modeTrackEl.style.setProperty("--seg-index", String(modeIdx));
  for (const [key] of CALIBRATION_TRACKING_MODES) {
    const btn = dom.modeUi.modeButtons[key];
    if (!btn) continue;
    const selected = key === trackingMode;
    btn.classList.toggle("is-active", selected);
    btn.setAttribute("aria-selected", String(selected));
  }

  dom.stageEl.classList.toggle("is-silhouette-mode", isSilhouette);
  dom.canvasSlotEl.classList.toggle("is-no-framing-bar", isSilhouette);
  dom.framingBarEl.classList.toggle("is-hidden-mode", isSilhouette);
  dom.framingBarEl.setAttribute("aria-hidden", String(isSilhouette));

  if (!isSilhouette) {
    dom.modeUi.setStatusChip(false);
  } else if (cutoutStatus === "fallback") {
    dom.modeUi.setStatusChip(true, "puzzled", "Фон слился, оставил мягкий контур");
  } else if (draft && draft.autoDetected === false) {
    dom.modeUi.setStatusChip(true, "puzzled", "Включил силуэт для этой позы");
  } else {
    dom.modeUi.setStatusChip(false);
  }

  dom.modeUi.sparseCardEl.hidden = !isSparse;
  dom.layerDockEl.hidden = isSilhouette;
  dom.modeUi.silOpacityBarEl.hidden = !isSilhouette;
  dom.undoBtn.hidden = isSilhouette;
  dom.dockEl.classList.toggle("calib-dock--2", isSilhouette);

  dom.modeUi.silOpacityInput.value = String(silOpacity);
  dom.modeUi.silOpacityFillEl.style.setProperty("--range-pct", `${silOpacity}%`);
  dom.modeUi.silOpacityValEl.textContent = `${silOpacity}%`;

  dom.qrBtn.disabled = isSilhouette;
  dom.qrBtn.setAttribute("aria-disabled", String(isSilhouette));
  dom.confirmBtn.disabled = isSparse;
  dom.confirmBtn.setAttribute("aria-disabled", String(isSparse));

  const hasResettableChange = isSilhouette
    ? isMirrored || silOpacity !== DEFAULT_SILHOUETTE_OPACITY
    : Boolean(draft && (haveLandmarksChanged(draft.landmarks, draft.autoLandmarks) || isMirrored));
  dom.resetBtn.disabled = !hasResettableChange;

  dom.subtitleEl.textContent = isSilhouette
    ? "По силуэту"
    : formatCalibrationHeaderSubtitle(currentFraming, resolvedFraming);
  dom.framingHintEl.textContent = resolveCalibrationStageHint({
    trackingMode,
    currentFraming,
    resolvedFraming,
    currentLayerMode,
    silOpacity,
    isSparse,
    autoDetected: draft ? draft.autoDetected !== false : true
  });
}

/**
 * Выполняет полный цикл синхронизации DOM, холста и лупы Калибровки за один вызов.
 * @param {{
 *   root: HTMLElement,
 *   dom: import("./calibrationDomBuilder.js").CalibrationDomRefs,
 *   ctx: CanvasRenderingContext2D | null,
 *   loupeCtx: CanvasRenderingContext2D | null,
 *   draft: import("../../core/types.js").PoseReference,
 *   trackingMode: import("../../core/types.js").TrackingMode,
 *   currentFraming: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *   effectiveFraming: import("../../core/types.js").PoseFraming,
 *   currentLayerMode: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode,
 *   isMirrored: boolean,
 *   silOpacity: number,
 *   activeJointIdx: number,
 *   loadedImg: HTMLImageElement | null,
 *   cutoutImg: HTMLImageElement | null,
 *   cutoutStatus: import("./calibrationCutoutLoader.js").CutoutLoadStatus
 * }} p
 */
export function renderCalibrationFrame(p) {
  const { dom, draft, trackingMode, effectiveFraming, activeJointIdx, isMirrored, silOpacity } = p;
  const isSilhouette = trackingMode === "silhouette";

  dom.mirrorBtn.classList.toggle("is-active", isMirrored);
  dom.mirrorBtn.setAttribute("aria-pressed", String(isMirrored));

  const hiddenCount = isSilhouette
    ? 0
    : renderHiddenJointChips(
        dom.hiddenChipsEl,
        dom.hiddenCountEl,
        dom.restoreAllBtn,
        draft.landmarks,
        effectiveFraming
      );
  const isCollapsed = isSilhouette || hiddenCount === 0;
  dom.hiddenBoxEl.hidden = false;
  dom.hiddenBoxEl.classList.toggle("is-collapsed", isCollapsed);
  dom.hiddenBoxEl.setAttribute("aria-hidden", String(isCollapsed));

  if (isSilhouette) {
    dom.canvasSlotEl.classList.remove("is-closeup-zoom");
    dom.canvasSlotEl.style.transformOrigin = "";
  } else if (effectiveFraming === "closeup" && activeJointIdx < 0) {
    const origin = computePortraitZoomOrigin(draft.landmarks);
    dom.canvasSlotEl.style.transformOrigin = `${origin.xPct}% ${origin.yPct}%`;
  }

  syncCalibrationModeUi({
    dom,
    draft,
    trackingMode,
    currentFraming: p.currentFraming,
    resolvedFraming: effectiveFraming,
    currentLayerMode: p.currentLayerMode,
    isMirrored,
    silOpacity,
    cutoutStatus: p.cutoutStatus
  });

  const palette = readCalibrationCoatingPalette(p.root);
  const shared = {
    img: p.loadedImg,
    cutoutImg: p.cutoutImg,
    landmarks: draft.landmarks,
    activeJointIdx,
    isMirrored,
    palette,
    framing: effectiveFraming,
    layerMode: p.currentLayerMode,
    trackingMode,
    ghostOpacity: isSilhouette ? silOpacity : 85
  };
  if (p.ctx) {
    renderCalibrationStageCanvas(p.ctx, {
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
    loupeCtx: p.loupeCtx
  });
}
