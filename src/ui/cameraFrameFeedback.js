import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";

/**
 * Контроллер тактильного и звукового отклика покадрового анализа (`Haptics.focusLock` + `AudioFX.proximityPing`).
 * Вынесено из `cameraFrameProcessor.js` (`pre-extract`) для удержания бюджета строк.
 */
export function createCameraFrameFeedback() {
  let wasFocusLocked = false;

  /** @param {boolean} [resetProximity] */
  function reset(resetProximity = false) {
    wasFocusLocked = false;
    if (resetProximity) AudioFX.resetProximityGate();
  }

  /**
   * @param {{
   *   suppressFeedback: boolean,
   *   score: number,
   *   threshold: number,
   *   parktronic: boolean,
   *   shouldPingProximity: boolean
   * }} input
   */
  function applyFrameFeedback(input) {
    if (input.suppressFeedback) {
      wasFocusLocked = false;
      AudioFX.resetProximityGate();
      return;
    }
    const lockThr = input.threshold || 80;
    if (!wasFocusLocked && input.score >= lockThr) {
      wasFocusLocked = true;
      Haptics.focusLock();
    } else if (wasFocusLocked && input.score < lockThr - 5) {
      wasFocusLocked = false;
    }
    if (input.shouldPingProximity) {
      AudioFX.proximityPing(input.score, input.threshold, input.parktronic, false);
    }
  }

  return { reset, applyFrameFeedback };
}
