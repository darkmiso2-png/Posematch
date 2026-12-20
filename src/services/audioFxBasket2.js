import { AudioFX } from "./audioFx.js";

/**
 * Такт мотор-привода серии Burst (`0 | 1 | 2` -> `tik-tik-TAK!`).
 * Контрактная заглушка Pre-Echelon; финальный синтез реализуется в треке `@audio-haptics`.
 * @param {number} [stepIndex] - 0-based индекс кадра серии (0 | 1 | 2)
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playBurstTick(stepIndex = 0, fromGesture = false) {
  if (!AudioFX.audioFxEnabled) return;
  if (!fromGesture && AudioFX.engine.ctx?.state !== "running") return;
  void stepIndex;
}

/**
 * Фирменный короткий перелив 1-тап Пози-наставника (debounce 80ms).
 * Контрактная заглушка Pre-Echelon; финальный синтез реализуется в треке `@audio-haptics`.
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playMentorTip(fromGesture = true) {
  if (!AudioFX.audioFxEnabled) return;
  if (!fromGesture && AudioFX.engine.ctx?.state !== "running") return;
}

/**
 * Ультра-тихий 18ms шёпот уровня горизонта `0°` для iOS / устройств без вибрации (cooldown 450ms).
 * Контрактная заглушка Pre-Echelon; финальный синтез реализуется в треке `@audio-haptics`.
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playHorizonWhisper(fromGesture = false) {
  if (!AudioFX.audioFxEnabled) return;
  if (!fromGesture && AudioFX.engine.ctx?.state !== "running") return;
}
