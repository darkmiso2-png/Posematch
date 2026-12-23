/**
 * Чистая DOM-free геометрия, метрики LOD и расчёт раскладки глаз/искр
 * маскота Pozy — Вариант D («Кнопка-Чиби», Tactile Optical Cabochon).
 */

/**
 * @typedef {"lg" | "sm" | "tab" | "mini" | "director" | "chip"} PozySquircleSize
 * @typedef {"idle" | "happy" | "wink" | "squint" | "puzzled"} PozyExpression
 * @typedef {"sleeping" | "blinking" | "happy" | "wink" | "squint" | "puzzled" | "idle"} VariantDEyeMode
 *
 * @typedef {Object} VariantDMetrics
 * @property {PozySquircleSize} sizeKey
 * @property {number} px
 * @property {boolean} isMicro
 * @property {boolean} isCompact
 * @property {boolean} isFull
 * @property {number} rimWidth
 * @property {number} eyeStroke
 * @property {number} earInnerOpacity
 *
 * @typedef {Object} VariantDPupilCoords
 * @property {number} cx
 * @property {number} g1x
 * @property {number} g2x
 * @property {number} rot
 *
 * @typedef {Object} VariantDEyeLayout
 * @property {VariantDMetrics} metrics
 * @property {VariantDEyeMode} eyeMode
 * @property {boolean} isSleepEffective
 * @property {number} eyeTx
 * @property {number} pupilPar
 * @property {number} noseTx
 * @property {number} cheekOpacity
 * @property {boolean} showPrimarySparkle
 * @property {boolean} showSecondarySparkle
 * @property {boolean} isWinkSparkle
 * @property {number} primarySparkleR
 * @property {number} secondarySparkleR
 * @property {VariantDPupilCoords} leftPupil
 * @property {VariantDPupilCoords} rightPupil
 */

export const VD_SILHOUETTE_PATH =
  "M 32 13.6 C 37.4 13.6 42.4 10.2 46.8 6.4 C 49.4 4.1 53.0 5.3 53.4 9.5 " +
  "C 53.8 13.5 53.3 17.6 53.8 21.8 C 55.6 25.4 56.6 29.8 56.6 34.8 " +
  "C 56.6 48.2 45.6 58.2 32 58.2 C 18.4 58.2 7.4 48.2 7.4 34.8 " +
  "C 7.4 29.8 8.4 25.4 10.2 21.8 C 10.7 17.6 10.2 13.5 10.6 9.5 " +
  "C 11.0 5.3 14.6 4.1 17.2 6.4 C 21.6 10.2 26.6 13.6 32 13.6 Z";

export const VD_INNER_BEVEL =
  "M 11.4 24.4 C 14.6 18.2 22.6 15.2 32 15.2 C 41.4 15.2 49.4 18.2 52.6 24.4";

export const VD_CABOCHON_DOME =
  "M 12.6 30.8 C 14.2 20.6 22.0 15.6 32 15.6 C 42.0 15.6 49.8 20.6 51.4 30.8 " +
  "C 46.4 25.0 39.8 22.8 32 22.8 C 24.2 22.8 17.6 25.0 12.6 30.8 Z";

export const VD_TOP_CATCHLIGHT =
  "M 10.7 11.6 C 11.1 5.9 14.5 4.6 17.2 6.4 C 21.6 10.2 26.6 13.6 32 13.6 " +
  "C 37.4 13.6 42.4 10.2 46.8 6.4 C 49.1 4.8 52.0 5.5 53.0 9.0";

export const VD_EAR_L =
  "M 21.2 14.8 C 18.8 12.1 16.3 9.7 14.8 8.9 C 13.3 8.2 12.6 9.6 12.9 12.1 " +
  "C 13.2 14.7 13.4 17.0 13.7 18.9 C 16.3 17.4 18.9 16.0 21.2 14.8 Z";

export const VD_EAR_R =
  "M 42.8 14.8 C 45.2 12.1 47.7 9.7 49.2 8.9 C 50.7 8.2 51.4 9.6 51.1 12.1 " +
  "C 50.8 14.7 50.6 17.0 50.3 18.9 C 47.7 17.4 45.1 16.0 42.8 14.8 Z";

