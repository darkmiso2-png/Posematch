import { AudioFX } from "./audioFx.js";

const BURST_PENTA_TICKS = [659.25, 783.99, 1046.5];
const MENTOR_TIP_DEBOUNCE_MS = 80;
const HORIZON_WHISPER_COOLDOWN_MS = 450;

let lastMentorTipAtMs = -Infinity;
let lastHorizonWhisperAtMs = -Infinity;

/** @returns {number} */
function nowWallMs() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/** @param {number} lastAtMs @param {number} nowWall @param {number} windowMs @returns {boolean} */
function isDebounced(lastAtMs, nowWall, windowMs) {
  const elapsed = nowWall - lastAtMs;
  return elapsed >= 0 && elapsed < windowMs;
}

/**
 * Такт мотор-привода серии Burst (`0 | 1 | 2` -> `tik-tik-TAK!`).
 * Помечает конец сигнала через `engine.markCueEnd`, чтобы `playBurstBestChime` стартовал с зазором `+170ms`.
 * @param {number} [stepIndex] - 0-based индекс кадра серии (`0 | 1 | 2`)
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playBurstTick(stepIndex = 0, fromGesture = false) {
  if (!AudioFX.audioFxEnabled) return;
  const engine = AudioFX.engine;
  if (!fromGesture && engine.ctx?.state !== "running") return;

  const rawIdx = Number.isFinite(stepIndex) ? Math.trunc(stepIndex) : 0;
  const idx = Math.max(0, Math.min(2, rawIdx));
  const vel = 0.85 + idx * 0.1;

  engine.withContext(fromGesture, (ctx) => {
    const t = engine.now(ctx);
    const isStudio = AudioFX.soundProfile === "studio";
    if (isStudio) {
      engine.playHighPassedBurst(ctx, t, 0.011, 2900 + idx * 450, 2.4, 1500, 0.28 * vel);
      engine.playTone(ctx, t, 1180 + idx * 140, 0.015, 0.075 * vel, "triangle", null, 0.0008);
      engine.markCueEnd(ctx, t + 0.022);
    } else {
      engine.playHighPassedBurst(ctx, t, 0.01, 2600 + idx * 350, 2.1, 1300, 0.2 * vel);
      engine.playTone(
        ctx,
        t + 0.001,
        BURST_PENTA_TICKS[idx],
        0.028,
        0.075 * vel,
        "sine",
        null,
        0.0012
      );
      engine.markCueEnd(ctx, t + 0.032);
    }
  });
}

/**
 * Фирменный короткий перелив 1-тап Пози-наставника (`E5 -> A5` + `E6`, debounce 80ms).
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playMentorTip(fromGesture = true) {
  if (!AudioFX.audioFxEnabled) return;
  const engine = AudioFX.engine;
  if (!fromGesture && engine.ctx?.state !== "running") return;
  const nowWall = nowWallMs();
  if (isDebounced(lastMentorTipAtMs, nowWall, MENTOR_TIP_DEBOUNCE_MS)) return;
  lastMentorTipAtMs = nowWall;

  engine.withContext(fromGesture, (ctx) => {
    const t = engine.now(ctx);
    if (AudioFX.soundProfile === "studio") {
      engine.playHighPassedBurst(ctx, t, 0.009, 2700, 2.0, 1300, 0.13);
      engine.playTone(ctx, t, 659.25, 0.026, 0.075, "sine", null, 0.0015);
      engine.playTone(ctx, t + 0.026, 880.0, 0.044, 0.088, "sine", null, 0.0015);
    } else {
      engine.playTone(ctx, t, 659.25, 0.052, 0.082, "sine", null, 0.002);
      engine.playTone(ctx, t + 0.028, 880.0, 0.09, 0.092, "sine", null, 0.002);
      engine.playTone(ctx, t + 0.028, 1318.5, 0.03, 0.022, "triangle", null, 0.002);
    }
  });
}

/**
 * Ультра-тихий 18ms шёпот уровня горизонта `0°` (`C6 1046.5Hz @ 0.045`) для iOS / устройств без вибрации.
 * Cooldown `450ms`, non-gesture `running` guard, строго `0 voices` при Mute.
 * @param {boolean} [fromGesture]
 * @returns {void}
 */
export function playHorizonWhisper(fromGesture = false) {
  if (!AudioFX.audioFxEnabled) return;
  const engine = AudioFX.engine;
  if (!fromGesture && engine.ctx?.state !== "running") return;
  const nowWall = nowWallMs();
  if (isDebounced(lastHorizonWhisperAtMs, nowWall, HORIZON_WHISPER_COOLDOWN_MS)) return;
  lastHorizonWhisperAtMs = nowWall;

  engine.withContext(fromGesture, (ctx) => {
    const t = engine.now(ctx);
    engine.playTone(ctx, t, 1046.5, 0.018, 0.045, "sine", null, 0.0012);
  });
}
