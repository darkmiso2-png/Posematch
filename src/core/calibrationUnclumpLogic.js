import { countActiveSegments } from "./calibrationLogic.js";
import { EDITABLE_JOINTS, LR_SWAP_PAIRS } from "./constants.js";
import { clamp, cloneLandmarks, isJointActive } from "./poseMath.js";

export const CALIBRATION_UNCLUMP_MIN_DIST = 0.048;
const MAX_ITERATIONS = 12;
const MIN_COORD = 0.03;
const MAX_COORD = 0.97;
const MOVE_EPS = 1e-5;
const MIN_SWAPPABLE_SEGMENTS = 2;
const BADGE_OFFSET_X = 22;
const BADGE_OFFSET_Y = 14;
const BADGE_MARGIN = 14;

const LEFT_JOINTS = new Set([11, 13, 15, 23, 25, 27]);
const RIGHT_JOINTS = new Set([12, 14, 16, 24, 26, 28]);

/** @type {readonly (readonly [number, number])[]} */
const EDITABLE_LR_PAIRS = [
  [11, 12],
  [13, 14],
  [15, 16],
  [23, 24],
  [25, 26],
  [27, 28]
];

/**
 * @typedef {"left" | "right" | "center"} CalibrationJointSide
 * @typedef {{ minDist?: number, maxIterations?: number, minCoord?: number, maxCoord?: number }} UnclumpOptions
 * @typedef {{ landmarks: import("./types.js").JointPoint[], movedIndices: number[], unclumped: boolean }} UnclumpResult
 * @typedef {{ left: { x: number, y: number } | null, right: { x: number, y: number } | null }} ShoulderSideBadgePositions
 */

/**
 * Сторона редактируемого сустава для цветовой кодировки `--coat-c1` / `--coat-c2`.
 * @param {number} jointIdx
 * @returns {CalibrationJointSide}
 */
export function getCalibrationJointSide(jointIdx) {
  if (LEFT_JOINTS.has(jointIdx)) return "left";
  if (RIGHT_JOINTS.has(jointIdx)) return "right";
  return "center";
}

/**
 * Детерминированный единичный вектор разведения совпадающих точек (без NaN).
 * @param {number} idxA
 * @param {number} idxB
 * @returns {{ ux: number, uy: number }}
 */
function deterministicSeparationUnit(idxA, idxB) {
  const angle = ((idxA * 0.61803398875 + idxB * 0.41421356237) % 1) * Math.PI * 2;
  return { ux: Math.cos(angle), uy: Math.sin(angle) };
}

/**
 * Иммутабельно и детерминированно разводит наложившиеся активные суставы `EDITABLE_JOINTS`.
 * Сохраняет `z` и `visibility`, ограничивает координаты `[0.03..0.97]`.
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @param {UnclumpOptions} [options]
 * @returns {UnclumpResult}
 */
export function unclumpLandmarks(landmarks, options = {}) {
  if (!Array.isArray(landmarks) || landmarks.length === 0) {
    return { landmarks: [], movedIndices: [], unclumped: false };
  }
  const minDist =
    typeof options.minDist === "number" && Number.isFinite(options.minDist) && options.minDist > 0
      ? options.minDist
      : CALIBRATION_UNCLUMP_MIN_DIST;
  const maxIter = clamp(
    typeof options.maxIterations === "number" && Number.isFinite(options.maxIterations)
      ? Math.round(options.maxIterations)
      : MAX_ITERATIONS,
    1,
    MAX_ITERATIONS
  );
  const lo =
    typeof options.minCoord === "number" && Number.isFinite(options.minCoord)
      ? clamp(options.minCoord, 0, 0.45)
      : MIN_COORD;
  const hi =
    typeof options.maxCoord === "number" && Number.isFinite(options.maxCoord)
      ? clamp(options.maxCoord, 0.55, 1)
      : MAX_COORD;

  const next = cloneLandmarks(landmarks);
  const active = EDITABLE_JOINTS.filter((idx) => {
    const p = next[idx];
    return Boolean(p && isJointActive(p) && Number.isFinite(p.x) && Number.isFinite(p.y));
  });
  if (active.length < 2) return { landmarks: next, movedIndices: [], unclumped: false };

  const initial = new Map(active.map((idx) => [idx, { x: next[idx].x, y: next[idx].y }]));
  const maxStep = minDist * 0.65;

  for (let iter = 0; iter < maxIter; iter += 1) {
    /** @type {Map<number, { dx: number, dy: number, count: number }>} */
    const shifts = new Map();
    let hadOverlap = false;

    for (let i = 0; i < active.length; i += 1) {
      const idxA = active[i];
      const a = next[idxA];
      for (let j = i + 1; j < active.length; j += 1) {
        const idxB = active[j];
        const b = next[idxB];
        const rx = b.x - a.x;
        const ry = b.y - a.y;
        const dist = Math.hypot(rx, ry);
        if (dist >= minDist) continue;
        hadOverlap = true;
        const { ux, uy } =
          dist > 1e-6 ? { ux: rx / dist, uy: ry / dist } : deterministicSeparationUnit(idxA, idxB);
        const push = (minDist - dist) * 0.54;

        const sa = shifts.get(idxA) || { dx: 0, dy: 0, count: 0 };
        sa.dx -= ux * push;
        sa.dy -= uy * push;
        sa.count += 1;
        shifts.set(idxA, sa);

        const sb = shifts.get(idxB) || { dx: 0, dy: 0, count: 0 };
        sb.dx += ux * push;
        sb.dy += uy * push;
        sb.count += 1;
        shifts.set(idxB, sb);
      }
    }
    if (!hadOverlap) break;

    let maxApplied = 0;
    for (const [idx, s] of shifts) {
      const p = next[idx];
      let dx = s.dx / Math.max(1, s.count);
      let dy = s.dy / Math.max(1, s.count);
      const mag = Math.hypot(dx, dy);
      if (mag > maxStep) {
        dx = (dx / mag) * maxStep;
        dy = (dy / mag) * maxStep;
      }
      const nx = clamp(p.x + dx, lo, hi);
      const ny = clamp(p.y + dy, lo, hi);
      maxApplied = Math.max(maxApplied, Math.hypot(nx - p.x, ny - p.y));
      p.x = nx;
      p.y = ny;
    }
    if (maxApplied < 1e-6) break;
  }

  const movedIndices = active.filter((idx) => {
    const orig = initial.get(idx);
    return Boolean(orig && Math.hypot(next[idx].x - orig.x, next[idx].y - orig.y) > MOVE_EPS);
  });
  if (movedIndices.length < 2) {
    return { landmarks: cloneLandmarks(landmarks), movedIndices: [], unclumped: false };
  }
  return { landmarks: next, movedIndices, unclumped: true };
}

