import {
  resolveCameraNoPoseUiState,
  shouldResetNoPoseDismissed
} from "../../core/cameraFreeShotLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { setSpeechUnavailableHandler } from "../../services/audioVoiceService.js";
import { clearActivePose, getState } from "../../state/store.js";

/**
 * Координатор noPose/свободной съёмки, очистки позы и речевых уведомлений экрана Камеры (`pre-extract` Wave 2).
 * @param {{
 *   overlayCanvas: HTMLCanvasElement,
 *   photoOverlay: ReturnType<import("../cameraPhotoOverlay.js").createCameraPhotoOverlay>,
 *   showNotice: (text: string, tone?: "info" | "error" | "success") => void,
 *   getNoPoseCard: () => ReturnType<import("./cameraNoPoseCard.js").mountCameraNoPoseCard> | null,
 *   getFreePoseView: () => ReturnType<import("./cameraFreeShotView.js").mountCameraFreeShotView> | null,
 *   onPoseCleared: () => void
 * }} deps
 */
export function createCameraScreenActions(deps) {
  let noPoseDismissed = false;
  let isTimerRunning = false;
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
      noPoseDismissed,
      isCameraScreen
    });
    deps.getNoPoseCard()?.sync({ show: ui.showNoPoseCard, isCameraScreen });
    deps.getFreePoseView()?.sync(ui.showFreePosePill);
    return ui;
  }

  /** @param {import("../../core/types.js").AppState} state */
  function maybeResetNoPose(state) {
    if (
      shouldResetNoPoseDismissed({
        hasPose: Boolean(state.activeReference),
        isCameraScreen: state.currentScreen === "camera"
      })
    ) {
      noPoseDismissed = false;
    }
  }

  function dismissNoPose() {
    noPoseDismissed = true;
    syncNoPoseUi(getState());
  }

  function handleClearPose() {
    noPoseDismissed = true;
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
    if (getState().settings.voice) notifyMissingRuVoice();
  });

  return {
    clearCanvasNow,
    syncNoPoseUi,
    maybeResetNoPose,
    dismissNoPose,
    handleClearPose,
    notifyMissingRuVoice,
    /** @param {boolean} active */
    setTimerRunning(active) {
      isTimerRunning = active;
    },
    reset() {
      noPoseDismissed = false;
      isTimerRunning = false;
    }
  };
}
