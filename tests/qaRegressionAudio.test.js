import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioFX } from "../src/services/audioFx.js";
import { previewShutterCombo } from "../src/services/audioProfiles.js";

/**
 * @typedef {{
 *   type: string,
 *   startFreq: number | null,
 *   endFreq: number | null,
 *   startAt: number,
 *   stopAt: number,
 *   gainPeak: number
 * }} OscRecord
 *
 * @typedef {{
 *   hpFreq: number | null,
 *   bpFreq: number | null,
 *   bpQ: number | null,
 *   startAt: number,
 *   stopAt: number,
 *   gainPeak: number
 * }} BurstRecord
 */

function createAudioRecorderContext() {
  /** @type {OscRecord[]} */
  const oscillators = [];
  /** @type {BurstRecord[]} */
  const bursts = [];

  /** @param {number} val */
  const makeGain = (val = 1) => {
    const rec = { peak: 0 };
    return {
      __gainRec: rec,
      gain: {
        value: val,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn((/** @type {number} */ v) => {
          rec.peak = Math.max(rec.peak, v);
        }),
        exponentialRampToValueAtTime: vi.fn()
      },
      connect: vi.fn()
    };
  };

  const ctx = {
    state: "running",
    currentTime: 2.0,
    sampleRate: 44100,
    destination: { id: "dest" },
    onstatechange: null,
    resume: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    createGain: () => makeGain(1),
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
      const node = {
        type: "lowpass",
        __freq: /** @type {number | null} */ (null),
        __q: /** @type {number | null} */ (null),
        __next: /** @type {unknown} */ (null),
        frequency: {
          setValueAtTime: vi.fn((/** @type {number} */ f) => {
            node.__freq = f;
          })
        },
        Q: {
          setValueAtTime: vi.fn((/** @type {number} */ q) => {
            node.__q = q;
          })
        },
        connect: vi.fn((/** @type {unknown} */ dest) => {
          node.__next = dest;
        })
      };
      return node;
    },
    createBuffer(/** @type {number} */ _ch, /** @type {number} */ len) {
      return { length: len, getChannelData: () => new Float32Array(len) };
    },
    createBufferSource() {
      /** @type {unknown} */
      let firstDest = null;
      /** @type {BurstRecord | null} */
      let record = null;
      const src = {
        buffer: /** @type {{ length: number } | null} */ (null),
        connect: vi.fn((/** @type {unknown} */ dest) => {
          firstDest = dest;
        }),
        start: vi.fn((/** @type {number} */ t) => {
          if (src.buffer && src.buffer.length <= 1) return;
          const hp =
            /** @type {{ type?: string, __freq?: number | null, __next?: unknown } | null} */ (
              firstDest
            );
          const bp =
            /** @type {{ type?: string, __freq?: number | null, __q?: number | null, __next?: unknown } | null} */ (
              hp?.__next ?? null
            );
          const g = /** @type {{ __gainRec?: { peak: number } } | null} */ (bp?.__next ?? null);
          record = {
            hpFreq: hp?.__freq ?? null,
            bpFreq: bp?.__freq ?? null,
            bpQ: bp?.__q ?? null,
            startAt: t,
            stopAt: t,
            gainPeak: g?.__gainRec?.peak ?? 0
          };
          bursts.push(record);
        }),
        stop: vi.fn((/** @type {number} */ t) => {
          if (record) record.stopAt = t;
        })
      };
      return src;
    },
    createOscillator() {
      /** @type {OscRecord} */
      const rec = {
        type: "sine",
        startFreq: null,
        endFreq: null,
        startAt: 0,
        stopAt: 0,
        gainPeak: 0
      };
      /** @type {{ __gainRec?: { peak: number } } | null} */
      let connectedGain = null;
      const osc = {
        get type() {
          return rec.type;
        },
        set type(v) {
          rec.type = v;
        },
        frequency: {
          setValueAtTime: vi.fn((/** @type {number} */ f) => {
            rec.startFreq = f;
          }),
          exponentialRampToValueAtTime: vi.fn((/** @type {number} */ f) => {
            rec.endFreq = f;
          })
        },
        connect: vi.fn((/** @type {{ __gainRec?: { peak: number } }} */ dest) => {
          connectedGain = dest;
        }),
        start: vi.fn((/** @type {number} */ t) => {
          rec.startAt = t;
          rec.gainPeak = connectedGain?.__gainRec?.peak ?? 0;
        }),
        stop: vi.fn((/** @type {number} */ t) => {
          rec.stopAt = t;
        })
      };
      oscillators.push(rec);
      return osc;
    }
  };

  return {
    ctx,
    oscillators,
    bursts,
    reset() {
      oscillators.length = 0;
      bursts.length = 0;
    }
  };
}

