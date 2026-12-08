import { computeVisibleCanvasRect } from "./overlayGeometryLogic.js";
import { clamp, getMirroredCopy } from "./poseMath.js";

export const OVERLAY_SCALE_MIN = 0.6;
export const OVERLAY_SCALE_MAX = 1.5;
export const OVERLAY_TRANSFORM_ORIGIN_X = 0.5;
export const OVERLAY_TRANSFORM_ORIGIN_Y = 0.25;

/** @returns {import("./types.js").OverlayTransform} */
export function createDefaultOverlayTransform() {
  return { offsetX: 0, offsetY: 0, scale: 1, flipX: false };
}

/** @param {number} pct @returns {number} */
export function clampScalePct(pct) {
  if (typeof pct !== "number" || !Number.isFinite(pct)) return 1;
  return Math.max(60, Math.min(150, Math.round(pct))) / 100;
}

/**
 * @param {Partial<import("./types.js").OverlayTransform> | null | undefined} patch
 * @param {import("./types.js").OverlayTransform} [base]
 * @returns {import("./types.js").OverlayTransform}
 */
export function normalizeOverlayTransform(patch, base = createDefaultOverlayTransform()) {
  const src = patch || {};
  const rawX = src.offsetX ?? base.offsetX;
  const rawY = src.offsetY ?? base.offsetY;
  const rawScale = src.scale ?? base.scale;
  const scale =
    typeof rawScale === "number" && Number.isFinite(rawScale)
      ? Math.round(clamp(rawScale, OVERLAY_SCALE_MIN, OVERLAY_SCALE_MAX) * 100) / 100
      : base.scale;
  return {
    offsetX: typeof rawX === "number" && Number.isFinite(rawX) ? Math.round(rawX) : base.offsetX,
    offsetY: typeof rawY === "number" && Number.isFinite(rawY) ? Math.round(rawY) : base.offsetY,
    scale,
    flipX: src.flipX !== undefined ? Boolean(src.flipX) : Boolean(base.flipX)
  };
}

/** @param {import("./types.js").OverlayTransform | null | undefined} t @returns {boolean} */
export function isOverlayTransformModified(t) {
  if (!t) return false;
  return (
    Math.abs(t.offsetX || 0) > 0.5 ||
    Math.abs(t.offsetY || 0) > 0.5 ||
    Math.abs((t.scale ?? 1) - 1) > 0.005 ||
    Boolean(t.flipX)
  );
}

/**
 * Границы смещения по видимой рамке силуэта (эталон pozy-moc):
 * верх до 11% высоты, низ до 100%, горизонталь >= ±35% при удержании >= 40% силуэта (потолок 65%).
 * @param {number} stageW
 * @param {number} stageH
 * @param {{ left: number, right: number, top: number, bottom: number }} baseBox
 * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
 */
export function computeDragOffsetBounds(stageW, stageH, baseBox) {
  if (!Number.isFinite(stageW) || !Number.isFinite(stageH) || stageW <= 0 || stageH <= 0) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  }
  const visW = Math.max(1, baseBox.right - baseBox.left);
  const visH = Math.max(1, baseBox.bottom - baseBox.top);
  const specMinY = Math.round(Math.round(stageH * 0.11) - baseBox.top);
  const specMaxY = Math.round(Math.round(stageH) - baseBox.bottom);
  const minInFrameH = Math.min(stageH * 0.65, 0.4 * visH);
  const overflowY = specMinY >= 0 || specMaxY <= 0;
  const minY = overflowY ? Math.min(0, Math.round(minInFrameH - baseBox.bottom)) : specMinY;
  const maxY = overflowY ? Math.max(0, Math.round(stageH - minInFrameH - baseBox.top)) : specMaxY;
  const minInFrameW = Math.min(stageW * 0.65, 0.4 * visW);
  const minX = Math.min(0, Math.round(minInFrameW - baseBox.right));
  const maxX = Math.max(0, Math.round(stageW - minInFrameW - baseBox.left));
  return { minX, maxX, minY, maxY };
}

/**
 * @param {number} stageW
 * @param {number} stageH
 * @param {number} [scale]
 * @returns {{ left: number, right: number, top: number, bottom: number }}
 */
function computeDefaultSilhouetteBox(stageW, stageH, scale = 1) {
  const s = clamp(Number.isFinite(scale) ? scale : 1, OVERLAY_SCALE_MIN, OVERLAY_SCALE_MAX);
  const boxW = stageW * 0.56 * s;
  const boxH = stageH * 0.68 * s;
  return {
    left: stageW * 0.5 - boxW * 0.5,
    right: stageW * 0.5 + boxW * 0.5,
    top: stageH * 0.5 - boxH * 0.5,
    bottom: stageH * 0.5 + boxH * 0.5
  };
}

