import { AudioFX } from "./audioFx.js";

const APERTURE_SNAP_DEBOUNCE_MS = 50;
const ERROR_THUD_DEBOUNCE_MS = 120;
const PITCH_LOCK_DEBOUNCE_MS = 180;
const BURST_BEST_DEBOUNCE_MS = 300;
const PLAYLIST_STEP_DEBOUNCE_MS = 250;
const PLAYLIST_DONE_DEBOUNCE_MS = 500;
const ANCHOR_PIN_DEBOUNCE_MS = 80;
const XRAY_FOCUS_DEBOUNCE_MS = 60;

let lastSnapAtMs = -Infinity;
let lastErrorThudAtMs = -Infinity;
let lastPitchLockAtMs = -Infinity;
let lastBurstBestAtMs = -Infinity;
let lastPlaylistStepAtMs = -Infinity;
let lastPlaylistDoneAtMs = -Infinity;
let lastAnchorPinAtMs = -Infinity;
let lastXrayFocusAtMs = -Infinity;
let lastUnclumpSparkAtMs = -Infinity;

/** @returns {number} */
function nowWallMs() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/**
 * Возвращает `true`, если `playUnclumpSpark` звучала в течение последних `windowMs` мс.
 * @param {number} [windowMs]
 * @returns {boolean}
 */
