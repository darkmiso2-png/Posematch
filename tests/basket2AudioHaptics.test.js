/* global document, Blob */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioSynthesisEngine } from "../src/services/audioEngine.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as b2 from "../src/services/audioFxBasket2.js";
import * as v13 from "../src/services/audioFxV13.js";
import { previewShutterCombo, previewSoundProfile } from "../src/services/audioProfiles.js";
import {
  Haptics,
  isHapticsVibrationSupported,
  setNativeHapticsProvider
} from "../src/services/hapticsService.js";
import { playMistAppearChime, playMistReadyChord } from "../src/services/mistLoaderAudio.js";
import * as shotMedia from "../src/services/shotMediaService.js";
import * as store from "../src/state/store.js";
import {
  createCameraBurstPlaylistFlow,
  PLAYLIST_VOICE_DELAY_BURST_MS
} from "../src/ui/cameraBurstPlaylistFlow.js";
import { createCameraFrameFeedback } from "../src/ui/cameraFrameFeedback.js";
import { createCameraShotCapture } from "../src/ui/cameraShotCapture.js";
import { createCameraHorizonOverlay } from "../src/ui/screens/cameraHorizonOverlay.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {AudioContextState} [state] */
function createAudioSpyEnv(state = "running") {
  /** @type {any[]} */
  const oscs = [];
  /** @type {any[]} */
  const bursts = [];
  const mk = (/** @type {Record<string, any>} */ x) =>
    /** @type {any} */ ({ connect: vi.fn(), disconnect: vi.fn(), ...x });
  const param = (/** @type {any} */ fn = () => {}) => ({ setValueAtTime: vi.fn(fn) });
  const ctx = {
    state,
    currentTime: 10.0,
    sampleRate: 44100,
    destination: { id: "dest" },
    onstatechange: null,
    resume: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    createGain() {
      const rec = { peak: 0 };
      const lin = vi.fn((/** @type {number} */ v) => (rec.peak = Math.max(rec.peak, v)));
      return mk({
        __rec: rec,
        gain: {
          value: 1,
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: lin,
          exponentialRampToValueAtTime: vi.fn()
        }
      });
    },
    createDynamicsCompressor: () =>
      mk({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createBiquadFilter() {
      const f = mk({ type: "lowpass", __f: 0, __q: 0, __n: null });
      f.frequency = param((/** @type {number} */ v) => (f.__f = v));
      f.Q = param((/** @type {number} */ v) => (f.__q = v));
      f.connect = vi.fn((d) => (f.__n = d));
      return f;
    },
    createBuffer: (/** @type {number} */ _c, /** @type {number} */ len) => ({
      length: len,
      getChannelData: () => new Float32Array(len)
    }),
    createBufferSource() {
      let [dest, entry] = [/** @type {any} */ (null), /** @type {any} */ (null)];
      const s = mk({ buffer: null, onended: null });
      s.connect = vi.fn((d) => (dest = d));
      s.start = vi.fn((/** @type {number} */ t) => {
        if (s.buffer && s.buffer.length <= 1) return;
        const bp = dest?.__n;
        entry = {
          hp: dest?.__f ?? 0,
          bp: bp?.__f ?? 0,
          q: bp?.__q ?? 0,
          startAt: t,
          stopAt: t,
          gain: bp?.__n?.__rec?.peak ?? 0,
          src: s
        };
        bursts.push(entry);
      });
      s.stop = vi.fn((/** @type {number} */ t) => entry && (entry.stopAt = t));
      return s;
    },
    createOscillator() {
      let gNode = /** @type {any} */ (null);
      const o = mk({
        type: "sine",
        freq: 0,
        endFreq: null,
        startAt: 0,
        stopAt: 0,
        gain: 0,
        onended: null
      });
      o.frequency = {
        setValueAtTime: vi.fn((/** @type {number} */ f) => (o.freq = f)),
        exponentialRampToValueAtTime: vi.fn((/** @type {number} */ f) => (o.endFreq = f))
      };
      o.connect = vi.fn((d) => (gNode = d));
      o.start = vi.fn(
        (/** @type {number} */ t) => ((o.startAt = t), (o.gain = gNode?.__rec?.peak ?? 0))
      );
      o.stop = vi.fn((/** @type {number} */ t) => (o.stopAt = t));
      oscs.push(o);
      return o;
    }
  };
  return {
    ctx,
    oscs,
    bursts,
    freqs: () => oscs.map((o) => o.freq),
    types: () => oscs.map((o) => o.type),
    bps: () => bursts.map((b) => b.bp),
    reset: () => ((oscs.length = 0), (bursts.length = 0))
  };
}

/** @param {string} dir @returns {string[]} */
function walkJs(dir) {
  /** @type {string[]} */
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkJs(full));
    else if (e.name.endsWith(".js")) out.push(full);
  }
  return out;
}

