import {
  computeActiveFrameCanvasRect,
  computeObjectContainRect,
  mapLandmarksToContainRect
} from "../core/overlayGeometryLogic.js";
import { transformTargetPointsPx } from "../core/overlayTransformLogic.js";
import { resolveCameraTrackingState } from "../core/poseHints.js";
import { renderStageOverlayStyle } from "./overlayStyleRenderer.js";

/**
 * Отрисовка целевого оверлея позы на камере (`skeleton` / `outline` / `photo` / `ghost` fallback).
 * Всегда привязывает координаты эталона к `object-contain` прямоугольнику внутри активного кропа
 * и обрезает вывод по `clip-rect` активного формата кадра.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {import("../core/types.js").JointPoint[] | null} userLms
 * @param {import("../core/types.js").JointPoint[] | null} refLms
 * @param {number} refAspect
 * @param {boolean} _attachToBody
 * @param {import("../core/types.js").SmoothingState} _smoothing
 * @param {import("../core/types.js").PoseEvaluation | null} evalResult
 * @param {number} [threshold]
 * @param {{
 *   overlayStyle?: import("../core/types.js").OverlayStyle,
 *   overlayOpacity?: number,
 *   hasPhotoLayer?: boolean,
 *   hasGhostCutout?: boolean,
 *   overlayTransform?: import("../core/types.js").OverlayTransform,
 *   effectiveCameraMirror?: boolean,
 *   stageWidth?: number,
 *   stageHeight?: number,
 *   aspectRatio?: import("../core/types.js").CropAspectRatio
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
  _attachToBody,
  _smoothing,
  evalResult,
  threshold = 80,
  styleOptions = {}
) {
  ctx.clearRect(0, 0, width, height);
  if (!width || !height || !refLms) return;

  const stageW = styleOptions.stageWidth || width;
  const stageH = styleOptions.stageHeight || height;
  const frameRect = computeActiveFrameCanvasRect(
    width,
    height,
    stageW,
    stageH,
    styleOptions.aspectRatio || "full"
  );
  const containRect = computeObjectContainRect(frameRect, refAspect);
  const basePts = mapLandmarksToContainRect(refLms, containRect);
  const targetPts = transformTargetPointsPx(
    basePts,
    width,
    height,
    styleOptions.overlayTransform,
    Boolean(styleOptions.effectiveCameraMirror),
    stageW,
    stageH,
    frameRect
  );
  const trackingState = resolveCameraTrackingState({
    hasPose: true,
    hasPerson: Boolean(userLms),
    score: evalResult?.totalScore || 0,
    threshold
  });

  const canClip =
    typeof ctx.save === "function" &&
    typeof ctx.restore === "function" &&
    typeof ctx.rect === "function" &&
    typeof ctx.clip === "function";

  if (canClip) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(frameRect.x, frameRect.y, frameRect.width, frameRect.height);
    ctx.clip();
  }
  try {
    renderStageOverlayStyle(ctx, {
      width: containRect.width || width,
      height: containRect.height || height,
      canvasWidth: width,
      canvasHeight: height,
      targetPts,
      trackingState,
      amberZone: evalResult?.amberZone || null,
      overlayStyle: styleOptions.overlayStyle || "skeleton",
      overlayOpacity: styleOptions.overlayOpacity ?? 100,
      hasPhotoLayer: Boolean(styleOptions.hasPhotoLayer),
      hasGhostCutout: styleOptions.hasGhostCutout
    });
  } finally {
    if (canClip) ctx.restore();
  }
}
