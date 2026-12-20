import { AudioFX } from "./audioFx.js";
import { wasUnclumpSparkRecent } from "./audioFxV13.js";
import { scheduleNoteAt } from "./audioProfiles.js";

/**
 * Возвращает AudioContext только если звук включён и контекст уже разблокирован жестом (`running`).
 * Никогда не вызывает `unlock()`, `resume()` и не создаёт AudioContext до первого жеста.
 * @param {typeof AudioFX} audioFx
 * @returns {AudioContext | null}
 */
function getUnlockedRunningContext(audioFx) {
  if (!audioFx || !audioFx.audioFxEnabled) return null;
  const ctx = audioFx.engine?.ctx ?? null;
  if (!ctx || ctx.state !== "running") return null;
  return ctx;
}

/**
 * Мягкий входной шёпот калимбы при появлении Mist Loader (строго autoplay-safe).
 * @param {typeof AudioFX} [audioFx]
 * @returns {boolean}
 */
export function playMistAppearChime(audioFx = AudioFX) {
  const ctx = getUnlockedRunningContext(audioFx);
  if (!ctx) return false;
  try {
    audioFx.engine.ensureOutputBus(ctx);
    const now = audioFx.engine.now(ctx);
    if (audioFx.soundProfile === "studio") {
      scheduleNoteAt(audioFx.engine, ctx, "studio", 523.25, 0.06, now);
    } else {
      audioFx.engine.playTone(ctx, now, 523.25, 0.28, 0.07, "sine");
      audioFx.engine.playTone(ctx, now + 0.058, 659.25, 0.34, 0.065, "sine");
    }
    audioFx.engine.recordClockSample(ctx);
    return true;
  } catch {
    return false;
  }
}

/**
 * Спокойная чистая квинта готовности (`C5 -> G5`, 0 B5) при переходе Mist Loader в `ready` (autoplay-safe).
 * Отделена от `pose_lock` для чёткой звуковой иерархии.
 * @param {typeof AudioFX} [audioFx]
 * @returns {boolean}
 */
export function playMistReadyChord(audioFx = AudioFX) {
  if (wasUnclumpSparkRecent(150)) return false;
  const ctx = getUnlockedRunningContext(audioFx);
  if (!ctx) return false;
  try {
    audioFx.engine.ensureOutputBus(ctx);
    const now = audioFx.engine.now(ctx);
    if (audioFx.soundProfile === "studio") {
      audioFx.engine.playHighPassedBurst(ctx, now, 0.011, 2400, 1.9, 1100, 0.14);
      audioFx.engine.playTone(ctx, now, 523.25, 0.055, 0.08, "sine", null, 0.0015);
      audioFx.engine.playTone(ctx, now + 0.046, 783.99, 0.075, 0.085, "sine", null, 0.0015);
    } else {
      audioFx.engine.playTone(ctx, now, 523.25, 0.24, 0.085, "sine", null, 0.003);
      audioFx.engine.playTone(ctx, now + 0.052, 783.99, 0.3, 0.09, "sine", null, 0.003);
    }
    audioFx.engine.recordClockSample(ctx);
    return true;
  } catch {
    return false;
  }
}
