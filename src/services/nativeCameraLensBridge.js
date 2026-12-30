/**
 * Хаб подписок `PozyNativeCamera` и трекер локальных метрик света/резкости (`pre-extract` из `nativeCameraSessionAdapter.js`).
 */
import {
  createBlinkBlurGate,
  IDLE_BLINK_BLUR_RESULT,
  INVALID_SHARPNESS_RESULT
} from "../core/blinkBlurGateLogic.js";
import { clampLensZoomRatio, normalizeCameraZoomState } from "../core/cameraLensLogic.js";
import { toSafeNativeErrorCode } from "../core/diagnosticsLogic.js";
import { createFrameLightAnalyzer, INVALID_LIGHT_RESULT } from "../core/frameLightAnalyzer.js";
import { recordDiagnosticError } from "./diagnosticsService.js";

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

/**
 * Управляет состоянием `ZoomState` и асинхронными переключениями объективов `[5.1]`
 * с защитой от гонок (`connectGen`, `bindEpoch`, `zoomReqSeq`) и безопасным логированием ошибок.
 * @param {{
 *   getPlugin: () => import("./capacitorRuntime.js").PozyNativeCameraPlugin | null,
 *   isLive: () => boolean,
 *   sameSession: (sid: number, gen: number) => boolean,
 *   getActiveGen: () => number,
 *   getFacingMode: () => import("../core/cameraAdapterTypes.js").CameraFacingMode,
 *   onZoomInvalidate?: (zoomEpoch?: number) => void
 * }} deps
 */
