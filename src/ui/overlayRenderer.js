import {
  deriveFallbackFaceDataFromPoseLandmarks,
  mirrorFaceReferencePose
} from "../core/facePoseLogic.js";
import {
  computeActiveFrameCanvasRect,
  computeObjectContainRect,
  mapLandmarksToContainRect
} from "../core/overlayGeometryLogic.js";
import { transformTargetPointsPx } from "../core/overlayTransformLogic.js";
import { resolveCameraTrackingState } from "../core/poseHints.js";
import { clamp } from "../core/poseMath.js";
import { COLOR_LOCKED, renderStageOverlayStyle } from "./overlayStyleRenderer.js";
import { drawPortraitGuide, readPortraitCoatingPalette } from "./portraitGuideRenderer.js";

/**
 * @typedef {{
 *   trackingMode?: import("../core/types.js").TrackingMode,
 *   faceData?: import("../core/faceTypes.js").FaceReferencePose | null,
 *   faceGuideStyle?: import("../core/faceTypes.js").FaceGuideStyle,
 *   faceEvaluation?: import("../core/faceTypes.js").FacePoseEvaluation | null,
 *   effectiveMirrorRef?: boolean, palette?: { c1: string, c2: string },
 *   overlayStyle?: import("../core/types.js").OverlayStyle, overlayOpacity?: number,
 *   hasPhotoLayer?: boolean, hasGhostCutout?: boolean,
 *   overlayTransform?: import("../core/types.js").OverlayTransform,
 *   effectiveCameraMirror?: boolean, stageWidth?: number, stageHeight?: number,
 *   aspectRatio?: import("../core/types.js").CropAspectRatio
 * }} StageOverlayStyleOptions
 */

/** @param {{ x: number, y: number, width: number, height: number }} r @param {import("../core/types.js").OverlayTransform | null | undefined} t @param {boolean} mir @param {number} w @param {number} h @param {number} sw @param {number} sh */
function mapPortraitRect(r, t, mir, w, h, sw, sh) {
  if (!t) return r;
  const sc = clamp(Number.isFinite(t.scale) ? t.scale : 1, 0.6, 1.5);
  const dx = (mir ? -1 : 1) * (Number.isFinite(t.offsetX) ? t.offsetX : 0) * (w / Math.max(1, sw));
  const dy = (Number.isFinite(t.offsetY) ? t.offsetY : 0) * (h / Math.max(1, sh));
  const [nw, nh] = [r.width * sc, r.height * sc];
  return {
    x: r.x + (r.width - nw) * 0.5 + dx,
    y: r.y + (r.height - nh) * 0.5 + dy,
    width: nw,
    height: nh
  };
}

/** @param {CanvasRenderingContext2D} ctx @param {{ x: number, y: number, width: number, height: number }} f @param {() => void} fn */
function withFrameClip(ctx, f, fn) {
  const canClip =
    typeof ctx.save === "function" &&
    typeof ctx.restore === "function" &&
    typeof ctx.rect === "function" &&
    typeof ctx.clip === "function";
  if (canClip) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(f.x, f.y, f.width, f.height);
    ctx.clip();
  }
  try {
    fn();
  } finally {
    if (canClip) ctx.restore();
  }
}

/**
 * Отрисовка целевого оверлея позы на камере (`skeleton` / `outline` / `photo` / `ghost` / портрет `face`).
 * @param {CanvasRenderingContext2D} ctx @param {number} width @param {number} height
 * @param {import("../core/types.js").JointPoint[] | null} userLms
 * @param {import("../core/types.js").JointPoint[] | null} refLms
 * @param {number} refAspect @param {boolean} _attachToBody
 * @param {import("../core/types.js").SmoothingState} _smoothing
 * @param {import("../core/types.js").PoseEvaluation | null} evalResult
 * @param {number} [threshold] @param {StageOverlayStyleOptions} [styleOptions]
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
  if (!width || !height) return;
  const [sw, sh] = [styleOptions.stageWidth || width, styleOptions.stageHeight || height];
  const frameRect = computeActiveFrameCanvasRect(
    width,
    height,
    sw,
    sh,
    styleOptions.aspectRatio || "full"
  );
  const containRect = computeObjectContainRect(frameRect, refAspect);

  if (styleOptions.trackingMode === "face") {
    if (styleOptions.overlayStyle === "photo") return;
    const base =
      styleOptions.faceData || (refLms ? deriveFallbackFaceDataFromPoseLandmarks(refLms) : null);
    if (!base) return;
    const mir = styleOptions.effectiveMirrorRef ?? Boolean(styleOptions.overlayTransform?.flipX);
    const ev = styleOptions.faceEvaluation || null;
    const isEmpty = ev ? !ev.detected : false;
    const rect = mapPortraitRect(
      containRect,
      styleOptions.overlayTransform,
      Boolean(styleOptions.effectiveCameraMirror),
      width,
      height,
      sw,
      sh
    );
    withFrameClip(ctx, frameRect, () =>
      drawPortraitGuide(ctx, {
        width,
        height,
        rect,
        faceData: mir ? mirrorFaceReferencePose(base) : base,
        guideStyle: styleOptions.faceGuideStyle || "oval",
        palette: styleOptions.palette || readPortraitCoatingPalette(ctx.canvas),
        isLocked: !isEmpty && (ev?.score || 0) >= threshold,
        lockColor: COLOR_LOCKED,
        isEmpty,
        turnDirection: ev?.turnDirection || "none",
        opacity: styleOptions.overlayOpacity ?? 100
      })
    );
    return;
  }

  if (!refLms) return;
  const targetPts = transformTargetPointsPx(
    mapLandmarksToContainRect(refLms, containRect),
    width,
    height,
    styleOptions.overlayTransform,
    Boolean(styleOptions.effectiveCameraMirror),
    sw,
    sh,
    frameRect
  );
  const trackingState = resolveCameraTrackingState({
    hasPose: true,
    hasPerson: Boolean(userLms),
    score: evalResult?.totalScore || 0,
    threshold
  });
  withFrameClip(ctx, frameRect, () =>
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
    })
  );
}
