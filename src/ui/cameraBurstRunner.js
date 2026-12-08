import { BURST_INTERVAL_MS, BURST_SHOT_COUNT } from "../core/constants.js";

/**
 * @typedef {Object} BurstTimerEntry
 * @property {ReturnType<typeof setTimeout>} id
 * @property {() => void} resolve
 *
 * @typedef {Object} CameraBurstRunnerDeps
 * @property {(score: number, mirrorCamera: boolean, fromGesture: boolean, skipFlash: boolean) => Promise<boolean>} capture
 * @property {() => boolean} isStreamReady
 * @property {() => boolean} isCameraViewActive
 * @property {() => number} getLastScore
 * @property {() => boolean} getMirror
 * @property {(savedCount: number, lastScore: number) => void} onFinish
 */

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
    return hadBurst;
  }

  /**
   * @param {number} myBurst
   * @param {number} initialScore
   * @returns {Promise<void>}
   */
  async function runRemaining(myBurst, initialScore) {
    let savedCount = 1;
    let lastBurstScore = initialScore;
    try {
      for (let i = 1; i < BURST_SHOT_COUNT; i += 1) {
        await waitBurstDelay(BURST_INTERVAL_MS);
        if (myBurst !== burstToken || !deps.isStreamReady()) break;
        const curScore = deps.getLastScore();
        const ok = await deps.capture(curScore, deps.getMirror(), false, true);
        if (ok) {
          savedCount += 1;
          lastBurstScore = curScore;
        }
        if (myBurst !== burstToken || !deps.isStreamReady()) break;
      }
    } finally {
      if (myBurst === burstToken) isBursting = false;
      if (savedCount > 0 && deps.isCameraViewActive()) {
        deps.onFinish(savedCount, lastBurstScore);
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
    const firstSaved = await deps.capture(score, mirrorCamera, fromGesture, false);
    if (!firstSaved || myBurst !== burstToken || !deps.isStreamReady()) {
      if (myBurst === burstToken) isBursting = false;
      if (firstSaved && deps.isCameraViewActive()) {
        deps.onFinish(1, score);
      }
      return false;
    }
    void runRemaining(myBurst, score);
    return true;
  }

  return {
    start,
    cancel,
    isBursting: () => isBursting
  };
}
