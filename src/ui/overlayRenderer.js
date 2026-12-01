import { BONE_CONNECTIONS, EDITABLE_JOINTS } from "../core/constants.js";
import { transformTargetPointsPx } from "../core/overlayTransformLogic.js";
import { computeTargetPointsPx } from "../core/poseAlignment.js";
import { resolveCameraTrackingState } from "../core/poseHints.js";
import { isJointActive, midpoint } from "../core/poseMath.js";
import { renderStageOverlayStyle } from "./overlayStyleRenderer.js";

/**
 * Отрисовка целевого оверлея позы на камере (`skeleton` / `outline` / `photo` / `ghost` fallback).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {import("../core/types.js").JointPoint[] | null} userLms
 * @param {import("../core/types.js").JointPoint[] | null} refLms
 * @param {number} refAspect
 * @param {boolean} attachToBody
 * @param {import("../core/types.js").SmoothingState} smoothing
 * @param {import("../core/types.js").PoseEvaluation | null} evalResult
 * @param {number} [threshold]
 * @param {{
 *   overlayStyle?: import("../core/types.js").OverlayStyle,
 *   overlayOpacity?: number,
 *   hasPhotoLayer?: boolean,
 *   overlayTransform?: import("../core/types.js").OverlayTransform,
 *   effectiveCameraMirror?: boolean,
 *   stageWidth?: number,
 *   stageHeight?: number
 * }} [styleOptions]
 * @returns {void}
 */
export function drawStageOverlay(
  ctx,
  width,
  height,
  userLms,
  refLms,
  refAspect,
  attachToBody,
  smoothing,
  evalResult,
  threshold = 80,
  styleOptions = {}
) {
  ctx.clearRect(0, 0, width, height);
  if (!width || !height || !refLms) return;

  const basePts = computeTargetPointsPx(
    refLms,
    userLms,
    width,
    height,
    refAspect,
    attachToBody,
    smoothing
  );
  const targetPts = transformTargetPointsPx(
    basePts,
    width,
    height,
    styleOptions.overlayTransform,
    Boolean(styleOptions.effectiveCameraMirror),
    styleOptions.stageWidth || width,
    styleOptions.stageHeight || height
  );
  const trackingState = resolveCameraTrackingState({
    hasPose: true,
    hasPerson: Boolean(userLms),
    score: evalResult?.totalScore || 0,
    threshold
  });

  renderStageOverlayStyle(ctx, {
    width,
    height,
    targetPts,
    trackingState,
    amberZone: evalResult?.amberZone || null,
    overlayStyle: styleOptions.overlayStyle || "skeleton",
    overlayOpacity: styleOptions.overlayOpacity ?? 100,
    hasPhotoLayer: Boolean(styleOptions.hasPhotoLayer)
  });
}

/**
 * Отрисовка нормализованного скелета поверх статичного изображения (миниатюра / галерея).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {import("../core/types.js").JointPoint[] | null} lms
 * @param {string} [color]
 * @returns {void}
 */
