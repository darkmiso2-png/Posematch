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
    engine.playHighPassedBurst(ctx, now, 0.013, 2150, 1.8, 950, 0.22);
    engine.playTone(ctx, now, 987.77, 0.048, 0.105, "sine", null, 0.0015);
    engine.playHighPassedBurst(ctx, now + 0.04, 0.013, 2600, 1.8, 1100, 0.2);
    engine.playTone(ctx, now + 0.04, 1174.66, 0.068, 0.11, "sine", null, 0.0015);
  } else {
    engine.playTone(ctx, now, 659.25, 0.14, 0.11, "sine", null, 0.002);
    engine.playTone(ctx, now, 1318.5, 0.045, 0.028, "triangle", null, 0.002);
    engine.playTone(ctx, now + 0.042, 783.99, 0.19, 0.115, "sine", null, 0.002);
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
    mint: [
      [659.25, 0],
      [987.77, 0.04],
      [1318.5, 0.085]
    ]
  };
  const notes = map[coating] || map.sakura;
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

/**
 * Контрактная заглушка лайка `♡` (+3-й обертон); финальный рецепт реализует `@audio-haptics`.
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} soundProfile
 */
export function scheduleHeartPluckCue(engine, ctx, soundProfile) {
  scheduleTickCue(engine, ctx, soundProfile, 1.06);
}

/**
 * Контрактная заглушка шага серии `1-2-3`; финальный рецепт реализует `@audio-haptics`.
 * @param {AudioSynthesisEngine} engine
 * @param {AudioContext} ctx
 * @param {SoundProfile} soundProfile
 * @param {number} stepCount
 */
export function scheduleSeriesStepCue(engine, ctx, soundProfile, stepCount) {
  void stepCount;
  scheduleTickCue(engine, ctx, soundProfile, 1.04);
}
