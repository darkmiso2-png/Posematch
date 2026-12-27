import { isJointDimmedForFraming } from "../../core/calibrationFramingLogic.js";
import {
  getExcludedJointsForFraming,
  getFramingCutoffY
} from "../../core/calibrationLoupeLogic.js";
import { computeAnatomicalHeadOval } from "../../core/overlayGeometryLogic.js";
import { clamp, isJointActive, midpoint } from "../../core/poseMath.js";
import { computeGhostLayerAlpha, drawGhostSilhouette } from "../ghostSilhouetteRenderer.js";

/** @typedef {"outline" | "skeleton" | "ghost"} CalibrationLayerMode */

/**
 * Рисует сужающуюся контурную капсулу конечности на холсте калибровки.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ x: number, y: number }} p1
 * @param {{ x: number, y: number }} p2
 * @param {number} r1
 * @param {number} r2
 */
function traceCapsule(ctx, p1, p2, r1, r2) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const d = Math.hypot(dx, dy);
  if (d < 1) {
    ctx.beginPath();
    ctx.arc(p1.x, p1.y, Math.max(r1, r2), 0, Math.PI * 2);
    return;
  }
  const ux = dx / d;
  const uy = dy / d;
  const nx = -uy;
  const ny = ux;
  const a1x = p1.x + nx * r1;
  const a1y = p1.y + ny * r1;
  const a2x = p2.x + nx * r2;
  const a2y = p2.y + ny * r2;
  const b2x = p2.x - nx * r2;
  const b2y = p2.y - ny * r2;
  const b1x = p1.x - nx * r1;
  const b1y = p1.y - ny * r1;

  ctx.beginPath();
  ctx.moveTo(a1x, a1y);
  ctx.lineTo(a2x, a2y);
  ctx.quadraticCurveTo(a2x + ux * r2, a2y + uy * r2, p2.x + ux * r2, p2.y + uy * r2);
  ctx.quadraticCurveTo(b2x + ux * r2, b2y + uy * r2, b2x, b2y);
  ctx.lineTo(b1x, b1y);
  ctx.quadraticCurveTo(b1x - ux * r1, b1y - uy * r1, p1.x - ux * r1, p1.y - uy * r1);
  ctx.quadraticCurveTo(a1x - ux * r1, a1y - uy * r1, a1x, a1y);
  ctx.closePath();
}

/**
 * Создаёт градиент покрытия (--coat-c1 -> --coat-c2) для штрихов и силуэтов.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {{ c1: string, c2: string }} palette
 * @returns {string | CanvasGradient}
 */
export function createCalibrationCoatingStroke(ctx, width, height, palette) {
  if (typeof ctx.createLinearGradient !== "function") return palette.c1;
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.c1);
  grad.addColorStop(1, palette.c2);
  return grad;
}

/**
 * Отрисовка анатомического контура («Контур») или полупрозрачного силуэта («Призрак»)
 * с учётом исключённых суставов для кадрирования (строго палитра --coat-*).
 * @param {CanvasRenderingContext2D} ctx
 * @param {{
 *   width: number,
 *   height: number,
 *   landmarks: import("../../core/types.js").JointPoint[],
 *   palette: { c1: string, c2: string },
 *   framing: import("../../core/types.js").PoseFraming,
 *   filledGhost: boolean,
 *   cutoutImg?: HTMLImageElement | null,
 *   isMirrored?: boolean,
 *   ghostOpacity?: number,
 *   ignoreFramingDim?: boolean,
 *   scaleFactor?: number
 * }} params
 */
