/**
 * Единый ленивый загрузчик `@mediapipe/tasks-vision` через динамический `import()`.
 * Кэширует промис загрузки, очищает кэш при отказе (для повторной попытки после офлайна)
 * и не требует наличия `FaceLandmarker` при загрузке (совместимо с моками `{ FilesetResolver, PoseLandmarker }`).
 */

import { isNativeCapacitorRuntime } from "./capacitorRuntime.js";

/** @typedef {typeof import("@mediapipe/tasks-vision")} MediapipeTasksVisionModule */

export class NativeWasmBlockedError extends Error {
  /** @param {string} [message] */
  constructor(message = "MediaPipe WASM is blocked in native Android runtime") {
    super(message);
    this.name = "NativeWasmBlockedError";
  }
}

/** @type {Promise<MediapipeTasksVisionModule> | null} */
let cachedPromise = null;
/** @type {MediapipeTasksVisionModule | null} */
let cachedModule = null;
/** @type {(() => Promise<any>) | null} */
let testLoader = null;
let loadGen = 0;

/**
 * Синхронно возвращает уже загруженный модуль `@mediapipe/tasks-vision` или `null`.
 * @returns {MediapipeTasksVisionModule | null}
 */
export function getLoadedMediapipeTasksVision() {
  if (isNativeCapacitorRuntime()) return null;
  return cachedModule;
}

/**
 * Лениво загружает `@mediapipe/tasks-vision`, кэширует промис и очищает кэш при ошибке.
 * @returns {Promise<MediapipeTasksVisionModule>}
 */
export function loadMediapipeTasksVision() {
  if (isNativeCapacitorRuntime()) {
    return Promise.reject(
      new NativeWasmBlockedError("MediaPipe WASM is blocked in native Android runtime")
    );
  }
  if (cachedModule) return Promise.resolve(cachedModule);
  if (cachedPromise) return cachedPromise;
  const gen = loadGen;
  /** @type {Promise<MediapipeTasksVisionModule>} */
  let raw;
  try {
    raw = testLoader ? Promise.resolve(testLoader()) : import("@mediapipe/tasks-vision");
  } catch (err) {
    return Promise.reject(err);
  }
  const attempt = raw.then(
    (mod) => {
      if (gen === loadGen && cachedPromise === attempt) {
        cachedModule = mod;
      }
      return mod;
    },
    (err) => {
      if (gen === loadGen && cachedPromise === attempt) {
        cachedPromise = null;
        cachedModule = null;
      }
      throw err;
    }
  );
  cachedPromise = attempt;
  return attempt;
}

/** Сбрасывает кэш загрузчика (для изоляции тестов). */
export function resetMediapipeTasksLoaderForTest() {
  loadGen += 1;
  cachedPromise = null;
  cachedModule = null;
}

/**
 * Подменяет фабрику загрузки `@mediapipe/tasks-vision` в тестах (`null` возвращает нативный `import()`).
 * @param {(() => Promise<any>) | null} fn
 */
export function setMediapipeTasksLoaderForTest(fn) {
  loadGen += 1;
  testLoader = typeof fn === "function" ? fn : null;
  cachedPromise = null;
  cachedModule = null;
}
