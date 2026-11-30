const OUTPUT_BOOST_GAIN = 2.5;
const SCHEDULE_LOOKAHEAD_SEC = 0.006;
const STALLED_CLOCK_CHECK_MS = 650;
const STALLED_RESUME_TIMEOUT_MS = 500;
const UNLOCK_EVENTS = ["mousedown", "mouseup", "click", "touchend", "keydown"];

/**
 * @typedef {import("../core/types.js").ShutterSoundId} ShutterSoundId
 * @typedef {import("../core/types.js").SoundProfile} SoundProfile
 */

/**
 * Низкоуровневый движок Web Audio API:
 * - синглтон AudioContext с глобальной разблокировкой (без pointerdown)
 * - прайминг 1-сэмпловым буфером, выходной лимитер и авто-восстановление зависших часов
 * - базовые примитивы синтеза, ноты профилей и 4 затвора
 */
export class AudioSynthesisEngine {
  constructor() {
    /** @type {AudioContext | null} */
    this.ctx = null;
    /** @type {GainNode | null} */
    this.outGain = null;
    /** @type {Promise<void> | null} */
    this.resumePromise = null;
    this.resumeStartedAtMs = 0;
    /** @type {AudioContext | null} */
    this.primedCtx = null;
    this.lastClockSampleWallMs = 0;
    this.lastClockSampleAudioTime = 0;
    this.hasPlayedOnCtx = false;
    this.needsPostFocusCheck = false;
    this.unlockListenersBound = false;
  }