export function createNativeCameraZoomBridge(deps) {
  /** @type {Set<(snap: import("../core/cameraAdapterTypes.js").CameraZoomStateSnapshot | null) => void>} */
  const subs = new Set();
  /** @type {import("../core/cameraAdapterTypes.js").CameraZoomStateSnapshot | null} */
  let zoomState = null;
  let activeBindEpoch = 0;
  let zoomReqSeq = 0;
  let lastCommittedSeq = 0;
  let inFlightZoomCount = 0;

  /** @param {import("../core/cameraAdapterTypes.js").CameraZoomStateSnapshot | null} next */
  function publish(next) {
    const prev = zoomState;
    const same =
      prev === next ||
      (prev !== null &&
        next !== null &&
        Math.abs(prev.zoomRatio - next.zoomRatio) < 1e-4 &&
        Math.abs(prev.minZoomRatio - next.minZoomRatio) < 1e-4 &&
        Math.abs(prev.maxZoomRatio - next.maxZoomRatio) < 1e-4 &&
        prev.facingMode === next.facingMode &&
        prev.bindEpoch === next.bindEpoch);
    zoomState = next;
    if (same) return;
    const copy = next ? { ...next } : null;
    subs.forEach((cb) => {
      try {
        cb(copy);
      } catch {}
    });
  }

  /** @param {any} res @param {import("../core/cameraAdapterTypes.js").CameraFacingMode} facing */
  function applyStartResult(res, facing) {
    zoomReqSeq += 1;
    lastCommittedSeq = 0;
    inFlightZoomCount = 0;
    const norm = normalizeCameraZoomState(res?.zoomState, facing);
    const epochFromRes = Number(res?.bindEpoch || norm?.bindEpoch || 0);
    activeBindEpoch =
      Number.isFinite(epochFromRes) && epochFromRes > 0 ? Math.trunc(epochFromRes) : 0;
    const snap = norm
      ? { ...norm, ...(activeBindEpoch > 0 ? { bindEpoch: activeBindEpoch } : {}) }
      : null;
    if (norm?.zoomEpoch) deps.onZoomInvalidate?.(norm.zoomEpoch);
    publish(snap);
  }

  /** @param {any} ev */
  function handleZoomStateChanged(ev) {
    if (!deps.isLive() || inFlightZoomCount > 0) return;
    if (!deps.sameSession(Number(ev?.sessionId || 0), Number(ev?.connectGen || 0))) return;
    const evEpoch = ev?.bindEpoch !== undefined ? Number(ev.bindEpoch) : Number.NaN;
    if (Number.isFinite(evEpoch) && activeBindEpoch > 0 && evEpoch < activeBindEpoch) return;
    const evSeq = Number(ev?.zoomSeq ?? ev?.requestSeq ?? Number.NaN);
    if (Number.isFinite(evSeq) && lastCommittedSeq > 0 && evSeq < lastCommittedSeq) return;
    const norm = normalizeCameraZoomState(ev, deps.getFacingMode());
    if (!norm) return;
    if (norm.bindEpoch && norm.bindEpoch > activeBindEpoch) activeBindEpoch = norm.bindEpoch;
    if (norm.zoomSeq && norm.zoomSeq > lastCommittedSeq) lastCommittedSeq = norm.zoomSeq;
    publish(norm);
  }

  /** @param {number} targetRatio */
  async function setZoomRatio(targetRatio) {
    if (!deps.isLive()) return { ok: false, error: "camera_not_active" };
    const plugin = deps.getPlugin();
    if (!plugin?.setZoomRatio) return { ok: false, error: "unsupported" };
    const cur = zoomState;
    const clamped = cur
      ? clampLensZoomRatio(targetRatio, cur.minZoomRatio, cur.maxZoomRatio)
      : Number.isFinite(targetRatio) && targetRatio > 0
        ? targetRatio
        : 1;
    const myGen = deps.getActiveGen();
    const myEpoch = activeBindEpoch;
    const mySeq = ++zoomReqSeq;
    inFlightZoomCount += 1;
    deps.onZoomInvalidate?.();
    /** @type {any} */
    let res = null;
    try {
      res = await plugin.setZoomRatio({
        zoomRatio: clamped,
        connectGen: myGen,
        ...(myEpoch > 0 ? { bindEpoch: myEpoch } : {}),
        requestSeq: mySeq
      });
    } catch (err) {
      const code = toSafeNativeErrorCode(err, "zoom_failed");
      recordDiagnosticError("camera_zoom", code);
      return { ok: false, error: code };
    } finally {
      inFlightZoomCount = Math.max(0, inFlightZoomCount - 1);
    }
    if (
      !deps.isLive() ||
      myGen !== deps.getActiveGen() ||
      (myEpoch > 0 && activeBindEpoch > 0 && myEpoch !== activeBindEpoch) ||
      mySeq !== zoomReqSeq ||
      res?.aborted
    ) {
      return { ok: false, aborted: true };
    }
    if (!res?.ok) {
      const code = toSafeNativeErrorCode(res?.error, "zoom_failed");
      recordDiagnosticError("camera_zoom", code);
      return { ok: false, error: code };
    }
    const resEpoch = res?.bindEpoch !== undefined ? Number(res.bindEpoch) : Number.NaN;
    if (Number.isFinite(resEpoch) && activeBindEpoch > 0 && resEpoch < activeBindEpoch) {
      return { ok: false, aborted: true };
    }
    const resSeq = Number(res?.zoomSeq ?? res?.requestSeq ?? mySeq);
    if (Number.isFinite(resSeq) && resSeq > lastCommittedSeq) lastCommittedSeq = Math.trunc(resSeq);
    const norm = normalizeCameraZoomState(
      {
        zoomRatio: res.zoomRatio ?? clamped,
        minZoomRatio: res.minZoomRatio ?? cur?.minZoomRatio ?? 1,
        maxZoomRatio: res.maxZoomRatio ?? cur?.maxZoomRatio ?? Math.max(1, clamped),
        facingMode: deps.getFacingMode(),
        bindEpoch: res.bindEpoch ?? (activeBindEpoch || undefined),
        zoomSeq: lastCommittedSeq,
        zoomEpoch: res.zoomEpoch
      },
      deps.getFacingMode()
    );
    deps.onZoomInvalidate?.(norm?.zoomEpoch);
    if (norm) {
      if (norm.bindEpoch && norm.bindEpoch > activeBindEpoch) activeBindEpoch = norm.bindEpoch;
      publish(norm);
    }
    return { ok: true, zoomRatio: norm?.zoomRatio ?? clamped };
  }

  function reset() {
    zoomReqSeq += 1;
    lastCommittedSeq = 0;
    inFlightZoomCount = 0;
    activeBindEpoch = 0;
    publish(null);
  }

  return {
    applyStartResult,
    handleZoomStateChanged,
    setZoomRatio,
    isZooming: () => inFlightZoomCount > 0,
    getZoomState: () => (zoomState ? { ...zoomState } : null),
    subscribe: (
      /** @type {(s: import("../core/cameraAdapterTypes.js").CameraZoomStateSnapshot | null) => void} */ cb
    ) => (typeof cb === "function" ? (subs.add(cb), () => void subs.delete(cb)) : NOOP),
    reset,
    dispose() {
      reset();
      subs.clear();
    }
  };
}
