/**
 * DOM-free расчёт геометрии `viewBox` (`contain` / `xMidYMid meet`) и координат суставов для X-Ray скелета Галереи.
 */

const XRAY_W = 300;
const XRAY_H = 400;
export const DEFAULT_XRAY_ASPECT = XRAY_W / XRAY_H;

/**
 * Вычисляет размеры `viewBox` X-Ray SVG под реальный аспект фото для режима `contain` (`xMidYMid meet`).
 * Возвращает `{ vw, vh }` с пропорцией `vw / vh ≈ photoAspect` в окне `(0.1, 10)`
 * и fallback `300×400` (`0.75`) для невалидных значений.
 * @param {number} [photoAspect]
 * @returns {{ vw: number, vh: number }}
 */
export function resolveXrayViewBoxSize(photoAspect = DEFAULT_XRAY_ASPECT) {
  const aspect =
    Number.isFinite(photoAspect) && photoAspect > 0.1 && photoAspect < 10
      ? photoAspect
      : DEFAULT_XRAY_ASPECT;
  return aspect >= DEFAULT_XRAY_ASPECT
    ? { vw: +(XRAY_H * aspect).toFixed(1), vh: XRAY_H }
    : { vw: XRAY_W, vh: +(XRAY_W / aspect).toFixed(1) };
}

/**
 * Мапит нормализованную точку `[0..1]` сустава в координаты `viewBox`.
 * @param {import("./types.js").JointPoint | null | undefined} pt
 * @param {{ vw: number, vh: number }} vb
 * @returns {{ x: number, y: number }}
 */
export function mapNormalizedPointToXray(pt, vb) {
  const nx = pt && Number.isFinite(pt.x) ? pt.x : 0.5;
  const ny = pt && Number.isFinite(pt.y) ? pt.y : 0.5;
  return {
    x: +(nx * vb.vw).toFixed(1),
    y: +(ny * vb.vh).toFixed(1)
  };
}
