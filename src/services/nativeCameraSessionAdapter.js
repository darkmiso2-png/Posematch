/** Нативный `CameraSessionAdapter` поверх `PozyNativeCamera` (CameraX + MediaPipe, Шаги 4–5 v1.5). */
import { toSafeNativeErrorCode } from "../core/diagnosticsLogic.js";
import * as ncl from "../core/nativeCameraLogic.js";
import { getState } from "../state/store.js";
import { getCapacitorPlugin } from "./capacitorRuntime.js";
import { recordDiagnosticError } from "./diagnosticsService.js";
import { getMediaPipeStatusText as mpText } from "./mediapipeService.js";
import * as nch from "./nativeCameraCaptureHelper.js";
import {
  createNativeCameraListenerHub,
  createNativeCameraZoomBridge,
  createNativeMetricsTracker
} from "./nativeCameraLensBridge.js";

const [NOOP, NO_W] = [() => {}, () => null];
const nowMs = () => (typeof performance?.now === "function" ? performance.now() : Date.now());
const fire = (p) => void Promise.resolve(p).catch(NOOP);
const call = (p) => Promise.resolve(p ?? null).catch(() => null);
const safe = (fn) => {
  try {
    fn?.();
  } catch {}
};
const sRes = (ok, ex) => ({ ok, ...nch.NATIVE_START_BASE, ...ex });
const failStart = (c, m) => sRes(false, ncl.mapNativeCameraError(c, m, getState().settings.lang));
const normB = (b) => ncl.normalizeNativeViewportBounds(b, b?.dpr);
const str = (v) => String(v || "");

/**
 * Создаёт нативный адаптер камеры поверх `PozyNativeCamera`.
 * @param {{ cameraPlugin?: import("./capacitorRuntime.js").PozyNativeCameraPlugin | null }} [options]
 * @returns {import("../core/cameraAdapterTypes.js").CameraSessionAdapter}
 */
