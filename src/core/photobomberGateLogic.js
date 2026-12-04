/** DOM-free гейт «Чистый фон / Нет прохожих» (AI-25) поверх Subject Lock. */
import { JOINT_VISIBILITY_THRESHOLD } from "./constants.js";
import { PHOTOBOMBER_HINT_DICTIONARY } from "./voiceHintsCatalog.js";

/** @type {import("./engineTypes.js").PhotobomberHintId} */
export const PHOTOBOMBER_HINT_ID = "photobomber_wait";

/** @type {Readonly<Required<import("./engineTypes.js").PhotobomberGateOptions>>} */
export const DEFAULT_PHOTOBOMBER_OPTIONS = Object.freeze({
  minVisibleJoints: 5,
  minMeanVisibility: 0.45,
  minBoxArea: 0.012,
  minBoxHeight: 0.12,
  exitGraceMs: 200,
  yieldTimeoutMs: 2800
});

/**
 * @param {boolean} blocked
 * @param {boolean} hasPhotobomber
 * @param {boolean} yielded
 * @param {number} otherPeopleCount
 * @returns {import("./engineTypes.js").PhotobomberGateResult}
 */
const makeResult = (blocked, hasPhotobomber, yielded, otherPeopleCount) => ({
  blocked,
  hasPhotobomber,
  yielded,
  hintId: blocked ? PHOTOBOMBER_HINT_ID : null,
  hint: blocked ? PHOTOBOMBER_HINT_DICTIONARY[PHOTOBOMBER_HINT_ID] : "",
  otherPeopleCount
});

const IDLE_RESULT = Object.freeze(makeResult(false, false, false, 0));

/**
 * Извлекает bbox и достоверность фигуры по точкам MediaPipe.
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 */
function extractFigureMetrics(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let visibleCount = 0;
  let visSum = 0;

  for (let i = 0; i < landmarks.length; i += 1) {
    const pt = landmarks[i];
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const vis = pt.visibility === undefined ? 1 : pt.visibility;
    if (!Number.isFinite(vis) || vis < JOINT_VISIBILITY_THRESHOLD) continue;
    visibleCount += 1;
    visSum += Math.min(1, Math.max(0, vis));
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  if (visibleCount === 0) return null;
  const width = Math.max(0, maxX - minX);
  const height = Math.max(0, maxY - minY);
  const area = width * height;
  if (!Number.isFinite(area)) return null;
  return {
    minX,
    minY,
    maxX,
    maxY,
    height,
    area,
    cx: (minX + maxX) * 0.5,
    cy: (minY + maxY) * 0.5,
    visibleCount,
    meanVisibility: visSum / visibleCount
  };
}

/**
 * Находит индекс основного залоченного субъекта в массиве кандидатов.
 * @param {import("./types.js").JointPoint[][] | null | undefined} candidates
 * @param {import("./types.js").JointPoint[] | null | undefined} primaryLandmarks
 * @returns {number}
 */
function findPrimaryCandidateIndex(candidates, primaryLandmarks) {
  if (!Array.isArray(candidates) || !Array.isArray(primaryLandmarks)) return -1;
  const exactIdx = candidates.indexOf(primaryLandmarks);
  if (exactIdx !== -1) return exactIdx;
  const primary = extractFigureMetrics(primaryLandmarks);
  if (!primary) return -1;

  let bestIdx = -1;
  let bestScore = -Infinity;
  for (let i = 0; i < candidates.length; i += 1) {
    const b = extractFigureMetrics(candidates[i]);
    if (!b) continue;
    const iw = Math.max(0, Math.min(primary.maxX, b.maxX) - Math.max(primary.minX, b.minX));
    const ih = Math.max(0, Math.min(primary.maxY, b.maxY) - Math.max(primary.minY, b.minY));
    const union = primary.area + b.area - iw * ih;
    const iou = union > 0 ? (iw * ih) / union : 0;
    const dist = Math.hypot(b.cx - primary.cx, b.cy - primary.cy);
    if ((iou >= 0.35 || dist <= 0.12) && iou - dist > bestScore) {
      bestScore = iou - dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Создаёт DOM-free гейт «Чистый фон / Нет прохожих» для задержки автозатвора
 * при появлении посторонних людей в кадре с жёстким таймаутом уступки.
 * @param {import("./engineTypes.js").PhotobomberGateOptions} [options]
 * @returns {import("./engineTypes.js").PhotobomberGate}
 */
export function createPhotobomberGate(options = {}) {
  const opts = {
    ...DEFAULT_PHOTOBOMBER_OPTIONS,
    ...options,
    exitGraceMs: Math.max(0, options.exitGraceMs ?? DEFAULT_PHOTOBOMBER_OPTIONS.exitGraceMs),
    yieldTimeoutMs: Math.max(
      200,
      options.yieldTimeoutMs ?? DEFAULT_PHOTOBOMBER_OPTIONS.yieldTimeoutMs
    )
  };
  let active = false;
  let yielded = false;
  let blockedElapsedMs = 0;
  let cleanElapsedMs = 0;

  function reset() {
    active = false;
    yielded = false;
    blockedElapsedMs = 0;
    cleanElapsedMs = 0;
  }

  /** @param {import("./engineTypes.js").PhotobomberGateInput} input */
  function evaluate(input) {
    const dt = Number.isFinite(input.dtMs) ? Math.max(0, input.dtMs) : 0;
    const eligible = Boolean(
      input.autoEnabled &&
      !input.isBlockedByState &&
      Number.isFinite(input.score) &&
      Number.isFinite(input.threshold) &&
      input.score >= input.threshold &&
      Array.isArray(input.primaryLandmarks) &&
      input.primaryLandmarks.length > 0
    );
    if (!eligible) {
      reset();
      return IDLE_RESULT;
    }

    const candidates = Array.isArray(input.candidates) ? input.candidates : [];
    const primaryIdx = findPrimaryCandidateIndex(candidates, input.primaryLandmarks);
    let otherCount = 0;
    for (let i = 0; i < candidates.length; i += 1) {
      if (i === primaryIdx) continue;
      const m = extractFigureMetrics(candidates[i]);
      if (
        m &&
        m.visibleCount >= opts.minVisibleJoints &&
        m.meanVisibility >= opts.minMeanVisibility &&
        m.area >= opts.minBoxArea &&
        m.height >= opts.minBoxHeight
      ) {
        otherCount += 1;
      }
    }

    const hasOther = otherCount > 0;
    if (yielded) {
      cleanElapsedMs = hasOther ? 0 : cleanElapsedMs + dt;
      if (!hasOther && cleanElapsedMs >= opts.exitGraceMs) reset();
      return makeResult(false, hasOther, true, otherCount);
    }

    if (hasOther || (active && cleanElapsedMs + dt < opts.exitGraceMs)) {
      active = true;
      cleanElapsedMs = hasOther ? 0 : cleanElapsedMs + dt;
      blockedElapsedMs += dt;
      if (blockedElapsedMs >= opts.yieldTimeoutMs) {
        yielded = true;
        active = false;
        return makeResult(false, hasOther, true, otherCount);
      }
      return makeResult(true, hasOther, false, otherCount);
    }

    if (active) reset();
    return IDLE_RESULT;
  }

  return { evaluate, reset };
}
