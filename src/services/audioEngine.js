import {
  bindGlobalAudioUnlockListeners,
  createDecayingNoiseBuffer,
  createOutputBus,
  disconnectNodesSafe,
  disposeStaleAudioContext,
  primeHardwareAudioBus,
  resolveAudioContextCtor,
  scheduleHighPassedBurst,
  scheduleTone
} from "./audioSynthPrimitives.js";

const SCHEDULE_LOOKAHEAD_SEC = 0.006;
const STALLED_CLOCK_CHECK_MS = 650;
const POST_FOCUS_STALL_CHECK_MS = 180;
const STALLED_RESUME_TIMEOUT_MS = 500;
const MAX_PENDING_RESUME_AGE_MS = 300;
const UNLOCK_EVENTS = ["mousedown", "mouseup", "click", "touchend", "keydown"];

/**
 * Низкоуровневый движок Web Audio API: синглтон AudioContext, прайминг шины,
 * выходной лимитер, восстановление часов после фокуса и курсор cue-сигналов.
 */
export class AudioSynthesisEngine {
  constructor() {
    /** @type {AudioContext | null} */
    this.ctx = null;
    /** @type {typeof AudioContext | null} */
    this.ctxCtor = null;
    /** @type {GainNode | null} */
    this.outGain = null;
    /** @type {DynamicsCompressorNode | null} */
    this.outLimiter = null;
    /** @type {AudioContext | null} */
    this.outBusCtx = null;
    /** @type {Promise<void> | null} */
    this.resumePromise = null;
    this.resumeStartedAtMs = 0;
    /** @type {{ ctx: AudioContext, play: (ctx: AudioContext) => void, queuedAtMs: number } | null} */
    this.pendingPlay = null;
    /** @type {AudioContext | null} */
    this.primedCtx = null;
    this.lastClockSampleWallMs = 0;
    this.lastClockSampleAudioTime = 0;
    this.postFocusSampleWallMs = 0;
    this.postFocusSampleAudioTime = 0;
    this.hasPlayedOnCtx = false;
    this.needsPostFocusCheck = false;
    this.lastCueEndSec = 0;
    /** @type {AudioContext | null} */
    this.cueCursorCtx = null;
    this.unlockListenersBound = false;
  }

  /** @returns {void} */
  installGlobalUnlock() {
    if (this.unlockListenersBound || typeof window === "undefined") return;
    this.unlockListenersBound = true;
    bindGlobalAudioUnlockListeners(
      UNLOCK_EVENTS,
      () => {
        if (
          this.ctx &&
          this.ctx.state === "running" &&
          !this.needsPostFocusCheck &&
          !this.isContextClockStalled(this.ctx)
        ) {
          return;
        }
        this.unlock(true);
      },
      () => this.markFocusCheck()
    );
  }

  /** @returns {void} */
  markFocusCheck() {
    this.needsPostFocusCheck = true;
    this.primedCtx = null;
    if (this.ctx && this.ctx.state === "running") {
      this.postFocusSampleWallMs = Date.now();
      this.postFocusSampleAudioTime = this.ctx.currentTime;
      return;
    }
    this.postFocusSampleWallMs = 0;
    this.postFocusSampleAudioTime = 0;
    if (this.ctx && this.ctx.state !== "closed") void this.ensureResumed(this.ctx);
  }

  /** @returns {typeof AudioContext | null} */
  getAudioContextCtor() {
    return resolveAudioContextCtor();
  }

  /** @param {AudioContext} ctx @returns {AudioNode} */
  ensureOutputBus(ctx) {
    if (!this.outGain || this.outBusCtx !== ctx) {
      disconnectNodesSafe(this.outGain, this.outLimiter);
      const bus = createOutputBus(ctx);
      this.outGain = bus.boost;
      this.outLimiter = bus.limiter;
      this.outBusCtx = ctx;
    }
    return this.outGain;
  }

  /** @param {AudioContext} ctx @returns {void} */
  primeHardwareBus(ctx) {
    if (this.primedCtx === ctx && ctx.state === "running") return;
    if (primeHardwareAudioBus(ctx) && ctx.state === "running") {
      this.primedCtx = ctx;
    }
  }

  /** @returns {void} */
  clearPendingPlay() {
    this.pendingPlay = null;
  }

