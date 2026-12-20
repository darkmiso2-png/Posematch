import { disconnectNodesSafe } from "./audioSynthPrimitives.js";

/**
 * Пресеты затворов (crystal, leica, silk, drop) и профилей (kalimba, studio) для AudioFX.
 * @typedef {import("./audioEngine.js").AudioSynthesisEngine} AudioSynthesisEngine
 * @typedef {import("../core/types.js").ShutterSoundId} ShutterSoundId
 * @typedef {import("../core/types.js").SoundProfile} SoundProfile
 */

/**
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {ShutterSoundId} type
 * @param {number} now
 * @returns {void}
 */
export function scheduleShutterAt(engine, ctx, type, now) {
  if (type === "crystal") {
    engine.playHighPassedBurst(ctx, now, 0.014, 3500, 1.7, 1800, 0.34);
    engine.playHighPassedBurst(ctx, now + 0.028, 0.016, 4600, 1.5, 2100, 0.3);
    engine.playTone(ctx, now + 0.002, 1760, 0.042, 0.068, "sine", null, 0.0012);
    engine.playTone(ctx, now + 0.009, 2637, 0.036, 0.046, "sine", null, 0.0012);
  } else if (type === "leica") {
    engine.playHighPassedBurst(ctx, now, 0.009, 3900, 2.8, 2200, 0.36);
    engine.playTone(ctx, now + 0.0005, 1420, 0.014, 0.13, "triangle", null, 0.0006);
    engine.playHighPassedBurst(ctx, now + 0.03, 0.014, 1650, 2.4, 900, 0.38);
    engine.playTone(ctx, now + 0.0305, 980, 0.016, 0.11, "triangle", null, 0.0006);
  } else if (type === "silk") {
    engine.playHighPassedBurst(ctx, now, 0.018, 1650, 1.2, 420, 0.26);
    engine.playHighPassedBurst(ctx, now + 0.016, 0.062, 2400, 0.85, 520, 0.2);
  } else if (type === "drop") {
    engine.playHighPassedBurst(ctx, now, 0.009, 3200, 2.0, 1600, 0.22);
    engine.playTone(ctx, now + 0.004, 1046.5, 0.058, 0.115, "sine", 1567.98, 0.002);
  }
}

const PARKTRONIC_PENTA = [523.25, 587.33, 659.25, 783.99, 880.0];

/**
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} profile
 * @param {number} freq
 * @param {number} [vol]
 * @param {number} [startTime]
 * @returns {void}
 */
export function scheduleNoteAt(
  engine,
  ctx,
  profile,
  freq,
  vol = 0.14,
  startTime = ctx.currentTime
) {
  if (profile === "studio") {
    const bp = Math.min(3600, freq * 3.0);
    engine.playHighPassedBurst(ctx, startTime, 0.012, bp, 1.9, 1300, Math.min(0.36, vol * 2.0));
    engine.playTone(ctx, startTime, freq, 0.06, vol * 0.95, "sine", null, 0.0015);
  } else {
    engine.playTone(ctx, startTime, freq, 0.21, vol, "sine", null, 0.004);
    engine.playTone(ctx, startTime, freq * 2, 0.048, vol * 0.18, "triangle", null, 0.002);
  }
}

/**
 * Шаг приближения Парктроника (`parktronic_step`, строго в пентатонике C5–A5, без B5).
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} profile
 * @param {number} stepIdx - 0..4
 * @param {number} now
 * @returns {void}
 */
export function scheduleParktronicStepAt(engine, ctx, profile, stepIdx, now) {
  const rawIdx = Number.isFinite(stepIdx) ? Math.trunc(stepIdx) : 0;
  const idx = Math.max(0, Math.min(PARKTRONIC_PENTA.length - 1, rawIdx));
  const freq = PARKTRONIC_PENTA[idx];
  const p = idx / 4;
  const vol = 0.075 + p * 0.05;
  if (profile === "studio") {
    const bp = Math.min(3600, freq * 3.0);
    engine.playHighPassedBurst(ctx, now, 0.012, bp, 1.9, 1300, 0.16 + p * 0.08);
    engine.playTone(ctx, now, freq, 0.06, vol * 0.95, "sine", null, 0.0015);
  } else {
    const dur = 0.21 - p * 0.065;
    engine.playTone(ctx, now, freq, dur, vol, "sine", null, 0.004 - p * 0.0015);
    engine.playTone(ctx, now, freq * 2, 0.048, vol * (0.14 + p * 0.1), "triangle", null, 0.002);
  }
}

/**
 * Однократный аккорд 100%-лока позы (`pose_lock`, строго C-major без B5).
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} profile
 * @param {number} now
 * @returns {void}
 */
export function scheduleMatchChimeAt(engine, ctx, profile, now) {
  if (profile === "studio") {
    engine.playHighPassedBurst(ctx, now, 0.01, 3200, 2.2, 1500, 0.2);
    engine.playTone(ctx, now, 1046.5, 0.062, 0.095, "sine", null, 0.0012);
    engine.playHighPassedBurst(ctx, now + 0.046, 0.011, 3800, 2.2, 1700, 0.22);
    engine.playTone(ctx, now + 0.046, 1567.98, 0.09, 0.092, "sine", null, 0.0012);
  } else {
    engine.playTone(ctx, now, 659.25, 0.21, 0.075, "sine", null, 0.004);
    engine.playTone(ctx, now + 0.014, 783.99, 0.22, 0.088, "sine", null, 0.003);
    engine.playTone(ctx, now + 0.056, 1046.5, 0.24, 0.098, "sine", null, 0.003);
  }
}

