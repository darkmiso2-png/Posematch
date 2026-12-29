import {
  isJointDimmedForFraming,
  resolveCalibrationJointVisualState
} from "../../core/calibrationFramingLogic.js";
import { countActiveSegments } from "../../core/calibrationLogic.js";
import {
  computeShoulderSideBadgePositions,
  getCalibrationJointSide
} from "../../core/calibrationUnclumpLogic.js";
import { BONE_CONNECTIONS, EDITABLE_JOINTS } from "../../core/constants.js";
import { t } from "../../core/i18n.js";
import { isJointActive, midpoint } from "../../core/poseMath.js";
import { createCalibrationCoatingStroke } from "./calibrationSilhouetteHelper.js";

const ACTIVE_JOINT_COLOR = "#FFFFFF";
const HEAD_JOINT_COLOR = "#F4F6FA";
const NECK_BONE_COLOR = "rgba(244, 246, 250, 0.88)";
const DIM_STROKE_COLOR = "rgba(162, 171, 188, 0.36)";
const DARK_HALO_STROKE = "rgba(10, 13, 20, 0.78)";
const BADGE_BG_COLOR = "rgba(14, 16, 20, 0.82)";

/**
 * @param {number} idx
 * @param {import("./calibrationCanvasRenderer.js").CoatingPalette} palette
 * @returns {string}
 */
function sideColor(idx, palette) {
  const side = getCalibrationJointSide(idx);
  return side === "left" ? palette.c1 : side === "right" ? palette.c2 : HEAD_JOINT_COLOR;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} idxA
 * @param {number} idxB
 * @param {number} ax
 * @param {number} ay
 * @param {number} bx
 * @param {number} by
 * @param {number} width
 * @param {number} height
 * @param {import("./calibrationCanvasRenderer.js").CoatingPalette} palette
 * @returns {string | CanvasGradient}
 */
function resolveBoneStroke(ctx, idxA, idxB, ax, ay, bx, by, width, height, palette) {
  const sa = getCalibrationJointSide(idxA);
  const sb = getCalibrationJointSide(idxB);
  if (sa === "left" && sb === "left") return palette.c1;
  if (sa === "right" && sb === "right") return palette.c2;
  if (typeof ctx.createLinearGradient === "function") {
    const grad = ctx.createLinearGradient(ax, ay, bx, by);
    grad.addColorStop(0, sideColor(idxA, palette));
    grad.addColorStop(1, sideColor(idxB, palette));
    return grad;
  }
  return createCalibrationCoatingStroke(ctx, width, height, palette);
}

/**
 * Рисует плечевые мини-бейджи `Л` (`11`) и `П` (`12`) `20×20px` вне лупы при наличии `fillText`.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {import("../../core/types.js").JointPoint[]} lms
 * @param {import("./calibrationCanvasRenderer.js").CoatingPalette} palette
 * @param {import("../../core/types.js").PoseFraming} framing
 * @param {unknown} [lang]
 */
function drawShoulderSideBadges(ctx, width, height, lms, palette, framing, lang = "RU") {
  if (typeof ctx.fillText !== "function" || countActiveSegments(lms) < 2) return;
  const pos = computeShoulderSideBadgePositions(lms, width, height);
  const items = [
    { pt: pos.left, idx: 11, label: t("calib.leftShort", lang), color: palette.c1 },
    { pt: pos.right, idx: 12, label: t("calib.rightShort", lang), color: palette.c2 }
  ];
  for (const item of items) {
    if (!item.pt || isJointDimmedForFraming(item.idx, framing)) continue;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(item.pt.x, item.pt.y, 10, 0, Math.PI * 2);
    ctx.fillStyle = BADGE_BG_COLOR;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = item.color;
    ctx.stroke();
    ctx.fillStyle = item.color;
    ctx.font = "700 10.5px Inter, Segoe UI, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(item.label, item.pt.x, item.pt.y + 0.5);
    ctx.restore();
  }
}

/**
 * Рисует цветокодированный скелет (`--coat-c1`/`--coat-c2`), ореол раздвижки, суставы и бейджи `Л`/`П`.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {import("../../core/types.js").JointPoint[]} lms
 * @param {number} activeJointIdx
 * @param {import("./calibrationCanvasRenderer.js").CoatingPalette} palette
 * @param {import("../../core/types.js").PoseFraming} framing
 * @param {import("./calibrationSilhouetteHelper.js").CalibrationLayerMode} layerMode
 * @param {number} scaleFactor
 * @param {boolean} inLoupe
 * @param {readonly number[]} [unclumpedJointIndices]
 * @param {unknown} [lang]
 */
