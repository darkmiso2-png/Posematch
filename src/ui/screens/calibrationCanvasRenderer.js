import {
  isJointDimmedForFraming,
  resolveCalibrationJointVisualState
} from "../../core/calibrationFramingLogic.js";
import { BONE_CONNECTIONS, EDITABLE_JOINTS } from "../../core/constants.js";
import { isJointActive, midpoint } from "../../core/poseMath.js";
import { renderCalibrationLoupeOverlay } from "./calibrationLoupeOverlay.js";
import {
  createCalibrationCoatingStroke,
  drawCalibrationBackdrop,
  drawCalibrationSilhouetteLayer,
  drawFramingCutoffLine
} from "./calibrationSilhouetteHelper.js";

const DEFAULT_COAT_C1 = "#fbcfe8";
const DEFAULT_COAT_C2 = "#fde68a";
const ACTIVE_JOINT_COLOR = "#FFFFFF";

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
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {import("../../core/types.js").JointPoint[]} lms
 * @param {number} activeJointIdx
 * @param {CoatingPalette} palette
 * @param {import("../../core/types.js").PoseFraming} framing
 * @param {import("./calibrationSilhouetteHelper.js").CalibrationLayerMode} layerMode
 * @param {number} scaleFactor
 * @param {boolean} inLoupe
 */
function drawSkeletonAndHandles(
  ctx,
  width,
  height,
  lms,
  activeJointIdx,
  palette,
  framing,
  layerMode,
  scaleFactor,
  inLoupe
) {
  const boneStroke = createCalibrationCoatingStroke(ctx, width, height, palette);
  const inv = 1 / Math.max(0.5, scaleFactor);

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (layerMode === "skeleton") {
    for (const b of BONE_CONNECTIONS) {
      const a = lms[b.a];
      const bp = lms[b.b];
      if (!a || !bp) continue;
      const active = isJointActive(a) && isJointActive(bp);
      const inZone =
        !isJointDimmedForFraming(b.a, framing) && !isJointDimmedForFraming(b.b, framing);
      ctx.globalAlpha = inZone ? (inLoupe ? 0.72 : 1) : 0.16;
      ctx.setLineDash(active && inZone ? [] : [5 * inv, 5 * inv]);
      ctx.lineWidth = (active && inZone ? (inLoupe ? 2.4 : 3.5) : 1.6) * inv;
      ctx.strokeStyle = active && inZone ? boneStroke : "rgba(162, 171, 188, 0.36)";
      ctx.beginPath();
      ctx.moveTo(a.x * width, a.y * height);
      ctx.lineTo(bp.x * width, bp.y * height);
      ctx.stroke();
    }

    if (lms[11] && lms[12] && lms[0]) {
      const headOn = isJointActive(lms[11]) && isJointActive(lms[12]) && isJointActive(lms[0]);
      const headInZone =
        !isJointDimmedForFraming(0, framing) &&
        !isJointDimmedForFraming(11, framing) &&
        !isJointDimmedForFraming(12, framing);
      const sh = midpoint(lms[11], lms[12]);
      ctx.globalAlpha = headInZone ? (inLoupe ? 0.72 : 1) : 0.16;
      ctx.setLineDash(headOn && headInZone ? [] : [5 * inv, 5 * inv]);
      ctx.lineWidth = (headOn && headInZone ? (inLoupe ? 2.4 : 3.5) : 1.6) * inv;
      ctx.strokeStyle = headOn && headInZone ? boneStroke : "rgba(162, 171, 188, 0.36)";
      ctx.beginPath();
      ctx.moveTo(sh.x * width, sh.y * height);
      ctx.lineTo(lms[0].x * width, lms[0].y * height);
      ctx.stroke();
    }
  }

  for (const idx of EDITABLE_JOINTS) {
    const p = lms[idx];
    if (!p) continue;
    const active = isJointActive(p);
    const isSelected = idx === activeJointIdx;
    const visual = resolveCalibrationJointVisualState(idx, active, framing, isSelected);
    const jx = p.x * width;
    const jy = p.y * height;

    if (inLoupe && isSelected) {
      ctx.globalAlpha = visual.dimmed ? 0.45 : 0.92;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(jx, jy, 4.5 * inv, 0, Math.PI * 2);
      ctx.lineWidth = 1.4 * inv;
      ctx.strokeStyle = palette.c1;
      ctx.stroke();
      continue;
    }

    ctx.globalAlpha = visual.dimmed
      ? visual.alpha
      : isSelected
        ? 1
        : layerMode === "outline"
          ? 0.82
          : 1;
    if (!inLoupe && active && isSelected && visual.inZone) {
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(jx, jy, 15 * inv, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
      ctx.fill();
    }

    ctx.setLineDash(visual.dashed ? [3 * inv, 3 * inv] : []);
    ctx.beginPath();
    ctx.arc(jx, jy, (isSelected ? 10 : inLoupe ? 5.5 : 7.5) * inv, 0, Math.PI * 2);
    ctx.fillStyle = active
      ? isSelected
        ? ACTIVE_JOINT_COLOR
        : palette.c1
      : "rgba(18, 21, 28, 0.78)";
    ctx.fill();

    ctx.lineWidth = (inLoupe ? 1.4 : 2) * inv;
    ctx.strokeStyle = active
      ? isSelected
        ? palette.c2
        : "rgba(14, 16, 20, 0.88)"
      : "rgba(162, 171, 188, 0.65)";
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Основной рендер холста калибровки (framing-димминг и слои Контур/Скелет/Призрак).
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
 *   ghostOpacity?: number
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
    ghostOpacity = 85
  } = params;
  if (!width || !height) return;
  const isSilhouette = trackingMode === "silhouette";
  ctx.clearRect(0, 0, width, height);
  drawCalibrationBackdrop(ctx, img, width, height, landmarks, isMirrored, 0);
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
  drawSkeletonAndHandles(
    ctx,
    width,
    height,
    landmarks,
    activeJointIdx,
    palette,
    framing,
    layerMode,
    1,
    false
  );
  drawFramingCutoffLine(ctx, width, height, landmarks, framing);
}

/**
 * Позиционирует и отрисовывает круглую оптическую лупу 112px поверх stage.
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
  renderCalibrationLoupeOverlay({ ...opts, drawSkeletonAndHandles });
}