export function drawCalibrationSilhouetteLayer(ctx, params) {
  const {
    width,
    height,
    landmarks,
    palette,
    framing,
    filledGhost,
    cutoutImg = null,
    isMirrored = false,
    ghostOpacity = 85,
    ignoreFramingDim = false,
    scaleFactor = 1
  } = params;
  const excluded = ignoreFramingDim ? undefined : getExcludedJointsForFraming(framing);
  const inv = 1 / Math.max(0.5, scaleFactor);
  const ptPx = (/** @type {number} */ idx) => ({
    x: landmarks[idx].x * width,
    y: landmarks[idx].y * height
  });

  const shL = landmarks[11];
  const shR = landmarks[12];
  const hipL = landmarks[23];
  const hipR = landmarks[24];
  const shSpan =
    isJointActive(shL) && isJointActive(shR)
      ? Math.hypot((shR.x - shL.x) * width, (shR.y - shL.y) * height)
      : width * 0.22;
  const unit = clamp(shSpan * 0.14, 5, Math.min(width, height) * 0.055);
  const strokeGrad = createCalibrationCoatingStroke(ctx, width, height, palette);

  if (filledGhost) {
    if (cutoutImg && (cutoutImg.naturalWidth || cutoutImg.width || 0) > 0) {
      const alpha = computeGhostLayerAlpha(ghostOpacity, 1);
      if (alpha <= 0) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (isMirrored) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(cutoutImg, 0, 0, width, height);
      ctx.restore();
      return;
    }
    const targetPts = landmarks.map((p) => ({
      x: (p?.x ?? 0) * width,
      y: (p?.y ?? 0) * height,
      active: isJointActive(p)
    }));
    drawGhostSilhouette(ctx, {
      width,
      height,
      targetPts,
      overlayOpacity: ghostOpacity,
      fillColor: "rgba(241, 245, 249, 1)",
      excludedJoints: excluded,
      dimmedAlpha: 0.16,
      edgeFeatherPx: 1.25
    });
    return;
  }

  /** @param {boolean} inZone */
  const paintPath = (inZone) => {
    ctx.globalAlpha = inZone ? 0.94 : 0.16;
    ctx.strokeStyle = strokeGrad;
    ctx.stroke();
  };

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 2.6 * inv;

  if (isJointActive(shL) && isJointActive(shR) && isJointActive(hipL) && isJointActive(hipR)) {
    const pShL = ptPx(11);
    const pShR = ptPx(12);
    const pHipL = ptPx(23);
    const pHipR = ptPx(24);
    const shMid = midpoint(pShL, pShR);
    const hipMid = midpoint(pHipL, pHipR);
    const waistL = {
      x: pShL.x + (pHipL.x - pShL.x) * 0.58 + (shMid.x - pShL.x) * 0.14,
      y: pShL.y + (pHipL.y - pShL.y) * 0.58
    };
    const waistR = {
      x: pShR.x + (pHipR.x - pShR.x) * 0.58 + (shMid.x - pShR.x) * 0.14,
      y: pShR.y + (pHipR.y - pShR.y) * 0.58
    };
    ctx.beginPath();
    ctx.moveTo(pShL.x, pShL.y);
    ctx.quadraticCurveTo(shMid.x, shMid.y - unit * 0.65, pShR.x, pShR.y);
    ctx.quadraticCurveTo(waistR.x, waistR.y, pHipR.x, pHipR.y);
    ctx.quadraticCurveTo(hipMid.x, hipMid.y + unit * 0.75, pHipL.x, pHipL.y);
    ctx.quadraticCurveTo(waistL.x, waistL.y, pShL.x, pShL.y);
    ctx.closePath();
    paintPath(!isJointDimmedForFraming(23, framing) && !isJointDimmedForFraming(24, framing));
  }

  /** @type {readonly [number, number, number, number][]} */
  const limbs = [
    [11, 13, unit * 0.78, unit * 0.62],
    [13, 15, unit * 0.6, unit * 0.44],
    [12, 14, unit * 0.78, unit * 0.62],
    [14, 16, unit * 0.6, unit * 0.44],
    [23, 25, unit * 1.05, unit * 0.72],
    [25, 27, unit * 0.7, unit * 0.46],
    [24, 26, unit * 1.05, unit * 0.72],
    [26, 28, unit * 0.7, unit * 0.46]
  ];

  for (const [a, b, r1, r2] of limbs) {
    if (!isJointActive(landmarks[a]) || !isJointActive(landmarks[b])) continue;
    traceCapsule(ctx, ptPx(a), ptPx(b), r1, r2);
    paintPath(!isJointDimmedForFraming(a, framing) && !isJointDimmedForFraming(b, framing));
  }

  const targetPts = landmarks.map((p) => ({
    x: (p?.x ?? 0) * width,
    y: (p?.y ?? 0) * height,
    active: isJointActive(p)
  }));
  const headOval = computeAnatomicalHeadOval(targetPts, unit);
  if (headOval) {
    ctx.beginPath();
    if (typeof ctx.ellipse === "function") {
      ctx.ellipse(
        headOval.x,
        headOval.y,
        headOval.rx,
        headOval.ry,
        headOval.rotation,
        0,
        Math.PI * 2
      );
    } else {
      ctx.arc(headOval.x, headOval.y, headOval.rx, 0, Math.PI * 2);
    }
    paintPath(!isJointDimmedForFraming(0, framing));
  }
  ctx.restore();
}

