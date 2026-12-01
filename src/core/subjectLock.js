import { JOINT_VISIBILITY_THRESHOLD } from "./constants.js";

const DEFAULT_GRACE_MS = 1000;
const DEFAULT_EMA_ALPHA = 0.35;
const MIN_VISIBLE_POINTS = 3;
const MIN_BOX_AREA = 0.004;
const MAX_CENTER_DIST = 0.28;
const MIN_SCALE_RATIO = 0.52;
const MIN_IOU_FOR_FAR = 0.12;
const MIN_MATCH_SCORE = 0.32;

/**
 * Проверяет, что точка валидна и её видимость не ниже порога.
 * @param {import("./types.js").JointPoint | undefined} pt
 * @returns {pt is import("./types.js").JointPoint}
 */
function isPointVisible(pt) {
  if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
  const vis = pt.visibility === undefined ? 1 : pt.visibility;
  return Number.isFinite(vis) && vis >= JOINT_VISIBILITY_THRESHOLD;
}

/**
 * Возвращает нормализованную видимость точки [0..1].
 * @param {import("./types.js").JointPoint | undefined} pt
 * @returns {number}
 */
function getPointVisibility(pt) {
  if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return 0;
  const vis = pt.visibility === undefined ? 1 : pt.visibility;
  if (!Number.isFinite(vis)) return 0;
  return Math.max(0, Math.min(1, vis));
}

/**
 * Вычисляет геометрические признаки субъекта из точек MediaPipe.
 * Поддерживает крупный план (closeup), когда бёдра или часть плеч выходят за кадр.
 * @param {import("./types.js").JointPoint[]} landmarks
 * @returns {import("./types.js").SubjectBox | null}
 */
function extractSubjectBox(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let visibleCount = 0;

  for (let i = 0; i < landmarks.length; i += 1) {
    const pt = landmarks[i];
    if (!isPointVisible(pt)) continue;
    visibleCount += 1;
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  if (visibleCount < MIN_VISIBLE_POINTS) return null;

  const width = Math.max(0, maxX - minX);
  const height = Math.max(0, maxY - minY);
  const area = width * height;
  if (!Number.isFinite(area) || area < MIN_BOX_AREA) return null;

  const lShoulder = isPointVisible(landmarks[11]) ? landmarks[11] : null;
  const rShoulder = isPointVisible(landmarks[12]) ? landmarks[12] : null;
  const lHip = isPointVisible(landmarks[23]) ? landmarks[23] : null;
  const rHip = isPointVisible(landmarks[24]) ? landmarks[24] : null;
  const nose = isPointVisible(landmarks[0]) ? landmarks[0] : null;

  /** @type {import("./types.js").JointPoint[]} */
  const anchorPts = [];
  if (lShoulder) anchorPts.push(lShoulder);
  if (rShoulder) anchorPts.push(rShoulder);
  if (lHip) anchorPts.push(lHip);
  if (rHip) anchorPts.push(rHip);
  if (anchorPts.length < 2 && nose) anchorPts.push(nose);

  let cx = (minX + maxX) / 2;
  let cy = (minY + maxY) / 2;
  if (anchorPts.length > 0) {
    let sumX = 0;
    let sumY = 0;
    for (let i = 0; i < anchorPts.length; i += 1) {
      sumX += anchorPts[i].x;
      sumY += anchorPts[i].y;
    }
    cx = sumX / anchorPts.length;
    cy = sumY / anchorPts.length;
  }

  let torsoScale = 0;
  const shoulderWidth =
    lShoulder && rShoulder ? Math.hypot(lShoulder.x - rShoulder.x, lShoulder.y - rShoulder.y) : 0;

  const singleHip = lHip || rHip;
  if (lShoulder && rShoulder && singleHip) {
    const shX = (lShoulder.x + rShoulder.x) / 2;
    const shY = (lShoulder.y + rShoulder.y) / 2;
    const hipX = lHip && rHip ? (lHip.x + rHip.x) / 2 : singleHip.x;
    const hipY = lHip && rHip ? (lHip.y + rHip.y) / 2 : singleHip.y;
    const torsoHeight = Math.hypot(shX - hipX, shY - hipY);
    torsoScale = Math.max(torsoHeight, shoulderWidth);
  } else if (shoulderWidth > 0) {
    torsoScale = shoulderWidth;
  } else {
    torsoScale = Math.max(height, Math.hypot(width, height) * 0.5);
  }
  torsoScale = Math.max(1e-4, Number.isFinite(torsoScale) ? torsoScale : 1e-4);

  const shoulderVis = (getPointVisibility(landmarks[11]) + getPointVisibility(landmarks[12])) / 2;
  const hipVis = (getPointVisibility(landmarks[23]) + getPointVisibility(landmarks[24])) / 2;
  const torsoVisibility =
    lShoulder && rShoulder && !lHip && !rHip ? shoulderVis * 0.9 : (shoulderVis + hipVis) / 2;

  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    area,
    cx,
    cy,
    torsoScale,
    torsoVisibility
  };
}

/**
 * Вычисляет Intersection-over-Union двух ограничивающих прямоугольников.
 * @param {import("./types.js").SubjectBox} a
 * @param {import("./types.js").SubjectBox} b
 * @returns {number}
 */
function computeBoxIoU(a, b) {
  const interW = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX));
  const interH = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
  const interArea = interW * interH;
  const unionArea = a.area + b.area - interArea;
  return unionArea > 0 ? interArea / unionArea : 0;
}

/**
 * Оценка первичного кандидата (когда цель ещё не зафиксирована):
 * приоритет крупному субъекту ближе к центру кадра с хорошо видимым торсом.
 * @param {import("./types.js").SubjectBox} box
 * @returns {number}
 */
