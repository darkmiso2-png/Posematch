import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VOICE_HINTS_CATALOG, VOICE_PRIME_TEXT } from "../src/core/voiceHintsCatalog.js";
import { resolveVoiceClipUrl } from "../src/core/voicePackLogic.js";
import {
  AVAILABLE_VOICE_PACK_RU_IDS,
  VOICE_PACK_PRIME_ID,
  VOICE_PACK_RU_HINTS
} from "../src/core/voicePackManifest.js";
import { AudioFX } from "../src/services/audioFx.js";
import {
  cancelSpeech,
  getLastVoicePlaybackSource,
  isSpeechPaused,
  primeSpeechSynthesis,
  setSpeechPaused,
  setSpeechUnavailableHandler,
  setVoicePackIdsForTest,
  speakRussianHint
} from "../src/services/audioVoiceService.js";
import {
  isVoiceClipActive,
  isVoiceClipUrlFailed,
  playVoicePackClip,
  resetVoicePackPlayerState,
  stopActiveVoiceClip
} from "../src/services/voicePackPlayer.js";

const ROOT = resolve(process.cwd());

const flushMicrotasks = async () => {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
};

/** @param {(inst: any) => Promise<void>} [playImpl] */
function createStubAudioClass(playImpl) {
  /** @type {any[]} */
  const instances = [];
  class StubAudio {
    /** @param {string} [src] */
    constructor(src = "") {
      this.src = src;
      this.preload = "";
      this.currentTime = 0;
      this.volume = 1;
      /** @type {(() => void) | null} */
      this.onended = null;
      /** @type {((err?: unknown) => void) | null} */
      this.onerror = null;
      this.pause = vi.fn();
      this.play = vi.fn(() => (playImpl ? playImpl(this) : Promise.resolve()));
      instances.push(this);
    }
  }
  return { StubAudio, instances };
}

function createFakeAudioContext() {
  /** @type {unknown[]} */
  const oscillators = [];
  class FakeAudioContext {
    constructor() {
      this.state = "running";
      this.currentTime = 0;
      this.destination = {};
    }
    resume() {
      return Promise.resolve();
    }
    createOscillator() {
      const osc = {
        type: "sine",
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn()
      };
      oscillators.push(osc);
      return osc;
    }
    createGain() {
      return {
        gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn()
      };
    }
  }
  return { FakeAudioContext, oscillators };
}

/** @param {{ voices?: Array<{ lang: string, name?: string, localService?: boolean }> }} [opts] */
function createFakeTts(opts = {}) {
  const voices = opts.voices ?? [{ lang: "ru-RU", name: "RU Local", localService: true }];
  const speak = vi.fn();
  const cancel = vi.fn();
  const resume = vi.fn();
  const synth = {
    speaking: false,
    pending: false,
    getVoices: vi.fn(() => voices),
    addEventListener: vi.fn(),
    speak,
    cancel,
    resume
  };
  class FakeUtterance {
    /** @param {string} text */
    constructor(text) {
      this.text = text;
      this.lang = "";
      this.rate = 1;
      this.pitch = 1;
      this.volume = 1;
      /** @type {unknown} */
      this.voice = null;
      /** @type {(() => void) | null} */
      this.onstart = null;
      /** @type {(() => void) | null} */
      this.onend = null;
      /** @type {((ev: { error?: string }) => void) | null} */
      this.onerror = null;
    }
  }
  return { synth, FakeUtterance, speak, cancel, resume };
}