/**
 * Рисует тонкую пунктирную линию отсечения кадра для режимов «По пояс» / «Портрет».
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {import("../../core/types.js").JointPoint[]} landmarks
 * @param {import("../../core/types.js").PoseFraming} framing
 */
export function drawFramingCutoffLine(ctx, width, height, landmarks, framing) {
  const cutoffNormY = getFramingCutoffY(landmarks, framing);
  if (cutoffNormY === null) return;
  const y = Math.round(cutoffNormY * height);
  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.24)";
  ctx.lineWidth = 1.2;
  ctx.setLineDash([6, 5]);
  ctx.beginPath();
  ctx.moveTo(12, y);
  ctx.lineTo(width - 12, y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Отрисовка фона калибровки (фото с краевым паддингом для лупы или тёмный фон с торсом).
 * @param {CanvasRenderingContext2D} ctx
 * @param {HTMLImageElement | null} img
 * @param {number} width
 * @param {number} height
 * @param {import("../../core/types.js").JointPoint[]} lms
 * @param {boolean} isMirrored
 * @param {number} [edgePad]
 */
export function drawCalibrationBackdrop(ctx, img, width, height, lms, isMirrored, edgePad = 0) {
  if (img) {
    ctx.save();
    if (isMirrored) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    const nw = img.naturalWidth || 0;
    const nh = img.naturalHeight || 0;
    if (edgePad > 0 && nw > 1 && nh > 1) {
      ctx.drawImage(img, 0, 0, 1, nh, -edgePad, 0, edgePad + 1, height);
      ctx.drawImage(img, nw - 1, 0, 1, nh, width - 1, 0, edgePad + 1, height);
      ctx.drawImage(img, 0, 0, nw, 1, -edgePad, -edgePad, width + edgePad * 2, edgePad + 1);
      ctx.drawImage(img, 0, nh - 1, nw, 1, -edgePad, height - 1, width + edgePad * 2, edgePad + 1);
    }
    ctx.drawImage(img, 0, 0, width, height);
    ctx.restore();
    ctx.fillStyle = "rgba(8, 10, 16, 0.24)";
    ctx.fillRect(-edgePad, -edgePad, width + edgePad * 2, height + edgePad * 2);
    return;
  }

  ctx.fillStyle = "#131720";
  ctx.fillRect(-edgePad, -edgePad, width + edgePad * 2, height + edgePad * 2);
  if (
    isJointActive(lms[11]) &&
    isJointActive(lms[12]) &&
    isJointActive(lms[23]) &&
    isJointActive(lms[24])
  ) {
    ctx.save();
    ctx.fillStyle = "rgba(248, 250, 252, 0.12)";
    ctx.beginPath();
    ctx.moveTo(lms[11].x * width, lms[11].y * height);
    ctx.lineTo(lms[12].x * width, lms[12].y * height);
    ctx.lineTo(lms[24].x * width, lms[24].y * height);
    ctx.lineTo(lms[23].x * width, lms[23].y * height);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
