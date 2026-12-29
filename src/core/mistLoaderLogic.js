/**
 * Чистая DOM-free логика, тайминги, копирайт и хореография глаз
 * для 0.10 Deep Evening Ambient Mist Loader.
 */
import { t } from "./i18n.js";

/** @type {Readonly<{ READY_HOLD_MS: number, READY_HOLD_REDUCED_MS: number, DISSOLVE_MS: number, DISSOLVE_REDUCED_MS: number, CHOREOGRAPHY_CYCLE_MS: number }>} */
export const MIST_TIMINGS = Object.freeze({
  READY_HOLD_MS: 640,
  READY_HOLD_REDUCED_MS: 260,
  DISSOLVE_MS: 320,
  DISSOLVE_REDUCED_MS: 120,
  CHOREOGRAPHY_CYCLE_MS: 2400
});

/**
 * Шаги хореографии глаз мини-Pozy в фазе scanning (задержка в мс относительно старта цикла).
 * @type {readonly { delayMs: number, eyeShiftX: number, blinking: boolean }[]}
 */
export const MIST_EYE_CHOREOGRAPHY = Object.freeze([
  Object.freeze({ delayMs: 240, eyeShiftX: -1.35, blinking: false }),
  Object.freeze({ delayMs: 600, eyeShiftX: -1.35, blinking: true }),
  Object.freeze({ delayMs: 760, eyeShiftX: 1.35, blinking: false }),
  Object.freeze({ delayMs: 1180, eyeShiftX: 0, blinking: false }),
  Object.freeze({ delayMs: 1340, eyeShiftX: 0, blinking: true }),
  Object.freeze({ delayMs: 1480, eyeShiftX: 0, blinking: false })
]);

/** @type {Readonly<Record<string, string>>} */
export const MIST_COPY = Object.freeze({
  cameraConnect: "Настраиваю камеру...",
  cameraSwitchFront: "Передняя камера...",
  cameraSwitchRear: "Задняя камера...",
  cameraSwitchGeneric: "Переключаю камеру...",
  cameraReady: "Готово — можно снимать",
  photoAnalyze: "Ищу позу на фото...",
  photoReadyDetected: "Линии позы найдены",
  photoReadyFace: "Портрет готов",
  photoReadyFallback: "Проверяю кадр"
});

/**
 * Возвращает локализованную строку Mist Loader по ключу `MIST_COPY` (`RU | EN`).
 * @param {keyof typeof MIST_COPY} key
 * @param {unknown} [lang]
 * @returns {string}
 */
export function getMistCopy(key, lang = "RU") {
  return t(`mist.${key}`, lang);
}

/**
 * Возвращает подпись загрузки камеры с соблюдением копирайта «Передняя» / «Задняя» (`RU | EN`).
 * @param {boolean} isSwitch
 * @param {"user" | "environment" | ""} [targetFacing]
 * @param {unknown} [lang]
 * @returns {string}
 */
export function resolveCameraMistText(isSwitch, targetFacing = "", lang = "RU") {
  if (!isSwitch) return t("mist.cameraConnect", lang);
  if (targetFacing === "user") return t("mist.cameraSwitchFront", lang);
  if (targetFacing === "environment") return t("mist.cameraSwitchRear", lang);
  return t("mist.cameraSwitchGeneric", lang);
}

/**
 * Возвращает честную подпись для загруженного фото (скелет / портрет / проверка кадра без ложного «Готово»).
 * @param {boolean} autoDetected
 * @param {"pose" | "face" | "none"} [kind]
 * @param {unknown} [lang]
 * @returns {string}
 */
export function resolvePhotoReadyText(autoDetected, kind = "pose", lang = "RU") {
  if (!autoDetected || kind === "none") return t("mist.photoReadyFallback", lang);
  return t(kind === "face" ? "mist.photoReadyFace" : "mist.photoReadyDetected", lang);
}

/**
 * Возвращает длительности фазы готовности и растворения с учётом prefers-reduced-motion.
 * @param {boolean} reducedMotion
 * @returns {{ readyHoldMs: number, dissolveMs: number }}
 */
export function resolveMistDurations(reducedMotion) {
  if (reducedMotion) {
    return {
      readyHoldMs: MIST_TIMINGS.READY_HOLD_REDUCED_MS,
      dissolveMs: MIST_TIMINGS.DISSOLVE_REDUCED_MS
    };
  }
  return {
    readyHoldMs: MIST_TIMINGS.READY_HOLD_MS,
    dissolveMs: MIST_TIMINGS.DISSOLVE_MS
  };
}

/**
 * Создаёт начальное состояние Mist Loader.
 * @param {unknown} [lang]
 * @returns {import("./types.js").MistLoaderState}
 */
export function createMistLoaderState(lang = "RU") {
  return {
    active: false,
    phase: "idle",
    mode: "camera",
    text: t("mist.cameraConnect", lang),
    sessionId: 0
  };
}

/**
 * Чистый редьюсер переходов состояний Mist Loader с проверкой актуальности sessionId.
 * @param {import("./types.js").MistLoaderState} state
 * @param {{
 *   type: "start" | "ready" | "dissolve" | "hide",
 *   mode?: import("./types.js").MistLoaderMode,
 *   text?: string,
 *   token?: number,
 *   lang?: unknown
 * }} action
 * @returns {import("./types.js").MistLoaderState}
 */
export function reduceMistLoaderState(state, action) {
  if (action.type === "start") {
    const mode = action.mode === "photo" ? "photo" : "camera";
    const fallbackText = t(
      mode === "photo" ? "mist.photoAnalyze" : "mist.cameraConnect",
      action.lang
    );
    const text =
      typeof action.text === "string" && action.text.trim() ? action.text.trim() : fallbackText;
    return {
      active: true,
      phase: "scanning",
      mode,
      text,
      sessionId: state.sessionId + 1
    };
  }

  if (action.type === "ready") {
    if (!state.active || state.phase !== "scanning" || action.token !== state.sessionId) {
      return state;
    }
    const fallbackReady = t(
      state.mode === "photo" ? "mist.photoReadyDetected" : "mist.cameraReady",
      action.lang
    );
    const text =
      typeof action.text === "string" && action.text.trim() ? action.text.trim() : fallbackReady;
    return {
      ...state,
      active: true,
      phase: "ready",
      text
    };
  }

  if (action.type === "dissolve") {
    if (!state.active || state.phase !== "ready" || action.token !== state.sessionId) {
      return state;
    }
    return {
      ...state,
      active: false,
      phase: "dissolving"
    };
  }

  if (action.type === "hide") {
    if (action.token !== undefined && action.token !== state.sessionId) {
      return state;
    }
    return {
      ...state,
      active: false,
      phase: "idle",
      sessionId: state.sessionId + 1
    };
  }

  return state;
}