  /** @param {AudioContext} ctx @returns {void} */
  drainPendingPlay(ctx) {
    const entry = this.pendingPlay;
    this.pendingPlay = null;
    if (
      !entry ||
      entry.ctx !== ctx ||
      this.ctx !== ctx ||
      ctx.state !== "running" ||
      Date.now() - entry.queuedAtMs > MAX_PENDING_RESUME_AGE_MS
    ) {
      return;
    }
    try {
      this.ensureOutputBus(ctx);
      this.primeHardwareBus(ctx);
      entry.play(ctx);
      this.recordClockSample(ctx);
    } catch {
      // Аудио недоступно
    }
  }

  /** @param {AudioContext} ctx @returns {void} */
  clearPostFocusIfAdvanced(ctx) {
    if (
      this.postFocusSampleWallMs === 0 ||
      ctx.currentTime - this.postFocusSampleAudioTime >= 0.001
    ) {
      this.needsPostFocusCheck = false;
      this.postFocusSampleWallMs = 0;
      this.postFocusSampleAudioTime = 0;
    }
  }

  /** @param {AudioContext} ctx */
  recordClockSample(ctx) {
    if (ctx.state !== "running") return;
    this.lastClockSampleWallMs = Date.now();
    this.lastClockSampleAudioTime = ctx.currentTime;
    this.hasPlayedOnCtx = true;
    this.clearPostFocusIfAdvanced(ctx);
  }

  /** @param {AudioContext} ctx @returns {boolean} */
  isContextClockStalled(ctx) {
    if (ctx.state !== "running") return false;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return false;
    const nowMs = Date.now();
    if (
      this.needsPostFocusCheck &&
      this.postFocusSampleWallMs > 0 &&
      nowMs - this.postFocusSampleWallMs >= POST_FOCUS_STALL_CHECK_MS &&
      ctx.currentTime - this.postFocusSampleAudioTime < 0.001
    ) {
      return true;
    }
    if (!this.hasPlayedOnCtx || this.lastClockSampleWallMs === 0) return false;
    return (
      nowMs - this.lastClockSampleWallMs >= STALLED_CLOCK_CHECK_MS &&
      ctx.currentTime - this.lastClockSampleAudioTime < 0.001
    );
  }

  /** @returns {AudioContext | null} */
  createFreshContext() {
    const AC = this.getAudioContextCtor();
    if (!AC) return null;
    disposeStaleAudioContext(this.ctx, this.outGain, this.outLimiter);
    const nextCtx = new AC();
    this.ctx = nextCtx;
    this.ctxCtor = AC;
    this.outGain = null;
    this.outLimiter = null;
    this.outBusCtx = null;
    this.resumePromise = null;
    this.resumeStartedAtMs = 0;
    this.primedCtx = null;
    this.lastClockSampleWallMs = 0;
    this.lastClockSampleAudioTime = 0;
    this.postFocusSampleWallMs = 0;
    this.postFocusSampleAudioTime = 0;
    this.hasPlayedOnCtx = false;
    this.needsPostFocusCheck = false;
    this.lastCueEndSec = 0;
    this.cueCursorCtx = nextCtx;
    this.clearPendingPlay();
    nextCtx.onstatechange = () => {
      if (this.ctx !== nextCtx) return;
      if (nextCtx.state === "running") {
        this.resumePromise = null;
        this.resumeStartedAtMs = 0;
        this.ensureOutputBus(nextCtx);
        this.primeHardwareBus(nextCtx);
        this.drainPendingPlay(nextCtx);
      } else if (nextCtx.state !== "closed") {
        this.needsPostFocusCheck = true;
        this.primedCtx = null;
      }
    };
    this.ensureOutputBus(nextCtx);
    return nextCtx;
  }

  /** @param {AudioContext} ctx @returns {Promise<void>} */
  ensureResumed(ctx) {
    if (ctx.state === "running" || ctx.state === "closed") return Promise.resolve();
    if (!this.resumePromise) {
      this.resumeStartedAtMs = Date.now();
      const pending = ctx
        .resume()
        .catch(() => {})
        .then(() => {
          if (this.resumePromise === pending) {
            this.resumePromise = null;
            this.resumeStartedAtMs = 0;
          }
          this.drainPendingPlay(ctx);
        });
      this.resumePromise = pending;
    }
    return this.resumePromise;
  }

