import { BURST_INTERVAL_MS, BURST_SHOT_COUNT } from "../core/constants.js";

/**
 * @typedef {Object} BurstTimerEntry
 * @property {ReturnType<typeof setTimeout>} id
 * @property {() => void} resolve
 *
 * @typedef {Object} BurstCapturedFrameInfo
 * @property {boolean} saved
 * @property {string} [shotId]
 * @property {string} [burstGroupId]
 * @property {number} burstIndex - Строго 1-based (`1..burstCount`)
 * @property {number} poseScore
 * @property {boolean} hasPoseScore
 * @property {import("../core/blinkBlurGateLogic.js").LaplacianSharpnessResult | null} sharpness
 * @property {import("../core/engineTypes.js").FaceBlendshapesInput | null} blendshapes
 *
 * @typedef {Object} CameraBurstRunnerDeps
 * @property {(
 *   score: number,
 *   mirrorCamera: boolean,
 *   fromGesture: boolean,
 *   skipFlash: boolean,
 *   burstMeta?: import("../core/runtimeTypes.js").BurstMetaInput
 * ) => Promise<boolean | BurstCapturedFrameInfo>} capture
 * @property {() => boolean} isStreamReady
 * @property {() => boolean} isCameraViewActive
 * @property {() => number} getLastScore
 * @property {() => boolean} getMirror
 * @property {(index: number, total: number) => void} [onProgress]
 * @property {(savedCount: number) => void} [onScoringStart]
 * @property {() => void} [onCancel]
 * @property {() => string} [createBurstGroupId]
 * @property {(savedCount: number, lastScore: number, frames?: BurstCapturedFrameInfo[], cancelled?: boolean) => void} onFinish
 */

let burstGroupSeq = 0;

/** @returns {string} */
function defaultBurstGroupId() {
  burstGroupSeq += 1;
  return `burst-${Date.now()}-${burstGroupSeq}`;
}

/**
 * Приводит ответ `deps.capture` (legacy `boolean` или Wave B `BurstCapturedFrameInfo`) к единому виду.
 * @param {boolean | BurstCapturedFrameInfo | null | undefined} raw
 * @param {string} burstGroupId
 * @param {number} burstIndex
 * @param {number} fallbackScore
 * @returns {BurstCapturedFrameInfo}
 */
function normalizeCaptureResult(raw, burstGroupId, burstIndex, fallbackScore) {
  if (typeof raw === "boolean") {
    return {
      saved: raw,
      burstGroupId,
      burstIndex,
      poseScore: fallbackScore,
      hasPoseScore: false,
      sharpness: null,
      blendshapes: null
    };
  }
  if (!raw || typeof raw !== "object") {
    return {
      saved: false,
      burstGroupId,
      burstIndex,
      poseScore: fallbackScore,
      hasPoseScore: false,
      sharpness: null,
      blendshapes: null
    };
  }
  const normalizedIdx =
    typeof raw.burstIndex === "number" && Number.isInteger(raw.burstIndex) && raw.burstIndex >= 1
      ? raw.burstIndex
      : burstIndex;
  return {
    saved: Boolean(raw.saved),
    ...(raw.shotId ? { shotId: raw.shotId } : {}),
    burstGroupId: raw.burstGroupId || burstGroupId,
    burstIndex: normalizedIdx,
    poseScore: Number.isFinite(raw.poseScore) ? raw.poseScore : fallbackScore,
    hasPoseScore: Boolean(raw.hasPoseScore),
    sharpness: raw.sharpness ?? null,
    blendshapes: raw.blendshapes ?? null
  };
}

/**
 * Контроллер серии снимков burst (до BURST_SHOT_COUNT кадров с интервалом BURST_INTERVAL_MS).
 * Последовательно ждёт завершения каждого кадра и корректно отменяет таймеры при уходе/переключении.
 * @param {CameraBurstRunnerDeps} deps
 */