export const VD_EYE_L =
  "M 16.4 33.8 C 18.0 30.6 24.5 30.5 26.7 35.6 C 27.0 38.4 23.4 40.3 20.1 39.8 " +
  "C 17.1 39.3 15.7 36.6 16.4 33.8 Z";

export const VD_EYE_R =
  "M 47.6 33.8 C 46.0 30.6 39.5 30.5 37.3 35.6 C 37.0 38.4 40.6 40.3 43.9 39.8 " +
  "C 46.9 39.3 48.3 36.6 47.6 33.8 Z";

export const VD_EYE_MINI_L =
  "M 19.6 35.7 C 19.6 32.7 21.2 31.5 23.1 31.6 C 25.1 31.7 26.4 33.3 26.4 35.8 " +
  "C 26.4 38.3 24.9 39.5 23.0 39.5 C 21.0 39.5 19.6 38.1 19.6 35.7 Z";

export const VD_EYE_MINI_R =
  "M 44.4 35.7 C 44.4 32.7 42.8 31.5 40.9 31.6 C 38.9 31.7 37.6 33.3 37.6 35.8 " +
  "C 37.6 38.3 39.1 39.5 41.0 39.5 C 43.0 39.5 44.4 38.1 44.4 35.7 Z";

export const VD_NOSE_PATH =
  "M 32 42.1 Q 32.7 42.9 33.8 43.5 Q 32.7 44.1 32 44.9 Q 31.3 44.1 30.2 43.5 Q 31.3 42.9 32 42.1 Z";

export const VD_EYE_PATHS = Object.freeze({
  sleepL: "M 16.8 35.2 Q 21.8 39.8 26.6 36.0",
  sleepR: "M 47.2 35.2 Q 42.2 39.8 37.4 36.0",
  blinkL: "M 16.8 35.8 Q 21.8 37.4 26.6 36.0",
  blinkR: "M 47.2 35.8 Q 42.2 37.4 37.4 36.0",
  happyL: "M 16.3 37.4 C 18.6 31.2 24.4 31.2 26.7 37.0",
  happyR: "M 47.7 37.4 C 45.4 31.2 39.6 31.2 37.3 37.0",
  winkL: "M 16.3 36.4 C 19.0 31.6 24.2 31.8 26.7 36.2",
  squintL: "M 16.5 36.2 Q 21.6 33.6 26.6 36.1",
  squintR: "M 47.5 36.2 Q 42.4 33.6 37.4 36.1",
  puzzledL: "M 16.6 36.4 Q 21.6 34.9 26.5 36.3",
  puzzledBrowR: "M 38.4 29.0 Q 42.6 27.0 46.6 29.3"
});

/** @type {Readonly<Record<PozySquircleSize, VariantDMetrics>>} */
const VARIANT_D_METRICS = Object.freeze({
  lg: Object.freeze({
    sizeKey: "lg",
    px: 76,
    isMicro: false,
    isCompact: false,
    isFull: true,
    rimWidth: 2.05,
    eyeStroke: 2.65,
    earInnerOpacity: 0.95
  }),
  sm: Object.freeze({
    sizeKey: "sm",
    px: 56,
    isMicro: false,
    isCompact: false,
    isFull: true,
    rimWidth: 2.2,
    eyeStroke: 2.65,
    earInnerOpacity: 0.95
  }),
  tab: Object.freeze({
    sizeKey: "tab",
    px: 52,
    isMicro: false,
    isCompact: false,
    isFull: true,
    rimWidth: 2.3,
    eyeStroke: 2.8,
    earInnerOpacity: 0.95
  }),
  mini: Object.freeze({
    sizeKey: "mini",
    px: 30,
    isMicro: false,
    isCompact: true,
    isFull: false,
    rimWidth: 2.85,
    eyeStroke: 3.25,
    earInnerOpacity: 0.44
  }),
  director: Object.freeze({
    sizeKey: "director",
    px: 24,
    isMicro: true,
    isCompact: true,
    isFull: false,
    rimWidth: 3.2,
    eyeStroke: 3.6,
    earInnerOpacity: 0.5
  }),
  chip: Object.freeze({
    sizeKey: "chip",
    px: 22,
    isMicro: true,
    isCompact: true,
    isFull: false,
    rimWidth: 3.4,
    eyeStroke: 3.8,
    earInnerOpacity: 0.5
  })
});