describe("QA Regression — AudioFX BUG-45 & BUG-40", () => {
  /** @type {ReturnType<typeof createAudioRecorderContext>} */
  let rec;

  beforeEach(() => {
    rec = createAudioRecorderContext();
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      AudioContext: vi.fn(() => rec.ctx)
    });
    AudioFX.engine.ctx = null;
    AudioFX.engine.outGain = null;
    AudioFX.engine.primedCtx = null;
    AudioFX.setEnabled(true);
    AudioFX.setSoundProfile("kalimba");
    AudioFX.setShutterSoundId("crystal");
    AudioFX.lastDetentAtMs = 0;
    AudioFX.unlock(true);
    rec.reset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("BUG-45: «▶ Пример» для звука затвора в профиле «Калимба»", () => {
    it("играет только выбранный затвор silk сразу (без мелодии парктроника и «Поймали»)", () => {
      AudioFX.setSoundProfile("kalimba");
      AudioFX.setShutterSoundId("silk");
      previewShutterCombo(AudioFX, "silk", "kalimba");

      expect(rec.oscillators).toHaveLength(0);
      expect(rec.bursts.length).toBeGreaterThanOrEqual(2);
      expect(rec.bursts[0].startAt).toBeLessThan(rec.ctx.currentTime + 0.05);
    });

    it("совпадает с AudioFX.shutter для всех 4 пресетов в профиле «Калимба» без нот пентатоники", () => {
      const proximityAndChimeFreqs = [523.25, 587.33, 659.25, 783.99, 987.77];
      AudioFX.setSoundProfile("kalimba");

      for (const id of /** @type {const} */ (["crystal", "leica", "silk", "drop"])) {
        rec.reset();
        AudioFX.shutter(true, false, id);
        const expectedOscFreqs = rec.oscillators.map((o) => o.startFreq);
        const expectedBurstCount = rec.bursts.length;

        rec.reset();
        previewShutterCombo(AudioFX, id, "kalimba");
        const actualOscFreqs = rec.oscillators.map((o) => o.startFreq);

        expect(actualOscFreqs).toEqual(expectedOscFreqs);
        expect(rec.bursts).toHaveLength(expectedBurstCount);
        for (const freq of actualOscFreqs) {
          expect(proximityAndChimeFreqs).not.toContain(freq);
        }
        if (rec.bursts.length > 0) {
          expect(rec.bursts[0].startAt).toBeLessThan(rec.ctx.currentTime + 0.05);
        }
      }
    });

    it("не воспроизводит звук при отключённом audioFxEnabled", () => {
      AudioFX.setEnabled(false);
      previewShutterCombo(AudioFX, "crystal", "kalimba");
      expect(rec.oscillators).toHaveLength(0);
      expect(rec.bursts).toHaveLength(0);
    });
  });

  describe("BUG-40: playDetent без «бульканья» и 4 различимых тембра затворов", () => {
    it("playDetent в профиле «Студия» даёт короткий сухой тик без pitch-sweep", () => {
      const nowPerf = 5000;
      vi.spyOn(performance, "now").mockImplementation(() => nowPerf);
      AudioFX.setSoundProfile("studio");

      AudioFX.playDetent(0.5, 1);

      expect(rec.bursts.length).toBeGreaterThanOrEqual(1);
      expect(rec.oscillators.length).toBeGreaterThanOrEqual(1);
      for (const osc of rec.oscillators) {
        expect(osc.endFreq).toBeNull();
        expect(osc.stopAt - osc.startAt).toBeLessThanOrEqual(0.035);
      }
      for (const b of rec.bursts) {
        expect(b.stopAt - b.startAt).toBeLessThanOrEqual(0.025);
      }
    });

    it("playDetent в профиле «Калимба» даёт мягкий короткий тик без pitch-sweep", () => {
      const nowPerf = 6000;
      vi.spyOn(performance, "now").mockImplementation(() => nowPerf);
      AudioFX.setSoundProfile("kalimba");

      AudioFX.playDetent(0.5, 1);

      expect(rec.bursts.length).toBeGreaterThanOrEqual(1);
      expect(rec.oscillators.length).toBeGreaterThanOrEqual(1);
      for (const osc of rec.oscillators) {
        expect(osc.endFreq).toBeNull();
        expect(osc.stopAt - osc.startAt).toBeLessThanOrEqual(0.045);
      }
    });

    it("все 4 затвора (crystal, leica, silk, drop) в «Студии» имеют чётко различимые тембры", () => {
      AudioFX.setSoundProfile("studio");
      /** @type {Record<string, { oscs: OscRecord[], bursts: BurstRecord[] }>} */
      const snapshots = {};

      for (const id of /** @type {const} */ (["crystal", "leica", "silk", "drop"])) {
        rec.reset();
        AudioFX.shutter(true, false, id);
        snapshots[id] = {
          oscs: [...rec.oscillators],
          bursts: [...rec.bursts]
        };
      }

      // crystal: 2 шторки (+28ms) + 2 компактных сапфировых отблеска A6/E7 (0.068/0.046)
      expect(snapshots.crystal.bursts).toHaveLength(2);
      expect(snapshots.crystal.oscs).toHaveLength(2);
      expect(snapshots.crystal.oscs.map((o) => o.startFreq)).toEqual([1760, 2637]);
      expect(snapshots.crystal.oscs[0].gainPeak).toBeCloseTo(0.068, 3);
      expect(snapshots.crystal.oscs[1].gainPeak).toBeCloseTo(0.046, 3);
      expect(snapshots.crystal.bursts[1].startAt - snapshots.crystal.bursts[0].startAt).toBeCloseTo(
        0.028,
        3
      );

      // leica: 2 сухих коротких механических треугольных удара (<= 28ms с хвостом) без свипа
      expect(snapshots.leica.bursts).toHaveLength(2);
      expect(snapshots.leica.oscs).toHaveLength(2);
      expect(snapshots.leica.oscs.every((o) => o.type === "triangle" && o.endFreq === null)).toBe(
        true
      );
      expect(snapshots.leica.oscs.every((o) => o.stopAt - o.startAt <= 0.03)).toBe(true);

      // silk: мягкий шёлковый шумовой спуск без тональных осцилляторов
      expect(snapshots.silk.oscs).toHaveLength(0);
      expect(snapshots.silk.bursts).toHaveLength(2);
      expect(snapshots.silk.bursts[0].hpFreq).toBeLessThan(600);

      // drop: 1 микро-транзиент 3200Hz + мягкая оптическая квинта C6 -> G6 (1046.5 -> 1567.98)
      expect(snapshots.drop.bursts).toHaveLength(1);
      expect(snapshots.drop.oscs).toHaveLength(1);
      expect(snapshots.drop.oscs[0].startFreq).toBe(1046.5);
      expect(snapshots.drop.oscs[0].endFreq).toBe(1567.98);
      expect(snapshots.drop.oscs[0].gainPeak).toBeCloseTo(0.115, 3);

      // Убедимся, что все 4 тембровых отпечатка уникальны
      const fingerprints = Object.values(snapshots).map((s) =>
        JSON.stringify({
          oscTypes: s.oscs.map((o) => [o.type, o.startFreq, o.endFreq]),
          bursts: s.bursts.map((b) => [b.bpFreq, b.hpFreq])
        })
      );
      expect(new Set(fingerprints).size).toBe(4);
    });
  });
});
