/** DOM-free ядро гейта анти-моргания и анти-смаза (AI-04) для автозатвора. */
import { FACE_READY_SCORE_THRESHOLD, JOINT_VISIBILITY_THRESHOLD } from "./constants.js";
import { FACE_HINT_DICTIONARY, SHUTTER_QUALITY_HINT_DICTIONARY } from "./voiceHintsCatalog.js";

/**
 * @typedef {"none" | "blink" | "blur" | "both"} BlinkBlurReason
 * @typedef {import("./voiceHintsCatalog.js").ShutterQualityHintId | "face_open_eyes"} BlinkBlurHintId
 * @typedef {{ luma?: Uint8ClampedArray | Uint8Array | null, rgba?: Uint8ClampedArray | Uint8Array | null, width: number, height: number, userLandmarks?: import("./types.js").JointPoint[] | null }} LaplacianSharpnessInput
 * @typedef {{ valid: boolean, variance: number, sampleCount: number, usedRoi: boolean }} LaplacianSharpnessResult
 * @typedef {{ hasFaceData: boolean, leftBlink: number, rightBlink: number, maxBlink: number, isBlinking: boolean }} BlinkMetricsResult
 * @typedef {{ readyScoreThreshold?: number, blurVarianceThreshold?: number, blinkThreshold?: number, blinkHintDelayMs?: number, yieldTimeoutMs?: number }} BlinkBlurGateOptions
 * @typedef {{ sharpness: LaplacianSharpnessResult | null | undefined, blendshapes: import("./engineTypes.js").FaceBlendshapesInput | null | undefined, score: number, threshold: number, autoEnabled: boolean, isBlockedByState: boolean, dtMs: number }} BlinkBlurGateInput
 * @typedef {{ blocked: boolean, yielded: boolean, isBlurry: boolean, isBlinking: boolean, hasSharpnessData: boolean, hasFaceData: boolean, reason: BlinkBlurReason, sharpnessVariance: number, maxBlink: number, hintId: BlinkBlurHintId | null, hint: string }} BlinkBlurGateResult
 * @typedef {{ isEligible: (input: Pick<BlinkBlurGateInput, "score" | "threshold" | "autoEnabled" | "isBlockedByState">) => boolean, evaluate: (input: BlinkBlurGateInput) => BlinkBlurGateResult, reset: () => void }} BlinkBlurGate
 */

export const SHUTTER_HOLD_STILL_HINT_ID = /** @type {const} */ ("shutter_hold_still");
export const BLINK_HINT_ID = /** @type {const} */ ("face_open_eyes");

/** @type {Readonly<Required<BlinkBlurGateOptions>>} */
export const DEFAULT_BLINK_BLUR_OPTIONS = Object.freeze({
  readyScoreThreshold: FACE_READY_SCORE_THRESHOLD,
  blurVarianceThreshold: 65,
  blinkThreshold: 0.55,
  blinkHintDelayMs: 350,
  yieldTimeoutMs: 1800
});

/** @type {Readonly<LaplacianSharpnessResult>} */
export const INVALID_SHARPNESS_RESULT = Object.freeze({
  valid: false,
  variance: 0,
  sampleCount: 0,
  usedRoi: false
});

/** @type {Readonly<BlinkBlurGateResult>} */
export const IDLE_BLINK_BLUR_RESULT = Object.freeze({
  blocked: false,
  yielded: false,
  isBlurry: false,
  isBlinking: false,
  hasSharpnessData: false,
  hasFaceData: false,
  reason: "none",
  sharpnessVariance: 0,
  maxBlink: 0,
  hintId: null,
  hint: ""
});

