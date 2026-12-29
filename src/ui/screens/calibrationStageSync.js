import { computeCalibrationHudInsets } from "../../core/calibrationHudGeometry.js";
import {
  computePortraitZoomOrigin,
  formatCalibrationHeaderSubtitle
} from "../../core/calibrationFramingLogic.js";
import { getCalibrationFramingSelectorOptions } from "../../core/calibrationLoupeLogic.js";
import { t } from "../../core/i18n.js";
import { isDraftNoHumanBlocked } from "../../core/trackingModeLogic.js";
import {
  readCalibrationCoatingPalette,
  renderCalibrationStageCanvas,
  updateCalibrationLoupeOverlay
} from "./calibrationCanvasRenderer.js";
import { syncCalibrationModeUi } from "./calibrationModeSync.js";
import { renderHiddenJointChips } from "./calibrationViewHelpers.js";

/**
 * Выравнивает плавающие HUD-чипы `.calib-hud-top` строго по границам не-зумированного холста фото.
 * @param {import("./calibrationDomBuilder.js").CalibrationDomRefs} dom
 */
export function syncCalibrationHudPosition(dom) {
  const { leftPx, rightPx } = computeCalibrationHudInsets({
    stageWidth: dom.stageEl.clientWidth,
    stageHeight: dom.stageEl.clientHeight,
    canvasLeft: dom.canvas.offsetLeft,
    canvasWidth: dom.canvas.offsetWidth
  });
  dom.hudTopEl.style.left = `${leftPx}px`;
  dom.hudTopEl.style.right = `${rightPx}px`;
}

/**
 * Синхронизирует UI-капсулу кадрирования, портретный зум и подзаголовок Калибровки.
 * @param {{
 *   dom: import("./calibrationDomBuilder.js").CalibrationDomRefs,
 *   draft: import("../../core/types.js").PoseReference | null,
 *   currentFraming: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *   resolvedFraming: import("../../core/types.js").PoseFraming,
 *   trackingMode?: import("../../core/types.js").TrackingMode,
 *   lang?: unknown
 * }} params
 */
export function syncCalibrationFramingUi({
  dom,
  draft,
  currentFraming,
  resolvedFraming,
  trackingMode = "skeleton",
  lang = "RU"
}) {
  const noHumanBlocked = isDraftNoHumanBlocked(draft);
  const isSilhouette = !noHumanBlocked && trackingMode === "silhouette";
  const isFace = !noHumanBlocked && trackingMode === "face";
  const hideFraming = noHumanBlocked || isSilhouette || isFace;
  for (const item of getCalibrationFramingSelectorOptions(lang)) {
    const btn = dom.framingButtons[item.key];
    if (!btn) continue;
    btn.textContent = item.label;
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
    ? t("calib.noHumanShort", lang)
    : isFace
      ? t("poses.filterCloseup", lang)
      : isSilhouette
        ? t("calib.bySilhouette", lang)
        : formatCalibrationHeaderSubtitle(currentFraming, resolvedFraming, lang);

  const activeBtn = dom.framingButtons[currentFraming];
  if (activeBtn && activeBtn.offsetWidth > 0) {
    dom.framingThumbEl.style.width = `${activeBtn.offsetWidth}px`;
    dom.framingThumbEl.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
    dom.framingThumbEl.classList.add("is-ready");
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
 *   initialTargetPitchDeg?: number | null,
 *   lang?: unknown
 * }} p
 */
export function renderCalibrationFrame(p) {
  const { dom, draft, trackingMode, effectiveFraming, activeJointIdx, isMirrored, silOpacity } = p;
  const lang = p.lang ?? "RU";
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
        effectiveFraming,
        lang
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
    initialTargetPitchDeg: p.initialTargetPitchDeg,
    lang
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
      noHumanDetected: noHumanBlocked,
      lang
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