/**
 * Обменивает парные индексы `LR_SWAP_PAIRS` БЕЗ `x -> 1 - x` и без мутации входа.
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @returns {import("./types.js").JointPoint[]}
 */
export function swapLeftRightLandmarks(landmarks) {
  if (!Array.isArray(landmarks)) return [];
  const next = cloneLandmarks(landmarks);
  for (const [a, b] of LR_SWAP_PAIRS) {
    if (a >= next.length || b >= next.length) continue;
    const tmp = next[a];
    next[a] = next[b];
    next[b] = tmp;
  }
  return next;
}

/**
 * Проверяет доступность 1-Tap свопа `Л ↔ П` (парный активный сустав и `>= 2` активных сегмента).
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @returns {boolean}
 */
export function hasSwappablePairedJoints(landmarks) {
  if (!Array.isArray(landmarks) || countActiveSegments(landmarks) < MIN_SWAPPABLE_SEGMENTS) {
    return false;
  }
  return EDITABLE_LR_PAIRS.some(
    ([lIdx, rIdx]) => isJointActive(landmarks[lIdx]) || isJointActive(landmarks[rIdx])
  );
}

/**
 * Координаты плечевых бейджей `Л` (`11`) и `П` (`12`) со смещением наружу 22px и вверх 14px.
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @param {number} width
 * @param {number} height
 * @returns {ShoulderSideBadgePositions}
 */
export function computeShoulderSideBadgePositions(landmarks, width, height) {
  if (
    !Array.isArray(landmarks) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return { left: null, right: null };
  }
  const shL = landmarks[11];
  const shR = landmarks[12];
  const lOk = Boolean(
    shL && isJointActive(shL) && Number.isFinite(shL.x) && Number.isFinite(shL.y)
  );
  const rOk = Boolean(
    shR && isJointActive(shR) && Number.isFinite(shR.x) && Number.isFinite(shR.y)
  );
  if (!lOk && !rOk) return { left: null, right: null };

  const mx = Math.min(BADGE_MARGIN, width / 2);
  const my = Math.min(BADGE_MARGIN, height / 2);
  const lx = lOk ? shL.x * width : width / 2;
  const rx = rOk ? shR.x * width : width / 2;
  const midX = lOk && rOk ? (lx + rx) / 2 : width / 2;
  const sameX = lOk && rOk && Math.abs(lx - rx) < 1e-3;
  /** @param {number} px @param {number} py @param {number} dir */
  const place = (px, py, dir) => ({
    x: Math.round(clamp(px + dir * BADGE_OFFSET_X, mx, Math.max(mx, width - mx)) * 10) / 10,
    y: Math.round(clamp(py - BADGE_OFFSET_Y, my, Math.max(my, height - my)) * 10) / 10
  });

  return {
    left: lOk ? place(lx, shL.y * height, sameX ? -1 : lx >= midX ? 1 : -1) : null,
    right: rOk ? place(rx, shR.y * height, sameX ? 1 : rx >= midX ? 1 : -1) : null
  };
}