export function createNativeCameraSessionAdapter(options = {}) {
  const plug = () => options.cameraPlugin ?? getCapacitorPlugin("PozyNativeCamera") ?? null;
  /** @type {Set<() => void>} */
  const dimCbs = new Set();
  const metrics = createNativeMetricsTracker();

  let [disposed, stopped, ready, stale] = [false, true, false, false];
  let [pendingStarts, localGen, activeGen, sessionId, minRev, faceRev] = [0, 0, 0, 0, 0, 0];
  let [lastRxMs, lastFrameId, lastTs, minZoomEpoch] = [0, -1, 0, 0];
  let lastMlErrCode = "";
  let [modelKey, reqModel, dims] = ["", "", { width: 0, height: 0, aspect: 1 }];
  /** @type {any} */
  const fl = nch.createInitialFlashState();
  /** @type {any} */
  let [ml, profile, onMlStatus, fbReason] = ["gpu", "basic", null, null];
  /** @type {any} */
  let [lastBounds, onTrackEnded, pkt, faceSnap] = [null, null, null, null];
  const isCaptureBad = (/** @type {number} */ g, /** @type {(() => boolean) | undefined} */ fn) =>
    Boolean(disposed || stopped || (g > 0 && g !== activeGen) || (fn && !fn()));

  const staleMs = () => ncl.resolveStaleTelemetryThresholdMs(ml);
  const live = () => !disposed && !stopped && ready;
  const sameSes = (sid, gen) =>
    (!sid || !sessionId || sid === sessionId) && (!gen || !activeGen || gen === activeGen);
  const setDims = (w, h) => {
    if (!Number.isFinite(w + h) || w <= 0 || h <= 0) return;
    const [nw, nh] = [Math.round(w), Math.round(h)];
    if (nw === dims.width && nh === dims.height) return;
    dims = { width: nw, height: nh, aspect: nw / nh };
    dimCbs.forEach(safe);
  };

  const noteMlError = (/** @type {string} */ code) => {
    if (!code || code === lastMlErrCode) return;
    lastMlErrCode = code;
    recordDiagnosticError("native_ml", code);
  };
  const invalidateForZoom = (/** @type {number | undefined} */ nextEpoch) => {
    [pkt, faceSnap, lastFrameId, faceRev] = [null, null, -1, 0];
    metrics.resetAll(false);
    if (typeof nextEpoch === "number" && Number.isFinite(nextEpoch) && nextEpoch > minZoomEpoch) {
      minZoomEpoch = Math.trunc(nextEpoch);
    }
  };

  const zoomBridge = createNativeCameraZoomBridge({
    getPlugin: plug,
    isLive: live,
    sameSession: sameSes,
    getActiveGen: () => activeGen,
    getFacingMode: () => fl.facingMode,
    onZoomInvalidate: invalidateForZoom
  });

  const listeners = createNativeCameraListenerHub({
    isDisposed: () => disposed,
    onZoomStateChanged: (ev) => zoomBridge.handleZoomStateChanged(ev),
    onTelemetryFrame(raw) {
      if (!live() || zoomBridge.isZooming()) return;
      const rawZoomEpoch = Number(raw?.zoomEpoch || 0);
      if (minZoomEpoch > 0 && rawZoomEpoch > 0 && rawZoomEpoch < minZoomEpoch) return;
      const rx = nowMs();
      const next = ncl.normalizeNativeTelemetryPacket(raw, rx);
      if (!sameSes(next.sessionId, next.connectGen)) return;
      if (next.configRevision > 0 && minRev > 0 && next.configRevision < minRev) return;
      if (
        reqModel &&
        reqModel !== "none" &&
        next.activeModel !== "none" &&
        next.activeModel !== reqModel
      )
        return;
      if (next.faceDetection)
        ((next.faceDetection.result.status = ml),
          (faceSnap = next.faceDetection),
          (faceRev = next.configRevision));
      [pkt, lastRxMs, stale] = [next, rx, false];
      if (next.frameDims.width > 0) setDims(next.frameDims.width, next.frameDims.height);
    },
    onCameraTrackEnded(ev) {
      if (!live() || !sameSes(Number(ev?.sessionId || 0), Number(ev?.connectGen || 0))) return;
      ready = false;
      recordDiagnosticError("camera", toSafeNativeErrorCode(ev?.reason, "camera_track_ended"));
      onTrackEnded?.();
    },
    onMlStatusChanged(ev) {
      if (disposed) return;
      const st = ev?.status;
      if (st === "gpu" || st === "cpu" || st === "error") ml = st;
      if (ev?.fallbackReason !== undefined) fbReason = ev.fallbackReason ?? null;
      if (st === "error") {
        noteMlError(toSafeNativeErrorCode(ev?.fallbackReason || ev?.message, "ml_error"));
      } else if (st === "cpu" && ev?.fallbackReason) {
        noteMlError(`cpu_fallback:${toSafeNativeErrorCode(ev.fallbackReason, "fallback")}`);
      } else if (st === "gpu") {
        lastMlErrCode = "";
      }
      if (st === "loading" || st === "gpu" || st === "cpu" || st === "error") {
        onMlStatus?.(st, ev?.message || mpText(st, getState().settings.lang));
      }
    }
  });

  const mkF = (activeModel, p, st = false) => {
    const b = {
      activeModel,
      ...nch.NATIVE_FRAME_BASE,
      resolveWorldLandmarks: NO_W,
      timestampMs: lastTs
    };
    if (!p) return st ? { ...b, stale: true } : b;
    const { candidates, resolveWorldLandmarks, faceDetection, receivedAtMs: timestampMs } = p;
    return { ...b, fresh: true, candidates, resolveWorldLandmarks, faceDetection, timestampMs };
  };
  const resetTel = () => {
    [pkt, faceSnap, stale, modelKey, reqModel] = [null, null, false, "", ""];
    [lastRxMs, lastFrameId, minRev, faceRev, minZoomEpoch] = [0, -1, 0, 0, 0];
    metrics.resetAll(true);
  };
  const noteRev = (r) => {
    if (typeof r?.configRevision !== "number" || r.configRevision <= minRev) return;
    minRev = r.configRevision;
    if (pkt && pkt.configRevision > 0 && pkt.configRevision < minRev) pkt = null;
    if (faceSnap && faceRev > 0 && faceRev < minRev) [faceSnap, faceRev] = [null, 0];
    metrics.resetGateOnly();
  };

  listeners.bind(plug());

  return {
    kind: "native",
    async initPoseEngine(onStatus) {
      onMlStatus = onStatus || null;
      const lang = getState().settings.lang;
      onStatus?.("loading", mpText("loading", lang));
      const p = plug();
      listeners.bind(p);
      const res = p?.initPoseEngine ? await call(p.initPoseEngine()) : null;
      if (disposed) return null;
      const raw = res?.delegate || res?.status || "error";
      ml = raw === "gpu" || raw === "cpu" ? raw : "error";
      fbReason = p?.initPoseEngine ? (res?.fallbackReason ?? null) : "unavailable";
      if (ml === "error") {
        noteMlError(toSafeNativeErrorCode(fbReason || res?.message, "init_pose_failed"));
      } else if (ml === "gpu") {
        lastMlErrCode = "";
      }
      onStatus?.(ml, res?.message || mpText(ml, lang));
      return res;
    },
    async setEngineProfile(next) {
      profile = next === "advanced" ? "advanced" : "basic";
      noteRev(await call(plug()?.setEngineProfile?.({ engineProfile: profile })));
    },
    async start(opts = {}) {
      const p = plug();
      if (!p?.start) return failStart("unsupported", "PozyNativeCamera unavailable");
      listeners.bind(p);
      const gen = opts.connectGen && opts.connectGen > 0 ? opts.connectGen : ++localGen;
      if (gen > localGen) localGen = gen;
      [activeGen, stopped, ready, onTrackEnded] = [gen, false, false, opts.onTrackEnded || null];
      resetTel();
      const target = opts.preferredFacingMode === "user" ? "user" : "environment";
      const b = opts.viewportBounds !== undefined ? normB(opts.viewportBounds) : lastBounds;
      if (b) lastBounds = b;
      const ep = opts.engineProfile;
      if (ep === "advanced" || ep === "basic") profile = ep;
      const req = nch.buildNativeStartRequest({
        connectGen: gen,
        facingMode: target,
        engineProfile: profile,
        opts,
        bounds: b
      });
      pendingStarts += 1;
      let res = null;
      try {
        res = await p.start(req);
      } catch (err) {
        return failStart("hardware_error", err instanceof Error ? err.message : str(err));
      } finally {
        pendingStarts = Math.max(0, pendingStarts - 1);
      }
      if (disposed || stopped || gen !== activeGen || res?.aborted) {
        if (res?.ok) fire(p.stop?.({ connectGen: gen }));
        return sRes(false, { aborted: true });
      }
      if (!res?.ok) return failStart(res?.errorCode, res?.errorMessage);
      fl.facingMode = nch.asNativeFacing(res.facingMode) || target;
      fl.torchSupported = Boolean(res.torchSupported);
      [sessionId, ready] = [Number(res.sessionId || 0), true];
      zoomBridge.applyStartResult(res, fl.facingMode);
      if (res.frameDims) setDims(res.frameDims.width, res.frameDims.height);
      const { deviceId = "", deviceLabel = "" } = res;
      return sRes(true, { deviceId, facingMode: fl.facingMode, deviceLabel });
    },
    stop() {
      const stopGen = activeGen;
      [activeGen, sessionId, stopped, ready, onTrackEnded] = [++localGen, 0, true, false, null];
      zoomBridge.reset();
      resetTel();
      fire(plug()?.stop?.(stopGen > 0 ? { connectGen: stopGen } : {}));
    },
    isAwaitingPermission: () => pendingStarts > 0,
    isStreamReady: live,
    getFrameDims: () => ({ ...dims }),
    getFacingMode: () => fl.facingMode,
    listDevices: async () =>
      (await call(plug()?.listDevices?.()))?.devices?.map?.(nch.toNativeDeviceInfo) || [],
    subscribeDeviceChange: () => NOOP,
    subscribeFrameDimsChange: (cb) =>
      typeof cb === "function" ? (dimCbs.add(cb), () => void dimCbs.delete(cb)) : NOOP,
    syncFlashDiagnostics(nf, nm) {
      fl.facingMode = nch.asNativeFacing(nf);
      if (nm) fl.lastFlashMode = nm;
      const req = { flashMode: fl.lastFlashMode, facingMode: fl.facingMode };
      const done = (r) => {
        if (typeof r?.torchSupported === "boolean") fl.torchSupported = r.torchSupported;
      };
      fire(call(plug()?.syncFlash?.(req)).then(done));
    },
    getFlashDiagnostics: () => ({ ...fl }),
    turnOffTorch: async (force = false) =>
      Boolean((await call(plug()?.turnOffTorch?.({ force })))?.ok),
    setPreviewMirror: (m) => fire(plug()?.setPreviewMirror?.({ mirrored: Boolean(m) })),
    setViewportBounds(b) {
      const n = normB(b);
      if (n) fire(plug()?.setViewportBounds?.((lastBounds = n)));
    },
    getZoomState: zoomBridge.getZoomState,
    setZoomRatio: zoomBridge.setZoomRatio,
    subscribeZoomState: zoomBridge.subscribe,
    setSelectedCandidateIndex: (i) => metrics.setSelectedCandidateIndex(i),
    readTelemetryFrame(req) {
      const m = req.activeModel;
      const [wantAuxFace, wantSharpness] = [Boolean(req.wantAuxFace), Boolean(req.wantSharpness)];
      if (reqModel && m !== reqModel) {
        [pkt, faceSnap, lastFrameId] = [null, null, -1];
        metrics.clearGateBlendshapes();
      }
      reqModel = m;
      const key = `${m}:${+wantAuxFace}:${+wantSharpness}`;
      if (key !== modelKey) {
        modelKey = key;
        fire(
          call(plug()?.setActiveVideoModel?.({ activeModel: m, wantAuxFace, wantSharpness })).then(
            noteRev
          )
        );
      }
      if (m === "none" || !ready) return mkF(m, null);
      const now = Number.isFinite(req.now) ? req.now : nowMs();
      if (lastRxMs > 0 && now - lastRxMs > staleMs()) {
        [stale, faceSnap] = [true, null];
        metrics.clearGateBlendshapes();
        return mkF(m, null, true);
      }
      if (
        !pkt ||
        pkt.frameId === lastFrameId ||
        (pkt.configRevision > 0 && minRev > 0 && pkt.configRevision < minRev) ||
        (pkt.activeModel !== "none" && pkt.activeModel !== m)
      ) {
        return mkF(m, null);
      }
      [lastFrameId, stale, lastTs] = [pkt.frameId, false, pkt.receivedAtMs || now];
      if (m === "face" || pkt.faceDetection) faceSnap = pkt.faceDetection;
      return mkF(m, pkt);
    },
    detectFaceForVideo(now) {
      const [thr, t] = [staleMs(), Number.isFinite(now) ? now : nowMs()];
      const exp =
        (lastRxMs > 0 && t - lastRxMs > thr) || (faceSnap && t - faceSnap.timestampMs > thr);
      return stale || !faceSnap || exp
        ? { ...nch.NATIVE_EMPTY_FACE, status: ml }
        : { ...faceSnap.result, timestampMs: faceSnap.timestampMs };
    },
    sampleLight: (_lms, now) => metrics.sampleLight(pkt, stale, now),
    getLastLightAnalysis: () => metrics.getLastLightAnalysis(),
    evaluateQualityGate: (g) => metrics.evaluateQualityGate(pkt, stale, g),
    sampleBurstSharpness: () => metrics.sampleBurstSharpness(pkt, stale),
    captureShot: (opts) =>
      nch.captureNativeShot({
        plugin: plug(),
        opts,
        activeGen,
        flashState: fl,
        lastLight: metrics.getLastLightAnalysis(),
        rawLightMetrics: metrics.getRawLightMetrics(pkt, stale),
        isCaptureBad
      }),
    async getDiagnosticsStatus() {
      const raw = await call(plug()?.getDiagnostics?.());
      return nch.buildNativeDiagnosticsStatus({ raw, ml, fbReason, flashState: fl });
    },
    resetDetection(resetLock = true) {
      [pkt, lastFrameId, faceSnap, faceRev] = [null, -1, null, 0];
      metrics.resetAll(resetLock);
    },
    dispose() {
      disposed = true;
      this.stop();
      zoomBridge.dispose();
      listeners.unbind();
      dimCbs.clear();
    }
  };
}
