import {
  CALIBRATION_LOUPE_SIZE,
  computeLoupePosition,
  computeLoupeSampleViewport
} from "../../core/calibrationLoupeLogic.js";
import {
  drawCalibrationBackdrop,
  drawCalibrationSilhouetteLayer
} from "./calibrationSilhouetteHelper.js";

const LOUPE_ZOOM = 2.6;

/**
 * Позиционирует и отрисовывает круглую оптическую лупу 112px поверх stage
 * без засвета центра и краевых артефактов выборки.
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
 *   palette: import("./calibrationCanvasRenderer.js").CoatingPalette,
 *   framing?: import("../../core/types.js").PoseFraming,
 *   layerMode?: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode,
 *   trackingMode?: import("../../core/types.js").TrackingMode,
 *   ghostOpacity?: number,
 *   drawSkeletonAndHandles: (
 *     ctx: CanvasRenderingContext2D,
 *     width: number,
 *     height: number,
 *     lms: import("../../core/types.js").JointPoint[],
 *     activeJointIdx: number,
 *     palette: import("./calibrationCanvasRenderer.js").CoatingPalette,
 *     framing: import("../../core/types.js").PoseFraming,
 *     layerMode: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode,
 *     scaleFactor: number,
 *     inLoupe: boolean
 *   ) => void
 * }} opts
 */
export function renderCalibrationLoupeOverlay(opts) {
  const {
    loupeEl,
    stageEl,
    canvas,
    loupeCtx,
    img,
    cutoutImg = null,
    landmarks,
    activeJointIdx,
    isMirrored,
    palette,
    framing = "full",
    layerMode = "skeleton",
    trackingMode = "skeleton",
    ghostOpacity = 85,
    drawSkeletonAndHandles
  } = opts;

  if (trackingMode === "silhouette" || activeJointIdx < 0 || !landmarks[activeJointIdx]) {
    loupeEl.hidden = true;
    stageEl.classList.remove("is-dragging");
    return;
  }

  const pt = landmarks[activeJointIdx];
  const stageRect = stageEl.getBoundingClientRect();
  const canvasRect = canvas.getBoundingClientRect();
  const stageW = stageRect.width || canvas.width || 320;
  const stageH = stageRect.height || canvas.height || 420;
  const offsetLeft = canvasRect.width > 0 ? canvasRect.left - stageRect.left : 0;
  const offsetTop = canvasRect.height > 0 ? canvasRect.top - stageRect.top : 0;
  const drawW = canvasRect.width || canvas.width || stageW;
  const drawH = canvasRect.height || canvas.height || stageH;

  const pos = computeLoupePosition(
    offsetLeft + pt.x * drawW,
    offsetTop + pt.y * drawH,
    stageW,
    stageH
  );
  loupeEl.style.left = `${pos.x}px`;
  loupeEl.style.top = `${pos.y}px`;
  loupeEl.dataset.verticalSide = pos.verticalSide;
  loupeEl.dataset.horizontalSide = pos.horizontalSide;
  loupeEl.hidden = false;
  stageEl.classList.add("is-dragging");

  if (!loupeCtx || !canvas.width || !canvas.height) return;

  const vp = computeLoupeSampleViewport(
    pt.x,
    pt.y,
    canvas.width,
    canvas.height,
    CALIBRATION_LOUPE_SIZE,
    LOUPE_ZOOM
  );
  loupeCtx.clearRect(0, 0, CALIBRATION_LOUPE_SIZE, CALIBRATION_LOUPE_SIZE);
  loupeCtx.save();
  loupeCtx.beginPath();
  loupeCtx.arc(
    CALIBRATION_LOUPE_SIZE / 2,
    CALIBRATION_LOUPE_SIZE / 2,
    CALIBRATION_LOUPE_SIZE / 2,
    0,
    Math.PI * 2
  );
  if (typeof loupeCtx.clip === "function") loupeCtx.clip();
  loupeCtx.fillStyle = "#131720";
  loupeCtx.fillRect(0, 0, CALIBRATION_LOUPE_SIZE, CALIBRATION_LOUPE_SIZE);

  loupeCtx.translate(CALIBRATION_LOUPE_SIZE / 2, CALIBRATION_LOUPE_SIZE / 2);
  loupeCtx.scale(LOUPE_ZOOM, LOUPE_ZOOM);
  loupeCtx.translate(-vp.cx, -vp.cy);

  drawCalibrationBackdrop(
    loupeCtx,
    img,
    canvas.width,
    canvas.height,
    landmarks,
    isMirrored,
    Math.ceil(vp.halfSpan)
  );
  if (layerMode === "outline" || layerMode === "ghost") {
    drawCalibrationSilhouetteLayer(loupeCtx, {
      width: canvas.width,
      height: canvas.height,
      landmarks,
      palette,
      framing,
      filledGhost: layerMode === "ghost",
      cutoutImg,
      isMirrored,
      ghostOpacity,
      scaleFactor: LOUPE_ZOOM
    });
  }
  drawSkeletonAndHandles(
    loupeCtx,
    canvas.width,
    canvas.height,
    landmarks,
    activeJointIdx,
    palette,
    framing,
    layerMode,
    LOUPE_ZOOM,
    true
  );
  loupeCtx.restore();
}