/**
 * Re-clamp смещения под габариты видоискателя и масштаб (безопасный fallback при 0×0).
 * @param {number} offsetX
 * @param {number} offsetY
 * @param {number} stageW
 * @param {number} stageH
 * @param {number} scale
 * @returns {{ offsetX: number, offsetY: number }}
 */
export function clampOverlayOffsetToStage(offsetX, offsetY, stageW, stageH, scale) {
  const safeX = Number.isFinite(offsetX) ? Math.round(offsetX) : 0;
  const safeY = Number.isFinite(offsetY) ? Math.round(offsetY) : 0;
  if (!Number.isFinite(stageW) || !Number.isFinite(stageH) || stageW <= 0 || stageH <= 0) {
    return { offsetX: safeX, offsetY: safeY };
  }
  const b = computeDragOffsetBounds(
    stageW,
    stageH,
    computeDefaultSilhouetteBox(stageW, stageH, scale)
  );
  return { offsetX: clamp(safeX, b.minX, b.maxX), offsetY: clamp(safeY, b.minY, b.maxY) };
}

/** @param {boolean} mirrorRef @param {boolean} flipX @returns {boolean} */
export function resolveEffectiveMirrorRef(mirrorRef, flipX) {
  return Boolean(mirrorRef) !== Boolean(flipX);
}

/** @param {import("./types.js").JointPoint[]} refLms @param {boolean} effectiveMirrorRef */
export function transformReferenceLandmarks(refLms, effectiveMirrorRef) {
  return effectiveMirrorRef ? getMirroredCopy(refLms) : refLms;
}

/**
 * Масштаб и смещение экранных точек скелета/контура с компенсацией зеркала #overlay-canvas.
 * Опорная точка масштабирования совпадает с CSS `transform-origin: 50% 25%` внутри `frameRect`.
 * @param {import("./types.js").TargetPointPx[]} targetPts
 * @param {number} canvasW
 * @param {number} canvasH
 * @param {import("./types.js").OverlayTransform | null | undefined} transform
 * @param {boolean} [effectiveCameraMirror]
 * @param {number} [stageW]
 * @param {number} [stageH]
 * @param {import("./overlayGeometryLogic.js").RectPx | null} [frameRect]
 * @returns {import("./types.js").TargetPointPx[]}
 */
export function transformTargetPointsPx(
  targetPts,
  canvasW,
  canvasH,
  transform,
  effectiveCameraMirror = false,
  stageW = canvasW,
  stageH = canvasH,
  frameRect = null
) {
  if (!transform || !isOverlayTransformModified({ ...transform, flipX: false })) return targetPts;
  const s = clamp(transform.scale ?? 1, OVERLAY_SCALE_MIN, OVERLAY_SCALE_MAX);
  const vis = computeVisibleCanvasRect(canvasW, canvasH, stageW, stageH);
  const ratioX = stageW > 0 && vis.width > 0 ? vis.width / stageW : 1;
  const ratioY = stageH > 0 && vis.height > 0 ? vis.height / stageH : 1;
  const dx = (effectiveCameraMirror ? -transform.offsetX : transform.offsetX) * ratioX;
  const dy = transform.offsetY * ratioY;
  const originRect =
    frameRect && frameRect.width > 0 && frameRect.height > 0
      ? frameRect
      : { x: 0, y: 0, width: canvasW, height: canvasH };
  const cx = originRect.x + originRect.width * OVERLAY_TRANSFORM_ORIGIN_X;
  const cy = originRect.y + originRect.height * OVERLAY_TRANSFORM_ORIGIN_Y;
  return targetPts.map((pt) => ({
    x: cx + (pt.x - cx) * s + dx,
    y: cy + (pt.y - cy) * s + dy,
    active: pt.active
  }));
}

/**
 * Единая CSS-трансформация фото/призрака (без смешивания с CSS-классом scaleX(-1)).
 * @param {import("./types.js").OverlayTransform | null | undefined} transform
 * @param {boolean} mirrored
 * @returns {string}
 */
export function buildPhotoOverlayTransformCss(transform, mirrored) {
  const tx = Number.isFinite(transform?.offsetX) ? Math.round(transform?.offsetX || 0) : 0;
  const ty = Number.isFinite(transform?.offsetY) ? Math.round(transform?.offsetY || 0) : 0;
  const s = clamp(
    typeof transform?.scale === "number" && Number.isFinite(transform.scale) ? transform.scale : 1,
    OVERLAY_SCALE_MIN,
    OVERLAY_SCALE_MAX
  );
  return `translate(${tx}px, ${ty}px) scale(${s}) scaleX(${mirrored ? -1 : 1})`;
}
