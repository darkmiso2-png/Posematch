/** DOM-free пост-скоринг и выбор лучшего кадра серии (`[2.2]` Best-Shot Burst). */
import { DEFAULT_BLINK_BLUR_OPTIONS, extractBlinkMetrics } from "./blinkBlurGateLogic.js";

/**
 * @typedef {{ blurVarianceThreshold?: number, blinkThreshold?: number }} BurstPostScoreOptions
 * @typedef {{
 *   shotId: string,
 *   burstIndex: number,
 *   poseScore?: number | null,
 *   hasPoseScore?: boolean,
 *   sharpness?: import("./blinkBlurGateLogic.js").LaplacianSharpnessResult | null,
 *   blendshapes?: import("./engineTypes.js").FaceBlendshapesInput | null
 * }} BurstFrameScoreInput
 * @typedef {{
 *   shotId: string,
 *   burstIndex: number,
 *   qualityScore: number,
 *   rawQualityScore: number,
 *   poseScore: number,
 *   hasPoseScore: boolean,
 *   sharpnessScore: number,
 *   sharpnessVariance: number,
 *   hasSharpnessData: boolean,
 *   eyesScore: number,
 *   maxBlink: number,
 *   hasFaceData: boolean,
 *   isBlurry: boolean,
 *   isBlinking: boolean,
 *   failed: boolean
 * }} BurstScoredFrame
 * @typedef {{
 *   burstGroupId: string,
 *   bestShotId: string | null,
 *   bestBurstIndex: number | null,
 *   allFailed: boolean,
 *   frames: BurstScoredFrame[],
 *   scoreByShotId: Record<string, number>
 * }} BurstBestSelectionResult
 */

export const BURST_BLINK_PENALTY = 35;
export const BURST_BLUR_PENALTY = 30;
export const BURST_NEUTRAL_BASE_SCORE = 50;
export const BURST_SCORE_WEIGHTS = Object.freeze({ pose: 0.4, sharpness: 0.35, eyes: 0.25 });

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Монотонное отображение дисперсии Лапласиана в шкалу резкости `0..100`.
 * @param {number} variance
 * @param {number} blurThreshold
 * @returns {number}
 */
export function normalizeBurstSharpnessScore(variance, blurThreshold) {
  if (!Number.isFinite(variance) || variance <= 0) return 0;
  const pivot = Math.max(10, blurThreshold * 1.5);
  return clamp((variance / (variance + pivot)) * 100, 0, 100);
}

/**
 * Вычисляет пост-скор отдельного кадра с перенормировкой весов по доступным сигналам.
 * Отсутствующая резкость (например в моках) не считается смазом и не вызывает `allFailed`.
 * @param {BurstFrameScoreInput} input
 * @param {BurstPostScoreOptions} [options]
 * @returns {BurstScoredFrame}
 */