export function drawStaticSkeleton(ctx, width, height, lms, color = "#00e5ff") {
  if (!lms || !width || !height) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, Math.round(width * 0.01));

  for (const b of BONE_CONNECTIONS) {
    const pa = lms[b.a];
    const pb = lms[b.b];
    if (!isJointActive(pa) || !isJointActive(pb)) continue;
    ctx.beginPath();
    ctx.moveTo(pa.x * width, pa.y * height);
    ctx.lineTo(pb.x * width, pb.y * height);
    ctx.stroke();
  }

  if (isJointActive(lms[11]) && isJointActive(lms[12]) && isJointActive(lms[0])) {
    const sh = midpoint(lms[11], lms[12]);
    ctx.beginPath();
    ctx.moveTo(sh.x * width, sh.y * height);
    ctx.lineTo(lms[0].x * width, lms[0].y * height);
    ctx.stroke();
  }

  ctx.fillStyle = "#ffffff";
  for (const idx of EDITABLE_JOINTS) {
    const pt = lms[idx];
    if (!isJointActive(pt)) continue;
    ctx.beginPath();
    ctx.arc(pt.x * width, pt.y * height, Math.max(2.5, width * 0.012), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Отрисовка редактируемого скелета на экране калибровки.
 * @param {CanvasRenderingContext2D} ctx
 * @param {HTMLImageElement} img
 * @param {number} width
 * @param {number} height
 * @param {import("../core/types.js").JointPoint[]} lms
 * @param {number} draggingIdx
 * @param {boolean} [isMirrored]
 * @returns {number} Количество выключенных точек
 */
export function drawCalibrationCanvas(
  ctx,
  img,
  width,
  height,
  lms,
  draggingIdx,
  isMirrored = false
) {
  ctx.clearRect(0, 0, width, height);
  if (isMirrored) {
    ctx.save();
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(img, 0, 0, width, height);
    ctx.restore();
  } else {
    ctx.drawImage(img, 0, 0, width, height);
  }
  ctx.fillStyle = "rgba(6, 8, 13, 0.25)";
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.lineCap = "round";
  for (const b of BONE_CONNECTIONS) {
    const a = lms[b.a];
    const bp = lms[b.b];
    const active = isJointActive(a) && isJointActive(bp);
    ctx.setLineDash(active ? [] : [5, 5]);
    ctx.lineWidth = active ? 4 : 2;
    ctx.strokeStyle = active ? "#00e5ff" : "rgba(160, 174, 192, 0.45)";
    ctx.beginPath();
    ctx.moveTo(a.x * width, a.y * height);
    ctx.lineTo(bp.x * width, bp.y * height);
    ctx.stroke();
  }

  if (lms[11] && lms[12] && lms[0]) {
    const headOn = isJointActive(lms[11]) && isJointActive(lms[12]) && isJointActive(lms[0]);
    const sh = midpoint(lms[11], lms[12]);
    ctx.setLineDash(headOn ? [] : [5, 5]);
    ctx.lineWidth = headOn ? 4 : 2;
    ctx.strokeStyle = headOn ? "#00e5ff" : "rgba(160, 174, 192, 0.45)";
    ctx.beginPath();
    ctx.moveTo(sh.x * width, sh.y * height);
    ctx.lineTo(lms[0].x * width, lms[0].y * height);
    ctx.stroke();
  }

  let hiddenCount = 0;
  /** @type {Array<{ x: number, y: number }>} */
  const disabledMarkers = [];
  for (const idx of EDITABLE_JOINTS) {
    const p = lms[idx];
    const active = isJointActive(p);
    const jx = p.x * width;
    const jy = p.y * height;
    if (!active) {
      hiddenCount += 1;
      disabledMarkers.push({ x: jx, y: jy });
    }
    if (active && draggingIdx === idx) {
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(jx, jy, 17, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(0, 230, 118, 0.28)";
      ctx.fill();
    }
    ctx.setLineDash(active ? [] : [3, 3]);
    ctx.beginPath();
    ctx.arc(jx, jy, draggingIdx === idx ? 11 : 9, 0, Math.PI * 2);
    ctx.fillStyle = active ? (draggingIdx === idx ? "#00e676" : "#00e5ff") : "rgba(30,36,48,0.82)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = active ? "#0b0d12" : "#9aa5b8";
    ctx.stroke();
  }

  ctx.setLineDash([]);
  ctx.font = "600 10px Inter, Segoe UI, sans-serif";
  ctx.textBaseline = "middle";
  for (const m of disabledMarkers) {
    const label = "Выкл.";
    const padX = 5;
    const boxW = ctx.measureText(label).width + padX * 2;
    const boxH = 16;
    const rawX = m.x + 11;
    const boxX = rawX + boxW > width - 4 ? Math.max(4, m.x - boxW - 11) : rawX;
    const boxY = Math.max(4, Math.min(height - boxH - 4, m.y - boxH * 0.5));
    ctx.fillStyle = "rgba(11, 13, 18, 0.88)";
    ctx.strokeStyle = "rgba(154, 165, 184, 0.65)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(boxX, boxY, boxW, boxH, 6);
    } else {
      ctx.rect(boxX, boxY, boxW, boxH);
    }
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#f3f6fc";
    ctx.fillText(label, boxX + padX, boxY + boxH * 0.5 + 0.5);
  }
  ctx.restore();
  return hiddenCount;
}
