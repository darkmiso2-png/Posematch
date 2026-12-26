/**
 * Общие утилиты таймаута загрузки и WASM-безопасного закрытия MediaPipe Landmarker.
 */

/** @param {{ close?: () => void } | null | undefined} inst */
const rawSafeClose = (inst) => {
  try {
    inst?.close?.();
  } catch {}
};

/**
 * Безопасно закрывает MediaPipe Landmarker, сериализуя `close()` через WASM-очередь,
 * если очередь сейчас занята (`isBusy() === true`).
 * @param {{ close?: () => void } | null | undefined} inst
 * @param {() => boolean} [isBusy]
 * @param {<T>(op: () => T | Promise<T>) => Promise<T>} [enqueueOp]
 * @returns {Promise<void>}
 */
export function closeLandmarkerSafe(inst, isBusy, enqueueOp) {
  if (!inst) return Promise.resolve();
  if (typeof isBusy === "function" && typeof enqueueOp === "function" && isBusy()) {
    return enqueueOp(() => {
      rawSafeClose(inst);
    });
  }
  rawSafeClose(inst);
  return Promise.resolve();
}

/**
 * Оборачивает промис загрузки модели в единый бюджет таймаута `timeoutMs`.
 * Если `timeoutMs <= 0`, возвращает исходный промис без таймера.
 * При истечении таймаута вызывает `onTimeout()`, резолвится в `null`, а при опоздавшем
 * успешном результате передаёт значение в `onLateResolve(val)` для безопасного закрытия.
 * @template T
 * @param {Promise<T>} promise
 * @param {number} timeoutMs
 * @param {() => void} [onTimeout]
 * @param {(lateValue: T) => void} [onLateResolve]
 * @returns {Promise<T | null>}
 */
export function withLoadTimeout(promise, timeoutMs, onTimeout, onLateResolve) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return promise;
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const timerId = setTimeout(() => {
      if (settled) return;
      settled = true;
      onTimeout?.();
      resolve(null);
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timerId);
        if (settled) {
          onLateResolve?.(value);
          return;
        }
        settled = true;
        resolve(value);
      },
      (err) => {
        clearTimeout(timerId);
        if (settled) return;
        settled = true;
        reject(err);
      }
    );
  });
}
