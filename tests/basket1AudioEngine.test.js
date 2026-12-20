import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioSynthesisEngine } from "../src/services/audioEngine.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioFxV13 from "../src/services/audioFxV13.js";
import { playXraySuedePulse, scheduleNoteAt } from "../src/services/audioProfiles.js";
import * as voiceSvc from "../src/services/audioVoiceService.js";
import { playMistReadyChord } from "../src/services/mistLoaderAudio.js";
import * as webAudio from "../src/services/webAudioService.js";

/** @param {{ state?: AudioContextState, hasClose?: boolean }} [opts] */
function makeAudioEnv(opts = {}) {
  const env = {
    created: /** @type {any[]} */ ([]),
    oscNodes: /** @type {any[]} */ ([]),
    bufNodes: /** @type {any[]} */ ([]),
    primeNodes: /** @type {any[]} */ ([]),
    boostGains: /** @type {number[]} */ ([]),
    burstPeaks: /** @type {number[]} */ ([]),
    limiterCfg: /** @type {Record<string, number>} */ ({})
  };
  const param = (/** @type {string} */ k) => ({
    setValueAtTime: vi.fn((v) => (env.limiterCfg[k] = v))
  });
  const mk = (/** @type {Record<string, any>} */ x) =>
    /** @type {any} */ ({ connect: vi.fn(), disconnect: vi.fn(), ...x });

  class MockAudioContext {
    constructor() {
      /** @type {AudioContextState} */
      this.state = opts.state ?? "running";
      this.currentTime = 2.0;
      this.sampleRate = 44100;
      this.destination = { id: "dest" };
      this.onstatechange = /** @type {(() => void) | null} */ (null);
      this._resolveResume = /** @type {(() => void) | null} */ (null);
      this.resume = vi.fn(() =>
        this.state === "running"
          ? Promise.resolve()
          : new Promise(
              (res) => (this._resolveResume = () => ((this.state = "running"), res(undefined)))
            )
      );
      if (opts.hasClose !== false) this.close = vi.fn().mockResolvedValue(undefined);
      env.created.push(this);
    }
    createGain() {
      const g = mk({ __peak: 0, gain: { value: 1, exponentialRampToValueAtTime: vi.fn() } });
      g.gain.setValueAtTime = vi.fn((v) => v > 1 && env.boostGains.push(v));
      g.gain.linearRampToValueAtTime = vi.fn((v) => (g.__peak = Math.max(g.__peak, v)));
      return g;
    }
    createDynamicsCompressor() {
      const keys = ["threshold", "knee", "ratio", "attack", "release"];
      return mk(Object.fromEntries(keys.map((k) => [k, param(k)])));
    }
    createBiquadFilter() {
      const f = mk({
        type: "lowpass",
        __next: null,
        frequency: { setValueAtTime: vi.fn() },
        Q: { setValueAtTime: vi.fn() }
      });
      f.connect = vi.fn((d) => (f.__next = d));
      return f;
    }
    createBuffer(/** @type {number} */ _c, /** @type {number} */ len) {
      return { length: len, getChannelData: () => new Float32Array(len) };
    }
    createBufferSource() {
      const s = mk({ buffer: null, __next: null, startAt: -1, onended: null, stop: vi.fn() });
      s.connect = vi.fn((d) => (s.__next = d));
      s.start = vi.fn((t) => {
        s.startAt = t;
        if (s.buffer && s.buffer.length <= 1) env.primeNodes.push(s);
        else {
          const g = s.__next?.__next?.__next;
          if (g && typeof g.__peak === "number") env.burstPeaks.push(g.__peak);
          env.bufNodes.push(s);
        }
      });
      return s;
    }
    createOscillator() {
      const o = mk({
        type: "sine",
        startAt: -1,
        onended: null,
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        stop: vi.fn()
      });
      o.start = vi.fn((t) => (o.startAt = t));
      env.oscNodes.push(o);
      return o;
    }
  }
  return { MockAudioContext, ...env };
}

