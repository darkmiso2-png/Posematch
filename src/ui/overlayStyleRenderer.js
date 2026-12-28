import { BONE_CONNECTIONS, DEFAULT_SETTINGS, EDITABLE_JOINTS } from "../core/constants.js";
import {
  SILHOUETTE_LIMB_SPECS,
  computeAnatomicalHeadOval,
  computeCapsuleContour,
  computeTorsoCurvePoints
} from "../core/overlayGeometryLogic.js";
import { isSegmentInAmberZone } from "../core/poseHints.js";
import { clamp, midpoint } from "../core/poseMath.js";
import { drawGhostSilhouette } from "./ghostSilhouetteRenderer.js";

const COLOR_WAITING = "rgba(203, 213, 225, 0.55)";
const COLOR_NEUTRAL = "rgba(226, 232, 240, 0.52)";
const COLOR_OUTLINE_WAITING = "rgba(226, 232, 240, 0.72)";
const COLOR_OUTLINE_NEUTRAL = "rgba(248, 250, 252, 0.88)";
const COLOR_AMBER = "#F59E0B";
const COLOR_AMBER_GLOW = "rgba(253, 230, 138, 0.75)";
export const COLOR_LOCKED = "#34D399";
const COLOR_GHOST_FILL = "#E2E8F0";
const COLOR_GHOST_STROKE = "#F8FAFC";

/**
 * Нормализует прозрачность оверлея [0..100] с корректной обработкой 0.
 * @param {number | null | undefined} value
 * @returns {number}
 */
export function clampOverlayOpacity(value) {
  const num = value ?? DEFAULT_SETTINGS.overlayOpacity;
  if (typeof num !== "number" || !Number.isFinite(num)) return DEFAULT_SETTINGS.overlayOpacity;
  return clamp(Math.round(num), 0, 100);
}

/**
 * @param {string} segId
 * @param {import("../core/types.js").CameraTrackingState} trackingState
 * @param {import("../core/types.js").PoseHintZone | null | undefined} amberZone
 * @param {boolean} [isOutline]
 */
