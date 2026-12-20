/* global document, window */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MIST_COPY,
  MIST_TIMINGS,
  createMistLoaderState,
  reduceMistLoaderState,
  resolveCameraMistText,
  resolveMistDurations,
  resolvePhotoReadyText
} from "../src/core/mistLoaderLogic.js";
import { AudioFX } from "../src/services/audioFx.js";
import { playMistAppearChime, playMistReadyChord } from "../src/services/mistLoaderAudio.js";
import { createDeepEveningMistLoader } from "../src/ui/mistLoader.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {boolean} reduced */
function installMistTestDom(reduced = false) {
  installPosesMinimalDom();
  const mq = { matches: reduced, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  Object.assign(window, {
    setTimeout: (/** @type {() => void} */ fn, /** @type {number} */ ms) =>
      globalThis.setTimeout(fn, ms),
    clearTimeout: (/** @type {number} */ id) => globalThis.clearTimeout(id),
    requestAnimationFrame: (/** @type {(t: number) => void} */ cb) => (cb(0), 1),
    cancelAnimationFrame: vi.fn(),
    matchMedia: () => mq
  });
  return { mq };
}

function createFakeRunningAudio() {
  const oscCalls = /** @type {number[]} */ ([]);
  const p = () => ({
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn()
  });
  const ctx = {
    state: "running",
    currentTime: 2.0,
    sampleRate: 44100,
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    createGain: () => ({ gain: Object.assign(p(), { value: 1 }), connect: vi.fn() }),
    createDynamicsCompressor: () => ({
      threshold: p(),
      knee: p(),
      ratio: p(),
      attack: p(),
      release: p(),
      connect: vi.fn()
    }),
    createBiquadFilter: () => ({
      type: "bandpass",
      frequency: p(),
      Q: p(),
      connect: vi.fn()
    }),
    createBuffer: (_ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => ({ buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn() }),
    createOscillator: () => ({
      type: "sine",
      frequency: {
        setValueAtTime: (/** @type {number} */ f) => oscCalls.push(f),
        exponentialRampToValueAtTime: vi.fn()
      },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn()
    })
  };
  return { ctx, oscCalls };
}

describe("0.10 mistLoaderLogic: DOM-free copy, durations & state reducer", () => {
  it("uses Передняя / Задняя without Фронт / Тыл and handles photo/motion variants", () => {
    expect(resolveCameraMistText(false, "user")).toBe(MIST_COPY.cameraConnect);
    expect(resolveCameraMistText(true, "user")).toBe("Передняя камера...");
    expect(resolveCameraMistText(true, "environment")).toBe("Задняя камера...");
    expect(resolveCameraMistText(true, "")).toBe(MIST_COPY.cameraSwitchGeneric);
    expect(Object.values(MIST_COPY).join(" ")).not.toMatch(/фронт|тыл/i);

    expect(resolvePhotoReadyText(true)).toBe(MIST_COPY.photoReadyDetected);
    expect(resolvePhotoReadyText(false)).toBe(MIST_COPY.photoReadyFallback);
    expect(resolveMistDurations(false)).toEqual({
      readyHoldMs: MIST_TIMINGS.READY_HOLD_MS,
      dissolveMs: MIST_TIMINGS.DISSOLVE_MS
    });
    expect(resolveMistDurations(true)).toEqual({
      readyHoldMs: MIST_TIMINGS.READY_HOLD_REDUCED_MS,
      dissolveMs: MIST_TIMINGS.DISSOLVE_REDUCED_MS
    });
  });

  it("enforces monotonic session tokens in state reducer", () => {
    const s1 = reduceMistLoaderState(createMistLoaderState(), { type: "start", mode: "camera" });
    expect(s1.active).toBe(true);
    expect(s1.sessionId).toBe(1);
    expect(reduceMistLoaderState(s1, { type: "ready", token: 99 })).toBe(s1);

    const s2 = reduceMistLoaderState(s1, { type: "ready", token: 1 });
    expect(s2.phase).toBe("ready");
    expect(reduceMistLoaderState(s2, { type: "hide", token: 99 })).toBe(s2);
    expect(reduceMistLoaderState(s2, { type: "hide", token: 1 })).toEqual({
      ...s2,
      active: false,
      phase: "idle",
      sessionId: 2
    });
  });
});

describe("0.10 mistLoader UI: eye choreography, morph, reduced-motion & cleanup", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders 3 GPU blobs, .mist-pill, .mist-pill-sheen, .mist-dot-ring, eye choreography and morphs to ready -> idle", () => {
    installMistTestDom(false);
    const visSpy = vi.fn();
    const appearSpy = vi.fn(() => true);
    const readySpy = vi.fn(() => true);
    const loader = createDeepEveningMistLoader(document.createElement("div"), {
      onVisibilityChange: visSpy,
      playAppearSound: appearSpy,
      playReadySound: readySpy
    });

    expect(loader.el.querySelectorAll(".deep-mist-blob")).toHaveLength(3);
    expect(loader.el.querySelector(".mist-pill")).not.toBeNull();
    expect(loader.el.querySelector(".mist-pill-sheen")).not.toBeNull();
    expect(loader.el.querySelector(".mist-dot-ring")).not.toBeNull();

    const token = loader.start({ mode: "camera", text: "Настраиваю камеру..." });
    expect(loader.isActive()).toBe(true);
    expect(visSpy).toHaveBeenCalledWith(true);
    expect(appearSpy).toHaveBeenCalledTimes(1);

    const mascot = /** @type {any} */ (loader.el.querySelector(".pozy-squircle"));
    const eyesGroup = /** @type {any} */ (loader.el.querySelector(".pozy-eyes-group"));

    vi.advanceTimersByTime(240);
    expect(eyesGroup.style.transform).toContain("-1.6875px");
    vi.advanceTimersByTime(360);
    expect(mascot.dataset.blinking).toBe("true");
    vi.advanceTimersByTime(160);
    expect(mascot.dataset.blinking).toBe("false");
    expect(eyesGroup.style.transform).toContain("1.6875px");

    expect(loader.complete(token, { readyText: "Готово — можно снимать" })).toBe(true);
    expect(readySpy).toHaveBeenCalledTimes(1);
    expect(mascot.dataset.emotion).toBe("happy");
    expect(loader.el.classList.contains("is-ready")).toBe(true);

    vi.advanceTimersByTime(MIST_TIMINGS.READY_HOLD_MS);
    expect(loader.getState().phase).toBe("dissolving");
    expect(loader.el.classList.contains("is-active")).toBe(false);

    vi.advanceTimersByTime(MIST_TIMINGS.DISSOLVE_MS);
    expect(loader.getState().phase).toBe("idle");
    expect(visSpy).toHaveBeenLastCalledWith(false);
    loader.destroy();
  });

  it("hideImmediate cancels all timers/choreography, ignores stale tokens and respects prefers-reduced-motion", () => {
    const { mq } = installMistTestDom(true);
    const readySpy = vi.fn(() => true);
    const loader = createDeepEveningMistLoader(document.createElement("div"), {
      playAppearSound: () => true,
      playReadySound: readySpy
    });

    const t1 = loader.start({ mode: "photo", text: "Ищу линии позы..." });
    const eyesGroup = /** @type {any} */ (loader.el.querySelector(".pozy-eyes-group"));
    vi.advanceTimersByTime(400);
    expect(eyesGroup.style.transform).toBe("translateX(0px)");

    expect(loader.complete(t1)).toBe(true);
    loader.hideImmediate();
    expect(loader.isActive()).toBe(false);
    expect(loader.getState().phase).toBe("idle");
    expect(loader.complete(t1)).toBe(false);

    vi.advanceTimersByTime(5000);
    expect(loader.getState().phase).toBe("idle");
    expect(readySpy).toHaveBeenCalledTimes(1);
    loader.destroy();
    expect(mq.removeEventListener).toHaveBeenCalledTimes(1);
  });
});

