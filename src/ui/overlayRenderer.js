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
