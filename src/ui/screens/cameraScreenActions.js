import { resolveCameraNoPoseUiState } from "../../core/cameraFreeShotLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { setSpeechUnavailableHandler } from "../../services/audioVoiceService.js";
import { clearActivePose, getState } from "../../state/store.js";

/**
 * Координатор свободной съёмки (Camera-First FT-15/FT-21), очистки позы и речевых уведомлений экрана Камеры.
 * @param {{
 *   overlayCanvas: HTMLCanvasElement,
 *   photoOverlay: ReturnType<import("../cameraPhotoOverlay.js").createCameraPhotoOverlay>,
 *   showNotice: (text: string, tone?: "info" | "error" | "success") => void,
 *   getFreePoseView: () => ReturnType<import("./cameraFreeShotView.js").mountCameraFreeShotView> | null,
 *   onPoseCleared: () => void
 * }} deps
 */
export function createCameraScreenActions(deps) {
  let isTimerRunning = false;
  let countdownTicked = false;
  let missingRuVoiceNotified = false;

  function clearCanvasNow() {
    const c = deps.overlayCanvas;
    const ctx = c.getContext?.("2d");
    if (ctx && c.width && c.height) ctx.clearRect(0, 0, c.width, c.height);
  }

  /** @param {import("../../core/types.js").AppState} state */
  function syncNoPoseUi(state) {
    const r = state.runtime;
    const isCameraScreen = state.currentScreen === "camera";
    const ui = resolveCameraNoPoseUiState({
      hasPose: Boolean(state.activeReference),
      hasCameraError: Boolean(r.cameraError),
      isTimerRunning,
      isCameraScreen
    });
    deps.getFreePoseView()?.sync(ui.showFreePosePill);
    return ui;
  }

  /**
   * Синхронно скрывает `#cam-freepose-wrap` строго ДО 1-го тика таймера (`FT-21` / `AC-413`).
   * @param {import("../../core/types.js").AppState} state
   * @returns {boolean}
   */
  function armTimerHide(state) {
    if (isTimerRunning) return false;
    if (
      state.settings.timer > 0 &&
      state.runtime.cameraReady &&
      !state.runtime.cameraError &&
      !state.activeReference
    ) {
      isTimerRunning = true;
      countdownTicked = false;
      syncNoPoseUi(state);
      return true;
    }
    return false;
  }

  function disarmTimerHide() {
    isTimerRunning = false;
    countdownTicked = false;
    syncNoPoseUi(getState());
  }

  function handleClearPose() {
    AudioFX.resetProximityGate();
    deps.photoOverlay.hide();
    clearCanvasNow();
    clearActivePose();
    deps.onPoseCleared();
  }

  function notifyMissingRuVoice() {
    if (missingRuVoiceNotified) return;
    missingRuVoiceNotified = true;
    deps.showNotice(
      "Озвучка речи недоступна в этом браузере или не установлен русский TTS (включён звуковой сигнал)",
      "info"
    );
  }

  setSpeechUnavailableHandler(() => {
    const st = getState();
    if (st.currentScreen === "camera" && st.settings.voice) notifyMissingRuVoice();
  });

  return {
    clearCanvasNow,
    syncNoPoseUi,
    armTimerHide,
    disarmTimerHide,
    isTimerRunning: () => isTimerRunning,
    hasTimerCountdownStarted: () => countdownTicked,
    handleClearPose,
    notifyMissingRuVoice,
    /** @param {boolean} active */
    setTimerRunning(active) {
      const next = Boolean(active);
      countdownTicked = next;
      isTimerRunning = next;
    },
    reset() {
      isTimerRunning = false;
      countdownTicked = false;
    }
  };
}
