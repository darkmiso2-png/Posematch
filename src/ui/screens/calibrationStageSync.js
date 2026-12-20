import {
  computePortraitZoomOrigin,
  formatCalibrationHeaderSubtitle
} from "../../core/calibrationFramingLogic.js";
import { CALIBRATION_FRAMING_SELECTOR_OPTIONS } from "../../core/calibrationLoupeLogic.js";
import { isDraftNoHumanBlocked } from "../../core/trackingModeLogic.js";
import {
  readCalibrationCoatingPalette,
  renderCalibrationStageCanvas,
  updateCalibrationLoupeOverlay
} from "./calibrationCanvasRenderer.js";
import { CALIBRATION_LAYER_MODES } from "./calibrationDomBuilder.js";
import { syncCalibrationModeUi } from "./calibrationModeSync.js";
import { renderHiddenJointChips } from "./calibrationViewHelpers.js";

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
  const noHumanBlocked = isDraftNoHumanBlocked(draft);
  const isSilhouette = !noHumanBlocked && trackingMode === "silhouette";
  const isFace = !noHumanBlocked && trackingMode === "face";
  const hideFraming = noHumanBlocked || isSilhouette || isFace;
  for (const item of CALIBRATION_FRAMING_SELECTOR_OPTIONS) {
    const btn = dom.framingButtons[item.key];
    if (!btn) continue;
    const selected = item.key === currentFraming;
    btn.classList.toggle("is-active", selected);
    btn.setAttribute("aria-selected", String(selected));
  }
  const isCloseup = !hideFraming && resolvedFraming === "closeup";
  dom.canvasSlotEl.classList.toggle("is-closeup-zoom", isCloseup);
  if (isCloseup) {
    const origin = computePortraitZoomOrigin(draft?.landmarks);
    dom.canvasSlotEl.style.transformOrigin = `${origin.xPct}% ${origin.yPct}%`;
  } else {
    dom.canvasSlotEl.style.transformOrigin = "";
  }
  dom.subtitleEl.textContent = noHumanBlocked
    ? "Человек не найден"
    : isFace
      ? "Портрет"
      : isSilhouette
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
 * Выполняет полный цикл синхронизации DOM, холста и лупы Калибровки за один вызов.
 * @param {{
 *   root: HTMLElement,
 *   dom: import("./calibrationDomBuilder.js").CalibrationDomRefs,
 *   ctx: CanvasRenderingContext2D | null,
 *   loupeCtx: CanvasRenderingContext2D | null,
 *   draft: import("../../core/types.js").PoseReference,
 *   trackingMode: import("../../core/types.js").TrackingMode,
 *   currentFraming: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *   initialFraming?: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *   effectiveFraming: import("../../core/types.js").PoseFraming,
 *   currentLayerMode: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode,
 *   isMirrored: boolean,
 *   isSwappedLr?: boolean,
 *   hasHistory?: boolean,
 *   unclumpPillVisible?: boolean,
 *   unclumpedJointIndices?: readonly number[],
 *   showSwapHint?: boolean,
 *   silOpacity: number,
 *   initialSilOpacity?: number,
 *   activeJointIdx: number,
 *   loadedImg: HTMLImageElement | null,
 *   cutoutImg: HTMLImageElement | null,
 *   cutoutStatus: import("./calibrationCutoutLoader.js").CutoutLoadStatus,
 *   faceGuideStyle?: import("../../core/faceTypes.js").FaceGuideStyle,
 *   initialFaceGuideStyle?: import("../../core/faceTypes.js").FaceGuideStyle,
 *   faceStatus?: import("./calibrationFaceLoader.js").FaceLoadStatus,
 *   faceData?: import("../../core/faceTypes.js").FaceReferencePose | null,
 *   targetPitchDeg?: number | null,
 *   initialTargetPitchDeg?: number | null
 * }} p
 */
export function renderCalibrationFrame(p) {
  const { dom, draft, trackingMode, effectiveFraming, activeJointIdx, isMirrored, silOpacity } = p;
  const noHumanBlocked = isDraftNoHumanBlocked(draft);
  const isSilhouette = !noHumanBlocked && trackingMode === "silhouette";
  const isFace = !noHumanBlocked && trackingMode === "face";
  const hideSkeletonUi = noHumanBlocked || isSilhouette || isFace;

  dom.mirrorBtn.classList.toggle("is-active", !noHumanBlocked && isMirrored);
  dom.mirrorBtn.setAttribute("aria-pressed", String(!noHumanBlocked && isMirrored));

  const hiddenCount = hideSkeletonUi
    ? 0
    : renderHiddenJointChips(
        dom.hiddenChipsEl,
        dom.hiddenCountEl,
        dom.restoreAllBtn,
        draft.landmarks,
        effectiveFraming
      );
  const isCollapsed = hideSkeletonUi || hiddenCount === 0;
  dom.hiddenBoxEl.hidden = false;
  dom.hiddenBoxEl.classList.toggle("is-collapsed", isCollapsed);
  dom.hiddenBoxEl.setAttribute("aria-hidden", String(isCollapsed));

  if (hideSkeletonUi) {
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
    initialFraming: p.initialFraming,
    resolvedFraming: effectiveFraming,
    currentLayerMode: p.currentLayerMode,
    isMirrored,
    isSwappedLr: Boolean(p.isSwappedLr),
    hasHistory: Boolean(p.hasHistory),
    unclumpPillVisible: Boolean(p.unclumpPillVisible),
    showSwapHint: Boolean(p.showSwapHint),
    silOpacity,
    initialSilOpacity: p.initialSilOpacity,
    cutoutStatus: p.cutoutStatus,
    faceGuideStyle: p.faceGuideStyle,
    initialFaceGuideStyle: p.initialFaceGuideStyle,
    faceStatus: p.faceStatus,
    faceData: p.faceData,
    targetPitchDeg: p.targetPitchDeg,
    initialTargetPitchDeg: p.initialTargetPitchDeg
  });

  const shared = {
    img: p.loadedImg,
    cutoutImg: p.cutoutImg,
    landmarks: draft.landmarks,
    activeJointIdx: noHumanBlocked ? -1 : activeJointIdx,
    isMirrored: noHumanBlocked ? false : isMirrored,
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
      unclumpedJointIndices: p.unclumpedJointIndices || [],
      faceData: p.faceData ?? null,
      faceGuideStyle: p.faceGuideStyle,
      noHumanDetected: noHumanBlocked
    });
  }
  if (noHumanBlocked) {
    dom.loupeEl.hidden = true;
    return;
  }
  updateCalibrationLoupeOverlay({
    ...shared,
    loupeEl: dom.loupeEl,
    stageEl: dom.stageEl,
    canvas: dom.canvas,
    loupeCtx: p.loupeCtx
  });
}
