import { AudioSynthesisEngine } from "./audioEngine.js";
import {
  playDetentPulse,
  playTogglePulse,
  playXraySuedePulse,
  scheduleMatchChimeAt,
  scheduleNoteAt,
  scheduleShutterAt
} from "./audioProfiles.js";

const PENTA = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

/**
 * @typedef {import("../core/types.js").CoatingTheme} CoatingTheme
 * @typedef {import("../core/types.js").ShutterSoundId} ShutterSoundId
 * @typedef {import("../core/types.js").SoundProfile} SoundProfile
 */

class AudioFXFacade {
  constructor() {
    this.engine = new AudioSynthesisEngine();
    this.engine.installGlobalUnlock();

    this.audioFxEnabled = true;
    /** @type {ShutterSoundId} */
    this.shutterSoundId = "crystal";
    /** @type {SoundProfile} */
    this.soundProfile = "kalimba";

    this.xrayEngaged = false;
    this.lastXrayStartAt = 0;
    this.lastProximityAt = 0;
    this.lastProximityScore = -1;
    this.lastProximityLocked = false;
    this.lastParkStep = -1;
    this.dialStep = 0.5;
    this.lastDetentAtMs = 0;
  }

  /** @param {boolean} next */
  setEnabled(next) {
    this.audioFxEnabled = Boolean(next);
    if (!this.audioFxEnabled) this.xraySuedeStop();
  }

  /** @param {ShutterSoundId} id */
  setShutterSoundId(id) {
    this.shutterSoundId = id;
  }

  /** @param {SoundProfile} profile */
  setSoundProfile(profile) {
    this.soundProfile = profile;
  }

  /** @returns {void} */
  resetProximityGate() {
    this.lastProximityAt = 0;
    this.lastProximityScore = -1;
    this.lastProximityLocked = false;
    this.lastParkStep = -1;
  }

  /**
   * @param {boolean} [fromGesture]
   * @returns {AudioContext | null}
   */
  unlock(fromGesture = true) {
    return this.engine.unlock(fromGesture);
  }

  /** @param {boolean} [enabled] */
  playKalimbaNote(enabled = this.audioFxEnabled) {
    if (!enabled) return;
    this.engine.withContext(true, (ctx) => {
      const now = this.engine.now(ctx);
      scheduleNoteAt(this.engine, ctx, this.soundProfile, 659.25, 0.14, now);
      scheduleNoteAt(this.engine, ctx, this.soundProfile, 880.0, 0.13, now + 0.065);
    });
  }

  /** @param {boolean} [enabled] */
  kalimbaReadyChord(enabled = this.audioFxEnabled) {
    if (!enabled) return;
    this.engine.withContext(false, (ctx) => {
      scheduleMatchChimeAt(this.engine, ctx, this.soundProfile, this.engine.now(ctx));
    });
  }

  /** @param {number} [mult] */
  playTick(mult = 1.0) {
    if (!this.audioFxEnabled) return;
    this.engine.withContext(true, (ctx) => {
      const now = this.engine.now(ctx);
      if (this.soundProfile === "studio") {
        this.engine.playHighPassedBurst(ctx, now, 0.022, 1900 * mult, 1.6, 820, 0.36);
        this.engine.playTone(ctx, now, 860 * mult, 0.048, 0.155, "sine", 710 * mult, 0.0012);
      } else {
        this.engine.playTone(ctx, now, 523.25 * mult, 0.072, 0.155, "sine", 659.25 * mult, 0.002);
        this.engine.playTone(
          ctx,
          now,
          1046.5 * mult,
          0.032,
          0.045,
          "triangle",
          1318.5 * mult,
          0.0015
        );
      }
    });
  }

  /** @param {number} [mult] */
  tabClick(mult = 1.04) {
    this.playTick(mult);
  }

  /** @returns {void} */
  softDismiss() {
    if (!this.audioFxEnabled) return;
    this.engine.withContext(true, (ctx) => {
      const now = this.engine.now(ctx);
      if (this.soundProfile === "studio") {
        this.engine.playHighPassedBurst(ctx, now, 0.018, 1450, 1.7, 700, 0.24);
        this.engine.playTone(ctx, now, 680, 0.044, 0.13, "sine", 520, 0.0012);
      } else {
        this.engine.playTone(ctx, now, 587.33, 0.068, 0.13, "sine", 440.0, 0.002);
      }
    });
  }