describe("0.10 mistLoaderAudio: Web Audio autoplay policy & mute safety", () => {
  afterEach(() => {
    AudioFX.setEnabled(true);
    AudioFX.setSoundProfile("kalimba");
    AudioFX.engine.ctx = null;
  });

  it("no-ops safely before user gesture, when suspended, or when muted", () => {
    AudioFX.setEnabled(true);
    AudioFX.engine.ctx = null;
    expect(playMistAppearChime()).toBe(false);
    expect(playMistReadyChord()).toBe(false);

    const { ctx } = createFakeRunningAudio();
    ctx.state = "suspended";
    AudioFX.engine.ctx = /** @type {any} */ (ctx);
    expect(playMistAppearChime()).toBe(false);
    expect(playMistReadyChord()).toBe(false);
    expect(ctx.resume).not.toHaveBeenCalled();

    ctx.state = "running";
    AudioFX.setEnabled(false);
    expect(playMistAppearChime()).toBe(false);
    expect(playMistReadyChord()).toBe(false);
  });

  it("plays soft kalimba and studio chimes once AudioContext is running and enabled", () => {
    const { ctx, oscCalls } = createFakeRunningAudio();
    AudioFX.engine.ctx = /** @type {any} */ (ctx);
    AudioFX.setEnabled(true);
    AudioFX.setSoundProfile("kalimba");

    expect(playMistAppearChime()).toBe(true);
    expect(playMistReadyChord()).toBe(true);
    expect(oscCalls).toEqual([523.25, 659.25, 523.25, 783.99]);

    const beforeStudio = oscCalls.length;
    AudioFX.setSoundProfile("studio");
    expect(playMistAppearChime()).toBe(true);
    expect(playMistReadyChord()).toBe(true);
    expect(oscCalls.slice(beforeStudio)).toEqual([523.25, 523.25, 783.99]);
    expect(oscCalls).not.toContain(987.77);
  });
});