export function wasUnclumpSparkRecent(windowMs = 150) {
  const elapsed = nowWallMs() - lastUnclumpSparkAtMs;
  return elapsed >= 0 && elapsed <= windowMs;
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
    lastUnclumpSparkAtMs = nowWallMs();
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

/**
 * Попадание в целевой угол наклона камеры (`[2.7]`, `A5 -> C6`, 48–55 мс, debounce 180 мс).
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playPitchLockPing(fromGesture = false) {
  if (!AudioFX.audioFxEnabled) return;
  const engine = AudioFX.engine;
  if (!fromGesture && engine.ctx?.state !== "running") return;
  const nowWall = nowWallMs();
  if (nowWall - lastPitchLockAtMs < PITCH_LOCK_DEBOUNCE_MS) return;
  lastPitchLockAtMs = nowWall;

  engine.withContext(fromGesture, (ctx) => {
    const t = engine.now(ctx);
    if (AudioFX.soundProfile === "studio") {
      engine.playTone(ctx, t, 880, 0.024, 0.075, "sine", null, 0.0015);
      engine.playTone(ctx, t + 0.022, 1046.5, 0.032, 0.08, "sine", null, 0.0015);
    } else {
      engine.playTone(ctx, t, 880, 0.026, 0.075, "sine", null, 0.002);
      engine.playTone(ctx, t + 0.024, 1046.5, 0.031, 0.085, "triangle", null, 0.002);
    }
  });
}

/**
 * Выбор лучшего кадра серии (`[2.2]`, `G5 -> C6`, 95 мс, debounce 300 мс).
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playBurstBestChime(fromGesture = false) {
  if (!AudioFX.audioFxEnabled) return;
  const engine = AudioFX.engine;
  if (!fromGesture && engine.ctx?.state !== "running") return;
  const nowWall = nowWallMs();
  if (nowWall - lastBurstBestAtMs < BURST_BEST_DEBOUNCE_MS) return;
  lastBurstBestAtMs = nowWall;

  engine.withContext(fromGesture, (ctx) => {
    const t = engine.reserveCueStart(ctx, 0.1, 0.04);
    if (AudioFX.soundProfile === "studio") {
      engine.playTone(ctx, t, 783.99, 0.044, 0.08, "sine", null, 0.0015);
      engine.playTone(ctx, t + 0.04, 1046.5, 0.055, 0.09, "sine", null, 0.0015);
    } else {
      engine.playTone(ctx, t, 783.99, 0.048, 0.08, "sine", null, 0.002);
      engine.playTone(ctx, t + 0.042, 1046.5, 0.058, 0.09, "triangle", null, 0.002);
    }
  });
}

/**
 * Автопереход к следующей позе плейлиста (`[3.1]`, `E5 -> A5`, 80 мс, debounce 250 мс).
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playPlaylistAdvanceStep(fromGesture = false) {
  if (!AudioFX.audioFxEnabled) return;
  const engine = AudioFX.engine;
  if (!fromGesture && engine.ctx?.state !== "running") return;
  const nowWall = nowWallMs();
  if (nowWall - lastPlaylistStepAtMs < PLAYLIST_STEP_DEBOUNCE_MS) return;
  lastPlaylistStepAtMs = nowWall;

  engine.withContext(fromGesture, (ctx) => {
    const t = engine.reserveCueStart(ctx, 0.14, 0.05);
    if (AudioFX.soundProfile === "studio") {
      engine.playTone(ctx, t, 659.25, 0.036, 0.075, "sine", null, 0.0015);
      engine.playTone(ctx, t + 0.034, 880, 0.046, 0.085, "sine", null, 0.0015);
    } else {
      engine.playTone(ctx, t, 659.25, 0.04, 0.078, "sine", null, 0.002);
      engine.playTone(ctx, t + 0.036, 880, 0.05, 0.085, "triangle", null, 0.002);
    }
  });
}

/**
 * Завершение всех поз плейлиста (`[3.1]`, `C5-E5-G5-C6`, 160 мс, debounce 500 мс).
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playPlaylistCompleteChord(fromGesture = false) {
  if (!AudioFX.audioFxEnabled) return;
  const engine = AudioFX.engine;
  if (!fromGesture && engine.ctx?.state !== "running") return;
  const nowWall = nowWallMs();
  if (nowWall - lastPlaylistDoneAtMs < PLAYLIST_DONE_DEBOUNCE_MS) return;
  lastPlaylistDoneAtMs = nowWall;

  engine.withContext(fromGesture, (ctx) => {
    const t = engine.reserveCueStart(ctx, 0.16, 0.05);
    if (AudioFX.soundProfile === "studio") {
      engine.playTone(ctx, t, 523.25, 0.085, 0.07, "sine", null, 0.002);
      engine.playTone(ctx, t + 0.036, 659.25, 0.095, 0.075, "sine", null, 0.002);
      engine.playTone(ctx, t + 0.074, 1046.5, 0.11, 0.085, "sine", null, 0.002);
    } else {
      engine.playTone(ctx, t, 523.25, 0.095, 0.068, "sine", null, 0.002);
      engine.playTone(ctx, t + 0.03, 659.25, 0.105, 0.072, "sine", null, 0.002);
      engine.playTone(ctx, t + 0.06, 783.99, 0.115, 0.076, "sine", null, 0.002);
      engine.playTone(ctx, t + 0.09, 1046.5, 0.12, 0.085, "triangle", null, 0.002);
    }
  });
}

/**
 * Закрепление метки «Стой здесь» на полу (`[AI-24]`, `D5 -> G5`, 35–60 мс, debounce 80 мс).
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playAnchorPinTick(fromGesture = true) {
  if (!AudioFX.audioFxEnabled) return;
  const engine = AudioFX.engine;
  if (!fromGesture && engine.ctx?.state !== "running") return;
  const nowWall = nowWallMs();
  if (nowWall - lastAnchorPinAtMs < ANCHOR_PIN_DEBOUNCE_MS) return;
  lastAnchorPinAtMs = nowWall;

  engine.withContext(fromGesture, (ctx) => {
    const t = engine.now(ctx);
    if (AudioFX.soundProfile === "studio") {
      engine.playHighPassedBurst(ctx, t, 0.012, 2200, 1.8, 1000, 0.16);
      engine.playTone(ctx, t + 0.008, 783.99, 0.032, 0.08, "sine", null, 0.0015);
    } else {
      engine.playTone(ctx, t, 587.33, 0.024, 0.075, "sine", null, 0.0015);
      engine.playTone(ctx, t + 0.02, 783.99, 0.038, 0.085, "triangle", null, 0.0015);
    }
  });
}

/**
 * Фокус на отстающем суставе в карточке разбора X-Ray (`[2.10]`, `C6`, 24 мс, debounce 60 мс).
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playXrayFocusTick(fromGesture = true) {
  if (!AudioFX.audioFxEnabled) return;
  const engine = AudioFX.engine;
  if (!fromGesture && engine.ctx?.state !== "running") return;
  const nowWall = nowWallMs();
  if (nowWall - lastXrayFocusAtMs < XRAY_FOCUS_DEBOUNCE_MS) return;
  lastXrayFocusAtMs = nowWall;

  engine.withContext(fromGesture, (ctx) => {
    const t = engine.now(ctx);
    if (AudioFX.soundProfile === "studio") {
      engine.playHighPassedBurst(ctx, t, 0.009, 2900, 2.0, 1400, 0.14);
      engine.playTone(ctx, t, 1046.5, 0.022, 0.075, "triangle", null, 0.001);
    } else {
      engine.playTone(ctx, t, 1046.5, 0.024, 0.08, "sine", null, 0.001);
    }
  });
}