export function scoreBurstFrame(input, options = {}) {
  const blurThreshold = Number.isFinite(options.blurVarianceThreshold)
    ? Math.max(1, Number(options.blurVarianceThreshold))
    : DEFAULT_BLINK_BLUR_OPTIONS.blurVarianceThreshold;
  const blinkThreshold = Number.isFinite(options.blinkThreshold)
    ? clamp(Number(options.blinkThreshold), 0.05, 1)
    : DEFAULT_BLINK_BLUR_OPTIONS.blinkThreshold;

  const shotId = typeof input?.shotId === "string" ? input.shotId : "";
  const burstIndex =
    Number.isInteger(input?.burstIndex) && input.burstIndex >= 1 ? input.burstIndex : 1;

  const poseNum = typeof input?.poseScore === "number" && Number.isFinite(input.poseScore);
  const hasPoseScore =
    typeof input?.hasPoseScore === "boolean" ? input.hasPoseScore && poseNum : poseNum;
  const poseScore = hasPoseScore ? clamp(Number(input.poseScore), 0, 100) : 0;

  const s = input?.sharpness;
  const hasSharpnessData = Boolean(s && s.valid && Number.isFinite(s.variance) && s.variance >= 0);
  const sharpnessVariance = hasSharpnessData && s ? s.variance : 0;
  const sharpnessScore = hasSharpnessData
    ? normalizeBurstSharpnessScore(sharpnessVariance, blurThreshold)
    : 0;
  const isBlurry = hasSharpnessData && sharpnessVariance < blurThreshold;

  const blink = extractBlinkMetrics(input?.blendshapes, blinkThreshold);
  const hasFaceData = blink.hasFaceData;
  const eyesScore = hasFaceData ? clamp((1 - blink.maxBlink) * 100, 0, 100) : 0;
  const isBlinking = blink.isBlinking;

  let weightedSum = 0;
  let totalWeight = 0;
  if (hasPoseScore) {
    weightedSum += poseScore * BURST_SCORE_WEIGHTS.pose;
    totalWeight += BURST_SCORE_WEIGHTS.pose;
  }
  if (hasSharpnessData) {
    weightedSum += sharpnessScore * BURST_SCORE_WEIGHTS.sharpness;
    totalWeight += BURST_SCORE_WEIGHTS.sharpness;
  }
  if (hasFaceData) {
    weightedSum += eyesScore * BURST_SCORE_WEIGHTS.eyes;
    totalWeight += BURST_SCORE_WEIGHTS.eyes;
  }

  const baseScore = totalWeight > 0 ? weightedSum / totalWeight : BURST_NEUTRAL_BASE_SCORE;
  const penalty = (isBlinking ? BURST_BLINK_PENALTY : 0) + (isBlurry ? BURST_BLUR_PENALTY : 0);
  const rawQualityScore = clamp(baseScore - penalty, 0, 100);
  const qualityScore = Math.round(rawQualityScore);
  const failed = isBlurry || isBlinking;

  return {
    shotId,
    burstIndex,
    qualityScore,
    rawQualityScore,
    poseScore,
    hasPoseScore,
    sharpnessScore,
    sharpnessVariance,
    hasSharpnessData,
    eyesScore,
    maxBlink: blink.maxBlink,
    hasFaceData,
    isBlurry,
    isBlinking,
    failed
  };
}

/** @param {BurstScoredFrame} a @param {BurstScoredFrame} b */
function compareScoredFrames(a, b) {
  if (a.failed !== b.failed) return a.failed ? 1 : -1;
  if (a.qualityScore !== b.qualityScore) return b.qualityScore - a.qualityScore;
  if (Math.abs(a.rawQualityScore - b.rawQualityScore) > 1e-6) {
    return b.rawQualityScore - a.rawQualityScore;
  }
  if (a.hasSharpnessData && b.hasSharpnessData && a.sharpnessVariance !== b.sharpnessVariance) {
    return b.sharpnessVariance - a.sharpnessVariance;
  }
  if (a.poseScore !== b.poseScore) return b.poseScore - a.poseScore;
  return a.burstIndex - b.burstIndex;
}

/**
 * Выбирает лучший кадр серии без удаления дублей (`burstIndex` 1-based).
 * `allFailed = true` выставляется только если КАЖДЫЙ кадр имеет `isBlurry || isBlinking`.
 * @param {string} burstGroupId
 * @param {readonly BurstFrameScoreInput[]} frames
 * @param {BurstPostScoreOptions} [options]
 * @returns {BurstBestSelectionResult}
 */
export function selectBestBurstShot(burstGroupId, frames, options = {}) {
  const safeGroupId = typeof burstGroupId === "string" ? burstGroupId : "";
  if (!Array.isArray(frames) || frames.length === 0) {
    return {
      burstGroupId: safeGroupId,
      bestShotId: null,
      bestBurstIndex: null,
      allFailed: false,
      frames: [],
      scoreByShotId: {}
    };
  }
  const scored = frames.map((frame, idx) =>
    scoreBurstFrame(
      {
        ...frame,
        burstIndex:
          Number.isInteger(frame?.burstIndex) && frame.burstIndex >= 1 ? frame.burstIndex : idx + 1
      },
      options
    )
  );
  const best = [...scored].sort(compareScoredFrames)[0];
  /** @type {Record<string, number>} */
  const scoreByShotId = {};
  for (const item of scored) {
    if (item.shotId) scoreByShotId[item.shotId] = item.qualityScore;
  }
  return {
    burstGroupId: safeGroupId,
    bestShotId: best.shotId || null,
    bestBurstIndex: best.burstIndex,
    allFailed: scored.every((item) => item.failed),
    frames: scored,
    scoreByShotId
  };
}