describe("[1.6] voicePackManifest & voicePackLogic: DOM-free 65-key manifest and URL resolver", () => {
  it("keeps manifest & logic strictly DOM-free with 65 frozen RU phrases and 65 MP3 files on disk", () => {
    for (const rel of ["src/core/voicePackManifest.js", "src/core/voicePackLogic.js"]) {
      const src = readFileSync(resolve(ROOT, rel), "utf8");
      expect(src).not.toMatch(/\b(document|window|navigator|localStorage|fetch)\b/);
    }
    expect(VOICE_PACK_PRIME_ID).toBe("voice_prime");
    expect(Object.isFrozen(VOICE_PACK_RU_HINTS)).toBe(true);
    expect(Object.isFrozen(AVAILABLE_VOICE_PACK_RU_IDS)).toBe(true);
    expect(AVAILABLE_VOICE_PACK_RU_IDS).toEqual(Object.keys(VOICE_PACK_RU_HINTS));
    expect(Object.keys(VOICE_PACK_RU_HINTS)).toHaveLength(65);
    for (const id of AVAILABLE_VOICE_PACK_RU_IDS) {
      expect(statSync(resolve(ROOT, `assets/voice/ru/${id}.mp3`)).size).toBeGreaterThan(200);
    }
    expect(VOICE_PACK_RU_HINTS.voice_prime).toBe(VOICE_PRIME_TEXT);
    for (const [k, v] of Object.entries(VOICE_HINTS_CATALOG)) {
      expect(VOICE_PACK_RU_HINTS[/** @type {keyof typeof VOICE_PACK_RU_HINTS} */ (k)]).toBe(v);
    }
  });

  it("resolves clip URLs only for RU canonical catalog entries in Array or Set availableIds", () => {
    expect(
      resolveVoiceClipUrl({
        hintId: "left_shoulder_back",
        text: "",
        lang: "RU",
        availableIds: new Set(["left_shoulder_back"])
      })
    ).toBe("./assets/voice/ru/left_shoulder_back.mp3");
    expect(
      resolveVoiceClipUrl({
        hintId: "voice_prime",
        text: "Голос включён",
        lang: "RU",
        availableIds: ["voice_prime"]
      })
    ).toBe("./assets/voice/ru/voice_prime.mp3");

    expect(
      resolveVoiceClipUrl({
        hintId: "hold",
        text: "Кастомная подсказка",
        lang: "RU",
        availableIds: ["hold"]
      })
    ).toBeNull();
    expect(
      resolveVoiceClipUrl({ hintId: "hold", text: "", lang: "EN", availableIds: ["hold"] })
    ).toBeNull();
    expect(
      resolveVoiceClipUrl({
        hintId: "unknown_id",
        text: "",
        lang: "RU",
        availableIds: ["unknown_id"]
      })
    ).toBeNull();
    for (const protoKey of ["toString", "valueOf", "constructor", "__proto__"]) {
      expect(
        resolveVoiceClipUrl({ hintId: protoKey, text: "", lang: "RU", availableIds: [protoKey] })
      ).toBeNull();
    }
    expect(resolveVoiceClipUrl()).toBeNull();
  });
});