function resetAudioFx() {
  Object.assign(AudioFX.engine, new AudioSynthesisEngine());
  Object.assign(AudioFX, { lastDetentAtMs: 0, lastXrayStartAt: 0 });
  AudioFX.xraySuedeStop();
  AudioFX.setEnabled(true);
  AudioFX.setSoundProfile("kalimba");
  AudioFX.setShutterSoundId("crystal");
  AudioFX.resetProximityGate();
}

const adv = (/** @type {number} */ ms) => vi.advanceTimersByTime(ms);
const setProf = (/** @type {"kalimba" | "studio"} */ p) => AudioFX.setSoundProfile(p);

describe("Basket 2 (@audio-haptics): 11 Web Audio recipes, 3 rules & burst cadence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
    resetAudioFx();
  });

  afterEach(() => {
    setNativeHapticsProvider(null);
    resetAudioFx();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("verifies all 11 Basket 2 recipes in kalimba & studio, 0 B5 (except themeChord mint), and onended cleanup", () => {
    const env = createAudioSpyEnv("running");
    vi.stubGlobal("window", { AudioContext: vi.fn(() => env.ctx), addEventListener: vi.fn() });
    AudioFX.unlock(true);
    env.reset();
    /** @type {number[]} */
    const nonMint = [];
    const flush = () => {
      for (const o of env.oscs) nonMint.push(o.freq);
      for (const n of [...env.oscs, ...env.bursts.map((b) => b.src)]) {
        expect(typeof n.onended).toBe("function");
        n.onended();
        expect(n.disconnect).toHaveBeenCalled();
      }
      env.reset();
    };
    const check = (
      /** @type {"kalimba" | "studio"} */ prof,
      /** @type {() => void} */ run,
      /** @type {{ f: number[], t?: string[], b?: number[] }} */ exp
    ) => {
      setProf(prof);
      run();
      expect(env.freqs()).toEqual(exp.f);
      if (exp.t) expect(env.types()).toEqual(exp.t);
      if (exp.b) expect(env.bps()).toEqual(exp.b);
      flush();
    };

    // 1. shutter_crystal & 2. shutter_drop
    AudioFX.shutter(true, false, "crystal");
    expect(env.bps()).toEqual([3500, 4600]);
    expect(env.bursts.map((b) => b.hp)).toEqual([1800, 2100]);
    expect(env.freqs()).toEqual([1760, 2637]);
    expect(env.oscs.map((o) => o.gain)).toEqual([0.068, 0.046]);
    flush();
    AudioFX.shutter(true, false, "drop");
    expect(env.bursts[0]).toMatchObject({ bp: 3200, hp: 1600, gain: 0.22 });
    expect(env.oscs[0]).toMatchObject({ freq: 1046.5, endFreq: 1567.98, gain: 0.115 });
    flush();

    // 3. burst_tick, 4. burst_best, 5. pose_lock (0 B5), 6. pitch_lock (220ms)
    check("kalimba", () => [0, 1, 2].forEach((s) => b2.playBurstTick(s, true)), {
      f: [659.25, 783.99, 1046.5],
      b: [2600, 2950, 3300]
    });
    check("studio", () => [-2, 1, 9].forEach((s) => b2.playBurstTick(s, true)), {
      t: ["triangle", "triangle", "triangle"],
      f: [1180, 1320, 1460],
      b: [2900, 3350, 3800]
    });
    check("kalimba", () => (adv(400), v13.playBurstBestChime(false)), {
      t: ["sine", "sine", "sine", "triangle"],
      f: [659.25, 783.99, 1046.5, 1567.98]
    });
    check("studio", () => (adv(400), v13.playBurstBestChime(false)), {
      b: [3300],
      f: [783.99, 1046.5]
    });
    check("kalimba", () => AudioFX.proximityPing(82, 80, true, false, false), {
      f: [659.25, 783.99, 1046.5]
    });
    check(
      "studio",
      () => (AudioFX.resetProximityGate(), AudioFX.proximityPing(82, 80, true, false, false)),
      { b: [3200, 3800], f: [1046.5, 1567.98] }
    );
    check(
      "kalimba",
      () => (adv(300), v13.playPitchLockPing(false), adv(200), v13.playPitchLockPing(false)),
      { b: [2500], t: ["triangle", "sine"], f: [587.33, 880] }
    );
    check("studio", () => (adv(250), v13.playPitchLockPing(false)), {
      b: [3100],
      t: ["triangle"],
      f: [880]
    });

    // 7. parktronic_step (5 steps, pure studio freq without *1.5 B5, 320ms cooldown)
    const penta5 = [523.25, 587.33, 659.25, 783.99, 880];
    for (const prof of /** @type {const} */ (["kalimba", "studio"])) {
      setProf(prof);
      AudioFX.resetProximityGate();
      for (const s of [24, 38, 52, 66, 78]) {
        adv(330);
        expect(AudioFX.proximityPing(s, 80, true, false, false)).toBe(true);
      }
      if (prof === "studio") expect([env.freqs(), env.bursts.length]).toEqual([penta5, 5]);
      else {
        expect(env.oscs.filter((o) => o.type === "sine").map((o) => o.freq)).toEqual(penta5);
        expect([env.oscs[0].gain, env.oscs.at(-2).gain]).toEqual([0.075, 0.125]);
      }
      flush();
    }
    AudioFX.resetProximityGate();
    adv(400);
    expect(AudioFX.proximityPing(30, 80, true, false, false)).toBe(true);
    adv(300);
    expect(AudioFX.proximityPing(55, 80, true, false, false)).toBe(false);
    adv(30);
    expect(AudioFX.proximityPing(55, 80, true, false, false)).toBe(true);
    flush();

    // 8. pose_select, 9. heart_pluck (+3rd overtones), seriesStep, 10. error_thud, 11. mentor_tip
    check("kalimba", () => AudioFX.poseSelect(true), {
      t: ["sine", "sine", "triangle"],
      f: [659.25, 783.99, 1567.98]
    });
    check("kalimba", () => AudioFX.heartPluck(true), {
      t: ["sine", "sine", "triangle"],
      f: [587.33, 880, 1318.5]
    });
    AudioFX.heartPluck(false);
    expect(env.oscs[0]).toMatchObject({ freq: 587.33, endFreq: 440 });
    flush();
    AudioFX.seriesStep(3, true);
    expect(env.freqs()).toEqual([659.25, 1318.5]);
    AudioFX.seriesStep(2, false);
    expect(env.oscs.at(-1)).toMatchObject({ freq: 587.33, endFreq: 440 });
    flush();
    check("studio", () => AudioFX.poseSelect(true), { b: [2400], f: [783.99, 1046.5] });
    check("studio", () => AudioFX.heartPluck(true), { b: [2800], f: [587.33, 880] });
    check("studio", () => AudioFX.seriesStep(4, true), { f: [783.99] });
    check("kalimba", () => (adv(200), v13.playErrorThud(true), adv(120), v13.playErrorThud(true)), {
      f: [523.25, 392]
    });
    check("studio", () => (adv(160), v13.playErrorThud(true)), {
      b: [1050, 880],
      t: ["triangle", "triangle"],
      f: [523.25, 392]
    });
    check("kalimba", () => (adv(200), b2.playMentorTip(true), adv(60), b2.playMentorTip(true)), {
      t: ["sine", "sine", "triangle"],
      f: [659.25, 880, 1318.5]
    });
    check("studio", () => (adv(100), b2.playMentorTip(true)), { b: [2700], f: [659.25, 880] });

    setProf("kalimba");
    playMistAppearChime();
    playMistReadyChord();
    previewSoundProfile(AudioFX, "studio");
    previewShutterCombo(AudioFX, "crystal", "kalimba");
    flush();
    expect(nonMint.some((f) => Math.abs(f - 987.77) < 0.5)).toBe(false);
    AudioFX.themeChord("mint");
    expect(env.freqs()).toEqual([659.25, 987.77, 1318.5]);
  });

  it("Rule 1: enforces strict 0 voices on Mute across all cues and 0 force bypasses in src/", () => {
    const env = createAudioSpyEnv("running");
    vi.stubGlobal("window", { AudioContext: vi.fn(() => env.ctx), addEventListener: vi.fn() });
    AudioFX.unlock(true);
    env.reset();
    AudioFX.setEnabled(false);
    adv(1000);

    const runAllMuted = () => {
      AudioFX.toggleSwitch(false, true);
      AudioFX.toggleSwitch(true, true);
      AudioFX.shutter(true, true, "crystal");
      AudioFX.playKalimbaNote(true);
      AudioFX.kalimbaReadyChord(true);
      AudioFX.playTick(1);
      AudioFX.softDismiss(true);
      AudioFX.poseSelect(true);
      AudioFX.heartPluck(true, true);
      AudioFX.seriesStep(2, true, true);
      AudioFX.playDetent(0.5, 1);
      AudioFX.themeChord("opal");
      AudioFX.opticalDroplet(true);
      AudioFX.photoLandDroplet(true);
      AudioFX.proximityPing(92, 80, true, true, true);
      AudioFX.xraySuedeStart();
      AudioFX.countdownTick(true);
      for (const fn of [
        v13.playErrorThud,
        v13.playApertureSnap,
        v13.playUnclumpSpark,
        v13.playPitchLockPing,
        v13.playBurstBestChime,
        v13.playPlaylistAdvanceStep,
        v13.playPlaylistCompleteChord,
        v13.playAnchorPinTick,
        v13.playXrayFocusTick,
        b2.playMentorTip,
        b2.playHorizonWhisper
      ])
        fn(true);
      b2.playBurstTick(0, true);
      playMistAppearChime();
      playMistReadyChord();
      previewSoundProfile(AudioFX, "kalimba");
      previewShutterCombo(AudioFX, "crystal", "kalimba");
    };
    runAllMuted();
    expect([env.oscs.length, env.bursts.length]).toEqual([0, 0]);

    for (const file of walkJs(path.resolve("src"))) {
      const text = fs.readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/toggleSwitch\([^)]*,\s*true\s*\)/);
      expect(text, file).not.toMatch(/AudioFX\.shutter\([^,]+,\s*true\b/);
      expect(text, file).not.toMatch(/!this\.audioFxEnabled\s*&&\s*!force/);
    }
  });

  it("Rule 2: iOS 18ms Horizon Whisper fallback, 450ms cooldown, running guard & overlay routing", () => {
    installPosesMinimalDom();
    const env = createAudioSpyEnv("suspended");
    vi.stubGlobal("window", { AudioContext: vi.fn(() => env.ctx), addEventListener: vi.fn() });
    AudioFX.unlock(true);
    env.reset();

    b2.playHorizonWhisper(false);
    expect(env.oscs).toHaveLength(0);
    env.ctx.state = "running";
    adv(500);
    b2.playHorizonWhisper(false);
    expect(env.oscs[0]).toMatchObject({ type: "sine", freq: 1046.5, gain: 0.045 });
    expect(env.oscs[0].stopAt - env.oscs[0].startAt).toBeCloseTo(0.028, 3);
    adv(400);
    b2.playHorizonWhisper(false);
    expect(env.oscs).toHaveLength(1);
    adv(60);
    b2.playHorizonWhisper(false);
    expect(env.oscs).toHaveLength(2);

    vi.stubGlobal("navigator", {});
    expect(isHapticsVibrationSupported()).toBe(false);
    const [tickSpy, whisperSpy] = [vi.spyOn(Haptics, "tick"), vi.spyOn(b2, "playHorizonWhisper")];
    const overlay = createCameraHorizonOverlay();
    adv(500);
    overlay.updateReading({ angleDeg: 10, isLevel: false, pitchDeg: 0, hasData: true });
    overlay.updateReading({ angleDeg: 0, isLevel: true, pitchDeg: 0, hasData: true });
    expect([whisperSpy.mock.calls, tickSpy.mock.calls.length]).toEqual([[[false]], 0]);

    vi.stubGlobal("navigator", { vibrate: vi.fn() });
    expect(isHapticsVibrationSupported()).toBe(true);
    overlay.updateReading({ angleDeg: 8, isLevel: false, pitchDeg: 0, hasData: true });
    adv(500);
    overlay.updateReading({ angleDeg: 0, isLevel: true, pitchDeg: 0, hasData: true });
    expect([tickSpy.mock.calls.length, whisperSpy.mock.calls.length]).toEqual([1, 1]);
  });

  it("Rule 3: burst 1-based->0-based tick + Haptics.tick, +170ms burst_best gap, playlist TTS & focusLock hysteresis", async () => {
    installPosesMinimalDom();
    const env = createAudioSpyEnv("running");
    vi.stubGlobal("window", { AudioContext: vi.fn(() => env.ctx), addEventListener: vi.fn() });
    AudioFX.unlock(true);
    env.reset();

    const [tickSpy, hTickSpy] = [vi.spyOn(b2, "playBurstTick"), vi.spyOn(Haptics, "tick")];
    const [shSpy, hShSpy] = [vi.spyOn(AudioFX, "shutter"), vi.spyOn(Haptics, "shutter")];
    vi.spyOn(shotMedia, "captureVideoFrameBlob").mockResolvedValue({
      imageBlob: new Blob(["x"]),
      imageUrl: "blob:shot"
    });
    const view = /** @type {any} */ ({
      video: document.createElement("video"),
      triggerFlash: vi.fn(),
      onShotCaptured: vi.fn()
    });
    const cap = createCameraShotCapture(view, () => null);
    for (const idx of [1, 2, 3]) {
      await cap.takeShot(88, false, idx === 1, null, {
        burstMeta: { burstGroupId: "bg-1", burstIndex: idx, burstCount: 3 }
      });
    }
    expect(tickSpy.mock.calls).toEqual([
      [0, true],
      [1, false],
      [2, false]
    ]);
    expect([hTickSpy.mock.calls.length, shSpy.mock.calls.length, hShSpy.mock.calls.length]).toEqual(
      [3, 0, 0]
    );

    const lastEnd = AudioFX.engine.lastCueEndSec;
    expect(lastEnd).toBeCloseTo(10.006 + 0.032, 4);
    const iBest = env.oscs.length;
    adv(400);
    const qIds = store
      .getState()
      .presets.slice(0, 2)
      .map((p) => p.id);
    store.startPoseQueue(qIds);
    const speakHint = vi.fn();
    const flow = createCameraBurstPlaylistFlow({ isCameraViewActive: () => true, speakHint });
    v13.playBurstBestChime(false);
    const bestStart = env.oscs[iBest].startAt;
    expect(bestStart - lastEnd).toBeGreaterThanOrEqual(0.17 - 1e-6);
    const iPl = env.oscs.length;
    flow.schedulePlaylistPostShot(true);
    expect(env.oscs[iPl].startAt - (bestStart + 0.175)).toBeGreaterThanOrEqual(0.05 - 1e-6);
    adv(PLAYLIST_VOICE_DELAY_BURST_MS - 1);
    expect(speakHint).not.toHaveBeenCalled();
    adv(1);
    expect(speakHint).toHaveBeenCalledTimes(1);
    flow.cleanup();
    store.clearPoseQueue();

    await cap.takeShot(85, false, true);
    expect([shSpy.mock.calls.length, hShSpy.mock.calls.length]).toEqual([1, 1]);

    const focusSpy = vi.spyOn(Haptics, "focusLock");
    AudioFX.resetProximityGate();
    env.reset();
    const fb = createCameraFrameFeedback();
    const step = (/** @type {number} */ score) =>
      fb.applyFrameFeedback({
        suppressFeedback: false,
        score,
        threshold: 0,
        parktronic: true,
        shouldPingProximity: true
      });
    const counts = () => [focusSpy.mock.calls.length, env.oscs.length];
    step(80);
    expect(counts()).toEqual([1, 3]);
    step(76);
    step(82);
    expect(counts()).toEqual([1, 3]);
    step(75);
    adv(200);
    step(84);
    expect(counts()).toEqual([2, 3]);
    step(70);
    adv(500);
    step(85);
    expect(counts()).toEqual([3, 6]);
  });
});
