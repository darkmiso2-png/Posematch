import { getVideoNumPoses } from "../core/engineProfileLogic.js";

const VIDEO_POSE_OPTIONS_BASE = Object.freeze({
  runningMode: /** @type {const} */ ("VIDEO"),
  outputSegmentationMasks: false,
  minPoseDetectionConfidence: 0.68,
  minPosePresenceConfidence: 0.68,
  minTrackingConfidence: 0.65
});

/**
 * Формирует опции IMAGE-детектора PoseLandmarker.
 * @param {number} confidence
 * @param {boolean} [outputSegmentationMasks]
 */
export function getImagePoseOptions(confidence, outputSegmentationMasks = false) {
  return {
    runningMode: /** @type {const} */ ("IMAGE"),
    numPoses: 1,
    outputSegmentationMasks,
    minPoseDetectionConfidence: confidence,
    minPosePresenceConfidence: confidence
  };
}

/** @type {Promise<void>} */
let sharedWasmOpChain = Promise.resolve();
let sharedWasmBusyCount = 0;

/**
 * Выполняет WASM-операцию (`PoseLandmarker` / `FaceLandmarker`, VIDEO & IMAGE) строго последовательно,
 * синхронно помечая общую очередь занятой до постановки в Promise-цепочку.
 * @template T
 * @param {() => Promise<T> | T} fn
 * @returns {Promise<T>}
 */
export function enqueueSharedWasmOp(fn) {
  sharedWasmBusyCount += 1;
  const run = sharedWasmOpChain.then(fn).finally(() => {
    sharedWasmBusyCount = Math.max(0, sharedWasmBusyCount - 1);
  });
  sharedWasmOpChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/**
 * Возвращает `true`, если в общей MediaPipe WASM-очереди есть активная или ожидающая операция.
 * @returns {boolean}
 */
export function isSharedWasmQueueBusy() {
  return sharedWasmBusyCount > 0;
}

/**
 * Создаёт состояние VIDEO-опций и сериализованную очередь операций PoseLandmarker
 * поверх общей WASM-очереди `enqueueSharedWasmOp`.
 * @param {Partial<typeof VIDEO_POSE_OPTIONS_BASE>} [baseOverrides]
 */
export function createMediapipeVideoState(baseOverrides = {}) {
  const optionsBase = { ...VIDEO_POSE_OPTIONS_BASE, ...baseOverrides };
  /** @type {number} */
  let desiredVideoNumPoses = getVideoNumPoses("basic");
  /** @type {number | null} */
  let appliedVideoNumPoses = null;

  /** @param {number} [numPoses] */
  const getVideoPoseOptions = (numPoses = desiredVideoNumPoses) => ({
    ...optionsBase,
    numPoses
  });

  /**
   * Выполняет операцию с PoseLandmarker строго последовательно через общую WASM-очередь.
   * @template T
   * @param {() => Promise<T> | T} fn
   * @returns {Promise<T>}
   */
  function enqueueOp(fn) {
    return enqueueSharedWasmOp(fn);
  }

  /**
   * Догоняет применённое на инстансе число поз до актуального desiredVideoNumPoses.
   * @param {{ setOptions: (opts: ReturnType<typeof getVideoPoseOptions>) => Promise<void> }} instance
   * @param {number | null} [initialApplied]
   * @returns {Promise<number | null>}
   */
  async function syncDesiredNumPoses(instance, initialApplied = appliedVideoNumPoses) {
    let applied = initialApplied;
    while (desiredVideoNumPoses !== applied) {
      const target = desiredVideoNumPoses;
      try {
        await instance.setOptions(getVideoPoseOptions(target));
        applied = target;
      } catch (err) {
        console.warn("Update VIDEO numPoses error:", err);
        if (desiredVideoNumPoses === target && applied !== null) {
          desiredVideoNumPoses = applied;
        }
        break;
      }
    }
    return applied;
  }

  /**
   * Восстанавливает режим VIDEO с актуальным desiredVideoNumPoses.
   * @param {{ setOptions: (opts: ReturnType<typeof getVideoPoseOptions>) => Promise<void> }} instance
   */
  async function restoreVideoMode(instance) {
    const targetNumPoses = desiredVideoNumPoses;
    try {
      await instance.setOptions(getVideoPoseOptions(targetNumPoses));
      appliedVideoNumPoses = targetNumPoses;
    } catch (e) {
      console.warn("Restore VIDEO mode error:", e);
      appliedVideoNumPoses = null;
    }
  }

  return {
    enqueueOp,
    syncDesiredNumPoses,
    restoreVideoMode,
    isBusy: () => isSharedWasmQueueBusy(),
    getDesiredNumPoses: () => desiredVideoNumPoses,
    /** @param {number} n */
    setDesiredNumPoses: (n) => {
      desiredVideoNumPoses = n;
    },
    getAppliedNumPoses: () => appliedVideoNumPoses,
    /** @param {number | null} n */
    setAppliedNumPoses: (n) => {
      appliedVideoNumPoses = n;
    },
    getVideoPoseOptions
  };
}
