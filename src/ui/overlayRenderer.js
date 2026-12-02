import { transformTargetPointsPx } from "../core/overlayTransformLogic.js";
import { computeTargetPointsPx } from "../core/poseAlignment.js";
import { resolveCameraTrackingState } from "../core/poseHints.js";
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
