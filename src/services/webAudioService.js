import { AudioFX } from "./audioFx.js";
import { disconnectNodesSafe } from "./audioSynthPrimitives.js";

/**
 * Ленивая инициализация и разблокировка единого AudioContext через `AudioFX.engine`.
 * @returns {AudioContext | null}
 */
export function ensureAudioContext() {
  return AudioFX.engine.unlock(true);
}

/**
 * Тонкий адаптер звука затвора поверх `AudioFX`.
 * @returns {void}
 */
export function playShutterSound() {
  AudioFX.shutter(false);
}

/**
 * Тонкий адаптер сигнала обратного отсчёта (3..2..1) поверх `AudioFX`.
 * @returns {void}
 */
export function playCountdownTick() {
  AudioFX.countdownTick(false);
}

/**
 * Мягкий двухтоновый Web Audio сигнал для fallback-озвучки подсказки.
 * Уважает `AudioFX.audioFxEnabled` и использует единый `AudioContext` и выходную шину.
 * @returns {void}
 */
export function playVoiceFallbackTone() {
  if (!AudioFX.audioFxEnabled) return;
  const ctx = ensureAudioContext();
  if (!ctx || ctx.state !== "running") return;
  const out = AudioFX.engine.ensureOutputBus(ctx);
  const start = ctx.currentTime;
  const tones = [
    { freq: 520, offset: 0, dur: 0.065 },
    { freq: 660, offset: 0.075, dur: 0.075 }
  ];
  for (const tone of tones) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(tone.freq, start + tone.offset);
    gain.gain.setValueAtTime(0.0001, start + tone.offset);
    gain.gain.exponentialRampToValueAtTime(0.055, start + tone.offset + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.offset + tone.dur);
    osc.connect(gain);
    gain.connect(out);
    osc.onended = () => disconnectNodesSafe(osc, gain);
    osc.start(start + tone.offset);
    osc.stop(start + tone.offset + tone.dur + 0.01);
  }
}
