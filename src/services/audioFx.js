import { AudioSynthesisEngine } from "./audioEngine.js";
import {
  playDetentPulse,
  playTogglePulse,
  playXraySuedePulse,
  scheduleMatchChimeAt,
  scheduleNoteAt,
  scheduleShutterAt
} from "./audioProfiles.js";
import {
  scheduleCountdownTickCue,
  scheduleHeartPluckCue,
  scheduleOpticalDropletCue,
  schedulePhotoLandDropletCue,
  schedulePoseSelectCue,
  scheduleSeriesStepCue,
  scheduleSoftDismissCue,
  scheduleThemeChordCue,
  scheduleTickCue
} from "./audioUiCues.js";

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
    if (!this.audioFxEnabled) {
      this.xraySuedeStop();
      this.engine.clearPendingPlay();
    }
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
      scheduleTickCue(this.engine, ctx, this.soundProfile, mult);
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
      scheduleSoftDismissCue(this.engine, ctx, this.soundProfile);
    });
  }

  /** @param {boolean} selected */
  poseSelect(selected) {
    if (!this.audioFxEnabled) return;
    if (!selected) {
      this.softDismiss();
      return;
    }
    this.engine.withContext(true, (ctx) => {
      schedulePoseSelectCue(this.engine, ctx, this.soundProfile);
    });
  }

  /**
   * @param {boolean} [liked]
   * @param {boolean} [fromGesture]
   */
  heartPluck(liked = true, fromGesture = true) {
    if (!this.audioFxEnabled) return;
    if (!liked) {
      this.softDismiss();
      return;
    }
    this.engine.withContext(fromGesture, (ctx) => {
      scheduleHeartPluckCue(this.engine, ctx, this.soundProfile);
    });
  }

  /**
   * @param {number} [stepCount]
   * @param {boolean} [added]
   * @param {boolean} [fromGesture]
   */
  seriesStep(stepCount = 1, added = true, fromGesture = true) {
    if (!this.audioFxEnabled) return;
    if (!added) {
      this.softDismiss();
      return;
    }
    this.engine.withContext(fromGesture, (ctx) => {
      scheduleSeriesStepCue(this.engine, ctx, this.soundProfile, stepCount);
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
      scheduleThemeChordCue(this.engine, ctx, this.soundProfile, coating);
    });
  }

  /** @param {boolean} [fromGesture] */
  opticalDroplet(fromGesture = true) {
    if (!this.audioFxEnabled) return;
    this.engine.withContext(fromGesture, (ctx) => {
      scheduleOpticalDropletCue(this.engine, ctx, this.soundProfile);
    });
  }

  /** @param {boolean} [fromGesture] */
  photoLandDroplet(fromGesture = false) {
    if (!this.audioFxEnabled) return;
    this.engine.withContext(fromGesture, (ctx) => {
      schedulePhotoLandDropletCue(this.engine, ctx, this.soundProfile, this.shutterSoundId);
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
      const now = this.engine.now(ctx);
      scheduleShutterAt(this.engine, ctx, overrideId ?? this.shutterSoundId, now);
      this.engine.markCueEnd(ctx, now + 0.11);
    });
  }

  /**
   * @param {number} match
   * @param {number} threshold
   * @param {boolean} parktronicEnabled
   * @param {boolean} [fromGesture]
   * @param {boolean} [bypassCooldown]
   * @returns {boolean | void}
   */
  proximityPing(match, threshold, parktronicEnabled, fromGesture = true, bypassCooldown = false) {
    if (!this.audioFxEnabled || !parktronicEnabled) return false;
    if (!fromGesture && this.engine.ctx?.state !== "running") return false;
    if (match <= 0) {
      this.lastParkStep = -1;
      this.lastProximityLocked = false;
      return false;
    }
    const thr = threshold || 85;
    const exitThr = Math.max(0, thr - 5);
    const isLock = match >= thr;
    const nowMs = Date.now();
    if (this.lastProximityLocked && !bypassCooldown) {
      if (match > exitThr) return false;
      this.lastProximityLocked = false;
    }
    if (!bypassCooldown) {
      const enteringLock = isLock && !this.lastProximityLocked;
      if (!enteringLock) {
        const tooSoon = nowMs - this.lastProximityAt < 210;
        const smallDelta =
          this.lastProximityScore >= 0 && Math.abs(match - this.lastProximityScore) < 8;
        if (tooSoon || smallDelta) return false;
      }
    }
    let played = false;
    if (isLock) {
      this.lastProximityAt = nowMs;
      this.lastProximityScore = match;
      this.lastProximityLocked = true;
      this.engine.withContext(fromGesture, (ctx) => {
        played = true;
        scheduleMatchChimeAt(this.engine, ctx, this.soundProfile, this.engine.now(ctx));
      });
      return played;
    }
    if (match < 20) return false;
    const step = Math.min(4, Math.floor((match - 20) / 14));
    if (!bypassCooldown && step === this.lastParkStep) return false;
    this.lastProximityAt = nowMs;
    this.lastProximityScore = match;
    this.lastProximityLocked = false;
    this.lastParkStep = step;
    this.engine.withContext(fromGesture, (ctx) => {
      played = true;
      scheduleNoteAt(this.engine, ctx, this.soundProfile, PENTA[step], 0.14, this.engine.now(ctx));
    });
    return played;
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
      scheduleCountdownTickCue(this.engine, ctx, this.soundProfile);
    });
  }
}

export const AudioFX = new AudioFXFacade();

export const playKalimbaNote = () => {
  AudioFX.playKalimbaNote();
};
