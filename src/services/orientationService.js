/**
 * Сервис датчика горизонта (DeviceOrientationEvent) с учётом ориентации экрана,
 * циклическим EMA-сглаживанием (без скачков на ±180°), защитой от gimbal lock
 * при вертикальном удержании (beta ≈ 90°), гистерезисом 0° и тихим fallback.
 */

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const LEVEL_ENTER_DEG = 1.5;
const LEVEL_EXIT_DEG = 2.2;
const DEFAULT_EMA_ALPHA = 0.24;

/**
 * @typedef {Object} HorizonReading
 * @property {number} angleDeg - Сглаженный угол крена в градусах [-180..180]
 * @property {boolean} isLevel - true строго при ровном горизонте (~0° с гистерезисом)
 * @property {boolean} hasData - true, если получены валидные данные от сенсора
 */

/**
 * Нормализует угол в диапазон [-180, 180].
 * @param {number} deg
 * @returns {number}
 */
export function normalizeAngle180(deg) {
  if (!Number.isFinite(deg)) return 0;
  let a = ((((deg + 180) % 360) + 360) % 360) - 180;
  if (a === -180) a = 180;
  return a;
}

/**
 * Возвращает текущий угол ориентации экрана (0 | 90 | 180 | 270).
 * @returns {number}
 */
function readScreenOrientationAngle() {
  if (typeof window === "undefined") return 0;
  const raw =
    typeof window.screen?.orientation?.angle === "number"
      ? window.screen.orientation.angle
      : typeof (/** @type {{ orientation?: number }} */ (window).orientation) === "number"
        ? /** @type {{ orientation?: number }} */ (window).orientation || 0
        : 0;
  return (((Math.round(raw / 90) * 90) % 360) + 360) % 360;
}

/**
 * Вычисляет угол крена экрана в градусах [-180..180] из (beta, gamma) и угла экрана.
 * Устойчив к вертикальному удержанию телефона (beta ≈ 90°) и переходу через полюс.
 * @param {number} beta
 * @param {number} gamma
 * @param {number} [screenAngle]
 * @returns {number}
 */
export function computeHorizonRollDeg(beta, gamma, screenAngle = 0) {
  const angle = (((Math.round(screenAngle / 90) * 90) % 360) + 360) % 360;
  const b = beta * DEG2RAD;
  const g = gamma * DEG2RAD;

  // Устройство лежит почти горизонтально (гравитация вдоль оси Z)
  const uz = Math.abs(Math.cos(b) * Math.cos(g));
  if (uz > 0.95) {
    if (angle === 90) return normalizeAngle180(beta);
    if (angle === 180) return normalizeAngle180(-gamma);
    if (angle === 270) return normalizeAngle180(-beta);
    return normalizeAngle180(gamma);
  }

  // Точно вертикальный синтетический вход (beta ≈ 90°, |gamma| < 85°)
  if (angle === 0 && Math.abs(Math.cos(b)) < 0.02 && Math.abs(gamma) < 85) {
    return normalizeAngle180(gamma);
  }

  // Проекция мирового вектора «вверх» на плоскость экрана (без зависимости от alpha)
  const ux = -Math.sin(g) * Math.cos(b);
  const uy = Math.sin(b);

  let sx = ux;
  let sy = uy;
  if (angle === 90) {
    sx = -uy;
    sy = ux;
  } else if (angle === 180) {
    sx = -ux;
    sy = -uy;
  } else if (angle === 270) {
    sx = uy;
    sy = -ux;
  }

  return normalizeAngle180(-Math.atan2(sx, sy) * RAD2DEG);
}

/**
 * Безопасный запрос разрешения DeviceOrientationEvent для iOS 13+.
 * При вызове вне user gesture или при отсутствии API возвращает false без ошибок.
 * @returns {Promise<boolean>}
 */
export async function requestOrientationPermission() {
  if (typeof window === "undefined") return false;
  const ctor = /** @type {{ requestPermission?: () => Promise<string> } | undefined} */ (
    /** @type {unknown} */ (window.DeviceOrientationEvent)
  );
  if (!ctor) return false;
  if (typeof ctor.requestPermission !== "function") return true;
  try {
    const res = await ctor.requestPermission();
    return res === "granted";
  } catch {
    return false;
  }
}

/**
 * Создаёт контроллер подписки на датчик горизонта с EMA-сглаживанием и гистерезисом 0°.
 * @param {{
 *   onChange: (reading: HorizonReading) => void,
 *   emaAlpha?: number,
 *   getScreenAngle?: () => number
 * }} options
 */
export function createOrientationService(options) {
  const alpha =
    typeof options.emaAlpha === "number" && options.emaAlpha > 0 && options.emaAlpha <= 1
      ? options.emaAlpha
      : DEFAULT_EMA_ALPHA;
  const getScreenAngle = options.getScreenAngle || readScreenOrientationAngle;

  let active = false;
  let initialized = false;
  let smoothedDeg = 0;
  let isLevel = false;

  /** @param {Event} rawEvent */
  const handleOrientation = (rawEvent) => {
    if (!active) return;
    const e = /** @type {DeviceOrientationEvent} */ (rawEvent);
    if (typeof e.beta !== "number" || typeof e.gamma !== "number") return;
    if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;

    const rawDeg = computeHorizonRollDeg(e.beta, e.gamma, getScreenAngle());
    if (!initialized) {
      initialized = true;
      smoothedDeg = rawDeg;
    } else {
      const delta = normalizeAngle180(rawDeg - smoothedDeg);
      smoothedDeg = normalizeAngle180(smoothedDeg + delta * alpha);
    }

    const absDeg = Math.abs(smoothedDeg);
    if (isLevel) {
      if (absDeg > LEVEL_EXIT_DEG) isLevel = false;
    } else if (absDeg <= LEVEL_ENTER_DEG) {
      isLevel = true;
    }

    options.onChange({ angleDeg: smoothedDeg, isLevel, hasData: true });
  };

  function start() {
    if (active) return;
    if (
      typeof window === "undefined" ||
      typeof window.addEventListener !== "function" ||
      !("DeviceOrientationEvent" in window)
    ) {
      return;
    }
    active = true;
    initialized = false;
    smoothedDeg = 0;
    isLevel = false;
    window.addEventListener("deviceorientation", handleOrientation, { passive: true });
  }

  function stop() {
    if (!active) return;
    active = false;
    initialized = false;
    smoothedDeg = 0;
    isLevel = false;
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("deviceorientation", handleOrientation);
    }
  }

  return {
    start,
    stop,
    isActive: () => active
  };
}