const REASONS = /** @type {const} */ (["none", "blink", "blur", "both"]);
const HINTS = Object.freeze({
  [SHUTTER_HOLD_STILL_HINT_ID]: SHUTTER_QUALITY_HINT_DICTIONARY[SHUTTER_HOLD_STILL_HINT_ID],
  [BLINK_HINT_ID]: FACE_HINT_DICTIONARY[BLINK_HINT_ID]
});
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Конвертирует RGBA в luma-матрицу (с переиспользованием буфера). @param {Uint8ClampedArray | Uint8Array | null | undefined} rgba @param {number} width @param {number} height @param {Uint8ClampedArray | null} [out] @returns {Uint8ClampedArray | null} */
export function rgbaToLuma(rgba, width, height, out = null) {
  const w = Number.isInteger(width) ? width : 0;
  const h = Number.isInteger(height) ? height : 0;
  const pxCount = w * h;
  if (!rgba || typeof rgba.length !== "number" || w <= 0 || h <= 0 || rgba.length < pxCount * 4)
    return null;
  const luma = out && out.length >= pxCount ? out : new Uint8ClampedArray(pxCount);
  for (let p = 0, i = 0; p < pxCount; p += 1, i += 4)
    luma[p] = (77 * rgba[i] + 150 * rgba[i + 1] + 29 * rgba[i + 2]) >> 8;
  return luma;
}

/** @param {import("./types.js").JointPoint[] | null | undefined} lms @param {number} w @param {number} h */
function extractFocusRoi(lms, w, h) {
  if (!Array.isArray(lms) || lms.length === 0) return null;
  let [minX, minY, maxX, maxY, count] = [Infinity, Infinity, -Infinity, -Infinity, 0];
  for (let i = 0; i < lms.length && i <= 24; i += 1) {
    if (i > 12 && i < 23) continue;
    const pt = lms[i];
    const vis = pt?.visibility ?? 1;
    if (!pt || !Number.isFinite(pt.x + pt.y + vis) || vis < JOINT_VISIBILITY_THRESHOLD) continue;
    if (Math.abs(pt.x - 0.5) > 0.55 || Math.abs(pt.y - 0.5) > 0.55) continue;
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
    count += 1;
  }
  if (count === 0) return null;
  const x0 = clamp(Math.floor((minX - 0.06) * w), 1, w - 2);
  const y0 = clamp(Math.floor((minY - 0.06) * h), 1, h - 2);
  const x1 = clamp(Math.ceil((maxX + 0.06) * w) - 1, 1, w - 2);
  const y1 = clamp(Math.ceil((maxY + 0.06) * h) - 1, 1, h - 2);
  return x1 - x0 + 1 >= 4 && y1 - y0 + 1 >= 4 ? { x0, y0, x1, y1 } : null;
}

/** Вычисляет дисперсию 4-соседнего Лапласиана по мини-кадру. @param {LaplacianSharpnessInput} input @returns {LaplacianSharpnessResult} */
export function computeLaplacianVariance(input) {
  const w = Number.isInteger(input?.width) ? input.width : 0;
  const h = Number.isInteger(input?.height) ? input.height : 0;
  if (w < 3 || h < 3) return INVALID_SHARPNESS_RESULT;
  const luma = input.luma && input.luma.length >= w * h ? input.luma : rgbaToLuma(input.rgba, w, h);
  if (!luma) return INVALID_SHARPNESS_RESULT;
  const roi = extractFocusRoi(input.userLandmarks, w, h);
  const [x0, y0, x1, y1] = roi ? [roi.x0, roi.y0, roi.x1, roi.y1] : [1, 1, w - 2, h - 2];
  let [sum, sumSq, count] = [0, 0, 0];
  for (let y = y0; y <= y1; y += 1) {
    const row = y * w;
    for (let x = x0; x <= x1; x += 1) {
      const idx = row + x;
      const lap = luma[idx - w] + luma[idx + w] + luma[idx - 1] + luma[idx + 1] - 4 * luma[idx];
      sum += lap;
      sumSq += lap * lap;
      count += 1;
    }
  }
  if (count <= 0) return INVALID_SHARPNESS_RESULT;
  const mean = sum / count;
  const variance = Math.max(0, sumSq / count - mean * mean);
  return Number.isFinite(variance)
    ? { valid: true, variance, sampleCount: count, usedRoi: Boolean(roi) }
    : INVALID_SHARPNESS_RESULT;
}

