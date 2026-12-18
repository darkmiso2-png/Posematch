/** Closure-free browser Web Audio API (AudioParam/Oscillator/Noise) and TTS sensor. */

/**
 * Installs `window.__pozyQaAudio` before page scripts run (zero external closures).
 * @param {import("@playwright/test").BrowserContext} context
 */
export async function installAudioMonitor(context) {
  await context.addInitScript(() => {
    const w = /** @type {any} */ (window);
    if (w.__pozyQaAudio) return;

    const round1 = (/** @type {number} */ n) => Math.round(n * 10) / 10;
    const round3 = (/** @type {number} */ n) => Math.round(n * 1000) / 1000;
    let stepStartMs = performance.now();
    /** @type {Array<{ ev: any, srcNode: any, gainNode: any, freqParam: any, startSec: number }>} */
    let activeAudio = [];
    /** @type {any[]} */
    let ttsEvents = [];

    const paramHistory = new WeakMap();
    const pushVal = (/** @type {any} */ param, /** @type {number} */ val) => {
      if (!param || typeof val !== "number" || !Number.isFinite(val)) return;
      let list = paramHistory.get(param);
      if (!list) {
        list = [];
        paramHistory.set(param, list);
      }
      list.push(val);
    };

    const paramProto = w.AudioParam?.prototype;
    if (paramProto && !paramProto.__pozyQaPatched) {
      paramProto.__pozyQaPatched = true;
      for (const m of [
        "setValueAtTime",
        "linearRampToValueAtTime",
        "exponentialRampToValueAtTime",
        "setTargetAtTime"
      ]) {
        const orig = paramProto[m];
        if (typeof orig === "function") {
          paramProto[m] = function (/** @type {any[]} */ ...args) {
            pushVal(this, Number(args[0]));
            return orig.apply(this, args);
          };
        }
      }
      const origCurve = paramProto.setValueCurveAtTime;
      if (typeof origCurve === "function") {
        paramProto.setValueCurveAtTime = function (/** @type {any[]} */ ...args) {
          const curve = args[0];
          if (curve && typeof curve.length === "number") {
            for (let i = 0; i < curve.length; i += 1) pushVal(this, Number(curve[i]));
          }
          return origCurve.apply(this, args);
        };
      }
      const valDesc = Object.getOwnPropertyDescriptor(paramProto, "value");
      if (valDesc?.configurable && typeof valDesc.set === "function") {
        Object.defineProperty(paramProto, "value", {
          configurable: true,
          enumerable: Boolean(valDesc.enumerable),
          get: valDesc.get,
          set(v) {
            pushVal(this, Number(v));
            return valDesc.set?.call(this, v);
          }
        });
      }
    }

    const nodeEdges = new WeakMap();
    const gainNodes = new WeakSet();
    const nodeProto = w.AudioNode?.prototype;
    if (nodeProto && !nodeProto.__pozyQaPatched) {
      nodeProto.__pozyQaPatched = true;
      const origConnect = nodeProto.connect;
      nodeProto.connect = function (/** @type {any[]} */ ...args) {
        const dest = args[0];
        if (dest && typeof dest === "object") {
          let outs = nodeEdges.get(this);
          if (!outs) {
            outs = new Set();
            nodeEdges.set(this, outs);
          }
          outs.add(dest);
        }
        return origConnect.apply(this, args);
      };
    }

    const findVoiceGain = (/** @type {any} */ root) => {
      const seen = new Set([root]);
      const queue = [{ node: root, depth: 0 }];
      while (queue.length) {
        const cur = queue.shift();
        if (!cur || cur.depth >= 4) continue;
        const outs = nodeEdges.get(cur.node);
        if (!outs) continue;
        for (const next of outs) {
          if (gainNodes.has(next)) return next;
          if (!seen.has(next)) {
            seen.add(next);
            queue.push({ node: next, depth: cur.depth + 1 });
          }
        }
      }
      return null;
    };

    const wrapSource = (
      /** @type {any} */ node,
      /** @type {any} */ ctx,
      /** @type {"osc" | "noise"} */ kind
    ) => {
      /** @type {any} */
      let rec = null;
      const origStart = node.start;
      const origStop = node.stop;
      node.start = function (/** @type {any[]} */ ...sArgs) {
        if (kind === "noise" && (!node.buffer || node.buffer.length <= 1)) {
          return origStart.apply(this, sArgs);
        }
        const startSec = typeof sArgs[0] === "number" ? sArgs[0] : ctx.currentTime || 0;
        const ev = {
          kind,
          dtMs: round1(Math.max(0, performance.now() - stepStartMs)),
          wave: kind === "osc" ? node.type || "sine" : "noise",
          freqStartHz: 0,
          freqEndHz: 0,
          gainPeak: 0,
          durationMs: kind === "noise" ? round1((node.buffer?.duration || 0) * 1000) : 0
        };
        rec = {
          ev,
          srcNode: node,
          gainNode: findVoiceGain(node),
          freqParam: kind === "osc" ? node.frequency : null,
          startSec
        };
        activeAudio.push(rec);
        return origStart.apply(this, sArgs);
      };
      node.stop = function (/** @type {any[]} */ ...eArgs) {
        if (rec) {
          const stopSec = typeof eArgs[0] === "number" ? eArgs[0] : ctx.currentTime || 0;
          rec.ev.durationMs = round1(Math.max(0, (stopSec - rec.startSec) * 1000));
        }
        return origStop.apply(this, eArgs);
      };
      return node;
    };

    for (const Ctor of [w.AudioContext, w.webkitAudioContext]) {
      const proto = Ctor?.prototype;
      if (!proto || proto.__pozyQaPatched) continue;
      proto.__pozyQaPatched = true;
      const origGain = proto.createGain;
      if (typeof origGain === "function") {
        proto.createGain = function (/** @type {any[]} */ ...args) {
          const g = origGain.apply(this, args);
          gainNodes.add(g);
          return g;
        };
      }
      const origOsc = proto.createOscillator;
      if (typeof origOsc === "function") {
        proto.createOscillator = function (/** @type {any[]} */ ...args) {
          return wrapSource(origOsc.apply(this, args), this, "osc");
        };
      }
      const origBuf = proto.createBufferSource;
      if (typeof origBuf === "function") {
        proto.createBufferSource = function (/** @type {any[]} */ ...args) {
          return wrapSource(origBuf.apply(this, args), this, "noise");
        };
      }
    }

    try {
      if (w.speechSynthesis && typeof w.speechSynthesis.speak === "function") {
        const origSpeak = w.speechSynthesis.speak.bind(w.speechSynthesis);
        w.speechSynthesis.speak = function (/** @type {any} */ utt) {
          ttsEvents.push({
            kind: "tts",
            dtMs: round1(Math.max(0, performance.now() - stepStartMs)),
            text: String(utt?.text || ""),
            lang: String(utt?.lang || ""),
            rate: Number.isFinite(utt?.rate) ? round1(utt.rate) : 1
          });
          return origSpeak(utt);
        };
      }
    } catch {
      // SpeechSynthesis unavailable
    }

    w.__pozyQaAudio = {
      markStep(/** @type {number} */ startMs) {
        stepStartMs = startMs;
        activeAudio = [];
        ttsEvents = [];
      },
      flush(/** @type {boolean} */ keepBuffer = false) {
        const audioEvents = activeAudio.map((rec) => {
          const gNode = rec.gainNode || findVoiceGain(rec.srcNode);
          const gVals = gNode ? paramHistory.get(gNode.gain) : null;
          const peak = gVals?.length
            ? Math.max(...gVals)
            : gNode
              ? Number(gNode.gain.value || 0)
              : 0;
          const fVals = rec.freqParam ? paramHistory.get(rec.freqParam) : null;
          const fStart = fVals?.length
            ? fVals[0]
            : rec.freqParam
              ? Number(rec.freqParam.value || 0)
              : 0;
          const fEnd = fVals?.length ? fVals[fVals.length - 1] : fStart;
          return {
            ...rec.ev,
            freqStartHz: round1(fStart),
            freqEndHz: round1(fEnd),
            gainPeak: round3(peak)
          };
        });
        const out = { audioEvents, ttsEvents: ttsEvents.slice() };
        if (!keepBuffer) {
          activeAudio = [];
          ttsEvents = [];
        }
        return out;
      }
    };
  });
}