describe("[1.6] voicePackPlayer & audioVoiceService unified offline-first speech", () => {
  beforeEach(() => {
    AudioFX.setEnabled(true);
    setSpeechPaused(false);
    cancelSpeech();
    setSpeechUnavailableHandler(null);
    setVoicePackIdsForTest(null);
  });

  afterEach(() => {
    setSpeechPaused(false);
    cancelSpeech();
    setSpeechUnavailableHandler(null);
    setVoicePackIdsForTest(null);
    resetVoicePackPlayerState();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("uses zero fetch() in voicePackPlayer and deduplicates onerror + rejected play() via settled guard", async () => {
    const playerSrc = readFileSync(resolve(ROOT, "src/services/voicePackPlayer.js"), "utf8");
    expect(playerSrc).not.toMatch(/\bfetch\s*\(/);

    /** @type {(err: unknown) => void} */
    let rejectPlay = () => {};
    const { StubAudio, instances } = createStubAudioClass(
      () =>
        new Promise((_, rej) => {
          rejectPlay = rej;
        })
    );
    vi.stubGlobal("window", { Audio: StubAudio });

    const onSettled = vi.fn();
    const onFallback = vi.fn();
    expect(playVoicePackClip("./assets/voice/ru/hold.mp3", { onSettled, onFallback })).toBe(true);
    expect(isVoiceClipActive()).toBe(true);

    // Both onerror and play() rejection fire on the same broken clip -> single callback!
    instances[0].onerror?.(new Error("decode-error"));
    rejectPlay(Object.assign(new Error("play-failed"), { name: "NotSupportedError" }));
    await flushMicrotasks();

    expect(isVoiceClipActive()).toBe(false);
    expect(isVoiceClipUrlFailed("./assets/voice/ru/hold.mp3")).toBe(true);
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(onFallback).toHaveBeenCalledTimes(1);

    // Subsequent call returns false synchronously without instantiating Audio again
    expect(playVoicePackClip("./assets/voice/ru/hold.mp3", { onSettled, onFallback })).toBe(false);
    expect(instances).toHaveLength(1);

    stopActiveVoiceClip();
    resetVoicePackPlayerState();
    expect(isVoiceClipUrlFailed("./assets/voice/ru/hold.mp3")).toBe(false);
  });

  it("supports WebView / Huawei without speechSynthesis and shares cooldown & SPEECH_STUCK_MS across pack and TTS", () => {
    const { StubAudio, instances } = createStubAudioClass();
    const { FakeAudioContext } = createFakeAudioContext();
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("window", { Audio: StubAudio, AudioContext: FakeAudioContext });

    setVoicePackIdsForTest(["hold", "step_back", "voice_prime"]);
    expect(primeSpeechSynthesis()).toEqual({ supported: true, missingRussianVoice: false });
    expect(speakRussianHint("", true, 1000, 3200, "hold")).toEqual({ ok: true });
    expect(getLastVoicePlaybackSource()).toBe("pack");
    expect(instances[0].src).toBe("./assets/voice/ru/hold.mp3");

    // Cooldown (< 3200ms) rejects without restarting <audio>
    expect(speakRussianHint("", true, 2500, 3200, "step_back")).toEqual({
      ok: false,
      reason: "cooldown"
    });
    expect(instances).toHaveLength(1);

    // Past cooldown (4300ms - 1000ms >= 3200ms), but clip still active < SPEECH_STUCK_MS (4000ms) -> busy!
    expect(speakRussianHint("", true, 4300, 3200, "step_back")).toEqual({
      ok: false,
      reason: "busy"
    });
    expect(instances[0].pause).not.toHaveBeenCalled();

    // Stuck >= 4000ms (5100ms - 1000ms >= 4000ms) -> stops stuck clip and plays new one
    expect(speakRussianHint("", true, 5100, 3200, "step_back")).toEqual({ ok: true });
    expect(instances[0].pause).toHaveBeenCalledTimes(1);
    expect(instances).toHaveLength(2);
    expect(instances[1].src).toBe("./assets/voice/ru/step_back.mp3");

    // Natural onended frees active state immediately
    instances[1].onended?.();
    expect(isVoiceClipActive()).toBe(false);
    expect(speakRussianHint("", true, 8500, 3200, "hold")).toEqual({ ok: true });
    expect(instances).toHaveLength(3);
  });

  it("falls back to TTS when primeSpeechSynthesis voice_prime fails asynchronously and respects pause state", async () => {
    const { StubAudio, instances } = createStubAudioClass();
    const { synth, FakeUtterance, speak } = createFakeTts();
    const { FakeAudioContext } = createFakeAudioContext();
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("window", {
      Audio: StubAudio,
      speechSynthesis: synth,
      AudioContext: FakeAudioContext
    });

    setVoicePackIdsForTest(["voice_prime"]);
    expect(primeSpeechSynthesis({ speakTest: true })).toEqual({
      supported: true,
      missingRussianVoice: false
    });
    expect(getLastVoicePlaybackSource()).toBe("pack");
    instances[0].onerror?.(new Error("404"));
    await flushMicrotasks();

    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0][0].text).toBe("Голос включён");
    expect(getLastVoicePlaybackSource()).toBe("tts");

    setSpeechPaused(true);
    expect(isSpeechPaused()).toBe(true);
    expect(speakRussianHint("", true, 12000, 3200, "hold")).toEqual({
      ok: false,
      reason: "paused"
    });
  });

  it("recovers cleanly across Date.now() -> rAF performance.now() clock switch (Tour -> Camera)", () => {
    const { StubAudio, instances } = createStubAudioClass();
    vi.stubGlobal("window", { Audio: StubAudio });
    setVoicePackIdsForTest(["hold", "step_back"]);

    // Epoch timestamp (e.g. Date.now()) followed by much smaller rAF performance.now() timestamp
    expect(speakRussianHint("", true, 1_798_550_000_000, 0, "hold", true)).toEqual({ ok: true });
    instances[0].onended?.();
    expect(speakRussianHint("", true, 12_500, 3200, "step_back", false)).toEqual({ ok: true });
    expect(instances).toHaveLength(2);
    expect(instances[1].src).toBe("./assets/voice/ru/step_back.mp3");
  });

  it("plays available voice-pack MP3 even when window.speechSynthesis getter throws", () => {
    const { StubAudio, instances } = createStubAudioClass();
    const brokenWin = /** @type {Record<string, unknown>} */ ({ Audio: StubAudio });
    Object.defineProperty(brokenWin, "speechSynthesis", {
      configurable: true,
      get() {
        throw new Error("Broken WebView speechSynthesis getter");
      }
    });
    vi.stubGlobal("window", brokenWin);
    setVoicePackIdsForTest(["hold", "voice_prime"]);

    expect(speakRussianHint("", true, 5000, 3200, "hold")).toEqual({ ok: true });
    expect(getLastVoicePlaybackSource()).toBe("pack");
    expect(primeSpeechSynthesis({ speakTest: true })).toEqual({
      supported: true,
      missingRussianVoice: false
    });
    expect(instances.map((i) => i.src)).toEqual([
      "./assets/voice/ru/hold.mp3",
      "./assets/voice/ru/voice_prime.mp3"
    ]);
  });

  it("blocks fallback tone over active voice-pack clip, cancels stale TTS watchdog, and handles sync play() throw", () => {
    vi.useFakeTimers();
    try {
      const { StubAudio, instances } = createStubAudioClass();
      const { FakeAudioContext, oscillators } = createFakeAudioContext();
      vi.stubGlobal("AudioContext", FakeAudioContext);
      vi.stubGlobal("window", { Audio: StubAudio, AudioContext: FakeAudioContext });

      setVoicePackIdsForTest(["hold"]);
      expect(speakRussianHint("", true, 1000, 3200, "hold")).toEqual({ ok: true });
      // Non-pack hint while MP3 clip is active without speechSynthesis must report busy, not overlap tone
      expect(speakRussianHint("Кастомная фраза", true, 2000, 0, "", false)).toEqual({
        ok: false,
        reason: "busy"
      });
      expect(oscillators).toHaveLength(0);
      instances[0].onended?.();

      // Prior TTS utterance interrupted by MP3 must not fire stale watchdog or late onerror fallback
      const { synth, FakeUtterance, speak } = createFakeTts();
      vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
      vi.stubGlobal("window", {
        Audio: StubAudio,
        speechSynthesis: synth,
        AudioContext: FakeAudioContext
      });
      setVoicePackIdsForTest(["hold"]);
      expect(speakRussianHint("Кастомная фраза", true, 5000, 0, "", true)).toEqual({ ok: true });
      const oldUtt = speak.mock.calls[0][0];
      expect(speakRussianHint("", true, 5500, 0, "hold", true)).toEqual({ ok: true });
      vi.advanceTimersByTime(2000);
      oldUtt.onerror?.({ error: "synthesis-failed" });
      expect(oscillators).toHaveLength(0);

      // Synchronous throw from audio.play() returns false, blacklists URL, and falls back to TTS without "pack" source
      class SyncThrowAudio {
        /** @param {string} src */
        constructor(src) {
          this.src = src;
          this.preload = "";
          this.currentTime = 0;
          this.volume = 1;
          this.onended = null;
          this.onerror = null;
          this.pause = vi.fn();
          this.play = vi.fn(() => {
            throw Object.assign(new Error("decode-sync"), { name: "NotSupportedError" });
          });
        }
      }
      vi.stubGlobal("window", {
        Audio: SyncThrowAudio,
        speechSynthesis: synth,
        AudioContext: FakeAudioContext
      });
      setVoicePackIdsForTest(["step_back"]);
      expect(speakRussianHint("", true, 9000, 0, "step_back", true)).toEqual({ ok: true });
      expect(getLastVoicePlaybackSource()).toBe("tts");
      expect(isVoiceClipUrlFailed("./assets/voice/ru/step_back.mp3")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("enforces busy & cooldown when synth.getVoices() throws and reports unsupported on sync prime play() throw without TTS", () => {
    const { StubAudio, instances } = createStubAudioClass();
    const { FakeAudioContext, oscillators } = createFakeAudioContext();
    const throwingSynth = {
      speaking: false,
      pending: false,
      getVoices: vi.fn(() => {
        throw new Error("getVoices boom");
      }),
      addEventListener: vi.fn(),
      speak: vi.fn(),
      cancel: vi.fn(),
      resume: vi.fn()
    };
    const { FakeUtterance } = createFakeTts();
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("window", {
      Audio: StubAudio,
      speechSynthesis: throwingSynth,
      AudioContext: FakeAudioContext
    });

    setVoicePackIdsForTest(["hold"]);
    expect(speakRussianHint("", true, 1000, 3200, "hold")).toEqual({ ok: true });
    expect(speakRussianHint("Кастомный текст", true, 1500, 3200, "", false)).toEqual({
      ok: false,
      reason: "busy"
    });
    expect(oscillators).toHaveLength(0);
    expect(isVoiceClipActive()).toBe(true);

    instances[0].onended?.();
    expect(speakRussianHint("Кастомный текст", true, 6000, 3200, "", false)).toEqual({
      ok: true,
      fallback: "tone"
    });
    const oscAfterFirst = oscillators.length;
    expect(oscAfterFirst).toBeGreaterThan(0);
    expect(speakRussianHint("Кастомный текст 2", true, 6010, 3200, "", false)).toEqual({
      ok: false,
      reason: "cooldown"
    });
    expect(oscillators).toHaveLength(oscAfterFirst);

    class SyncThrowPrimeAudio {
      /** @param {string} src */
      constructor(src) {
        Object.assign(this, {
          src,
          preload: "",
          currentTime: 0,
          volume: 1,
          onended: null,
          onerror: null,
          pause: vi.fn()
        });
        this.play = vi.fn(() => {
          throw Object.assign(new Error("sync-prime-fail"), { name: "NotSupportedError" });
        });
      }
    }
    oscillators.length = 0;
    vi.stubGlobal("window", { Audio: SyncThrowPrimeAudio, AudioContext: FakeAudioContext });
    setVoicePackIdsForTest(["voice_prime"]);
    expect(primeSpeechSynthesis({ speakTest: true })).toEqual({
      supported: false,
      missingRussianVoice: false
    });
    expect(oscillators.length).toBeGreaterThan(0);
  });
});