function resolveSegmentStyle(segId, trackingState, amberZone, isOutline = false) {
  if (trackingState === "locked") return { stroke: COLOR_LOCKED, shadow: COLOR_LOCKED };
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
 * Отрисовка стиля «Скелет» с учётом overlayOpacity.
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
    const [pa, pb] = [targetPts[b.a], targetPts[b.b]];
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

/** @param {CanvasRenderingContext2D} ctx @param {{ x: number, y: number }} p1 @param {{ x: number, y: number }} p2 @param {number} r1 @param {number} r2 */
function traceTaperedCapsule(ctx, p1, p2, r1, r2) {
  const c = computeCapsuleContour(p1, p2, r1, r2);
  if (!c) {
    ctx.beginPath();
    ctx.arc(p1.x, p1.y, Math.max(r1, r2), 0, Math.PI * 2);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(c.a1x, c.a1y);
  ctx.lineTo(c.a2x, c.a2y);
  ctx.quadraticCurveTo(c.a2x + c.uxr2, c.a2y + c.uyr2, p2.x + c.uxr2, p2.y + c.uyr2);
  ctx.quadraticCurveTo(c.b2x + c.uxr2, c.b2y + c.uyr2, c.b2x, c.b2y);
  ctx.lineTo(c.b1x, c.b1y);
  ctx.quadraticCurveTo(c.b1x - c.uxr1, c.b1y - c.uyr1, p1.x - c.uxr1, p1.y - c.uyr1);
  ctx.quadraticCurveTo(c.a1x - c.uxr1, c.a1y - c.uyr1, c.a1x, c.a1y);
  ctx.closePath();
}

/**
 * Отрисовка стиля «Контур» с поддержкой overlayOpacity, янтарной подсветки и #34D399 в locked.
 * @param {CanvasRenderingContext2D} ctx
 * @param {import("../core/types.js").TargetPointPx[]} targetPts
 * @param {number} width
 * @param {number} height
 * @param {import("../core/types.js").CameraTrackingState} trackingState
 * @param {import("../core/types.js").PoseHintZone | null} amberZone
 * @param {number} overlayOpacity
 */
function drawOutlineSilhouette(
  ctx,
  targetPts,
  width,
  height,
  trackingState,
  amberZone,
  overlayOpacity
) {
  const op = clampOverlayOpacity(overlayOpacity);
  if (op <= 0) return;

  const [shL, shR, hipL, hipR] = [targetPts[11], targetPts[12], targetPts[23], targetPts[24]];
  const shSpan =
    shL?.active && shR?.active ? Math.hypot(shR.x - shL.x, shR.y - shL.y) : width * 0.22;
  const unit = clamp(shSpan * 0.14, 6, Math.min(width, height) * 0.06);

  /** @param {string} segId */
  const strokeSegment = (segId) => {
    const style = resolveSegmentStyle(segId, trackingState, amberZone, true);
    ctx.strokeStyle = style.stroke;
    ctx.shadowColor = style.shadow;
    ctx.shadowBlur = style.stroke === COLOR_AMBER ? 12 : 8;
    ctx.stroke();
  };

  ctx.save();
  ctx.globalAlpha = op / 100;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2.5, Math.round(width * 0.0045));

  if (shL?.active && shR?.active && hipL?.active && hipR?.active) {
    const t = computeTorsoCurvePoints(shL, shR, hipL, hipR, unit);
    ctx.beginPath();
    ctx.moveTo(shL.x, shL.y);
    ctx.quadraticCurveTo(t.shTop.x, t.shTop.y, shR.x, shR.y);
    ctx.quadraticCurveTo(t.waistR.x, t.waistR.y, hipR.x, hipR.y);
    ctx.quadraticCurveTo(t.hipBot.x, t.hipBot.y, hipL.x, hipL.y);
    ctx.quadraticCurveTo(t.waistL.x, t.waistL.y, shL.x, shL.y);
    ctx.closePath();
    strokeSegment("shoulder_line");
  }

  for (const [a, b, segId, r1Mul, r2Mul] of SILHOUETTE_LIMB_SPECS) {
    const [pa, pb] = [targetPts[a], targetPts[b]];
    if (!pa?.active || !pb?.active) continue;
    traceTaperedCapsule(ctx, pa, pb, unit * r1Mul, unit * r2Mul);
    strokeSegment(segId);
  }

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
    strokeSegment("head_neck");
  }
  ctx.restore();
}

/**
 * Рендерит выбранный стиль наложения на канвасе видоискателя.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{
 *   width: number, height: number, canvasWidth?: number, canvasHeight?: number,
 *   targetPts: import("../core/types.js").TargetPointPx[],
 *   trackingState: import("../core/types.js").CameraTrackingState,
 *   amberZone: import("../core/types.js").PoseHintZone | null,
 *   overlayStyle: import("../core/types.js").OverlayStyle,
 *   overlayOpacity: number, hasPhotoLayer: boolean, hasGhostCutout?: boolean
 * }} params
 */
export function renderStageOverlayStyle(ctx, params) {
  const { width, height, canvasWidth, canvasHeight, targetPts, trackingState, amberZone } = params;
  const { overlayStyle, overlayOpacity, hasPhotoLayer, hasGhostCutout } = params;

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
      drawGhostSilhouette(ctx, {
        width: canvasWidth ?? width,
        height: canvasHeight ?? height,
        targetPts,
        overlayOpacity,
        fillColor: trackingState === "locked" ? COLOR_LOCKED : COLOR_GHOST_FILL,
        strokeColor: trackingState === "locked" ? COLOR_LOCKED : COLOR_GHOST_STROKE
      });
    }
    return;
  }
  drawSkeletonOverlay(ctx, targetPts, width, trackingState, amberZone, overlayOpacity);
}
