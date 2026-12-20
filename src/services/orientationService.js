/**
 * Сервис датчика горизонта и вертикального наклона камеры (DeviceOrientationEvent):
 * циклическое EMA для крена (`angleDeg`), линейное EMA для вращательно-инвариантного
 * наклона (`pitchDeg`), гистерезис 0° и безопасный iOS-контракт разрешений.
 */

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const LEVEL_ENTER_DEG = 1.5;
const LEVEL_EXIT_DEG = 2.2;
const DEFAULT_EMA_ALPHA = 0.24;

/**
 * @typedef {"unknown" | "prompt" | "granted" | "denied" | "unsupported"} OrientationPermissionState
 * @typedef {{ angleDeg: number, pitchDeg: number, isLevel: boolean, hasData: boolean }} HorizonReading
 * @typedef {HorizonReading} OrientationReading
 */

/** @type {unknown} */
let trackedCtor = null;
/** @type {OrientationPermissionState} */
let cachedPerm = "unknown";

/** @returns {{ requestPermission?: () => Promise<string> } | null} */
function readCtor() {
  if (typeof window === "undefined") return null;
  const ctor = /** @type {{ requestPermission?: () => Promise<string> } | undefined} */ (
    /** @type {unknown} */ (window.DeviceOrientationEvent)
  );
  if (ctor !== trackedCtor) {
    trackedCtor = ctor || null;
    cachedPerm = "unknown";
  }
  return ctor || null;
}

/** Нормализует угол в диапазон [-180, 180]. @param {number} deg @returns {number} */
export function normalizeAngle180(deg) {
  if (!Number.isFinite(deg)) return 0;
  let a = ((((deg + 180) % 360) + 360) % 360) - 180;
  if (a === -180) a = 180;
  return a;
}

/** Возвращает текущий угол ориентации экрана (0 | 90 | 180 | 270). @returns {number} */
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

/** Вычисляет угол крена экрана [-180..180] из (beta, gamma) и угла экрана. @param {number} beta @param {number} gamma @param {number} [screenAngle] @returns {number} */
export function computeHorizonRollDeg(beta, gamma, screenAngle = 0) {
  const angle = (((Math.round(screenAngle / 90) * 90) % 360) + 360) % 360;
  const b = beta * DEG2RAD;
  const g = gamma * DEG2RAD;

  const uz = Math.abs(Math.cos(b) * Math.cos(g));
  if (uz > 0.95) {
    if (angle === 90) return normalizeAngle180(beta);
    if (angle === 180) return normalizeAngle180(-gamma);
    if (angle === 270) return normalizeAngle180(-beta);
    return normalizeAngle180(gamma);
  }
  if (angle === 0 && Math.abs(Math.cos(b)) < 0.02 && Math.abs(gamma) < 85) {
    return normalizeAngle180(gamma);
  }

  const ux = -Math.sin(g) * Math.cos(b);
  const uy = Math.sin(b);
  let [sx, sy] = [ux, uy];
  if (angle === 90) [sx, sy] = [-uy, ux];
  else if (angle === 180) [sx, sy] = [-ux, -uy];
  else if (angle === 270) [sx, sy] = [uy, -ux];

  return normalizeAngle180(-Math.atan2(sx, sy) * RAD2DEG);
}

/** Вращательно-инвариантный вертикальный наклон камеры [-90..90] (`NaN`-безопасен). @param {number} beta @param {number} gamma @returns {number} */
export function computeCameraPitchDeg(beta, gamma) {
  if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return 0;
  const uz = Math.max(-1, Math.min(1, Math.cos(beta * DEG2RAD) * Math.cos(gamma * DEG2RAD)));
  const deg = Math.asin(uz) * RAD2DEG;
  return Object.is(deg, -0) || Math.abs(deg) < 1e-9 ? 0 : deg;
}

/** Возвращает состояние разрешения датчика ориентации. @returns {OrientationPermissionState} */
export function getOrientationPermissionState() {
  const ctor = readCtor();
  if (!ctor) return "unsupported";
  if (typeof ctor.requestPermission !== "function") return "granted";
  return cachedPerm === "granted" || cachedPerm === "denied" ? cachedPerm : "prompt";
}

/** Возвращает true, если iOS 13+ требует явного разрешения по клику пользователя. @returns {boolean} */
export function needsOrientationPermission() {
  const st = getOrientationPermissionState();
  return st === "prompt" || st === "denied";
}

/** Сбрасывает кэшированное состояние разрешения (для тестов). */
export function resetOrientationPermissionState() {
  trackedCtor = null;
  cachedPerm = "unknown";
}

/** Безопасный запрос разрешения DeviceOrientationEvent для iOS 13+. @returns {Promise<boolean>} */
export async function requestOrientationPermission() {
  const ctor = readCtor();
  if (!ctor) {
    cachedPerm = "unsupported";
    return false;
  }
  if (typeof ctor.requestPermission !== "function") {
    cachedPerm = "granted";
    return true;
  }
  try {
    const granted = (await ctor.requestPermission()) === "granted";
    cachedPerm = granted ? "granted" : "denied";
    return granted;
  } catch {
    cachedPerm = "denied";
    return false;
  }
}

/**
 * Создаёт контроллер подписки на датчик горизонта и наклона с EMA-сглаживанием.
 * @param {{ onChange: (reading: OrientationReading) => void, emaAlpha?: number, getScreenAngle?: () => number }} options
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
  let smoothedPitchDeg = 0;
  let isLevel = false;

  /** @param {Event} rawEvent */
  const handleOrientation = (rawEvent) => {
    if (!active) return;
    const e = /** @type {DeviceOrientationEvent} */ (rawEvent);
    if (typeof e.beta !== "number" || typeof e.gamma !== "number") return;
    if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;

    const rawDeg = computeHorizonRollDeg(e.beta, e.gamma, getScreenAngle());
    const rawPitch = computeCameraPitchDeg(e.beta, e.gamma);
    if (!initialized) {
      initialized = true;
      smoothedDeg = rawDeg;
      smoothedPitchDeg = rawPitch;
    } else {
      const delta = normalizeAngle180(rawDeg - smoothedDeg);
      smoothedDeg = normalizeAngle180(smoothedDeg + delta * alpha);
      smoothedPitchDeg = Math.max(
        -90,
        Math.min(90, smoothedPitchDeg + (rawPitch - smoothedPitchDeg) * alpha)
      );
    }

    const absDeg = Math.abs(smoothedDeg);
    if (isLevel) {
      if (absDeg > LEVEL_EXIT_DEG) isLevel = false;
    } else if (absDeg <= LEVEL_ENTER_DEG) {
      isLevel = true;
    }

    options.onChange({
      angleDeg: smoothedDeg,
      pitchDeg: smoothedPitchDeg,
      isLevel,
      hasData: true
    });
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
    [active, initialized, smoothedDeg, smoothedPitchDeg, isLevel] = [true, false, 0, 0, false];
    window.addEventListener("deviceorientation", handleOrientation, { passive: true });
  }

  function stop() {
    if (!active) return;
    [active, initialized, smoothedDeg, smoothedPitchDeg, isLevel] = [false, false, 0, 0, false];
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("deviceorientation", handleOrientation);
    }
  }

  return { start, stop, isActive: () => active };
}
