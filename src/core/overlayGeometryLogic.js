import { computeAspectCrop } from "./aspectCropLogic.js";
import { isJointActive } from "./poseMath.js";

/**
 * @typedef {{ x: number, y: number, width: number, height: number }} RectPx
 */

/**
 * Вычисляет видимый прямоугольник `#overlay-canvas` внутри `.viewport-box` при `object-fit: cover`.
 * @param {number} canvasW
 * @param {number} canvasH
 * @param {number} stageW
 * @param {number} stageH
 * @returns {RectPx}
 */
export function computeVisibleCanvasRect(canvasW, canvasH, stageW, stageH) {
  if (!Number.isFinite(canvasW) || !Number.isFinite(canvasH) || canvasW <= 0 || canvasH <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  if (!Number.isFinite(stageW) || !Number.isFinite(stageH) || stageW <= 0 || stageH <= 0) {
    return { x: 0, y: 0, width: canvasW, height: canvasH };
  }
  const canvasAspect = canvasW / canvasH;
  const stageAspect = stageW / stageH;
  if (Math.abs(canvasAspect - stageAspect) <= 1e-6) {
    return { x: 0, y: 0, width: canvasW, height: canvasH };
  }
  if (canvasAspect > stageAspect) {
    const visW = canvasH * stageAspect;
    return { x: (canvasW - visW) * 0.5, y: 0, width: visW, height: canvasH };
  }
  const visH = canvasW / stageAspect;
  return { x: 0, y: (canvasH - visH) * 0.5, width: canvasW, height: visH };
}

/**
 * Вычисляет прямоугольник активного формата кадра (`4:3` / `16:9` / `1:1` / `full`)
 * в координатах `#overlay-canvas`.
 * @param {number} canvasW
 * @param {number} canvasH
 * @param {number} stageW
 * @param {number} stageH
 * @param {import("./types.js").CropAspectRatio | string | null | undefined} [aspectRatio]
 * @returns {RectPx}
 */
export function computeActiveFrameCanvasRect(
  canvasW,
  canvasH,
  stageW,
  stageH,
  aspectRatio = "full"
) {
  const vis = computeVisibleCanvasRect(canvasW, canvasH, stageW, stageH);
  if (vis.width <= 0 || vis.height <= 0 || !aspectRatio || aspectRatio === "full") {
    return vis;
  }
  const effStageW = Number.isFinite(stageW) && stageW > 0 ? stageW : canvasW;
  const effStageH = Number.isFinite(stageH) && stageH > 0 ? stageH : canvasH;
  const crop = computeAspectCrop(effStageW, effStageH, aspectRatio);
  if (!crop) return vis;
  return {
    x: vis.x + (crop.sx / effStageW) * vis.width,
    y: vis.y + (crop.sy / effStageH) * vis.height,
    width: (crop.sw / effStageW) * vis.width,
    height: (crop.sh / effStageH) * vis.height
  };
}

/**
 * Вычисляет точный прямоугольник `object-fit: contain; object-position: center center`
 * для фото-референса с пропорциями `contentAspect` внутри контейнера `containerRect`.
 * @param {RectPx} containerRect
 * @param {number} contentAspect
 * @returns {RectPx}
 */
export function computeObjectContainRect(containerRect, contentAspect) {
  const { x, y, width, height } = containerRect;
  if (width <= 0 || height <= 0) return { x, y, width: 0, height: 0 };
  const containerAspect = width / height;
  const safeAspect =
    Number.isFinite(contentAspect) && contentAspect > 0 ? contentAspect : containerAspect;
  if (safeAspect > containerAspect) {
    const h = width / safeAspect;
    return { x, y: y + (height - h) * 0.5, width, height: h };
  }
  const w = height * safeAspect;
  return { x: x + (width - w) * 0.5, y, width: w, height };
}

/**
 * Проецирует нормализованные точки [0..1] эталона строго в прямоугольник `containRect`.
 * @param {import("./types.js").JointPoint[]} refLms
 * @param {RectPx} containRect
 * @returns {import("./types.js").TargetPointPx[]}
 */
export function mapLandmarksToContainRect(refLms, containRect) {
  return refLms.map((p) => ({
    x: containRect.x + p.x * containRect.width,
    y: containRect.y + p.y * containRect.height,
    active: isJointActive(p)
  }));
}
