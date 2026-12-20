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
    engine.playHighPassedBurst(ctx, now, 0.018, 3200, 1.4, 1500, 0.38);
    engine.playHighPassedBurst(ctx, now + 0.04, 0.022, 4200, 1.3, 1700, 0.36);
    engine.playTone(ctx, now + 0.003, 1760, 0.095, 0.14, "sine", null, 0.002);
    engine.playTone(ctx, now + 0.012, 2637, 0.095, 0.11, "sine", null, 0.002);
  } else if (type === "leica") {
    engine.playHighPassedBurst(ctx, now, 0.009, 3900, 2.8, 2200, 0.36);
    engine.playTone(ctx, now + 0.0005, 1420, 0.014, 0.13, "triangle", null, 0.0006);
    engine.playHighPassedBurst(ctx, now + 0.03, 0.014, 1650, 2.4, 900, 0.38);
    engine.playTone(ctx, now + 0.0305, 980, 0.016, 0.11, "triangle", null, 0.0006);
  } else if (type === "silk") {
    engine.playHighPassedBurst(ctx, now, 0.018, 1650, 1.2, 420, 0.26);
    engine.playHighPassedBurst(ctx, now + 0.016, 0.062, 2400, 0.85, 520, 0.2);
  } else if (type === "drop") {
    engine.playHighPassedBurst(ctx, now, 0.01, 3600, 1.8, 1800, 0.18);
    engine.playTone(ctx, now + 0.005, 1318.5, 0.11, 0.16, "sine", 2637.0, 0.003);
  }
}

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
    const bp = Math.min(4200, freq * 2.8);
    engine.playHighPassedBurst(ctx, startTime, 0.016, bp, 1.6, 1200, Math.min(0.36, vol * 2.0));
    engine.playTone(ctx, startTime, freq * 1.5, 0.072, vol * 1.15, "sine", null, 0.0015);
  } else {
    engine.playTone(ctx, startTime, freq, 0.32, vol, "sine");
    engine.playTone(ctx, startTime, freq * 2, 0.08, vol * 0.22, "triangle");
  }
}

/**
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} profile
 * @param {number} now
 * @returns {void}
 */
export function scheduleMatchChimeAt(engine, ctx, profile, now) {
  if (profile === "studio") {
    engine.playHighPassedBurst(ctx, now, 0.012, 3100, 2.0, 1400, 0.32);
    engine.playTone(ctx, now, 1174.66, 0.14, 0.145, "sine", null, 0.0015);
    engine.playHighPassedBurst(ctx, now + 0.052, 0.014, 3600, 2.0, 1500, 0.34);
    engine.playTone(ctx, now + 0.052, 1567.98, 0.18, 0.135, "sine", null, 0.0015);
  } else {
    engine.playTone(ctx, now, 783.99, 0.45, 0.12, "sine");
    engine.playTone(ctx, now + 0.055, 987.77, 0.52, 0.1, "sine");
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
