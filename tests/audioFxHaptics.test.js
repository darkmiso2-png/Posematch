import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioSynthesisEngine } from "../src/services/audioEngine.js";
import { AudioFX, playKalimbaNote } from "../src/services/audioFx.js";
import {
  Haptics,
  isHapticsVibrationSupported,
  setNativeHapticsProvider
} from "../src/services/hapticsService.js";

function createFakeAudioContext() {
  const nodes = {
    oscillators: /** @type {Array<{ type: string, freqCalls: number[], stopAt: number }>} */ ([]),
    gainValues: /** @type {number[]} */ ([]),
    bufferSources: 0
  };
  const ctx = {
    state: "running",
    currentTime: 1.0,
    sampleRate: 44100,
    destination: { id: "dest" },
    onstatechange: null,
    resume: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    createGain() {
      return {
        gain: {
          value: 1,
          setValueAtTime: vi.fn((v) => nodes.gainValues.push(v)),
          linearRampToValueAtTime: vi.fn((v) => nodes.gainValues.push(v)),
          exponentialRampToValueAtTime: vi.fn()
        },
        connect: vi.fn()
      };
    },
    createDynamicsCompressor() {
      return {
        threshold: { setValueAtTime: vi.fn() },
        knee: { setValueAtTime: vi.fn() },
        ratio: { setValueAtTime: vi.fn() },
        attack: { setValueAtTime: vi.fn() },
        release: { setValueAtTime: vi.fn() },
        connect: vi.fn()
      };
    },
    createBiquadFilter() {
      return {
        type: "lowpass",
        frequency: { setValueAtTime: vi.fn() },
        Q: { setValueAtTime: vi.fn() },
        connect: vi.fn()
      };
    },
    createBuffer(_ch, len) {
      return { getChannelData: () => new Float32Array(len) };
    },
    createBufferSource() {
      nodes.bufferSources += 1;
      return { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
    },
    createOscillator() {
      const rec = {
        type: "sine",
        freqCalls: /** @type {number[]} */ ([]),
        stopAt: 0,
        frequency: {
          setValueAtTime: vi.fn((f) => rec.freqCalls.push(f)),
          exponentialRampToValueAtTime: vi.fn((f) => rec.freqCalls.push(f))
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn((t) => {
          rec.stopAt = t;
        })
      };
      nodes.oscillators.push(rec);
      return rec;
    }
  };
  return { ctx, nodes };
}

describe("hapticsService", () => {
  afterEach(() => {
    setNativeHapticsProvider(null);
    vi.unstubAllGlobals();
  });

  it("безопасно no-op при отсутствии navigator.vibrate и репортит isHapticsVibrationSupported()", () => {
    vi.stubGlobal("navigator", {});
    expect(isHapticsVibrationSupported()).toBe(false);
    expect(() => {
      Haptics.tick();
      Haptics.tap();
      Haptics.focusLock();
      Haptics.shutter();
    }).not.toThrow();
  });

  it("вызывает корректные паттерны vibrate и поддерживает нативный провайдер", () => {
    const vibrate = vi.fn();
    vi.stubGlobal("navigator", { vibrate });
    expect(isHapticsVibrationSupported()).toBe(true);
    Haptics.tick();
    Haptics.tap();
    Haptics.focusLock();
    Haptics.shutter();
    expect(vibrate).toHaveBeenNthCalledWith(1, 8);
    expect(vibrate).toHaveBeenNthCalledWith(2, 14);
    expect(vibrate).toHaveBeenNthCalledWith(3, [10, 35, 16]);
    expect(vibrate).toHaveBeenNthCalledWith(4, 22);

    vi.stubGlobal("navigator", {});
    const native = { impact: vi.fn(), selection: vi.fn() };
    setNativeHapticsProvider(native);
    expect(isHapticsVibrationSupported()).toBe(true);
    Haptics.tick();
    Haptics.tap();
    Haptics.focusLock();
    Haptics.shutter();
    expect(native.selection).toHaveBeenCalledTimes(1);
    expect(native.impact).toHaveBeenCalledTimes(3);
  });
});

describe("audioEngine & audioFx", () => {
  beforeEach(() => {
    AudioFX.engine.ctx = null;
    AudioFX.engine.ctxCtor = null;
    AudioFX.engine.outGain = null;
    AudioFX.engine.outLimiter = null;
    AudioFX.engine.outBusCtx = null;
    AudioFX.engine.primedCtx = null;
    AudioFX.engine.resumePromise = null;
    AudioFX.engine.resumeStartedAtMs = 0;
    AudioFX.engine.lastClockSampleWallMs = 0;
    AudioFX.engine.lastClockSampleAudioTime = 0;
    AudioFX.engine.postFocusSampleWallMs = 0;
    AudioFX.engine.postFocusSampleAudioTime = 0;
    AudioFX.engine.hasPlayedOnCtx = false;
    AudioFX.engine.needsPostFocusCheck = false;
    AudioFX.engine.lastCueEndSec = 0;
    AudioFX.engine.cueCursorCtx = null;
    AudioFX.engine.clearPendingPlay();
    AudioFX.lastDetentAtMs = 0;
    AudioFX.lastXrayStartAt = 0;
    AudioFX.xraySuedeStop();
    AudioFX.setEnabled(true);
    AudioFX.setSoundProfile("kalimba");
    AudioFX.setShutterSoundId("crystal");
    AudioFX.resetProximityGate();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("вешает глобальный unlock на mousedown/mouseup/click/touchend/keydown и НЕ на pointerdown", () => {
    const addEventListener = vi.fn();
    vi.stubGlobal("window", { addEventListener });
    const engine = new AudioSynthesisEngine();
    engine.installGlobalUnlock();

    const events = addEventListener.mock.calls.map((c) => c[0]);
    expect(events).toContain("mousedown");
    expect(events).toContain("mouseup");
    expect(events).toContain("click");
    expect(events).toContain("touchend");
    expect(events).toContain("keydown");
    expect(events).not.toContain("pointerdown");
  });

  it("праймит шину 1-сэмпловым буфером и переживает отсутствие AudioContext", () => {
    vi.stubGlobal("window", { addEventListener: vi.fn() });
    expect(() => AudioFX.unlock(true)).not.toThrow();

    const { ctx, nodes } = createFakeAudioContext();
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      AudioContext: vi.fn(() => ctx)
    });
    const engine = new AudioSynthesisEngine();
    const unlocked = engine.unlock(true);
    expect(unlocked).toBe(ctx);
    expect(nodes.bufferSources).toBe(1);
  });

  it("поддерживает профили, 4 затвора, rate-limit playDetent 28мс и анти-дребезг proximityPing 320мс", () => {
    const { ctx, nodes } = createFakeAudioContext();
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      AudioContext: vi.fn(() => ctx)
    });

    AudioFX.unlock(true);
    playKalimbaNote();
    AudioFX.softDismiss();
    AudioFX.photoLandDroplet(true);
    AudioFX.themeChord("opal");
    AudioFX.toggleSwitch(true);
    AudioFX.poseSelect(true);
    AudioFX.heartPluck(true);
    AudioFX.seriesStep(2, true);
    AudioFX.opticalDroplet(true);
    AudioFX.kalimbaReadyChord(true);
    AudioFX.countdownTick(true);

    for (const id of /** @type {const} */ (["crystal", "leica", "silk", "drop"])) {
      AudioFX.shutter(true, false, id);
    }

    let nowPerf = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => nowPerf);
    const beforeDetent = nodes.oscillators.length;
    AudioFX.playDetent(0.5, 1);
    const afterFirstDetent = nodes.oscillators.length;
    expect(afterFirstDetent).toBeGreaterThan(beforeDetent);
    nowPerf = 1010;
    AudioFX.playDetent(0.6, 1);
    expect(nodes.oscillators.length).toBe(afterFirstDetent);

    const beforeProx = nodes.oscillators.length;
    AudioFX.proximityPing(55, 85, true, true, false);
    const afterProx1 = nodes.oscillators.length;
    expect(afterProx1).toBeGreaterThan(beforeProx);
    AudioFX.proximityPing(58, 85, true, true, false);
    expect(nodes.oscillators.length).toBe(afterProx1);

    const beforeXray = nodes.oscillators.length;
    AudioFX.xraySuedeStart();
    expect(nodes.oscillators.length).toBe(beforeXray + 1);
    expect(nodes.oscillators.at(-1)?.freqCalls).toEqual([1046.5]);
    AudioFX.xraySuedeStop();
  });
});