  /** @param {boolean} selected */
  poseSelect(selected) {
    if (!this.audioFxEnabled) return;
    this.engine.withContext(true, (ctx) => {
      const now = this.engine.now(ctx);
      if (!selected) {
        this.softDismiss();
        return;
      }
      if (this.soundProfile === "studio") {
        this.engine.playHighPassedBurst(ctx, now, 0.013, 2150, 1.8, 950, 0.22);
        this.engine.playTone(ctx, now, 987.77, 0.048, 0.105, "sine", null, 0.0015);
        this.engine.playHighPassedBurst(ctx, now + 0.04, 0.013, 2600, 1.8, 1100, 0.2);
        this.engine.playTone(ctx, now + 0.04, 1174.66, 0.068, 0.11, "sine", null, 0.0015);
      } else {
        this.engine.playTone(ctx, now, 659.25, 0.14, 0.11, "sine", null, 0.002);
        this.engine.playTone(ctx, now, 1318.5, 0.045, 0.028, "triangle", null, 0.002);
        this.engine.playTone(ctx, now + 0.042, 783.99, 0.19, 0.115, "sine", null, 0.002);
      }
    });
  }

  /**
   * @param {number} [norm01]
   * @param {number} [direction]
   * @returns {void}
   */
  playDetent(norm01, direction = 1) {
    if (!this.audioFxEnabled) return;
    const nowWall = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (nowWall - this.lastDetentAtMs < 28) return;
    this.lastDetentAtMs = nowWall;

    this.engine.withContext(true, (ctx) => {
      const n =
        typeof norm01 === "number" && Number.isFinite(norm01)
          ? Math.max(0, Math.min(1, norm01))
          : (this.dialStep = (this.dialStep + 0.15) % 1);
      playDetentPulse(this.engine, ctx, this.soundProfile, n, direction);
    });
  }

  /**
   * @param {boolean} isOn
   * @param {boolean} [force]
   * @returns {void}
   */
  toggleSwitch(isOn, force = false) {
    if (!this.audioFxEnabled && !force) return;
    this.engine.withContext(true, (ctx) => {
      playTogglePulse(this.engine, ctx, this.soundProfile, isOn);
    });
  }

