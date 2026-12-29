/**
 * @typedef {Object} CameraNoPoseUiInput
 * @property {boolean} hasPose
 * @property {boolean} hasCameraError
 * @property {boolean} isTimerRunning
 * @property {boolean} [noPoseDismissed]
 * @property {boolean} isCameraScreen
 *
 * @typedef {Object} CameraNoPoseUiState
 * @property {boolean} showDock
 * @property {boolean} showNoPoseCard
 * @property {boolean} showFreePosePill
 */

/**
 * Вычисляет видимость морфинг-дока и панели быстрого выбора позы для открытого видоискателя (FT-15, FT-21).
 * Центральная карточка «Поза не выбрана» отключена (`showNoPoseCard: false`), видоискатель всегда открыт.
 * @param {CameraNoPoseUiInput} input
 * @returns {CameraNoPoseUiState}
 */
export function resolveCameraNoPoseUiState(input) {
  const hasPose = Boolean(input.hasPose);
  const hasCameraError = Boolean(input.hasCameraError);
  const isTimerRunning = Boolean(input.isTimerRunning);
  const isCameraScreen = Boolean(input.isCameraScreen);

  const showDock = hasPose && !hasCameraError;
  const showNoPoseCard = false;
  const showFreePosePill = isCameraScreen && !hasPose && !hasCameraError && !isTimerRunning;

  return { showDock, showNoPoseCard, showFreePosePill };
}

/**
 * Совместимый предикат сброса состояния без позы при выборе эталона или уходе с экрана Камеры.
 * @param {{ hasPose: boolean, isCameraScreen: boolean }} input
 * @returns {boolean}
 */
export function shouldResetNoPoseDismissed(input) {
  return Boolean(input.hasPose) || !input.isCameraScreen;
}
