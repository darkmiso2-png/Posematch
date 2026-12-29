import { drawPortraitGuide } from "../portraitGuideRenderer.js";
import { renderCalibrationLoupeOverlay } from "./calibrationLoupeOverlay.js";
import {
  drawCalibrationBackdrop,
  drawCalibrationSilhouetteLayer,
  drawFramingCutoffLine
} from "./calibrationSilhouetteHelper.js";
import { drawCalibrationSkeletonAndHandles } from "./calibrationSkeletonDraw.js";

const DEFAULT_COAT_C1 = "#c7d2fe";
const DEFAULT_COAT_C2 = "#f9a8d4";

/**
 * @typedef {Object} CoatingPalette
 * @property {string} c1
 * @property {string} c2
 */

/**
 * Считывает текущие CSS-переменные покрытия (--coat-c1 / --coat-c2) для рендера на Canvas.
 * @param {HTMLElement | null} [el]
 * @returns {CoatingPalette}
 */
export function readCalibrationCoatingPalette(el = null) {
  const target =
    el?.closest?.(".app-shell") ||
    el ||
    (typeof document !== "undefined" ? document.querySelector(".app-shell") : null) ||
    (typeof document !== "undefined" ? document.documentElement : null);

  if (!target || typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
    return { c1: DEFAULT_COAT_C1, c2: DEFAULT_COAT_C2 };
  }
  const styles = window.getComputedStyle(target);
  return {
    c1: styles.getPropertyValue("--coat-c1").trim() || DEFAULT_COAT_C1,
    c2: styles.getPropertyValue("--coat-c2").trim() || DEFAULT_COAT_C2
  };
}

/**
 * Основной рендер холста калибровки (framing-димминг, слои Контур/Скелет/Призрак, стороны Л/П).
 * @param {CanvasRenderingContext2D} ctx
 * @param {{
 *   img: HTMLImageElement | null,
 *   cutoutImg?: HTMLImageElement | null,
 *   width: number,
 *   height: number,
 *   landmarks: import("../../core/types.js").JointPoint[],
 *   activeJointIdx: number,
 *   isMirrored: boolean,
 *   palette: CoatingPalette,
 *   framing?: import("../../core/types.js").PoseFraming,
 *   layerMode?: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode,
 *   trackingMode?: import("../../core/types.js").TrackingMode,
 *   ghostOpacity?: number,
 *   unclumpedJointIndices?: readonly number[],
 *   faceData?: import("../../core/faceTypes.js").FaceReferencePose | null,
 *   faceGuideStyle?: import("../../core/faceTypes.js").FaceGuideStyle,
 *   noHumanDetected?: boolean,
 *   lang?: unknown
 * }} params
 */
export function renderCalibrationStageCanvas(ctx, params) {
  const {
    img,
    cutoutImg = null,
    width,
    height,
    landmarks,
    activeJointIdx,
    isMirrored,
    palette,
    framing = "full",
    layerMode = "skeleton",
    trackingMode = "skeleton",
    ghostOpacity = 85,
    unclumpedJointIndices = [],
    faceData = null,
    faceGuideStyle = "oval",
    noHumanDetected = false,
    lang = "RU"
  } = params;
  if (!width || !height) return;
  const isSilhouette = trackingMode === "silhouette";
  const isFace = trackingMode === "face";
  ctx.clearRect(0, 0, width, height);
  if (noHumanDetected) {
    drawCalibrationBackdrop(ctx, img, width, height, [], isMirrored, 0);
    return;
  }
  drawCalibrationBackdrop(ctx, img, width, height, landmarks, isMirrored, 0);
  if (isFace) {
    if (faceData) {
      drawPortraitGuide(ctx, {
        width,
        height,
        faceData,
        guideStyle: faceGuideStyle,
        palette,
        isLocked: false,
        opacity: 100,
        showEyeDots: true,
        mirrorCanvas: false
      });
    }
    return;
  }
  if (isSilhouette || layerMode === "outline" || layerMode === "ghost") {
    drawCalibrationSilhouetteLayer(ctx, {
      width,
      height,
      landmarks,
      palette,
      framing,
      filledGhost: isSilhouette || layerMode === "ghost",
      cutoutImg,
      isMirrored,
      ghostOpacity,
      ignoreFramingDim: isSilhouette,
      scaleFactor: 1
    });
  }
  if (isSilhouette) return;
  drawCalibrationSkeletonAndHandles(
    ctx,
    width,
    height,
    landmarks,
    activeJointIdx,
    palette,
    framing,
    layerMode,
    1,
    false,
    unclumpedJointIndices,
    lang
  );
  drawFramingCutoffLine(ctx, width, height, landmarks, framing);
}

/**
 * Позиционирует и отрисовывает круглую оптическую лупу 112px поверх stage (без плечевых бейджей).
 * @param {{
 *   loupeEl: HTMLElement,
 *   stageEl: HTMLElement,
 *   canvas: HTMLCanvasElement,
 *   loupeCtx: CanvasRenderingContext2D | null,
 *   img: HTMLImageElement | null,
 *   cutoutImg?: HTMLImageElement | null,
 *   landmarks: import("../../core/types.js").JointPoint[],
 *   activeJointIdx: number,
 *   isMirrored: boolean,
 *   palette: CoatingPalette,
 *   framing?: import("../../core/types.js").PoseFraming,
 *   layerMode?: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode,
 *   trackingMode?: import("../../core/types.js").TrackingMode,
 *   ghostOpacity?: number
 * }} opts
 */
export function updateCalibrationLoupeOverlay(opts) {
  renderCalibrationLoupeOverlay({
    ...opts,
    drawSkeletonAndHandles: drawCalibrationSkeletonAndHandles
  });
}