export function createCameraBurstRunner(deps) {
  let isBursting = false;
  let burstToken = 0;
  /** @type {BurstTimerEntry[]} */
  const burstTimers = [];

  /**
   * @param {number} ms
   * @returns {Promise<void>}
   */
  function waitBurstDelay(ms) {
    return new Promise((resolve) => {
      /** @type {BurstTimerEntry} */
      const entry = {
        id: setTimeout(() => {
          const idx = burstTimers.indexOf(entry);
          if (idx >= 0) burstTimers.splice(idx, 1);
          resolve();
        }, ms),
        resolve
      };
      burstTimers.push(entry);
    });
  }

  /**
   * Отменяет активную серию и немедленно освобождает ожидающие таймеры.
   * @returns {boolean}
   */
  function cancel() {
    const hadBurst = isBursting || burstTimers.length > 0;
    burstToken += 1;
    isBursting = false;
    const pending = burstTimers.splice(0);
    for (const entry of pending) {
      clearTimeout(entry.id);
      entry.resolve();
    }
    if (hadBurst) deps.onCancel?.();
    return hadBurst;
  }

  /**
   * @param {number} myBurst
   * @param {string} burstGroupId
   * @param {number} initialScore
   * @param {BurstCapturedFrameInfo} firstFrame
   * @returns {Promise<void>}
   */
  async function runRemaining(myBurst, burstGroupId, initialScore, firstFrame) {
    /** @type {BurstCapturedFrameInfo[]} */
    const frames = [firstFrame];
    let savedCount = 1;
    let lastBurstScore = initialScore;
    try {
      for (let i = 1; i < BURST_SHOT_COUNT; i += 1) {
        await waitBurstDelay(BURST_INTERVAL_MS);
        if (myBurst !== burstToken || !deps.isStreamReady()) break;
        const curScore = deps.getLastScore();
        const nextIndex = savedCount + 1;
        const raw = await deps.capture(curScore, deps.getMirror(), false, true, {
          burstGroupId,
          burstIndex: nextIndex,
          burstCount: BURST_SHOT_COUNT
        });
        const frame = normalizeCaptureResult(raw, burstGroupId, nextIndex, curScore);
        if (frame.saved) {
          frames.push(frame);
          savedCount = frames.length;
          lastBurstScore = curScore;
          if (myBurst === burstToken) {
            deps.onProgress?.(savedCount, BURST_SHOT_COUNT);
          }
        }
        if (myBurst !== burstToken || !deps.isStreamReady()) break;
      }
    } finally {
      const stillCurrent = myBurst === burstToken;
      if (stillCurrent) isBursting = false;
      if (savedCount > 0 && deps.isCameraViewActive()) {
        if (stillCurrent && savedCount >= 2) deps.onScoringStart?.(savedCount);
        deps.onFinish(savedCount, lastBurstScore, frames, !stillCurrent);
      }
    }
  }

  /**
   * Запускает серию: дожидается 1-го кадра, затем запускает фоновый последовательный цикл.
   * @param {number} score
   * @param {boolean} mirrorCamera
   * @param {boolean} fromGesture
   * @returns {Promise<boolean>}
   */
  async function start(score, mirrorCamera, fromGesture) {
    if (isBursting) return false;
    isBursting = true;
    const myBurst = ++burstToken;
    const burstGroupId = deps.createBurstGroupId
      ? deps.createBurstGroupId()
      : defaultBurstGroupId();
    /** @type {boolean | BurstCapturedFrameInfo} */
    let rawFirst;
    try {
      rawFirst = await deps.capture(score, mirrorCamera, fromGesture, false, {
        burstGroupId,
        burstIndex: 1,
        burstCount: BURST_SHOT_COUNT
      });
    } catch (err) {
      if (myBurst === burstToken) isBursting = false;
      throw err;
    }
    const firstFrame = normalizeCaptureResult(rawFirst, burstGroupId, 1, score);
    const stillCurrent = myBurst === burstToken;
    if (!firstFrame.saved || !stillCurrent || !deps.isStreamReady()) {
      if (stillCurrent) isBursting = false;
      if (firstFrame.saved && deps.isCameraViewActive()) {
        deps.onFinish(1, score, [firstFrame], !stillCurrent);
      }
      return false;
    }
    deps.onProgress?.(1, BURST_SHOT_COUNT);
    void runRemaining(myBurst, burstGroupId, score, firstFrame);
    return true;
  }

  return {
    start,
    cancel,
    isBursting: () => isBursting
  };
}