/**
 * Короткий глухой оптический импульс (~38мс, без pitch-sweep) при удержании снимка в Галерее.
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} profile
 * @returns {void}
 */
export function playXraySuedePulse(engine, ctx, profile) {
  const now = engine.now(ctx);
  const out = engine.ensureOutputBus(ctx);
  const isKalimba = profile === "kalimba";
  const pulseDur = 0.038;
  const len = Math.max(1, Math.floor(ctx.sampleRate * pulseDur));
  const pulseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = pulseBuf.getChannelData(0);
  for (let i = 0; i < len; i += 1) {
    data[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / len);
  }

  const pulseSrc = ctx.createBufferSource();
  pulseSrc.buffer = pulseBuf;
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.setValueAtTime(650, now);
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(isKalimba ? 1550 : 1750, now);
  bp.Q.setValueAtTime(1.35, now);

  const pulseGain = ctx.createGain();
  pulseGain.gain.setValueAtTime(0.0001, now);
  pulseGain.gain.linearRampToValueAtTime(isKalimba ? 0.14 : 0.15, now + 0.008);
  pulseGain.gain.exponentialRampToValueAtTime(0.0001, now + pulseDur);

  pulseSrc.connect(hp);
  hp.connect(bp);
  bp.connect(pulseGain);
  pulseGain.connect(out);
  pulseSrc.onended = () => disconnectNodesSafe(pulseSrc, hp, bp, pulseGain);
  pulseSrc.start(now);
  pulseSrc.stop(now + pulseDur + 0.006);

  if (isKalimba) {
    engine.playTone(ctx, now, 1046.5, 0.034, 0.055, "sine", null, 0.003);
  } else {
    engine.playHighPassedBurst(ctx, now, 0.018, 2200, 1.9, 1000, 0.085);
  }
}

/**
 * Щелчок/ступенька колеса настройки (playDetent) с профилями Калимба и Студия.
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} profile
 * @param {number} norm01
 * @param {number} direction
 * @returns {void}
 */
export function playDetentPulse(engine, ctx, profile, norm01, direction) {
  const now = engine.now(ctx);
  if (profile === "studio") {
    const bodyFreq = 920 + norm01 * 480 + (direction >= 0 ? 25 : -25);
    engine.playHighPassedBurst(ctx, now, 0.011, 2200 + norm01 * 900, 2.2, 1200, 0.24);
    engine.playTone(ctx, now, bodyFreq, 0.018, 0.075, "triangle", null, 0.001);
  } else {
    const baseFreq = 587.33 * Math.pow(2, norm01 * 0.75);
    engine.playHighPassedBurst(ctx, now, 0.01, 2100 + norm01 * 700, 1.8, 1100, 0.14);
    engine.playTone(ctx, now, baseFreq, 0.032, 0.085, "sine", null, 0.0015);
    engine.playTone(ctx, now, baseFreq * 2, 0.016, 0.022, "triangle", null, 0.001);
  }
}

/**
 * Переключатель (toggleSwitch) с профилями Калимба и Студия.
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} profile
 * @param {boolean} isOn
 * @returns {void}
 */
export function playTogglePulse(engine, ctx, profile, isOn) {
  const now = engine.now(ctx);
  if (profile === "studio") {
    if (isOn) {
      engine.playHighPassedBurst(ctx, now, 0.015, 2250, 1.9, 950, 0.24);
      engine.playTone(ctx, now, 920, 0.022, 0.14, "triangle", 1174.66, 0.0012);
      engine.playTone(ctx, now + 0.026, 1318.5, 0.026, 0.09, "sine", null, 0.0012);
    } else {
      engine.playHighPassedBurst(ctx, now, 0.015, 1380, 1.9, 650, 0.18);
      engine.playTone(ctx, now, 740, 0.026, 0.13, "triangle", 523.25, 0.0015);
    }
  } else if (isOn) {
    engine.playTone(ctx, now, 523.25, 0.055, 0.14, "sine", 659.25, 0.002);
    engine.playTone(ctx, now + 0.042, 783.99, 0.085, 0.13, "sine", null, 0.002);
  } else {
    engine.playTone(ctx, now, 659.25, 0.072, 0.13, "sine", 523.25, 0.002);
  }
}

/**
 * Прослушивание профиля звука ('kalimba' | 'studio') при переключении в Настройках.
 * @param {typeof import("./audioFx.js").AudioFX} audioFx
 * @param {SoundProfile} profile
 * @returns {void}
 */
export function previewSoundProfile(audioFx, profile) {
  if (!audioFx.audioFxEnabled) return;
  audioFx.engine.withContext(true, (ctx) => {
    const now = audioFx.engine.now(ctx);
    const secondVol = profile === "studio" ? 0.16 : 0.14;
    scheduleNoteAt(audioFx.engine, ctx, profile, 659.25, 0.15, now);
    scheduleNoteAt(audioFx.engine, ctx, profile, 880.0, secondVol, now + 0.085);
  });
}

/**
 * Прослушивание выбранного звука затвора по кнопке «▶ Пример» (без мелодии парктроника и «Поймали»).
 * @param {typeof import("./audioFx.js").AudioFX} audioFx
 * @param {ShutterSoundId} [overrideShutter]
 * @param {SoundProfile} [_overrideProfile]
 * @returns {void}
 */
export function previewShutterCombo(audioFx, overrideShutter, _overrideProfile) {
  if (!audioFx.audioFxEnabled) return;
  audioFx.engine.withContext(true, (ctx) => {
    const now = audioFx.engine.now(ctx);
    const shutterId = overrideShutter ?? audioFx.shutterSoundId;
    scheduleShutterAt(audioFx.engine, ctx, shutterId, now);
  });
}