/**
 * Генерирует SVG-путь 4-лучевой оптической искры ✦ радиуса `r`.
 * @param {number} r
 * @returns {string}
 */
export function buildSparklePath(r) {
  const rad = Number(r.toFixed(2));
  const a = Number((r * 0.06).toFixed(2));
  const b = Number((r * 0.22).toFixed(2));
  return `M 0 ${-rad} C ${a} ${-b} ${b} ${-a} ${rad} 0 C ${b} ${a} ${a} ${b} 0 ${rad} C ${-a} ${b} ${-b} ${a} ${-rad} 0 C ${-b} ${-a} ${-a} ${-b} 0 ${-rad} Z`;
}

/**
 * Возвращает метрики и уровень детализации (LOD) Варианта D по размеру слота.
 * Неизвестный размер безопасно откатывается к `"lg"`.
 * @param {PozySquircleSize | string | null | undefined} size
 * @returns {VariantDMetrics}
 */
export function resolveVariantDMetrics(size) {
  if (typeof size === "string" && Object.prototype.hasOwnProperty.call(VARIANT_D_METRICS, size)) {
    return VARIANT_D_METRICS[/** @type {PozySquircleSize} */ (size)];
  }
  return VARIANT_D_METRICS.lg;
}

/**
 * Вычисляет раскладку глаз, параллакс зрачков/носика, прозрачность румянца и видимость искр.
 * @param {{
 *   size?: PozySquircleSize | string,
 *   expr?: PozyExpression,
 *   isSleep?: boolean,
 *   blinking?: boolean,
 *   eyeShiftX?: number
 * }} [input]
 * @returns {VariantDEyeLayout}
 */
export function computeVariantDEyeLayout(input = {}) {
  const metrics = resolveVariantDMetrics(input.size);
  const expr = input.expr || "idle";
  const isSleepEffective = Boolean(input.isSleep) && expr !== "happy";
  /** @type {VariantDEyeMode} */
  const eyeMode = isSleepEffective
    ? "sleeping"
    : expr === "idle" && Boolean(input.blinking)
      ? "blinking"
      : expr;

  const rawShift =
    typeof input.eyeShiftX === "number" && Number.isFinite(input.eyeShiftX) ? input.eyeShiftX : 0;
  const shift = isSleepEffective ? 0 : Math.max(-2.8, Math.min(2.8, rawShift));
  const eyeTx = metrics.isCompact
    ? Number(Math.max(-1.8, Math.min(1.8, shift * 0.85)).toFixed(4))
    : Number(shift.toFixed(4));
  const pupilPar = metrics.isFull ? Number((shift * 0.28).toFixed(4)) : 0;
  const noseTx = metrics.isFull ? Number((shift * 0.4).toFixed(4)) : 0;
  const cheekOpacity =
    eyeMode === "happy" || eyeMode === "wink" ? 0.28 : isSleepEffective ? 0.1 : 0.16;

  const showPrimarySparkle = eyeMode === "happy" || (metrics.isFull && eyeMode === "wink");
  const showSecondarySparkle = metrics.isFull && eyeMode === "happy";
  const isWinkSparkle = metrics.isFull && eyeMode === "wink";
  const primarySparkleR = metrics.isCompact ? 6.4 : isWinkSparkle ? 5.9 : 5.4;

  return {
    metrics,
    eyeMode,
    isSleepEffective,
    eyeTx,
    pupilPar,
    noseTx,
    cheekOpacity,
    showPrimarySparkle,
    showSecondarySparkle,
    isWinkSparkle,
    primarySparkleR,
    secondarySparkleR: 3.4,
    leftPupil: {
      cx: Number((21.55 + pupilPar).toFixed(2)),
      g1x: Number((20.2 + pupilPar * 0.7).toFixed(2)),
      g2x: Number((23.1 + pupilPar * 0.5).toFixed(2)),
      rot: -5
    },
    rightPupil: {
      cx: Number((42.45 + pupilPar).toFixed(2)),
      g1x: Number((41.1 + pupilPar * 0.7).toFixed(2)),
      g2x: Number((44.0 + pupilPar * 0.5).toFixed(2)),
      rot: 5
    }
  };
}
