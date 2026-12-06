import { BONE_CONNECTIONS, DEFAULT_SETTINGS, EDITABLE_JOINTS } from "../core/constants.js";
import { isSegmentInAmberZone } from "../core/poseHints.js";
import { clamp, midpoint } from "../core/poseMath.js";

const COLOR_WAITING = "rgba(203, 213, 225, 0.55)";
const COLOR_NEUTRAL = "rgba(226, 232, 240, 0.52)";
const COLOR_OUTLINE_WAITING = "rgba(226, 232, 240, 0.72)";
const COLOR_OUTLINE_NEUTRAL = "rgba(248, 250, 252, 0.88)";
const COLOR_AMBER = "#F59E0B";
const COLOR_AMBER_GLOW = "rgba(253, 230, 138, 0.75)";
const COLOR_LOCKED = "#34D399";

/**
 * Нормализует прозрачность оверлея [0..100] с корректной обработкой 0.
 * @param {number | null | undefined} value
 * @returns {number}
 */
export function clampOverlayOpacity(value) {
  const num = value ?? DEFAULT_SETTINGS.overlayOpacity;
  if (typeof num !== "number" || !Number.isFinite(num)) {
    return DEFAULT_SETTINGS.overlayOpacity;
  }
  return clamp(Math.round(num), 0, 100);
}

/**
 * @param {string} segId
 * @param {import("../core/types.js").CameraTrackingState} trackingState
 * @param {import("../core/types.js").PoseHintZone | null | undefined} amberZone
 * @param {boolean} [isOutline]
 * @returns {{ stroke: string, shadow: string }}
 */
function resolveSegmentStyle(segId, trackingState, amberZone, isOutline = false) {
  if (trackingState === "locked") {
    return { stroke: COLOR_LOCKED, shadow: COLOR_LOCKED };
  }
  if (trackingState === "in_frame" && isSegmentInAmberZone(segId, amberZone)) {
    return { stroke: COLOR_AMBER, shadow: COLOR_AMBER_GLOW };
  }
  if (isOutline) {
    const base = trackingState === "waiting" ? COLOR_OUTLINE_WAITING : COLOR_OUTLINE_NEUTRAL;
    return { stroke: base, shadow: "rgba(15, 23, 42, 0.45)" };
  }
  const base = trackingState === "waiting" ? COLOR_WAITING : COLOR_NEUTRAL;
  return { stroke: base, shadow: base };
}

/**
 * Отрисовка стиля «Скелет» с учётом overlayOpacity (внутри save/restore).
 * @param {CanvasRenderingContext2D} ctx
 * @param {import("../core/types.js").TargetPointPx[]} targetPts
 * @param {number} width
 * @param {import("../core/types.js").CameraTrackingState} trackingState
 * @param {import("../core/types.js").PoseHintZone | null} amberZone
 * @param {number} overlayOpacity
 */
function drawSkeletonOverlay(ctx, targetPts, width, trackingState, amberZone, overlayOpacity) {
  const op = clampOverlayOpacity(overlayOpacity);
  if (op <= 0) return;

  ctx.save();
  ctx.globalAlpha = op / 100;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(5, Math.round(width * 0.008));

  for (const b of BONE_CONNECTIONS) {
    const pa = targetPts[b.a];
    const pb = targetPts[b.b];
    if (!pa?.active || !pb?.active) continue;
    const style = resolveSegmentStyle(b.id, trackingState, amberZone, false);
    ctx.strokeStyle = style.stroke;
    ctx.shadowColor = style.shadow;
    ctx.shadowBlur = style.stroke === COLOR_AMBER ? 14 : 10;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
  }

  if (targetPts[11]?.active && targetPts[12]?.active && targetPts[0]?.active) {
    const shMid = midpoint(targetPts[11], targetPts[12]);
    const hStyle = resolveSegmentStyle("head_neck", trackingState, amberZone, false);
    ctx.strokeStyle = hStyle.stroke;
    ctx.shadowColor = hStyle.shadow;
    ctx.shadowBlur = hStyle.stroke === COLOR_AMBER ? 14 : 10;
    ctx.beginPath();
    ctx.moveTo(shMid.x, shMid.y);
    ctx.lineTo(targetPts[0].x, targetPts[0].y);
    ctx.stroke();
  }

  ctx.shadowBlur = 0;
  for (const idx of EDITABLE_JOINTS) {
    const pt = targetPts[idx];
    if (!pt?.active) continue;
    ctx.fillStyle = "rgba(11, 13, 18, 0.7)";
    ctx.strokeStyle =
      trackingState === "locked" ? "rgba(52, 211, 153, 0.9)" : "rgba(255, 255, 255, 0.65)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, idx === 0 ? 10 : 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Рисует плавную сужающуюся контурную капсулу конечности (без точек-суставов).
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ x: number, y: number }} p1
 * @param {{ x: number, y: number }} p2
 * @param {number} r1
 * @param {number} r2
 */
