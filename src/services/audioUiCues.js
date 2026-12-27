import { scheduleNoteAt } from "./audioProfiles.js";

/**
 * @typedef {import("./audioEngine.js").AudioSynthesisEngine} AudioSynthesisEngine
 * @typedef {import("../core/types.js").CoatingTheme} CoatingTheme
 * @typedef {import("../core/types.js").ShutterSoundId} ShutterSoundId
 * @typedef {import("../core/types.js").SoundProfile} SoundProfile
 */

/**
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} soundProfile
 * @param {number} mult
 */
export function scheduleTickCue(engine, ctx, soundProfile, mult) {
  const now = engine.now(ctx);
  if (soundProfile === "studio") {
    engine.playHighPassedBurst(ctx, now, 0.022, 1900 * mult, 1.6, 820, 0.36);
    engine.playTone(ctx, now, 860 * mult, 0.048, 0.155, "sine", 710 * mult, 0.0012);
  } else {
    engine.playTone(ctx, now, 523.25 * mult, 0.072, 0.155, "sine", 659.25 * mult, 0.002);
    engine.playTone(ctx, now, 1046.5 * mult, 0.032, 0.045, "triangle", 1318.5 * mult, 0.0015);
  }
}

/**
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} soundProfile
 */
export function scheduleSoftDismissCue(engine, ctx, soundProfile) {
  const now = engine.now(ctx);
  if (soundProfile === "studio") {
    engine.playHighPassedBurst(ctx, now, 0.018, 1450, 1.7, 700, 0.24);
    engine.playTone(ctx, now, 680, 0.044, 0.13, "sine", 520, 0.0012);
  } else {
    engine.playTone(ctx, now, 587.33, 0.068, 0.13, "sine", 440.0, 0.002);
  }
}

/**
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} soundProfile
 */
export function schedulePoseSelectCue(engine, ctx, soundProfile) {
  const now = engine.now(ctx);
  if (soundProfile === "studio") {
    engine.playHighPassedBurst(ctx, now, 0.011, 2400, 1.9, 1100, 0.16);
    engine.playTone(ctx, now, 783.99, 0.036, 0.088, "sine", null, 0.0015);
    engine.playTone(ctx, now + 0.032, 1046.5, 0.052, 0.095, "sine", null, 0.0015);
  } else {
    engine.playTone(ctx, now, 659.25, 0.115, 0.095, "sine", null, 0.002);
    engine.playTone(ctx, now + 0.036, 783.99, 0.145, 0.105, "sine", null, 0.002);
    engine.playTone(ctx, now + 0.036, 1567.98, 0.044, 0.028, "triangle", null, 0.002);
  }
}

/**
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} soundProfile
 * @param {CoatingTheme} coating
 */
export function scheduleThemeChordCue(engine, ctx, soundProfile, coating) {
  const now = engine.now(ctx);
  /** @type {Record<CoatingTheme, readonly [number, number][]>} */
  const map = {
    opal: [
      [523.25, 0],
      [659.25, 0.045],
      [783.99, 0.09]
    ],
    sakura: [
      [587.33, 0],
      [739.99, 0.05],
      [880.0, 0.1]
    ],
    champagne: [
      [587.33, 0],
      [880.0, 0.048],
      [1174.66, 0.095]
    ],
    mint: [
      [659.25, 0],
      [987.77, 0.04],
      [1318.5, 0.085]
    ]
  };
  const notes = map[coating] || map.opal;
  for (const [freq, offset] of notes) {
    if (soundProfile === "studio") {
      scheduleNoteAt(engine, ctx, "studio", freq, 0.11, now + offset);
    } else {
      engine.playTone(ctx, now + offset, freq, 0.34, 0.105, "sine");
    }
  }
}

/**
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} soundProfile
 */
