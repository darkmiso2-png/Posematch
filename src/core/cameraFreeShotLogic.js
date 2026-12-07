/**
 * @typedef {Object} CameraNoPoseUiInput
 * @property {boolean} hasPose
 * @property {boolean} hasCameraError
 * @property {boolean} isRecordingPose
 * @property {boolean} isTimerRunning
 * @property {boolean} noPoseDismissed
 * @property {boolean} isCameraScreen
 *
 * @typedef {Object} CameraNoPoseUiState
 * @property {boolean} showDock
 * @property {boolean} showNoPoseCard
 * @property {boolean} showFreePosePill
 */

/**
 * Вычисляет видимость морфинг-дока, карточки «Поза не выбрана» и пилюли «+ Выбрать позу».
 * Пока !hasPose, морфинг-док полностью скрыт, чтобы не перекрывать карточку.
 * @param {CameraNoPoseUiInput} input
 * @returns {CameraNoPoseUiState}
 */
export function resolveCameraNoPoseUiState(input) {
  const hasPose = Boolean(input.hasPose);
  const hasCameraError = Boolean(input.hasCameraError);
  const isRecordingPose = Boolean(input.isRecordingPose);
  const isTimerRunning = Boolean(input.isTimerRunning);
  const noPoseDismissed = Boolean(input.noPoseDismissed);
  const isCameraScreen = Boolean(input.isCameraScreen);

  const showDock = hasPose && !hasCameraError;
  const canShowNoPose = isCameraScreen && !hasPose && !hasCameraError && !isRecordingPose;
  const showNoPoseCard = canShowNoPose && !isTimerRunning && !noPoseDismissed;
  const showFreePosePill = canShowNoPose && noPoseDismissed;

  return { showDock, showNoPoseCard, showFreePosePill };
}

/**
 * Определяет, нужно ли сбрасывать эфемерный флаг скрытия карточки «Поза не выбрана».
 * Сбрасывается при выборе активной позы или при уходе с экрана Камеры.
 * @param {{ hasPose: boolean, isCameraScreen: boolean }} input
 * @returns {boolean}
 */
export function shouldResetNoPoseDismissed(input) {
  return Boolean(input.hasPose) || !input.isCameraScreen;
}