function scorePrimaryCandidate(box) {
  const areaNorm = Math.min(1, box.area / 0.35);
  const centerDist = Math.hypot(box.cx - 0.5, box.cy - 0.5);
  const centerScore = Math.max(0, 1 - centerDist / 0.65);
  return 0.45 * areaNorm + 0.35 * centerScore + 0.2 * box.torsoVisibility;
}

/**
 * Оценка совпадения кандидата с текущей зафиксированной целью.
 * Возвращает -1, если кандидат превышает пороги скачка.
 * @param {import("./types.js").SubjectBox} locked
 * @param {import("./types.js").SubjectBox} candidate
 * @returns {number}
 */
function scoreMatchCandidate(locked, candidate) {
  const iou = computeBoxIoU(locked, candidate);
  const centerDist = Math.hypot(candidate.cx - locked.cx, candidate.cy - locked.cy);
  const maxScale = Math.max(locked.torsoScale, candidate.torsoScale);
  const scaleRatio =
    maxScale > 0 ? Math.min(locked.torsoScale, candidate.torsoScale) / maxScale : 0;

  if (scaleRatio < MIN_SCALE_RATIO) return -1;
  if (centerDist > MAX_CENTER_DIST && iou < MIN_IOU_FOR_FAR) return -1;
  if (iou === 0 && centerDist > MAX_CENTER_DIST * 0.75) return -1;

  const distScore = Math.max(0, 1 - centerDist / MAX_CENTER_DIST);
  const score = 0.45 * iou + 0.35 * distScore + 0.2 * scaleRatio;
  return score >= MIN_MATCH_SCORE ? score : -1;
}

/**
 * Плавное EMA-обновление опорного состояния цели при валидном совпадении.
 * @param {import("./types.js").SubjectBox} prev
 * @param {import("./types.js").SubjectBox} next
 * @param {number} alpha
 * @returns {import("./types.js").SubjectBox}
 */
function blendBox(prev, next, alpha) {
  const inv = 1 - alpha;
  const minX = prev.minX * inv + next.minX * alpha;
  const minY = prev.minY * inv + next.minY * alpha;
  const maxX = prev.maxX * inv + next.maxX * alpha;
  const maxY = prev.maxY * inv + next.maxY * alpha;
  const width = Math.max(0, maxX - minX);
  const height = Math.max(0, maxY - minY);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    area: width * height,
    cx: prev.cx * inv + next.cx * alpha,
    cy: prev.cy * inv + next.cy * alpha,
    torsoScale: prev.torsoScale * inv + next.torsoScale * alpha,
    torsoVisibility: prev.torsoVisibility * inv + next.torsoVisibility * alpha
  };
}

/**
 * Создаёт DOM-free трекер фиксации и удержания основного субъекта в кадре (Subject Lock).
 * @param {import("./types.js").SubjectLockOptions} [options]
 */
export function createSubjectLock(options = {}) {
  const graceMs =
    typeof options.graceMs === "number" && Number.isFinite(options.graceMs)
      ? Math.max(0, options.graceMs)
      : DEFAULT_GRACE_MS;
  const emaAlpha =
    typeof options.emaAlpha === "number" && Number.isFinite(options.emaAlpha)
      ? Math.max(0.05, Math.min(1, options.emaAlpha))
      : DEFAULT_EMA_ALPHA;

  /** @type {import("./types.js").SubjectBox | null} */
  let lockedBox = null;
  let lastSeenAt = 0;

  function reset() {
    lockedBox = null;
    lastSeenAt = 0;
  }

  /**
   * Выбирает и удерживает активного субъекта среди кандидатов кадра.
   * @param {import("./types.js").JointPoint[][] | null | undefined} candidates
   * @param {number} now - Монотонный timestamp кадра в мс
   * @returns {import("./types.js").JointPoint[] | null}
   */
  function select(candidates, now) {
    /** @type {{ landmarks: import("./types.js").JointPoint[], box: import("./types.js").SubjectBox }[]} */
    const valid = [];
    if (Array.isArray(candidates)) {
      for (let i = 0; i < candidates.length; i += 1) {
        const lms = candidates[i];
        const box = extractSubjectBox(lms);
        if (box) valid.push({ landmarks: lms, box });
      }
    }

    if (lockedBox) {
      let bestIdx = -1;
      let bestScore = -1;
      for (let i = 0; i < valid.length; i += 1) {
        const matchScore = scoreMatchCandidate(lockedBox, valid[i].box);
        if (matchScore > bestScore) {
          bestScore = matchScore;
          bestIdx = i;
        }
      }

      if (bestIdx >= 0) {
        lockedBox = blendBox(lockedBox, valid[bestIdx].box, emaAlpha);
        lastSeenAt = now;
        return valid[bestIdx].landmarks;
      }

      // Цель временно потеряна или перекрыта: держим память без обновления lastSeenAt/EMA
      if (now - lastSeenAt <= graceMs) {
        return null;
      }

      // Grace period истёк: снимаем лок и сразу захватываем лучшего валидного кандидата этого кадра
      reset();
    }

    if (valid.length === 0) return null;

    let primaryIdx = 0;
    let primaryScore = scorePrimaryCandidate(valid[0].box);
    for (let i = 1; i < valid.length; i += 1) {
      const score = scorePrimaryCandidate(valid[i].box);
      if (score > primaryScore) {
        primaryScore = score;
        primaryIdx = i;
      }
    }

    lockedBox = valid[primaryIdx].box;
    lastSeenAt = now;
    return valid[primaryIdx].landmarks;
  }

  return {
    select,
    reset,
    isLocked: () => lockedBox !== null
  };
}
