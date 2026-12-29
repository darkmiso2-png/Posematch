import { resolveEffectiveVoiceLang } from "../core/legacyMigrationLogic.js";
import { TIMER_HINT_DICTIONARY, resolveVoiceHintText } from "../core/voiceHintsCatalog.js";
import { AudioFX } from "../services/audioFx.js";
import { speakRussianHint } from "../services/audioVoiceService.js";
import { Haptics } from "../services/hapticsService.js";
import { getState } from "../state/store.js";

const TIMER_STEP_MS = 1000;

/** @type {Readonly<Record<number, { hintId: import("../core/types.js").TimerHintId, text: string }>>} */
const COUNTDOWN_VOICE = Object.freeze({
  3: { hintId: "t3", text: TIMER_HINT_DICTIONARY.t3 },
  2: { hintId: "t2", text: TIMER_HINT_DICTIONARY.t2 },
  1: { hintId: "t1", text: TIMER_HINT_DICTIONARY.t1 }
});

/**
 * @typedef {Object} CameraTimerRunnerDeps
 * @property {() => import("../core/types.js").TimerSeconds} getTimerSeconds
 * @property {() => boolean} isVoiceEnabled
 * @property {() => import("../core/types.js").UiLang} [getVoiceLang]
 * @property {() => boolean} isReady
 * @property {(secondsLeft: number | null) => void} [onCountdownTick]
 * @property {() => void | Promise<unknown>} onComplete
 * @property {typeof speakRussianHint} [speakHint]
 * @property {(fromGesture: boolean) => void} [playTick]
 * @property {() => void} [hapticTick]
 */

/**
 * Контроллер таймера обратного отсчёта спуска затвора с шагом ровно 1000ms.
 * На остатке 3, 2, 1 проигрывает озвучку через audioVoiceService (hintId: "t3"/"t2"/"t1"),
 * тик через AudioFX.countdownTick и хаптик через Haptics.tick.
 * @param {CameraTimerRunnerDeps} deps
 */
export function createCameraTimerRunner(deps) {
  const speakHint = deps.speakHint || speakRussianHint;
  const playTick = deps.playTick || ((fromGesture) => AudioFX.countdownTick(fromGesture));
  const hapticTick = deps.hapticTick || (() => Haptics.tick());

  let running = false;
  let secondsLeft = 0;
  let runToken = 0;
  /** @type {ReturnType<typeof setInterval> | null} */
  let intervalId = null;

  function clearTimerHandle() {
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
  }

  /**
   * @param {number} sec
   * @param {boolean} fromGesture
   */
  function emitSecondFeedback(sec, fromGesture) {
    deps.onCountdownTick?.(sec);
    playTick(fromGesture);
    hapticTick();

    const voiceEntry = COUNTDOWN_VOICE[sec];
    if (voiceEntry) {
      const now =
        typeof performance !== "undefined" && typeof performance.now === "function"
          ? performance.now()
          : Date.now();
      const rawLang = deps.getVoiceLang
        ? deps.getVoiceLang()
        : resolveEffectiveVoiceLang(getState().settings);
      const voiceLang =
        typeof rawLang === "string" && rawLang.trim().toUpperCase() === "EN" ? "EN" : "RU";
      if (voiceLang === "EN") {
        const enText = resolveVoiceHintText(voiceEntry.hintId, "", "EN") || voiceEntry.text;
        speakHint(enText, deps.isVoiceEnabled(), now, 0, voiceEntry.hintId, true, "EN");
      } else {
        speakHint(voiceEntry.text, deps.isVoiceEnabled(), now, 0, voiceEntry.hintId, true);
      }
    }
  }

  /**
   * Отменяет активный обратный отсчёт и сбрасывает оверлей через onCountdownTick(null).
   * @returns {boolean} true, если отсчёт был активен и отменён
   */
  function cancel() {
    const wasRunning = running || intervalId !== null;
    runToken += 1;
    clearTimerHandle();
    running = false;
    secondsLeft = 0;
    if (wasRunning) {
      deps.onCountdownTick?.(null);
    }
    return wasRunning;
  }

  /**
   * Запускает отсчёт (или отменяет его при повторном клике по затвору).
   * Если settings.timer === 0, сразу запускает съёмку без задержки.
   * @returns {"started" | "cancelled" | "immediate" | "blocked"}
   */
  function trigger() {
    if (running) {
      cancel();
      return "cancelled";
    }
    if (!deps.isReady()) return "blocked";

    const totalSec = deps.getTimerSeconds();
    if (!totalSec || totalSec <= 0) {
      void deps.onComplete();
      return "immediate";
    }

    const myToken = ++runToken;
    running = true;
    secondsLeft = totalSec;
    emitSecondFeedback(secondsLeft, true);

    intervalId = setInterval(() => {
      if (myToken !== runToken || !running) {
        clearTimerHandle();
        return;
      }
      if (!deps.isReady()) {
        cancel();
        return;
      }

      secondsLeft -= 1;
      if (secondsLeft <= 0) {
        clearTimerHandle();
        running = false;
        secondsLeft = 0;
        deps.onCountdownTick?.(null);
        void deps.onComplete();
        return;
      }

      emitSecondFeedback(secondsLeft, false);
    }, TIMER_STEP_MS);

    return "started";
  }

  /**
   * Отменяет активный отсчёт, если пользователь переключил настройку timer на 0.
   * @param {import("../core/types.js").TimerSeconds} timerSec
   * @returns {void}
   */
  function syncTimerSetting(timerSec) {
    if (running && (!timerSec || timerSec <= 0)) {
      cancel();
    }
  }

  return {
    trigger,
    cancel,
    syncTimerSetting,
    isRunning: () => running,
    getSecondsLeft: () => (running ? secondsLeft : null)
  };
}
