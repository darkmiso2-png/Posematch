import { computeAspectCrop } from "./aspectCropLogic.js";
import { midpoint } from "./poseMath.js";

/** Порог видимости суставов для отрисовки в оверлеях Камеры (Скелет / Контур / Призрак). */
export const OVERLAY_JOINT_VISIBILITY_THRESHOLD = 0.5;

/**
 * Проверяет, должен ли сустав участвовать в геометрии и отрисовке оверлеев Камеры.
 * @param {import("./types.js").JointPoint | null | undefined} lm
 * @param {number} [threshold]
 * @returns {boolean}
 */
export function isOverlayJointVisible(lm, threshold = OVERLAY_JOINT_VISIBILITY_THRESHOLD) {
  if (!lm || !Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return false;
  const vis = lm.visibility === undefined ? 1 : lm.visibility;
  return Number.isFinite(vis) && vis >= threshold;
}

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
 * Проецирует нормализованные точки [0..1] эталона строго в прямоугольник `containRect`,
 * отсекая суставы с `visibility < OVERLAY_JOINT_VISIBILITY_THRESHOLD` (0.5).
 * @param {import("./types.js").JointPoint[]} refLms
 * @param {RectPx} containRect
 * @param {number} [visibilityThreshold]
 * @returns {import("./types.js").TargetPointPx[]}
 */
export function mapLandmarksToContainRect(
  refLms,
  containRect,
  visibilityThreshold = OVERLAY_JOINT_VISIBILITY_THRESHOLD
) {
  return refLms.map((p) => {
    const active = isOverlayJointVisible(p, visibilityThreshold);
    return {
      x: active ? containRect.x + p.x * containRect.width : containRect.x,
      y: active ? containRect.y + p.y * containRect.height : containRect.y,
      active
    };
  });
}

/** @type {readonly [number, number, string, number, number][]} */
export const SILHOUETTE_LIMB_SPECS = [
  [11, 13, "left_upper_arm", 0.78, 0.62],
  [13, 15, "left_forearm", 0.6, 0.44],
  [12, 14, "right_upper_arm", 0.78, 0.62],
  [14, 16, "right_forearm", 0.6, 0.44],
  [23, 25, "left_thigh", 1.05, 0.72],
  [25, 27, "left_shin", 0.7, 0.46],
  [24, 26, "right_thigh", 1.05, 0.72],
  [26, 28, "right_shin", 0.7, 0.46]
];

/**
 * @param {{ x: number, y: number }} shL
 * @param {{ x: number, y: number }} shR
 * @param {{ x: number, y: number }} hipL
 * @param {{ x: number, y: number }} hipR
 * @param {number} unit
 */
export function computeTorsoCurvePoints(shL, shR, hipL, hipR, unit) {
  const shMid = midpoint(shL, shR);
  const hipMid = midpoint(hipL, hipR);
  return {
    shTop: { x: shMid.x, y: shMid.y - unit * 0.65 },
    hipBot: { x: hipMid.x, y: hipMid.y + unit * 0.75 },
    waistL: {
      x: shL.x + (hipL.x - shL.x) * 0.58 + (shMid.x - shL.x) * 0.14,
      y: shL.y + (hipL.y - shL.y) * 0.58
    },
    waistR: {
      x: shR.x + (hipR.x - shR.x) * 0.58 + (shMid.x - shR.x) * 0.14,
      y: shR.y + (hipR.y - shR.y) * 0.58
    }
  };
}

/**
 * @param {{ x: number, y: number }} p1
 * @param {{ x: number, y: number }} p2
 * @param {number} r1
 * @param {number} r2
 */
export function computeCapsuleContour(p1, p2, r1, r2) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const d = Math.hypot(dx, dy);
  if (d < 1) return null;
  const ux = dx / d;
  const uy = dy / d;
  const nx = -uy;
  const ny = ux;
  return {
    a1x: p1.x + nx * r1,
    a1y: p1.y + ny * r1,
    a2x: p2.x + nx * r2,
    a2y: p2.y + ny * r2,
    b2x: p2.x - nx * r2,
    b2y: p2.y - ny * r2,
    b1x: p1.x - nx * r1,
    b1y: p1.y - ny * r1,
    uxr1: ux * r1,
    uyr1: uy * r1,
    uxr2: ux * r2,
    uyr2: uy * r2
  };
}

const GHOST_KEY_JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

/**
 * Детерминированный ключ LRU-кэша силуэта Призрака по геометрии и параметрам стиля.
 * @param {{ w: number, h: number, targetPts: import("./types.js").TargetPointPx[], featherPx: number, paintKey: string, excluded?: ReadonlySet<number>, dimmedAlpha: number, cacheKey?: string }} p
 * @returns {string}
 */
export function buildGhostSilhouetteKey(p) {
  const ptsKey = GHOST_KEY_JOINTS.map((i) =>
    p.targetPts[i]?.active
      ? `${i}:${Math.round(p.targetPts[i].x * 2)},${Math.round(p.targetPts[i].y * 2)}`
      : ""
  ).join(";");
  const exclKey = p.excluded?.size ? [...p.excluded].sort((a, b) => a - b).join(",") : "";
  return `${p.cacheKey || ""}|${p.w}x${p.h}|${p.featherPx}|${p.paintKey}|${exclKey}|${p.dimmedAlpha}|${ptsKey}`;
}