function traceTaperedCapsule(ctx, p1, p2, r1, r2) {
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
 * Отрисовка стиля «Контур» или мягкого заполненного монохромного силуэта «Призрак».
 * Поддерживает overlayOpacity, янтарную подсветку проблемной зоны и строгий #34D399 в locked.
 * @param {CanvasRenderingContext2D} ctx
 * @param {import("../core/types.js").TargetPointPx[]} targetPts
 * @param {number} width
 * @param {number} height
 * @param {import("../core/types.js").CameraTrackingState} trackingState
 * @param {import("../core/types.js").PoseHintZone | null} amberZone
 * @param {number} overlayOpacity
 * @param {boolean} [filledGhost]
 */
function drawOutlineSilhouette(
  ctx,
  targetPts,
  width,
  height,
  trackingState,
  amberZone,
  overlayOpacity,
  filledGhost = false
) {
  const op = clampOverlayOpacity(overlayOpacity);
  if (op <= 0) return;

  const shL = targetPts[11];
  const shR = targetPts[12];
  const hipL = targetPts[23];
  const hipR = targetPts[24];
  const shSpan =
    shL?.active && shR?.active ? Math.hypot(shR.x - shL.x, shR.y - shL.y) : width * 0.22;
  const unit = clamp(shSpan * 0.14, 6, Math.min(width, height) * 0.06);
  const ghostFill =
    trackingState === "locked" ? "rgba(52, 211, 153, 0.28)" : "rgba(226, 232, 240, 0.34)";
  const ghostStroke =
    trackingState === "locked" ? "rgba(52, 211, 153, 0.65)" : "rgba(248, 250, 252, 0.42)";

  /** @param {string} segId */
  const paintCurrentPath = (segId) => {
    if (filledGhost) {
      ctx.fillStyle = ghostFill;
      ctx.strokeStyle = ghostStroke;
      ctx.shadowColor = "rgba(248, 250, 252, 0.28)";
      ctx.shadowBlur = 14;
      ctx.fill();
      ctx.stroke();
      return;
    }
    const style = resolveSegmentStyle(segId, trackingState, amberZone, true);
    ctx.strokeStyle = style.stroke;
    ctx.shadowColor = style.shadow;
    ctx.shadowBlur = style.stroke === COLOR_AMBER ? 12 : 8;
    ctx.stroke();
  };

  ctx.save();
  ctx.globalAlpha = (op / 100) * (filledGhost ? 0.9 : 1);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = filledGhost
    ? Math.max(1.5, Math.round(width * 0.003))
    : Math.max(2.5, Math.round(width * 0.0045));

  if (shL?.active && shR?.active && hipL?.active && hipR?.active) {
    const shMid = midpoint(shL, shR);
    const hipMid = midpoint(hipL, hipR);
    const waistL = {
      x: shL.x + (hipL.x - shL.x) * 0.58 + (shMid.x - shL.x) * 0.14,
      y: shL.y + (hipL.y - shL.y) * 0.58
    };
    const waistR = {
      x: shR.x + (hipR.x - shR.x) * 0.58 + (shMid.x - shR.x) * 0.14,
      y: shR.y + (hipR.y - shR.y) * 0.58
    };
    ctx.beginPath();
    ctx.moveTo(shL.x, shL.y);
    ctx.quadraticCurveTo(shMid.x, shMid.y - unit * 0.65, shR.x, shR.y);
    ctx.quadraticCurveTo(waistR.x, waistR.y, hipR.x, hipR.y);
    ctx.quadraticCurveTo(hipMid.x, hipMid.y + unit * 0.75, hipL.x, hipL.y);
    ctx.quadraticCurveTo(waistL.x, waistL.y, shL.x, shL.y);
    ctx.closePath();
    paintCurrentPath("shoulder_line");
  }

  /** @type {readonly [number, number, string, number, number][]} */
  const limbs = [
    [11, 13, "left_upper_arm", unit * 0.78, unit * 0.62],
    [13, 15, "left_forearm", unit * 0.6, unit * 0.44],
    [12, 14, "right_upper_arm", unit * 0.78, unit * 0.62],
    [14, 16, "right_forearm", unit * 0.6, unit * 0.44],
    [23, 25, "left_thigh", unit * 1.05, unit * 0.72],
    [25, 27, "left_shin", unit * 0.7, unit * 0.46],
    [24, 26, "right_thigh", unit * 1.05, unit * 0.72],
    [26, 28, "right_shin", unit * 0.7, unit * 0.46]
  ];

  for (const [a, b, segId, r1, r2] of limbs) {
    const pa = targetPts[a];
    const pb = targetPts[b];
    if (!pa?.active || !pb?.active) continue;
    traceTaperedCapsule(ctx, pa, pb, r1, r2);
    paintCurrentPath(segId);
  }

  if (targetPts[0]?.active) {
    const head = targetPts[0];
    const rx = unit * 1.32;
    const ry = unit * 1.68;
    ctx.beginPath();
    if (typeof ctx.ellipse === "function") {
      ctx.ellipse(head.x, head.y, rx, ry, 0, 0, Math.PI * 2);
    } else {
      ctx.arc(head.x, head.y, rx, 0, Math.PI * 2);
    }
    paintCurrentPath("head_neck");
  }
  ctx.restore();
}

/**
 * Рендерит выбранный стиль наложения на канвасе видоискателя.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{
 *   width: number,
 *   height: number,
 *   targetPts: import("../core/types.js").TargetPointPx[],
 *   trackingState: import("../core/types.js").CameraTrackingState,
 *   amberZone: import("../core/types.js").PoseHintZone | null,
 *   overlayStyle: import("../core/types.js").OverlayStyle,
 *   overlayOpacity: number,
 *   hasPhotoLayer: boolean,
 *   hasGhostCutout?: boolean
 * }} params
 */
export function renderStageOverlayStyle(ctx, params) {
  const {
    width,
    height,
    targetPts,
    trackingState,
    amberZone,
    overlayStyle,
    overlayOpacity,
    hasPhotoLayer,
    hasGhostCutout
  } = params;

  if (overlayStyle === "outline") {
    drawOutlineSilhouette(ctx, targetPts, width, height, trackingState, amberZone, overlayOpacity);
    return;
  }
  if (overlayStyle === "photo") {
    if (!hasPhotoLayer) {
      drawSkeletonOverlay(ctx, targetPts, width, trackingState, amberZone, overlayOpacity);
    }
    return;
  }
  if (overlayStyle === "ghost") {
    const skipCanvasGhost = hasGhostCutout !== undefined ? hasGhostCutout : hasPhotoLayer;
    if (!skipCanvasGhost) {
      drawOutlineSilhouette(
        ctx,
        targetPts,
        width,
        height,
        trackingState,
        amberZone,
        overlayOpacity,
        true
      );
    }
    return;
  }
  drawSkeletonOverlay(ctx, targetPts, width, trackingState, amberZone, overlayOpacity);
}