  /** @param {boolean} [fromGesture] @returns {AudioContext | null} */
  unlock(fromGesture = true) {
    try {
      if (typeof window === "undefined") return null;
      const AC = this.getAudioContextCtor();
      let ctx = this.ctx;
      const ctorChanged = AC !== null && this.ctxCtor !== AC;
      const resumeHung =
        fromGesture &&
        ctx !== null &&
        ctx.state !== "running" &&
        this.resumeStartedAtMs > 0 &&
        Date.now() - this.resumeStartedAtMs > STALLED_RESUME_TIMEOUT_MS;
      const clockStalled = fromGesture && ctx !== null && this.isContextClockStalled(ctx);
      if (!ctx || ctx.state === "closed" || ctorChanged || resumeHung || clockStalled) {
        ctx = this.createFreshContext();
      }
      if (!ctx) return null;
      this.ensureOutputBus(ctx);
      if (fromGesture) this.primeHardwareBus(ctx);
      if (ctx.state !== "running") {
        void this.ensureResumed(ctx);
      } else {
        this.clearPostFocusIfAdvanced(ctx);
      }
      return ctx;
    } catch {
      return null;
    }
  }

  /** @param {boolean} fromGesture @param {(ctx: AudioContext) => void} play @returns {void} */
  withContext(fromGesture, play) {
    try {
      const ctx = fromGesture ? this.unlock(true) : this.ctx;
      if (!ctx || ctx.state === "closed") return;
      if (ctx.state !== "running") {
        if (!fromGesture) return;
        this.pendingPlay = { ctx, play, queuedAtMs: Date.now() };
        void this.ensureResumed(ctx);
        return;
      }
      this.clearPendingPlay();
      this.ensureOutputBus(ctx);
      play(ctx);
      this.recordClockSample(ctx);
    } catch {
      // Аудио недоступно
    }
  }

  /** @param {AudioContext} ctx @returns {number} */
  now(ctx) {
    return ctx.currentTime + SCHEDULE_LOOKAHEAD_SEC;
  }

  /** @param {AudioContext} ctx @returns {void} */
  syncCueCursor(ctx) {
    if (this.cueCursorCtx === ctx) return;
    this.cueCursorCtx = ctx;
    this.lastCueEndSec = 0;
  }

  /** @param {AudioContext} ctx @param {number} endTimeSec @returns {void} */
  markCueEnd(ctx, endTimeSec) {
    if (!Number.isFinite(endTimeSec)) return;
    this.syncCueCursor(ctx);
    const floorNow = this.now(ctx);
    const safeEnd = Math.max(floorNow, endTimeSec);
    this.lastCueEndSec =
      this.lastCueEndSec < floorNow ? safeEnd : Math.max(this.lastCueEndSec, safeEnd);
  }

  /** @param {AudioContext} ctx @param {number} durationSec @param {number} [minGapSec] @returns {number} */
  reserveCueStart(ctx, durationSec, minGapSec = 0.03) {
    this.syncCueCursor(ctx);
    const baseNow = this.now(ctx);
    const gap = Math.max(0, minGapSec);
    const startSec =
      this.lastCueEndSec > 0 && this.lastCueEndSec + gap > baseNow
        ? this.lastCueEndSec + gap
        : baseNow;
    this.lastCueEndSec = startSec + Math.max(0, durationSec);
    return startSec;
  }

  /** @param {AudioContext} ctx @param {number} durationSec @returns {AudioBuffer} */
  createNoiseBuffer(ctx, durationSec) {
    return createDecayingNoiseBuffer(ctx, durationSec);
  }

  /** @param {AudioContext} ctx @param {number} t @param {number} dur @param {number} bpFreq @param {number} bpQ @param {number} hpFreq @param {number} gain */
  playHighPassedBurst(ctx, t, dur, bpFreq, bpQ, hpFreq, gain) {
    const out = this.ensureOutputBus(ctx);
    scheduleHighPassedBurst(ctx, out, t, dur, bpFreq, bpQ, hpFreq, gain);
  }

  /** @param {AudioContext} ctx @param {number} t @param {number} freq @param {number} dur @param {number} gain @param {OscillatorType} [type] @param {number | null} [endFreq] @param {number} [atk] */
  playTone(ctx, t, freq, dur, gain, type = "sine", endFreq = null, atk = 0.004) {
    scheduleTone(ctx, this.ensureOutputBus(ctx), t, freq, dur, gain, type, endFreq, atk);
  }
}