  /** @returns {void} */
  installGlobalUnlock() {
    if (this.unlockListenersBound || typeof window === "undefined") return;
    this.unlockListenersBound = true;

    const handleGestureUnlock = () => {
      if (
        this.ctx &&
        this.ctx.state === "running" &&
        !this.needsPostFocusCheck &&
        !this.isContextClockStalled(this.ctx)
      ) {
        return;
      }
      this.unlock(true);
    };

    const markFocusCheck = () => {
      this.needsPostFocusCheck = true;
      this.lastClockSampleWallMs = 0;
      if (this.ctx && this.ctx.state !== "closed" && this.ctx.state !== "running") {
        void this.ensureResumed(this.ctx);
      }
    };

    /** @type {AddEventListenerOptions} */
    const opts = { capture: true, passive: true };
    for (const ev of UNLOCK_EVENTS) {
      window.addEventListener(ev, handleGestureUnlock, opts);
    }
    window.addEventListener("focus", markFocusCheck, { passive: true });
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") markFocusCheck();
      });
    }
  }

  /** @returns {typeof AudioContext | null} */
  getAudioContextCtor() {
    if (typeof window === "undefined") return null;
    const win =
      /** @type {Window & { AudioContext?: typeof AudioContext, webkitAudioContext?: typeof AudioContext }} */ (
        window
      );
    return win.AudioContext || win.webkitAudioContext || null;
  }

  /**
   * @param {AudioContext} ctx
   * @returns {AudioNode}
   */
  ensureOutputBus(ctx) {
    if (!this.outGain || this.outGain.context !== ctx) {
      const boost = ctx.createGain();
      boost.gain.value = OUTPUT_BOOST_GAIN;
      boost.gain.setValueAtTime(OUTPUT_BOOST_GAIN, ctx.currentTime);
      try {
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.setValueAtTime(-3, ctx.currentTime);
        limiter.knee.setValueAtTime(6, ctx.currentTime);
        limiter.ratio.setValueAtTime(10, ctx.currentTime);
        limiter.attack.setValueAtTime(0.002, ctx.currentTime);
        limiter.release.setValueAtTime(0.08, ctx.currentTime);
        boost.connect(limiter);
        limiter.connect(ctx.destination);
      } catch {
        boost.connect(ctx.destination);
      }
      this.outGain = boost;
    }
    return this.outGain;
  }

  /**
   * @param {AudioContext} ctx
   * @returns {void}
   */
  primeHardwareBus(ctx) {
    if (this.primedCtx === ctx) return;
    try {
      const buf = ctx.createBuffer(1, 1, Math.max(22050, ctx.sampleRate || 44100));
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
      this.primedCtx = ctx;
    } catch {
      // Игнорируем ограничения окружения
    }
  }

  /** @param {AudioContext} ctx */
  recordClockSample(ctx) {
    if (ctx.state !== "running") return;
    this.lastClockSampleWallMs = Date.now();
    this.lastClockSampleAudioTime = ctx.currentTime;
    this.hasPlayedOnCtx = true;
    this.needsPostFocusCheck = false;
  }

  /**
   * @param {AudioContext} ctx
   * @returns {boolean}
   */
  isContextClockStalled(ctx) {
    if (ctx.state !== "running" || !this.hasPlayedOnCtx || this.lastClockSampleWallMs === 0) {
      return false;
    }
    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      return false;
    }
    if (Date.now() - this.lastClockSampleWallMs < STALLED_CLOCK_CHECK_MS) {
      return false;
    }
    return ctx.currentTime - this.lastClockSampleAudioTime < 0.001;
  }

  /** @returns {AudioContext | null} */
  createFreshContext() {
    const AC = this.getAudioContextCtor();
    if (!AC) return null;
    if (this.ctx && this.ctx.state !== "closed") {
      const stale = this.ctx;
      stale.onstatechange = null;
      void stale.close().catch(() => {});
    }
    const nextCtx = new AC();
    this.ctx = nextCtx;
    this.outGain = null;
    this.resumePromise = null;
    this.resumeStartedAtMs = 0;
    this.primedCtx = null;
    this.lastClockSampleWallMs = 0;
    this.lastClockSampleAudioTime = 0;
    this.hasPlayedOnCtx = false;
    this.needsPostFocusCheck = false;
    nextCtx.onstatechange = () => {
      if (this.ctx !== nextCtx) return;
      if (nextCtx.state === "running") {
        this.resumePromise = null;
        this.resumeStartedAtMs = 0;
        this.ensureOutputBus(nextCtx);
      } else if (nextCtx.state !== "closed") {
        this.needsPostFocusCheck = true;
      }
    };
    this.ensureOutputBus(nextCtx);
    return nextCtx;
  }

  /**
   * @param {AudioContext} ctx
   * @returns {Promise<void>}
   */
  ensureResumed(ctx) {
    if (ctx.state === "running" || ctx.state === "closed") return Promise.resolve();
    if (!this.resumePromise) {
      this.resumeStartedAtMs = Date.now();
      const pending = ctx
        .resume()
        .catch(() => {})
        .finally(() => {
          if (this.resumePromise === pending) {
            this.resumePromise = null;
            this.resumeStartedAtMs = 0;
          }
        });
      this.resumePromise = pending;
    }
    return this.resumePromise;
  }

  /**
   * @param {boolean} [fromGesture]
   * @returns {AudioContext | null}
   */
  unlock(fromGesture = true) {
    try {
      if (typeof window === "undefined") return null;
      let ctx = this.ctx;
      const resumeHung =
        fromGesture &&
        ctx !== null &&
        ctx.state !== "running" &&
        this.resumeStartedAtMs > 0 &&
        Date.now() - this.resumeStartedAtMs > STALLED_RESUME_TIMEOUT_MS;
      const clockStalled = fromGesture && ctx !== null && this.isContextClockStalled(ctx);
      if (!ctx || ctx.state === "closed" || resumeHung || clockStalled) {
        ctx = this.createFreshContext();
      }
      if (!ctx) return null;
      this.ensureOutputBus(ctx);
      if (fromGesture) this.primeHardwareBus(ctx);
      if (ctx.state !== "running") {
        void this.ensureResumed(ctx);
      } else {
        this.needsPostFocusCheck = false;
      }
      return ctx;
    } catch {
      return null;
    }
  }

  /**
   * @param {boolean} fromGesture
   * @param {(ctx: AudioContext) => void} play
   * @returns {void}
   */
  withContext(fromGesture, play) {
    try {
      const ctx = fromGesture ? this.unlock(true) : this.ctx;
      if (!ctx || ctx.state === "closed") return;
      this.ensureOutputBus(ctx);
      if (ctx.state !== "running") {
        const pending = this.ensureResumed(ctx);
        void pending.then(() => {
          if (this.ctx === ctx && ctx.state === "running") {
            this.ensureOutputBus(ctx);
            this.primeHardwareBus(ctx);
            play(ctx);
            this.recordClockSample(ctx);
          }
        });
        return;
      }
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

  /** @param {AudioContext} ctx @param {number} durationSec @returns {AudioBuffer} */
  createNoiseBuffer(ctx, durationSec) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
    }
    return buf;
  }

  /** @param {AudioContext} ctx @param {number} startTime @param {number} durationSec @param {number} bpFreq @param {number} bpQ @param {number} hpFreq @param {number} gainVal @returns {void} */
  playHighPassedBurst(ctx, startTime, durationSec, bpFreq, bpQ, hpFreq, gainVal) {
    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, durationSec);
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.setValueAtTime(hpFreq, startTime);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(bpFreq, startTime);
    bp.Q.setValueAtTime(bpQ, startTime);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(gainVal, startTime + 0.0018);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);
    src.connect(hp);
    hp.connect(bp);
    bp.connect(g);
    g.connect(this.ensureOutputBus(ctx));
    src.start(startTime);
    src.stop(startTime + durationSec + 0.005);
  }

  /** @param {AudioContext} ctx @param {number} startTime @param {number} freq @param {number} durationSec @param {number} gainVal @param {OscillatorType} [type] @param {number | null} [endFreq] @param {number} [attackSec] @returns {void} */
  playTone(
    ctx,
    startTime,
    freq,
    durationSec,
    gainVal,
    type = "sine",
    endFreq = null,
    attackSec = 0.004
  ) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + durationSec * 0.85);
    }
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(gainVal, startTime + attackSec);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);
    osc.connect(g);
    g.connect(this.ensureOutputBus(ctx));
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.01);
  }
}