  /** @param {CoatingTheme} coating */
  themeChord(coating) {
    if (!this.audioFxEnabled) return;
    this.engine.withContext(true, (ctx) => {
      const now = this.engine.now(ctx);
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
        if (this.soundProfile === "studio") {
          scheduleNoteAt(this.engine, ctx, "studio", freq, 0.11, now + offset);
        } else {
          this.engine.playTone(ctx, now + offset, freq, 0.34, 0.105, "sine");
        }
      }
    });
  }

  /** @param {boolean} [fromGesture] */
  opticalDroplet(fromGesture = true) {
    if (!this.audioFxEnabled) return;
    this.engine.withContext(fromGesture, (ctx) => {
      const now = this.engine.now(ctx);
      if (this.soundProfile === "studio") {
        this.engine.playHighPassedBurst(ctx, now, 0.013, 3400, 2.0, 1100, 0.22);
        this.engine.playTone(ctx, now, 1318.5, 0.055, 0.095, "sine", null, 0.0015);
        this.engine.playTone(ctx, now + 0.032, 1975.53, 0.08, 0.085, "sine", null, 0.0015);
      } else {
        this.engine.playHighPassedBurst(ctx, now, 0.014, 3400, 2.0, 850, 0.24);
        this.engine.playTone(ctx, now + 0.006, 1318.5, 0.11, 0.11, "sine", 2637.0, 0.002);
      }
    });
  }

  /** @param {boolean} [fromGesture] */
  photoLandDroplet(fromGesture = false) {
    if (!this.audioFxEnabled) return;
    this.engine.withContext(fromGesture, (ctx) => {
      const now = this.engine.now(ctx);
      if (this.soundProfile === "studio" || this.shutterSoundId === "drop") {
        this.engine.playHighPassedBurst(ctx, now, 0.012, 2900, 1.8, 1200, 0.12);
        this.engine.playTone(ctx, now, 1567.98, 0.055, 0.055, "sine", null, 0.002);
      } else {
        this.engine.playTone(ctx, now, 1318.5, 0.09, 0.072, "sine", 2637.0, 0.002);
      }
    });
  }

  /**
   * @param {boolean} [fromGesture]
   * @param {boolean} [force]
   * @param {ShutterSoundId} [overrideId]
   * @returns {void}
   */
  shutter(fromGesture = true, force = false, overrideId) {
    if (!this.audioFxEnabled && !force) return;
    this.engine.withContext(fromGesture, (ctx) => {
      scheduleShutterAt(this.engine, ctx, overrideId ?? this.shutterSoundId, this.engine.now(ctx));
    });
  }

  /**
   * @param {number} match
   * @param {number} threshold
   * @param {boolean} parktronicEnabled
   * @param {boolean} [fromGesture]
   * @param {boolean} [bypassCooldown]
   * @returns {void}
   */
  proximityPing(match, threshold, parktronicEnabled, fromGesture = true, bypassCooldown = false) {
    if (!this.audioFxEnabled || !parktronicEnabled || match <= 0) {
      if (match <= 0) this.lastParkStep = -1;
      return;
    }
    const thr = threshold || 85;
    const isLock = match >= thr;
    const nowMs = Date.now();
    if (!bypassCooldown) {
      const enteringLock = isLock && !this.lastProximityLocked;
      if (!enteringLock) {
        const tooSoon = nowMs - this.lastProximityAt < 210;
        const smallDelta =
          this.lastProximityScore >= 0 && Math.abs(match - this.lastProximityScore) < 8;
        if (tooSoon || (smallDelta && !isLock)) return;
      }
    }
    this.engine.withContext(fromGesture, (ctx) => {
      this.lastProximityAt = nowMs;
      this.lastProximityScore = match;
      this.lastProximityLocked = isLock;
      const now = this.engine.now(ctx);
      if (isLock) {
        scheduleMatchChimeAt(this.engine, ctx, this.soundProfile, now);
      } else if (match >= 20) {
        const step = Math.min(4, Math.floor((match - 20) / 14));
        if (bypassCooldown || step !== this.lastParkStep) {
          this.lastParkStep = step;
          scheduleNoteAt(this.engine, ctx, this.soundProfile, PENTA[step], 0.14, now);
        }
      }
    });
  }

  /** Короткий глухой импульс ~38мс без pitch-sweep для удержания в Галерее. */
  xraySuedeStart() {
    if (!this.audioFxEnabled) return;
    const nowMs = Date.now();
    if (this.xrayEngaged || nowMs - this.lastXrayStartAt < 90) return;

    this.engine.withContext(true, (ctx) => {
      this.xrayEngaged = true;
      this.lastXrayStartAt = nowMs;
      playXraySuedePulse(this.engine, ctx, this.soundProfile);
    });
  }

  /** @returns {void} */
  xraySuedeStop() {
    this.xrayEngaged = false;
  }

  /** @param {boolean} [fromGesture] */
  countdownTick(fromGesture = false) {
    if (!this.audioFxEnabled) return;
    this.engine.withContext(fromGesture, (ctx) => {
      const now = this.engine.now(ctx);
      if (this.soundProfile === "studio") {
        this.engine.playHighPassedBurst(ctx, now, 0.014, 2600, 2.0, 1200, 0.24);
        this.engine.playTone(ctx, now, 1046.5, 0.028, 0.105, "sine", null, 0.0015);
      } else {
        this.engine.playTone(ctx, now, 880.0, 0.065, 0.12, "sine", null, 0.002);
        this.engine.playTone(ctx, now, 1760.0, 0.024, 0.03, "triangle", null, 0.0015);
      }
    });
  }
}

export const AudioFX = new AudioFXFacade();

export const playKalimbaNote = () => {
  AudioFX.playKalimbaNote();
};
