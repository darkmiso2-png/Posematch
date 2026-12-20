import { playHorizonWhisper } from "../../services/audioFxBasket2.js";
import { Haptics, isHapticsVibrationSupported } from "../../services/hapticsService.js";

const HORIZON_HAPTIC_COOLDOWN_MS = 450;

/**
 * Уровень горизонта `0°` (изумрудный сигнал `.is-level` + одиночный `Haptics.tick` / iOS whisper).
 * Вынесено из `cameraGuidesOverlay.js` (`pre-extract`) для удержания бюджета строк.
 */
export function createCameraHorizonOverlay() {
  const el = document.createElement("div");
  el.className = "cam-horizon";
  el.setAttribute("aria-hidden", "true");

  const tickLeft = document.createElement("span");
  tickLeft.className = "cam-horizon-tick";
  const centerEl = document.createElement("span");
  centerEl.className = "cam-horizon-center";
  const tickRight = document.createElement("span");
  tickRight.className = "cam-horizon-tick";
  el.append(tickLeft, centerEl, tickRight);

  let wasLevel = false;
  let lastLevelTickMs = 0;

  /** @param {boolean} visible */
  function setVisible(visible) {
    el.classList.toggle("is-on", Boolean(visible));
  }

  function resetVisual() {
    wasLevel = false;
    el.classList.remove("is-level");
    centerEl.style.transform = "rotate(0deg)";
  }

  /** @param {import("../../services/orientationService.js").OrientationReading} reading */
  function updateReading(reading) {
    const deg = Number.isFinite(reading.angleDeg) ? reading.angleDeg : 0;
    const visualDeg = Math.max(-45, Math.min(45, -deg));
    centerEl.style.transform = `rotate(${visualDeg.toFixed(1)}deg)`;
    el.classList.toggle("is-level", reading.isLevel);

    if (reading.isLevel && !wasLevel) {
      const now = Date.now();
      if (now - lastLevelTickMs >= HORIZON_HAPTIC_COOLDOWN_MS) {
        lastLevelTickMs = now;
        if (isHapticsVibrationSupported()) {
          Haptics.tick();
        } else {
          playHorizonWhisper(false);
        }
      }
    }
    wasLevel = reading.isLevel;
  }

  return { el, setVisible, resetVisual, updateReading };
}
