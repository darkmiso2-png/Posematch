import { AudioFX } from "./audioFx.js";

const APERTURE_SNAP_DEBOUNCE_MS = 50;
const ERROR_THUD_DEBOUNCE_MS = 120;

let lastSnapAtMs = 0;
let lastErrorThudAtMs = 0;

/** @returns {number} */
function nowWallMs() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/**
 * Короткий приглушённый сигнал ошибки лимитов/формата/квоты (`D5 -> C5`, 55–65 мс, debounce 120 мс).
 * При `AudioFX.audioFxEnabled === false` создаёт ровно 0 голосов.
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playErrorThud(fromGesture = true) {
  if (!AudioFX.audioFxEnabled) return;
  const nowWall = nowWallMs();
  if (nowWall - lastErrorThudAtMs < ERROR_THUD_DEBOUNCE_MS) return;
  lastErrorThudAtMs = nowWall;

  const engine = AudioFX.engine;
  engine.withContext(fromGesture, (ctx) => {
    const t = engine.now(ctx);
    if (AudioFX.soundProfile === "studio") {
      engine.playHighPassedBurst(ctx, t, 0.016, 1100, 1.5, 420, 0.16);
      engine.playTone(ctx, t, 587.33, 0.055, 0.095, "sine", 523.25, 0.002);
    } else {
      engine.playTone(ctx, t, 587.33, 0.064, 0.1, "sine", 523.25, 0.002);
    }
  });
}

/**
 * Короткий оптический щелчок привязки углов/швов и смены сетки Pre-Crop (`C6 1046.5 Hz`, debounce 50 мс).
 * При `AudioFX.audioFxEnabled === false` создаёт ровно 0 голосов.
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playApertureSnap(fromGesture = true) {
  if (!AudioFX.audioFxEnabled) return;
  const nowWall = nowWallMs();
  if (nowWall - lastSnapAtMs < APERTURE_SNAP_DEBOUNCE_MS) return;
  lastSnapAtMs = nowWall;

  const engine = AudioFX.engine;
  engine.withContext(fromGesture, (ctx) => {
    const t = engine.now(ctx);
    if (AudioFX.soundProfile === "studio") {
      engine.playHighPassedBurst(ctx, t, 0.012, 2800, 2.0, 1200, 0.2);
      engine.playTone(ctx, t, 1046.5, 0.022, 0.08, "triangle", null, 0.001);
    } else {
      engine.playTone(ctx, t, 1046.5, 0.028, 0.09, "sine", 1318.5, 0.0015);
    }
  });
}

/**
 * Мягкая искра авто-раздвижки слипшихся точек (`G5 -> C6`, 90 мс) строго после свежего пользовательского импорта.
 * При `fromGesture === false` срабатывает только при уже активном `AudioContext.state === "running"` (без unlock/resume).
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playUnclumpSpark(fromGesture = false) {
  if (!AudioFX.audioFxEnabled) return;
  const engine = AudioFX.engine;
  if (!fromGesture && engine.ctx?.state !== "running") return;

  engine.withContext(fromGesture, (ctx) => {
    const t = engine.now(ctx);
    if (AudioFX.soundProfile === "studio") {
      engine.playTone(ctx, t, 783.99, 0.04, 0.085, "sine", null, 0.0015);
      engine.playTone(ctx, t + 0.036, 1046.5, 0.055, 0.09, "sine", null, 0.0015);
    } else {
      engine.playTone(ctx, t, 783.99, 0.068, 0.08, "sine", null, 0.002);
      engine.playTone(ctx, t + 0.036, 1046.5, 0.085, 0.085, "triangle", null, 0.002);
    }
  });
}
