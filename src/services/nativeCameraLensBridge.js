/**
 * Хаб подписок `PozyNativeCamera` и трекер локальных метрик света/резкости (`pre-extract` из `nativeCameraSessionAdapter.js`).
 */
import {
  createBlinkBlurGate,
  IDLE_BLINK_BLUR_RESULT,
  INVALID_SHARPNESS_RESULT
} from "../core/blinkBlurGateLogic.js";
import { createFrameLightAnalyzer, INVALID_LIGHT_RESULT } from "../core/frameLightAnalyzer.js";

const NOOP = () => {};
const fire = (/** @type {unknown} */ p) => void Promise.resolve(p).catch(NOOP);
const call = (/** @type {unknown} */ p) => Promise.resolve(p ?? null).catch(() => null);

/**
 * Создаёт идемпотентный биндер слушателей Capacitor-плагина с защитой от гонки `dispose`/`rebind`.
 * @param {{
 *   isDisposed: () => boolean,
 *   onTelemetryFrame: (raw: any) => void,
 *   onCameraTrackEnded: (ev: any) => void,
 *   onMlStatusChanged: (ev: any) => void,
 *   onZoomStateChanged?: (ev: any) => void
 * }} handlers
 */
export function createNativeCameraListenerHub(handlers) {
  /** @type {import("./capacitorRuntime.js").CapacitorListenerHandle[]} */
  const handles = [];
  /** @type {import("./capacitorRuntime.js").PozyNativeCameraPlugin | null} */
  let boundPlugin = null;

  function unbind() {
    boundPlugin = null;
    handles.splice(0).forEach((h) => fire(h.remove()));
  }

  /** @param {import("./capacitorRuntime.js").PozyNativeCameraPlugin | null} plugin */
  function bind(plugin) {
    if (handlers.isDisposed() || !plugin?.addListener || boundPlugin === plugin) return;
    unbind();
    boundPlugin = plugin;
    /** @param {any} handle */
    const keep = (handle) => {
      if (!handle?.remove) return;
      if (handlers.isDisposed() || boundPlugin !== plugin) fire(handle.remove());
      else handles.push(handle);
    };
    /** @param {string} eventName @param {(ev: any) => void} listener */
    const on = (eventName, listener) => {
      fire(call(plugin.addListener?.(eventName, listener)).then(keep));
    };
    on("telemetryFrame", handlers.onTelemetryFrame);
    on("cameraTrackEnded", handlers.onCameraTrackEnded);
    on("mlStatusChanged", handlers.onMlStatusChanged);
    if (typeof handlers.onZoomStateChanged === "function") {
      on("zoomStateChanged", handlers.onZoomStateChanged);
    }
  }

  return { bind, unbind };
}

/**
 * Трекер света (2.1) и гейта резкости/моргания (AI-04) поверх нативных пакетов телеметрии.
 */
export function createNativeMetricsTracker() {
  const lightAnalyzer = createFrameLightAnalyzer();
  const blinkBlur = createBlinkBlurGate();
  let candIdx = 0;
  let lightKey = "";
  let lightAt = -Infinity;
  let gateBsAt = -Infinity;
  /** @type {import("../core/engineTypes.js").FrameLightAnalysisResult | null} */
  let lastLight = null;
  /** @type {import("../core/engineTypes.js").FaceBlendshapesInput | null} */
  let gateBs = null;

  /** @param {any} pkt @param {boolean} stale */
  const sharpOf = (pkt, stale) =>
    pkt && !stale ? (pkt.sharpnessByCandidate[candIdx] ?? pkt.frameSharpnessFallback) : null;

  return {
    /** @param {number} index */
    setSelectedCandidateIndex(index) {
      candIdx = Number.isInteger(index) && index >= 0 ? index : 0;
    },
    /** @param {any} pkt @param {boolean} stale */
    getRawLightMetrics(pkt, stale) {
      return pkt && !stale ? (pkt.lightByCandidate[candIdx] ?? pkt.frameLightFallback) : null;
    },
    /** @param {any} pkt @param {boolean} stale @param {number} now */
    sampleLight(pkt, stale, now) {
      const ret = (/** @type {any} */ analysis, /** @type {boolean} */ sampled) => ({
        analysis,
        sampled,
        sampledAt: lightAt
      });
      if (!pkt || stale) return ret(lastLight || INVALID_LIGHT_RESULT, false);
      const key = `${pkt.frameId}:${candIdx}`;
      if (key === lightKey && lastLight) return ret(lastLight, false);
      lightKey = key;
      const analysis = lightAnalyzer.analyzeMetrics(
        pkt.lightByCandidate[candIdx] ?? pkt.frameLightFallback,
        now
      );
      lastLight = analysis.valid ? analysis : null;
      if (analysis.valid) lightAt = now;
      return ret(analysis, analysis.valid);
    },
    getLastLightAnalysis: () => lastLight,
    /** @param {any} pkt @param {boolean} stale @param {import("../core/cameraAdapterTypes.js").CameraQualityGateInput} input */
    evaluateQualityGate(pkt, stale, input) {
      if (!blinkBlur.isEligible(input)) {
        blinkBlur.reset();
        gateBs = null;
        gateBsAt = -Infinity;
        return IDLE_BLINK_BLUR_RESULT;
      }
      const now = input.now;
      if (input.blendshapes !== undefined) {
        gateBs = input.blendshapes;
        if (Number.isFinite(now)) gateBsAt = now;
      } else if (
        stale ||
        (gateBs !== null && Number.isFinite(now) && (now < gateBsAt || now - gateBsAt > 600))
      ) {
        gateBs = null;
      }
      return blinkBlur.evaluate({ ...input, blendshapes: gateBs, sharpness: sharpOf(pkt, stale) });
    },
    /** @param {any} pkt @param {boolean} stale */
    sampleBurstSharpness: (pkt, stale) => sharpOf(pkt, stale) ?? INVALID_SHARPNESS_RESULT,
    clearGateBlendshapes() {
      gateBs = null;
    },
    resetGateOnly() {
      blinkBlur.reset();
      gateBs = null;
      gateBsAt = -Infinity;
    },
    resetAll(resetCand = true) {
      lightAnalyzer.reset();
      blinkBlur.reset();
      lastLight = null;
      lightKey = "";
      lightAt = -Infinity;
      gateBs = null;
      gateBsAt = -Infinity;
      if (resetCand) candIdx = 0;
    }
  };
}