/**
 * Генерирует плоские кривые замкнутой капсулы конечности (чистая геометрия без Canvas API).
 * @param {{ x: number, y: number }} p1
 * @param {{ x: number, y: number }} p2
 * @param {number} r1
 * @param {number} r2
 * @returns {{ circle: [number, number, number] } | { move: [number, number], line1: [number, number], q1: [number, number, number, number], q2: [number, number, number, number], line2: [number, number], q3: [number, number, number, number], q4: [number, number, number, number] }}
 */
function buildCapsulePathOps(p1, p2, r1, r2) {
  const c = computeCapsuleContour(p1, p2, r1, r2);
  if (!c) return { circle: [p1.x, p1.y, Math.max(r1, r2)] };
  return {
    move: [c.a1x, c.a1y],
    line1: [c.a2x, c.a2y],
    q1: [c.a2x + c.uxr2, c.a2y + c.uyr2, p2.x + c.uxr2, p2.y + c.uyr2],
    q2: [c.b2x + c.uxr2, c.b2y + c.uyr2, c.b2x, c.b2y],
    line2: [c.b1x, c.b1y],
    q3: [c.b1x - c.uxr1, c.b1y - c.uyr1, p1.x - c.uxr1, p1.y - c.uyr1],
    q4: [c.a1x - c.uxr1, c.a1y - c.uyr1, c.a1x, c.a1y]
  };
}

/**
 * Вычисляет анатомический центр, полуоси и угол наклона овала головы вдоль оси шеи
 * (`neckMid -> nose`) без изменения самой точки носа `pts[0]`.
 * @param {readonly import("./types.js").TargetPointPx[]} pts
 * @param {number} unit
 * @returns {{ x: number, y: number, rx: number, ry: number, rotation: number } | null}
 */
export function computeAnatomicalHeadOval(pts, unit) {
  const nose = Array.isArray(pts) ? pts[0] : null;
  if (
    !nose?.active ||
    !Number.isFinite(nose.x) ||
    !Number.isFinite(nose.y) ||
    !Number.isFinite(unit) ||
    unit <= 0
  ) {
    return null;
  }
  const rx = unit * 1.32;
  const ry = unit * 1.68;
  const shL = pts[11];
  const shR = pts[12];
  const hasShoulders =
    Boolean(shL?.active && shR?.active) &&
    Number.isFinite(shL.x) &&
    Number.isFinite(shL.y) &&
    Number.isFinite(shR.x) &&
    Number.isFinite(shR.y);
  if (hasShoulders) {
    const neckX = (shL.x + shR.x) * 0.5;
    const neckY = (shL.y + shR.y) * 0.5;
    const dx = nose.x - neckX;
    const dy = nose.y - neckY;
    const len = Math.hypot(dx, dy);
    if (Number.isFinite(len) && len >= Math.max(1e-3, unit * 0.5)) {
      const ux = dx / len;
      const uy = dy / len;
      const offset = Math.min(ry * 0.24, len * 0.35);
      const rawRot = Math.atan2(ux, -uy);
      const rotation = Math.abs(rawRot) < 1e-9 ? 0 : rawRot;
      return {
        x: nose.x + ux * offset,
        y: nose.y + uy * offset,
        rx,
        ry,
        rotation
      };
    }
  }
  return {
    x: nose.x,
    y: nose.y - ry * 0.24,
    rx,
    ry,
    rotation: 0
  };
}

/**
 * Собирает геометрические команды частей силуэта тела для активного или затемнённого слоя.
 * @param {import("./types.js").TargetPointPx[]} pts
 * @param {number} unit
 * @param {ReadonlySet<number> | undefined} excl
 * @param {boolean} dimmedOnly
 */
export function buildSilhouetteDrawOps(pts, unit, excl, dimmedOnly) {
  const [shL, shR, hipL, hipR] = [pts[11], pts[12], pts[23], pts[24]];
  const torsoDim = Boolean(excl && [11, 12, 23, 24].some((j) => excl.has(j)));
  let torso = null;
  if (shL?.active && shR?.active && hipL?.active && hipR?.active && torsoDim === dimmedOnly) {
    const t = computeTorsoCurvePoints(shL, shR, hipL, hipR, unit);
    torso = {
      move: /** @type {[number, number]} */ ([shL.x, shL.y]),
      quads: /** @type {[number, number, number, number][]} */ ([
        [t.shTop.x, t.shTop.y, shR.x, shR.y],
        [t.waistR.x, t.waistR.y, hipR.x, hipR.y],
        [t.hipBot.x, t.hipBot.y, hipL.x, hipL.y],
        [t.waistL.x, t.waistL.y, shL.x, shL.y]
      ])
    };
  }
  const capsules = [];
  for (const [a, b, , r1Mul, r2Mul] of SILHOUETTE_LIMB_SPECS) {
    const [pa, pb] = [pts[a], pts[b]];
    if (!pa?.active || !pb?.active) continue;
    if (Boolean(excl && (excl.has(a) || excl.has(b))) !== dimmedOnly) continue;
    capsules.push(buildCapsulePathOps(pa, pb, unit * r1Mul, unit * r2Mul));
  }
  const oval = Boolean(excl?.has(0)) === dimmedOnly ? computeAnatomicalHeadOval(pts, unit) : null;
  const head = oval
    ? /** @type {[number, number, number, number, number]} */ ([
        oval.x,
        oval.y,
        oval.rx,
        oval.ry,
        oval.rotation
      ])
    : null;
  return { torso, capsules, head };
}