export function scheduleOpticalDropletCue(engine, ctx, soundProfile) {
  const now = engine.now(ctx);
  if (soundProfile === "studio") {
    engine.playHighPassedBurst(ctx, now, 0.013, 3400, 2.0, 1100, 0.22);
    engine.playTone(ctx, now, 1318.5, 0.055, 0.095, "sine", null, 0.0015);
    engine.playTone(ctx, now + 0.032, 1975.53, 0.08, 0.085, "sine", null, 0.0015);
  } else {
    engine.playHighPassedBurst(ctx, now, 0.014, 3400, 2.0, 850, 0.24);
    engine.playTone(ctx, now + 0.006, 1318.5, 0.11, 0.11, "sine", 2637.0, 0.002);
  }
}

/**
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} soundProfile
 * @param {ShutterSoundId} shutterSoundId
 */
export function schedulePhotoLandDropletCue(engine, ctx, soundProfile, shutterSoundId) {
  const now = engine.now(ctx);
  if (soundProfile === "studio" || shutterSoundId === "drop") {
    engine.playHighPassedBurst(ctx, now, 0.012, 2900, 1.8, 1200, 0.12);
    engine.playTone(ctx, now, 1567.98, 0.055, 0.055, "sine", null, 0.002);
  } else {
    engine.playTone(ctx, now, 1318.5, 0.09, 0.072, "sine", 2637.0, 0.002);
  }
}

/**
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} soundProfile
 */
export function scheduleCountdownTickCue(engine, ctx, soundProfile) {
  const now = engine.now(ctx);
  if (soundProfile === "studio") {
    engine.playHighPassedBurst(ctx, now, 0.014, 2600, 2.0, 1200, 0.24);
    engine.playTone(ctx, now, 1046.5, 0.028, 0.105, "sine", null, 0.0015);
  } else {
    engine.playTone(ctx, now, 880.0, 0.065, 0.12, "sine", null, 0.002);
    engine.playTone(ctx, now, 1760.0, 0.024, 0.03, "triangle", null, 0.0015);
  }
}

const SERIES_PENTA = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

/**
 * Рецепт лайка `♡` (`heart_pluck`): D5→A5 + 3-й обертон E6 (`kalimba`) / burst + D5→A5 (`studio`).
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} soundProfile
 */
export function scheduleHeartPluckCue(engine, ctx, soundProfile) {
  const now = engine.now(ctx);
  if (soundProfile === "studio") {
    engine.playHighPassedBurst(ctx, now, 0.01, 2800, 1.9, 1200, 0.15);
    engine.playTone(ctx, now, 587.33, 0.03, 0.085, "sine", null, 0.0015);
    engine.playTone(ctx, now + 0.032, 880.0, 0.054, 0.098, "sine", null, 0.0015);
  } else {
    engine.playTone(ctx, now, 587.33, 0.11, 0.1, "sine", null, 0.002);
    engine.playTone(ctx, now + 0.034, 880.0, 0.16, 0.105, "sine", null, 0.002);
    engine.playTone(ctx, now + 0.034, 1318.5, 0.054, 0.032, "triangle", null, 0.002);
  }
}

/**
 * Восходящая пентатоническая ступень при сборке серии поз (`C5..C6`, без B5).
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} soundProfile
 * @param {number} stepCount
 */
export function scheduleSeriesStepCue(engine, ctx, soundProfile, stepCount) {
  const now = engine.now(ctx);
  const raw = Number.isFinite(stepCount) ? Math.trunc(stepCount) : 1;
  const idx = Math.max(0, Math.min(SERIES_PENTA.length - 1, raw - 1));
  const freq = SERIES_PENTA[idx];
  if (soundProfile === "studio") {
    engine.playHighPassedBurst(ctx, now, 0.011, Math.min(3400, freq * 3.0), 1.9, 1200, 0.17);
    engine.playTone(ctx, now, freq, 0.054, 0.095, "sine", null, 0.0015);
  } else {
    engine.playTone(ctx, now, freq, 0.14, 0.095, "sine", null, 0.002);
    engine.playTone(ctx, now, freq * 2, 0.044, 0.024, "triangle", null, 0.002);
  }
}