function resetAudioFxState() {
  Object.assign(AudioFX.engine, new AudioSynthesisEngine());
  Object.assign(AudioFX, { lastDetentAtMs: 0, lastXrayStartAt: 0 });
  AudioFX.xraySuedeStop();
  AudioFX.setEnabled(true);
  AudioFX.setSoundProfile("kalimba");
  AudioFX.setShutterSoundId("crystal");
  AudioFX.resetProximityGate();
}

/** @param {any[]} voices @param {ReturnType<typeof vi.fn>} [speak] */
const makeSynth = (voices, speak = vi.fn()) => ({
  speaking: false,
  pending: false,
  getVoices: vi.fn(() => voices),
  addEventListener: vi.fn(),
  speak,
  cancel: vi.fn(),
  resume: vi.fn()
});

describe("Basket 1 Audio Engine (AUD-01..05, 07, 08, 10, 11)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-01T12:00:00Z"));
    resetAudioFxState();
  });

  afterEach(() => {
    voiceSvc.setSpeechUnavailableHandler(null);
    voiceSvc.cancelSpeech();
    resetAudioFxState();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("AUD-01: single AudioContext, safe ctxCtor swap without .close(), and 1-shot unlock", () => {
    const env1 = makeAudioEnv({ hasClose: false });
    const map = /** @type {Map<string, Array<{ fn: Function, opts: any }>>} */ (new Map());
    const fakeWin = {
      AudioContext: env1.MockAudioContext,
      addEventListener: vi.fn((e, f, o) => map.set(e, [...(map.get(e) || []), { fn: f, opts: o }])),
      removeEventListener: vi.fn((e, f, o) => {
        const cap = Boolean(o?.capture);
        map.set(
          e,
          (map.get(e) || []).filter((l) => l.fn !== f || Boolean(l.opts?.capture) !== cap)
        );
      })
    };
    vi.stubGlobal("window", fakeWin);

    voiceSvc.installAudioUnlockListener();
    const unlockSpy = vi.spyOn(AudioFX.engine, "unlock");
    map.get("mousedown")?.[0]?.fn();
    expect(fakeWin.removeEventListener).toHaveBeenCalledTimes(5);
    expect(fakeWin.removeEventListener.mock.calls.every((c) => c[2]?.capture === true)).toBe(true);
    expect([map.get("mouseup")?.length, map.get("click")?.length]).toEqual([0, 0]);
    expect(unlockSpy).toHaveBeenCalledTimes(1);

    const ctxA = webAudio.ensureAudioContext();
    webAudio.playShutterSound();
    webAudio.playCountdownTick();
    webAudio.playVoiceFallbackTone();
    expect([env1.created.length, ctxA === AudioFX.engine.ctx]).toEqual([1, true]);

    AudioFX.engine.markCueEnd(/** @type {any} */ (ctxA), 5.0);
    const [oldGain, oldLim] = [AudioFX.engine.outGain, AudioFX.engine.outLimiter];
    fakeWin.AudioContext = makeAudioEnv({ hasClose: true }).MockAudioContext;
    const ctxB = webAudio.ensureAudioContext();
    expect(ctxB).not.toBe(ctxA);
    expect(oldGain?.disconnect).toHaveBeenCalledTimes(1);
    expect(oldLim?.disconnect).toHaveBeenCalledTimes(1);
    expect([AudioFX.engine.lastCueEndSec, AudioFX.engine.pendingPlay]).toEqual([0, null]);
  });

  it("AUD-02: strict 0 voices on mute, clearPendingPlay, and 1-shot poseSelect(false)", async () => {
    const env = makeAudioEnv({ state: "suspended" });
    vi.stubGlobal("window", { AudioContext: env.MockAudioContext, addEventListener: vi.fn() });

    AudioFX.playTick();
    expect(AudioFX.engine.pendingPlay).not.toBeNull();
    AudioFX.setEnabled(false);
    expect(AudioFX.engine.pendingPlay).toBeNull();
    env.created[0]._resolveResume?.();
    await Promise.resolve();
    await Promise.resolve();

    webAudio.playShutterSound();
    webAudio.playCountdownTick();
    webAudio.playVoiceFallbackTone();
    audioFxV13.playUnclumpSpark(true);
    expect(playMistReadyChord()).toBe(false);
    expect([env.oscNodes.length, env.bufNodes.length]).toEqual([0, 0]);

    AudioFX.setEnabled(true);
    const withCtxSpy = vi.spyOn(AudioFX.engine, "withContext");
    AudioFX.poseSelect(false);
    expect(withCtxSpy).toHaveBeenCalledTimes(1);
  });

  it("AUD-10: suppresses timer fallback tone in all 3 paths; keeps non-timer & speakTest", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const env = makeAudioEnv();
    class FakeUtt {
      /** @param {string} text */
      constructor(text) {
        this.text = text;
        this.onerror = null;
      }
    }
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtt);
    const setSynth = (/** @type {any} */ s) => {
      const w = s
        ? { AudioContext: env.MockAudioContext, speechSynthesis: s }
        : { AudioContext: env.MockAudioContext };
      vi.stubGlobal("window", w);
    };

    setSynth(null);
    expect(voiceSvc.speakRussianHint("Три", true, 1000, 0, "t3", true).ok).toBe(false);
    expect(env.oscNodes).toHaveLength(0);
    const stepRes = voiceSvc.speakRussianHint("Шаг назад", true, 5000, 0, "step_back", true);
    expect([stepRes.fallback, env.oscNodes.length]).toEqual(["tone", 2]);

    setSynth(makeSynth([]));
    expect(voiceSvc.speakRussianHint("Два", true, 9000, 0, "t2", true).ok).toBe(true);
    await vi.advanceTimersByTimeAsync(1500);
    expect(env.oscNodes).toHaveLength(2);

    const speakErr = vi.fn();
    setSynth(makeSynth([{ lang: "ru-RU" }], speakErr));
    expect(voiceSvc.speakRussianHint("Один", true, 12000, 0, "t1", true).ok).toBe(true);
    speakErr.mock.calls[0][0].onerror?.({ error: "synthesis-failed" });
    expect(env.oscNodes).toHaveLength(2);

    const boom = vi.fn(() => {
      throw new Error("boom");
    });
    setSynth(makeSynth([{ lang: "ru-RU" }], boom));
    const errRes = voiceSvc.speakRussianHint("Три", true, 15000, 0, "t3", true);
    expect([errRes.ok, errRes.reason, env.oscNodes.length]).toEqual([false, "error", 2]);

    expect(voiceSvc.primeSpeechSynthesis({ speakTest: true }).supported).toBe(false);
    expect(env.oscNodes).toHaveLength(4);
    AudioFX.setEnabled(false);
    voiceSvc.primeSpeechSynthesis({ speakTest: true });
    expect(env.oscNodes).toHaveLength(4);
  });

  it("AUD-03: Parktronic 1-shot lock, 5% hysteresis, and non-gesture suspended guard", () => {
    const env = makeAudioEnv({ state: "suspended" });
    vi.stubGlobal("window", { AudioContext: env.MockAudioContext });
    AudioFX.unlock(true);
    const ping = (/** @type {number} */ m) => AudioFX.proximityPing(m, 85, true, false, false);
    expect([ping(90), AudioFX.lastProximityLocked]).toEqual([false, false]);

    env.created[0].state = "running";
    expect([ping(86), AudioFX.lastProximityLocked]).toEqual([true, true]);
    const lockedCount = env.oscNodes.length;
    vi.advanceTimersByTime(500);
    expect([ping(92), ping(82), env.oscNodes.length]).toEqual([false, false, lockedCount]);

    expect([ping(80), AudioFX.lastProximityLocked]).toEqual([false, false]);
    expect(ping(86)).toBe(true);
    expect(env.oscNodes.length).toBeGreaterThan(lockedCount);
    expect([ping(0), AudioFX.lastProximityLocked]).toEqual([false, false]);
  });

  it("AUD-04 & AUD-05: pendingPlay 1-slot 300ms TTL, post-focus stall 180ms, running-only prime", async () => {
    const env = makeAudioEnv({ state: "suspended" });
    vi.stubGlobal("window", { AudioContext: env.MockAudioContext });
    const engine = new AudioSynthesisEngine();
    const ctx1 = engine.unlock(true);
    expect([env.primeNodes.length, engine.primedCtx]).toEqual([1, null]);

    const [bg, p1, p2, p3] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    engine.withContext(false, bg);
    engine.withContext(true, p1);
    engine.withContext(true, p2);
    expect([bg.mock.calls.length, env.created[0].resume.mock.calls.length]).toEqual([0, 1]);
    env.created[0]._resolveResume?.();
    env.created[0].onstatechange?.();
    await Promise.resolve();
    expect(engine.primedCtx).toBe(ctx1);
    expect([p1.mock.calls.length, p2.mock.calls.length]).toEqual([0, 1]);

    env.created[0].state = "suspended";
    engine.withContext(true, p3);
    vi.advanceTimersByTime(350);
    env.created[0]._resolveResume?.();
    await Promise.resolve();
    expect(p3).not.toHaveBeenCalled();

    const savedWall = engine.lastClockSampleWallMs;
    engine.markFocusCheck();
    expect([engine.lastClockSampleWallMs, engine.primedCtx]).toEqual([savedWall, null]);
    vi.advanceTimersByTime(190);
    expect(engine.isContextClockStalled(/** @type {any} */ (ctx1))).toBe(true);
    const ctx2 = engine.unlock(true);
    expect(ctx2).not.toBe(ctx1);
    engine.markFocusCheck();
    vi.advanceTimersByTime(190);
    env.created[1].currentTime += 0.2;
    expect(engine.isContextClockStalled(/** @type {any} */ (ctx2))).toBe(false);
    expect(engine.unlock(true)).toBe(ctx2);
  });

  it("AUD-11, AUD-07 & AUD-08: headroom, onended disconnect, cue stagger, Unclump/MistReady", () => {
    const env = makeAudioEnv();
    vi.stubGlobal("window", { AudioContext: env.MockAudioContext });
    AudioFX.unlock(true);
    const l = env.limiterCfg;
    const lim = [env.boostGains[0], l.threshold, l.knee, l.ratio, l.attack, l.release];
    expect(lim).toEqual([1.5, -3, 3, 16, 0.001, 0.08]);

    AudioFX.shutter(true, false, "leica");
    expect(env.bufNodes[0].startAt).toBeLessThan(2.05);
    expect(env.burstPeaks.slice(0, 2)).toEqual([0.36, 0.38]);
    scheduleNoteAt(AudioFX.engine, /** @type {any} */ (AudioFX.engine.ctx), "studio", 659.25, 0.25);
    expect(env.burstPeaks.at(-1)).toBe(0.36);

    const i1 = env.oscNodes.length;
    audioFxV13.playBurstBestChime(false);
    const t1 = env.oscNodes[i1].startAt;
    expect(t1).toBeGreaterThanOrEqual(2.006 + 0.11 + 0.17 - 1e-6);
    const i2 = env.oscNodes.length;
    audioFxV13.playPlaylistAdvanceStep(false);
    const t2 = env.oscNodes[i2].startAt;
    expect(t2).toBeGreaterThanOrEqual(t1 + 0.175 + 0.05 - 1e-6);
    const i3 = env.oscNodes.length;
    audioFxV13.playPlaylistCompleteChord(false);
    expect(env.oscNodes[i3].startAt).toBeGreaterThanOrEqual(t2 + 0.14 + 0.05 - 1e-6);

    playXraySuedePulse(AudioFX.engine, /** @type {any} */ (AudioFX.engine.ctx), "kalimba");
    webAudio.playVoiceFallbackTone();
    for (const n of [...env.primeNodes, ...env.bufNodes, ...env.oscNodes]) {
      expect(typeof n.onended).toBe("function");
      n.onended();
      expect(n.disconnect).toHaveBeenCalled();
    }

    audioFxV13.playUnclumpSpark(false);
    expect([audioFxV13.wasUnclumpSparkRecent(150), playMistReadyChord()]).toEqual([true, false]);
    vi.advanceTimersByTime(160);
    expect([audioFxV13.wasUnclumpSparkRecent(150), playMistReadyChord()]).toEqual([false, true]);
  });
});