export function drawCalibrationSkeletonAndHandles(
  ctx,
  width,
  height,
  lms,
  activeJointIdx,
  palette,
  framing,
  layerMode,
  scaleFactor,
  inLoupe,
  unclumpedJointIndices = [],
  lang = "RU"
) {
  const inv = 1 / Math.max(0.5, scaleFactor);
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (layerMode === "skeleton") {
    for (const b of BONE_CONNECTIONS) {
      const a = lms[b.a];
      const bp = lms[b.b];
      if (!a || !bp) continue;
      const on = isJointActive(a) && isJointActive(bp);
      const inZone =
        !isJointDimmedForFraming(b.a, framing) && !isJointDimmedForFraming(b.b, framing);
      const [ax, ay, bx, by] = [a.x * width, a.y * height, bp.x * width, bp.y * height];
      if (on && inZone) {
        ctx.globalAlpha = inLoupe ? 0.45 : 0.64;
        ctx.setLineDash([]);
        ctx.lineWidth = (inLoupe ? 4.4 : 6.2) * inv;
        ctx.strokeStyle = DARK_HALO_STROKE;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
      ctx.globalAlpha = inZone ? (inLoupe ? 0.72 : 1) : 0.16;
      ctx.setLineDash(on && inZone ? [] : [5 * inv, 5 * inv]);
      ctx.lineWidth = (on && inZone ? (inLoupe ? 2.4 : 3.5) : 1.6) * inv;
      ctx.strokeStyle =
        on && inZone
          ? resolveBoneStroke(ctx, b.a, b.b, ax, ay, bx, by, width, height, palette)
          : DIM_STROKE_COLOR;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
    if (lms[11] && lms[12] && lms[0]) {
      const headOn = isJointActive(lms[11]) && isJointActive(lms[12]) && isJointActive(lms[0]);
      const headInZone = ![0, 11, 12].some((i) => isJointDimmedForFraming(i, framing));
      const sh = midpoint(lms[11], lms[12]);
      if (headOn && headInZone) {
        ctx.globalAlpha = inLoupe ? 0.45 : 0.64;
        ctx.setLineDash([]);
        ctx.lineWidth = (inLoupe ? 4.4 : 6.2) * inv;
        ctx.strokeStyle = DARK_HALO_STROKE;
        ctx.beginPath();
        ctx.moveTo(sh.x * width, sh.y * height);
        ctx.lineTo(lms[0].x * width, lms[0].y * height);
        ctx.stroke();
      }
      ctx.globalAlpha = headInZone ? (inLoupe ? 0.72 : 1) : 0.16;
      ctx.setLineDash(headOn && headInZone ? [] : [5 * inv, 5 * inv]);
      ctx.lineWidth = (headOn && headInZone ? (inLoupe ? 2.4 : 3.5) : 1.6) * inv;
      ctx.strokeStyle = headOn && headInZone ? NECK_BONE_COLOR : DIM_STROKE_COLOR;
      ctx.beginPath();
      ctx.moveTo(sh.x * width, sh.y * height);
      ctx.lineTo(lms[0].x * width, lms[0].y * height);
      ctx.stroke();
    }
  }

  if (!inLoupe && unclumpedJointIndices.length > 0) {
    for (const idx of unclumpedJointIndices) {
      const p = lms[idx];
      if (!p || !isJointActive(p) || isJointDimmedForFraming(idx, framing)) continue;
      ctx.save();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(p.x * width, p.y * height, 15 * inv, 0, Math.PI * 2);
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = palette.c1;
      ctx.fill();
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 1.5 * inv;
      ctx.strokeStyle = palette.c1;
      ctx.stroke();
      ctx.restore();
    }
  }

  for (const idx of EDITABLE_JOINTS) {
    const p = lms[idx];
    if (!p) continue;
    const active = isJointActive(p);
    const isSel = idx === activeJointIdx;
    const visual = resolveCalibrationJointVisualState(idx, active, framing, isSel);
    const color = sideColor(idx, palette);
    const [jx, jy] = [p.x * width, p.y * height];

    if (inLoupe && isSel) {
      ctx.globalAlpha = visual.dimmed ? 0.45 : 0.92;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(jx, jy, 4.5 * inv, 0, Math.PI * 2);
      ctx.lineWidth = 1.4 * inv;
      ctx.strokeStyle = color;
      ctx.stroke();
      continue;
    }

    ctx.globalAlpha = visual.dimmed ? visual.alpha : isSel ? 1 : layerMode === "outline" ? 0.82 : 1;
    if (!inLoupe && active && isSel && visual.inZone) {
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(jx, jy, 15 * inv, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
      ctx.fill();
    }
    ctx.setLineDash(visual.dashed ? [3 * inv, 3 * inv] : []);
    ctx.beginPath();
    ctx.arc(jx, jy, (isSel ? 10 : inLoupe ? 5.5 : 7.5) * inv, 0, Math.PI * 2);
    ctx.fillStyle = active ? (isSel ? ACTIVE_JOINT_COLOR : color) : "rgba(18, 21, 28, 0.78)";
    ctx.fill();
    ctx.lineWidth = (inLoupe ? 1.4 : 2) * inv;
    ctx.strokeStyle = active
      ? isSel
        ? idx === 0
          ? palette.c2
          : color
        : "rgba(14, 16, 20, 0.88)"
      : "rgba(162, 171, 188, 0.65)";
    ctx.stroke();
  }

  if (!inLoupe && layerMode !== "ghost")
    drawShoulderSideBadges(ctx, width, height, lms, palette, framing, lang);
  ctx.restore();
}
