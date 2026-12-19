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
import { hasSwappablePairedJoints } from "../../core/calibrationUnclumpLogic.js";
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
 * @param {{
 *   trackingMode: import("../../core/types.js").TrackingMode,
 *   currentFraming: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *   resolvedFraming: import("../../core/types.js").PoseFraming,
 *   currentLayerMode: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode,
 *   silOpacity: number,
 *   isSparse: boolean,
 *   autoDetected: boolean,
 *   showSwapHint: boolean
 * }} p
 * @returns {{ text: string, showPozy: boolean }}
 */
function resolveCalibrationStageHint(p) {
  if (p.trackingMode === "silhouette") {
    if (p.silOpacity <= 0)
      return { text: "Силуэт скрыт — сдвинь ползунок вправо", showPozy: false };
    if (!p.autoDetected) {
      return { text: "Можно снимать по силуэту или расставить точки вручную", showPozy: false };
    }
    return { text: "Повторяй позу по мягкому силуэту", showPozy: false };
  }
  if (p.isSparse) return { text: "Верни точки или перейди в режим «Силуэт»", showPozy: false };
  if (p.currentLayerMode === "ghost") {
    return { text: "Полупрозрачный силуэт поверх кадра", showPozy: false };
  }
  if (p.showSwapHint) return { text: "Поменял лево и право местами", showPozy: true };
  return {
    text: getCalibrationFramingDisplay(p.currentFraming, p.resolvedFraming).hint,
    showPozy: false
  };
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
 * @param {{
 *   dom: import("./calibrationDomBuilder.js").CalibrationDomRefs,
 *   draft: import("../../core/types.js").PoseReference | null,
 *   trackingMode: import("../../core/types.js").TrackingMode,
 *   currentFraming: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *   resolvedFraming: import("../../core/types.js").PoseFraming,
 *   currentLayerMode: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode,
 *   isMirrored: boolean,
 *   isSwappedLr: boolean,
 *   unclumpPillVisible: boolean,
 *   showSwapHint: boolean,
 *   silOpacity: number,
 *   cutoutStatus: import("./calibrationCutoutLoader.js").CutoutLoadStatus
 * }} p
 */
function syncCalibrationModeUi(p) {
  const { dom, draft, trackingMode, isMirrored, isSwappedLr, silOpacity, cutoutStatus } = p;
  const isSilhouette = trackingMode === "silhouette";
  const isSparse =
    !isSilhouette && (draft ? countActiveSegments(draft.landmarks) : 0) < MIN_SKELETON_SEGMENTS;

  dom.modeUi.modeTrackEl.style.setProperty("--seg-index", isSilhouette ? "1" : "0");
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
  dom.modeUi.setUnclumpPill(!isSilhouette && !isSparse && p.unclumpPillVisible);

  dom.layerDockEl.hidden = isSilhouette;
  dom.modeUi.silOpacityBarEl.hidden = !isSilhouette;
  dom.undoBtn.hidden = isSilhouette;
  dom.swapLrBtn.hidden = isSilhouette;
  dom.dockEl.classList.toggle("calib-dock--4", !isSilhouette);
  dom.dockEl.classList.toggle("calib-dock--2", isSilhouette);

  const canSwapLr = !isSilhouette && Boolean(draft && hasSwappablePairedJoints(draft.landmarks));
  dom.swapLrBtn.disabled = !canSwapLr;
  dom.swapLrBtn.setAttribute("aria-disabled", String(!canSwapLr));
  const swapActive = canSwapLr && isSwappedLr;
  dom.swapLrBtn.classList.toggle("is-active", swapActive);
  dom.swapLrBtn.setAttribute("aria-pressed", String(swapActive));

  dom.modeUi.silOpacityInput.value = String(silOpacity);
  dom.modeUi.silOpacityFillEl.style.setProperty("--range-pct", `${silOpacity}%`);
  dom.modeUi.silOpacityValEl.textContent = `${silOpacity}%`;

  dom.qrBtn.disabled = isSilhouette;
  dom.qrBtn.setAttribute("aria-disabled", String(isSilhouette));
  dom.confirmBtn.disabled = isSparse;
  dom.confirmBtn.setAttribute("aria-disabled", String(isSparse));

  const hasResettable = isSilhouette
    ? isMirrored || silOpacity !== DEFAULT_SILHOUETTE_OPACITY
    : Boolean(
        draft &&
        (haveLandmarksChanged(draft.landmarks, draft.autoLandmarks) || isMirrored || isSwappedLr)
      );
  dom.resetBtn.disabled = !hasResettable;

  dom.subtitleEl.textContent = isSilhouette
    ? "По силуэту"
    : formatCalibrationHeaderSubtitle(p.currentFraming, p.resolvedFraming);

  const hint = resolveCalibrationStageHint({
    trackingMode,
    currentFraming: p.currentFraming,
    resolvedFraming: p.resolvedFraming,
    currentLayerMode: p.currentLayerMode,
    silOpacity,
    isSparse,
    autoDetected: draft ? draft.autoDetected !== false : true,
    showSwapHint: p.showSwapHint
  });
  dom.framingHintTextEl.textContent = hint.text;
  dom.modeUi.hintPozyEl.hidden = !hint.showPozy;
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
 *   isSwappedLr?: boolean,
 *   unclumpPillVisible?: boolean,
 *   unclumpedJointIndices?: readonly number[],
 *   showSwapHint?: boolean,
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
    isSwappedLr: Boolean(p.isSwappedLr),
    unclumpPillVisible: Boolean(p.unclumpPillVisible),
    showSwapHint: Boolean(p.showSwapHint),
    silOpacity,
    cutoutStatus: p.cutoutStatus
  });

  const shared = {
    img: p.loadedImg,
    cutoutImg: p.cutoutImg,
    landmarks: draft.landmarks,
    activeJointIdx,
    isMirrored,
    palette: readCalibrationCoatingPalette(p.root),
    framing: effectiveFraming,
    layerMode: p.currentLayerMode,
    trackingMode,
    ghostOpacity: isSilhouette ? silOpacity : 85
  };
  if (p.ctx) {
    renderCalibrationStageCanvas(p.ctx, {
      ...shared,
      width: dom.canvas.width,
      height: dom.canvas.height,
      unclumpedJointIndices: p.unclumpedJointIndices || []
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