/** Извлекает оценки моргания `eyeBlinkLeft` / `eyeBlinkRight` из blendshapes. @param {import("./engineTypes.js").FaceBlendshapesInput | null | undefined} blendshapes @param {number} [blinkThreshold] @returns {BlinkMetricsResult} */
export function extractBlinkMetrics(
  blendshapes,
  blinkThreshold = DEFAULT_BLINK_BLUR_OPTIONS.blinkThreshold
) {
  const th = Number.isFinite(blinkThreshold)
    ? clamp(blinkThreshold, 0.05, 1)
    : DEFAULT_BLINK_BLUR_OPTIONS.blinkThreshold;
  let [left, right, found] = [0, 0, false];
  if (blendshapes && typeof blendshapes === "object") {
    const rows = Array.isArray(blendshapes)
      ? blendshapes.map((it) => [it?.categoryName, it?.score])
      : Object.entries(blendshapes);
    for (const [k, v] of rows) {
      if (typeof v !== "number" || !Number.isFinite(v)) continue;
      if (k === "eyeBlinkLeft") [left, found] = [clamp(v, 0, 1), true];
      else if (k === "eyeBlinkRight") [right, found] = [clamp(v, 0, 1), true];
    }
  }
  const maxBlink = found ? Math.max(left, right) : 0;
  return {
    hasFaceData: found,
    leftBlink: left,
    rightBlink: right,
    maxBlink,
    isBlinking: found && maxBlink >= th
  };
}

/** Создаёт DOM-free гейт анти-моргания и анти-смаза (AI-04) с таймаутом уступки. @param {BlinkBlurGateOptions} [options] @returns {BlinkBlurGate} */
export function createBlinkBlurGate(options = {}) {
  const opts = { ...DEFAULT_BLINK_BLUR_OPTIONS, ...options };
  const blinkDelayMs = Math.max(0, opts.blinkHintDelayMs);
  const yieldMs = Math.max(200, opts.yieldTimeoutMs);
  let [yielded, blockedElapsedMs, blinkElapsedMs] = [false, 0, 0];
  const reset = () => {
    [yielded, blockedElapsedMs, blinkElapsedMs] = [false, 0, 0];
  };
  /** @param {Pick<BlinkBlurGateInput, "score" | "threshold" | "autoEnabled" | "isBlockedByState">} inp */
  const isEligible = (inp) => {
    const min = Number.isFinite(inp.threshold)
      ? Math.max(opts.readyScoreThreshold, inp.threshold)
      : opts.readyScoreThreshold;
    return Boolean(
      inp.autoEnabled && !inp.isBlockedByState && Number.isFinite(inp.score) && inp.score >= min
    );
  };
  /** @param {BlinkBlurGateInput} input @returns {BlinkBlurGateResult} */
  function evaluate(input) {
    if (!isEligible(input)) {
      reset();
      return IDLE_BLINK_BLUR_RESULT;
    }
    const dt = Number.isFinite(input.dtMs) ? Math.max(0, input.dtMs) : 0;
    const s = input.sharpness;
    const hasSharpnessData = Boolean(s && s.valid && Number.isFinite(s.variance));
    const sharpnessVariance = hasSharpnessData && s ? s.variance : 0;
    const isBlurry = hasSharpnessData && sharpnessVariance < opts.blurVarianceThreshold;
    const blink = extractBlinkMetrics(input.blendshapes, opts.blinkThreshold);
    const hasIssue = isBlurry || blink.isBlinking;
    const reason = REASONS[(isBlurry ? 2 : 0) | (blink.isBlinking ? 1 : 0)];
    /** @param {boolean} blocked @param {boolean} yieldedFlag @param {BlinkBlurHintId | null} [hintId] */
    const out = (blocked, yieldedFlag, hintId = null) => ({
      isBlurry,
      isBlinking: blink.isBlinking,
      hasSharpnessData,
      hasFaceData: blink.hasFaceData,
      reason,
      sharpnessVariance,
      maxBlink: blink.maxBlink,
      blocked,
      yielded: yieldedFlag,
      hintId,
      hint: hintId ? HINTS[hintId] : ""
    });
    if (yielded || !hasIssue) {
      if (!hasIssue) reset();
      return out(false, yielded && hasIssue);
    }
    blockedElapsedMs += dt;
    blinkElapsedMs = blink.isBlinking ? blinkElapsedMs + dt : 0;
    if (blockedElapsedMs >= yieldMs) {
      yielded = true;
      return out(false, true);
    }
    return out(
      true,
      false,
      isBlurry ? SHUTTER_HOLD_STILL_HINT_ID : blinkElapsedMs >= blinkDelayMs ? BLINK_HINT_ID : null
    );
  }
  return { isEligible, evaluate, reset };
}
