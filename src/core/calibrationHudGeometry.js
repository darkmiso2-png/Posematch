/**
 * DOM-free расчёт горизонтальных отступов верхней HUD-строки Калибровки (`.calib-hud-top`),
 * чтобы плавающие чипы кадрирования и ракурса выравнивались строго по фото (вкл. `375×667 SE`).
 */

const DEFAULT_FALLBACK_INSET_PX = 10;
const PHOTO_INNER_PAD_PX = 8;

/**
 * Вычисляет безопасные отступы `leftPx` / `rightPx` для `.calib-hud-top` относительно `.calib-stage`.
 * Использует не-зумированную layout-геометрию `#calib-canvas` (`offsetLeft` / `offsetWidth`).
 * @param {{
 *   stageWidth: number,
 *   stageHeight: number,
 *   canvasLeft: number,
 *   canvasWidth: number,
 *   minHudWidth?: number
 * }} input
 * @returns {{ leftPx: number, rightPx: number }}
 */
export function computeCalibrationHudInsets(input) {
  const sw = Number(input?.stageWidth);
  const sh = Number(input?.stageHeight);
  const cl = Number(input?.canvasLeft);
  const cw = Number(input?.canvasWidth);
  const minHudWidth =
    typeof input?.minHudWidth === "number" && Number.isFinite(input.minHudWidth)
      ? Math.max(120, input.minHudWidth)
      : 210;

  if (
    !Number.isFinite(sw) ||
    !Number.isFinite(sh) ||
    !Number.isFinite(cl) ||
    !Number.isFinite(cw) ||
    sw <= 0 ||
    sh <= 0 ||
    cw <= 0
  ) {
    return { leftPx: DEFAULT_FALLBACK_INSET_PX, rightPx: DEFAULT_FALLBACK_INSET_PX };
  }

  const rawLeft = Math.max(DEFAULT_FALLBACK_INSET_PX, Math.round(cl + PHOTO_INNER_PAD_PX));
  const rawRight = Math.max(
    DEFAULT_FALLBACK_INSET_PX,
    Math.round(sw - (cl + cw) + PHOTO_INNER_PAD_PX)
  );
  const maxEach = Math.max(DEFAULT_FALLBACK_INSET_PX, Math.floor((sw - minHudWidth) / 2));

  return {
    leftPx: Math.min(rawLeft, maxEach),
    rightPx: Math.min(rawRight, maxEach)
  };
}
