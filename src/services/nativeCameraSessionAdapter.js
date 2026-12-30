/** Нативный `CameraSessionAdapter` поверх `PozyNativeCamera` (CameraX + MediaPipe, Шаг 4 v1.5). */
import { createBlinkBlurGate, INVALID_SHARPNESS_RESULT } from "../core/blinkBlurGateLogic.js";
import { createFrameLightAnalyzer, INVALID_LIGHT_RESULT } from "../core/frameLightAnalyzer.js";
import * as ncl from "../core/nativeCameraLogic.js";
import { getState } from "../state/store.js";
import { convertNativeFileSrc, getCapacitorPlugin } from "./capacitorRuntime.js";
import { getMediaPipeStatusText as mpText } from "./mediapipeService.js";
import { cleanupNativeShotFile } from "./nativeMediaBridge.js";

const [FLASH_MS, DARK_LUMA, NOOP, NO_W] = [180, 46, () => {}, () => null];
const S0 = { deviceId: "", facingMode: "", deviceLabel: "", error: null, errorInfo: null };
const E0 = { blendshapes: null, faceLandmarks: null, transformationMatrix: null, attempted: false };
const F0 = { fresh: false, stale: false, preparedSource: null, faceDetection: null };
const P0 = { candidates: [], userLandmarks: null, userWorldLandmarks: null };
const FL = { torchSupported: false, facingMode: "", lastFlashMode: "off", lastFlashMethod: "none" };
const nowMs = () => (typeof performance?.now === "function" ? performance.now() : Date.now());
const asFace = (v) => (v === "user" || v === "environment" ? v : "");
const asFlash = (v) => (v === "hardware" || v === "torch" || v === "screen" ? v : "none");
const fire = (p) => void Promise.resolve(p).catch(NOOP);
const call = (p) => Promise.resolve(p ?? null).catch(() => null);
const safe = (fn) => {
  try {
    fn?.();
  } catch {}
};
const sRes = (ok, ex) => ({ ok, ...S0, ...ex });
const failStart = (c, m) => sRes(false, ncl.mapNativeCameraError(c, m, getState().settings.lang));
const normB = (b) => ncl.normalizeNativeViewportBounds(b, b?.dpr);
const isDark = (l) =>
  Boolean(
    l?.valid &&
    (l.status === "too_dark" || l.rawStatus === "too_dark" || l.metrics.globalLuma < DARK_LUMA)
  );
const str = (v) => String(v || "");
const toDev = (d) => {
  const [deviceId, label, groupId] = [str(d.deviceId), str(d.label), str(d.groupId)];
  const it = { deviceId, label, kind: "videoinput", groupId };
  return /** @type {MediaDeviceInfo} */ ({ ...it, toJSON: () => it });
};

/**
 * Создаёт нативный адаптер камеры поверх `PozyNativeCamera`.
 * @param {{ cameraPlugin?: import("./capacitorRuntime.js").PozyNativeCameraPlugin | null }} [options]
 * @returns {import("../core/cameraAdapterTypes.js").CameraSessionAdapter}
 */
export function createNativeCameraSessionAdapter(options = {}) {
  const plug = () => options.cameraPlugin ?? getCapacitorPlugin("PozyNativeCamera") ?? null;
  /** @type {import("./capacitorRuntime.js").CapacitorListenerHandle[]} */
  const handles = [];
  /** @type {Set<() => void>} */
  const dimCbs = new Set();
  const [lightAnalyzer, blinkBlur] = [createFrameLightAnalyzer(), createBlinkBlurGate()];

  let [disposed, stopped, ready, stale] = [false, true, false, false];
  let [pendingStarts, localGen, activeGen, sessionId, candIdx] = [0, 0, 0, 0, 0];
  let [lastRxMs, lastFrameId, lastTs, lightAt] = [0, -1, 0, -Infinity];
  let [modelKey, lightKey, dims] = ["", "", { width: 0, height: 0, aspect: 1 }];
  /** @type {any} */
  const fl = { ...FL };
  /** @type {any} */
  let [ml, profile, boundPlug, onMlStatus, fbReason] = ["gpu", "basic", null, null, null];
  /** @type {any} */
  let [lastBounds, onTrackEnded, pkt, faceSnap, lastLight] = [null, null, null, null, null];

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
  const unbind = () => ((boundPlug = null), handles.splice(0).forEach((h) => fire(h.remove())));
  function bind(p) {
    if (disposed || !p?.addListener || boundPlug === p) return;
    unbind();
    boundPlug = p;
    const k = (h) =>
      h?.remove && (disposed || boundPlug !== p ? fire(h.remove()) : handles.push(h));
    const on = (ev, fn) => fire(call(p.addListener?.(ev, fn)).then(k));
    on("telemetryFrame", (raw) => {
      if (!live()) return;
      const rx = nowMs();
      const next = ncl.normalizeNativeTelemetryPacket(raw, rx);
      if (!sameSes(next.sessionId, next.connectGen)) return;
      if (next.faceDetection)
        ((next.faceDetection.result.status = ml), (faceSnap = next.faceDetection));
      [pkt, lastRxMs, stale] = [next, rx, false];
      if (next.frameDims.width > 0) setDims(next.frameDims.width, next.frameDims.height);
    });
    on("cameraTrackEnded", (ev) => {
      if (!live() || !sameSes(Number(ev?.sessionId || 0), Number(ev?.connectGen || 0))) return;
      ready = false;
      onTrackEnded?.();
    });
    on("mlStatusChanged", (ev) => {
      if (disposed) return;
      const st = ev?.status;
      if (st === "gpu" || st === "cpu" || st === "error") ml = st;
      if (ev?.fallbackReason !== undefined) fbReason = ev.fallbackReason ?? null;
      if (st === "loading" || st === "gpu" || st === "cpu" || st === "error") {
        onMlStatus?.(st, ev?.message || mpText(st, getState().settings.lang));
      }
    });
  }
  const mkF = (activeModel, p, st = false) => {
    const b = { activeModel, ...F0, ...P0, resolveWorldLandmarks: NO_W, timestampMs: lastTs };
    if (!p) return st ? { ...b, stale: true } : b;
    const { candidates, resolveWorldLandmarks, faceDetection, receivedAtMs: timestampMs } = p;
    return { ...b, fresh: true, candidates, resolveWorldLandmarks, faceDetection, timestampMs };
  };
  const resetTel = () => {
    [pkt, faceSnap, lastLight, stale, modelKey, lightKey] = [null, null, null, false, "", ""];
    [lastRxMs, lastFrameId, candIdx, lightAt] = [0, -1, 0, -Infinity];
    lightAnalyzer.reset();
    blinkBlur.reset();
  };
  const sharpOf = () =>
    pkt && !stale ? (pkt.sharpnessByCandidate[candIdx] ?? pkt.frameSharpnessFallback) : null;

  bind(plug());

  return {
    kind: "native",
    async initPoseEngine(onStatus) {
      onMlStatus = onStatus || null;
      const lang = getState().settings.lang;
      onStatus?.("loading", mpText("loading", lang));
      const p = plug();
      bind(p);
      const res = p?.initPoseEngine ? await call(p.initPoseEngine()) : null;
      if (disposed) return null;
      const raw = res?.delegate || res?.status || "error";
      ml = raw === "gpu" || raw === "cpu" ? raw : "error";
      fbReason = p?.initPoseEngine ? (res?.fallbackReason ?? null) : "unavailable";
      onStatus?.(ml, res?.message || mpText(ml, lang));
      return res;
    },
    async setEngineProfile(next) {
      profile = next === "advanced" ? "advanced" : "basic";
      await call(plug()?.setEngineProfile?.({ engineProfile: profile }));
    },
    async start(opts = {}) {
      const p = plug();
      if (!p?.start) return failStart("unsupported", "PozyNativeCamera unavailable");
      bind(p);
      const gen = opts.connectGen && opts.connectGen > 0 ? opts.connectGen : ++localGen;
      if (gen > localGen) localGen = gen;
      [activeGen, stopped, ready, onTrackEnded] = [gen, false, false, opts.onTrackEnded || null];
      resetTel();
      const target = opts.preferredFacingMode === "user" ? "user" : "environment";
      const b = opts.viewportBounds !== undefined ? normB(opts.viewportBounds) : lastBounds;
      if (b) lastBounds = b;
      const ep = opts.engineProfile;
      if (ep === "advanced" || ep === "basic") profile = ep;
      const { deviceId: id, mirrorFrontCamera: mfc, activeModel: am } = opts;
      /** @type {any} */
      const req = { connectGen: gen, facingMode: target, engineProfile: profile };
      req.hdQuality = Boolean(opts.hdQuality);
      if (id) req.deviceId = id;
      if (typeof mfc === "boolean") req.mirrorFrontCamera = mfc;
      if (b) req.viewportBounds = b;
      if (am) req.activeModel = am;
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
      fl.facingMode = asFace(res.facingMode) || target;
      fl.torchSupported = Boolean(res.torchSupported);
      [sessionId, ready] = [Number(res.sessionId || 0), true];
      if (res.frameDims) setDims(res.frameDims.width, res.frameDims.height);
      const { deviceId = "", deviceLabel = "" } = res;
      return sRes(true, { deviceId, facingMode: fl.facingMode, deviceLabel });
    },
    stop() {
      const stopGen = activeGen;
      [activeGen, sessionId, stopped, ready, onTrackEnded] = [++localGen, 0, true, false, null];
      resetTel();
      fire(plug()?.stop?.(stopGen > 0 ? { connectGen: stopGen } : {}));
    },
    isAwaitingPermission: () => pendingStarts > 0,
    isStreamReady: live,
    getFrameDims: () => ({ ...dims }),
    getFacingMode: () => fl.facingMode,
    listDevices: async () => (await call(plug()?.listDevices?.()))?.devices?.map?.(toDev) || [],
    subscribeDeviceChange: () => NOOP,
    subscribeFrameDimsChange: (cb) =>
      typeof cb === "function" ? (dimCbs.add(cb), () => void dimCbs.delete(cb)) : NOOP,
    syncFlashDiagnostics(nf, nm) {
      fl.facingMode = asFace(nf);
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
    setSelectedCandidateIndex: (i) => void (candIdx = Number.isInteger(i) && i >= 0 ? i : 0),
    readTelemetryFrame(req) {
      const m = req.activeModel;
      const [wantAuxFace, wantSharpness] = [Boolean(req.wantAuxFace), Boolean(req.wantSharpness)];
      const key = `${m}:${+wantAuxFace}:${+wantSharpness}`;
      if (key !== modelKey) {
        modelKey = key;
        fire(plug()?.setActiveVideoModel?.({ activeModel: m, wantAuxFace, wantSharpness }));
      }
      if (m === "none" || !ready) return mkF(m, null);
      const now = Number.isFinite(req.now) ? req.now : nowMs();
      if (lastRxMs > 0 && now - lastRxMs > staleMs()) {
        return (([stale, faceSnap] = [true, null]), mkF(m, null, true));
      }
      if (!pkt || pkt.frameId === lastFrameId) return mkF(m, null);
      [lastFrameId, stale, lastTs] = [pkt.frameId, false, pkt.receivedAtMs || now];
      if (m === "face" || pkt.faceDetection) faceSnap = pkt.faceDetection;
      return mkF(m, pkt);
    },
    detectFaceForVideo(now) {
      const [thr, t] = [staleMs(), Number.isFinite(now) ? now : nowMs()];
      const exp =
        (lastRxMs > 0 && t - lastRxMs > thr) || (faceSnap && t - faceSnap.timestampMs > thr);
      return stale || !faceSnap || exp ? { ...E0, status: ml } : faceSnap.result;
    },
    sampleLight(_lms, now) {
      const ret = (a, s) => ({ analysis: a, sampled: s, sampledAt: lightAt });
      if (!pkt || stale) return ret(lastLight || INVALID_LIGHT_RESULT, false);
      const k = `${pkt.frameId}:${candIdx}`;
      if (k === lightKey && lastLight) return ret(lastLight, false);
      lightKey = k;
      const m = pkt.lightByCandidate[candIdx] ?? pkt.frameLightFallback;
      const a = lightAnalyzer.analyzeMetrics(m, now);
      lastLight = a.valid ? a : null;
      if (a.valid) lightAt = now;
      return ret(a, a.valid);
    },
    getLastLightAnalysis: () => lastLight,
    evaluateQualityGate: (g) =>
      blinkBlur.evaluate({ ...g, blendshapes: g.blendshapes ?? null, sharpness: sharpOf() }),
    sampleBurstSharpness: () => sharpOf() ?? INVALID_SHARPNESS_RESULT,
    async captureShot(opts) {
      const p = plug();
      if (!p?.captureShot) return null;
      const connectGen = opts.connectGen && opts.connectGen > 0 ? opts.connectGen : activeGen;
      const facingMode = opts.facingMode || fl.facingMode;
      const flashMode = opts.flashMode || "off";
      const skip = Boolean(opts.skipFlash);
      const dark = isDark(opts.lightAnalysis ?? lastLight);
      const wantFl = !skip && (flashMode === "on" || (flashMode === "auto" && dark));
      const useScr = wantFl && (facingMode === "user" || !fl.torchSupported);
      const waitMs = Number.isFinite(opts.delayMs) ? Math.max(0, Number(opts.delayMs)) : FLASH_MS;
      const skipFlash = skip || useScr;
      if (!skip) fl.lastFlashMode = flashMode;
      if (useScr) ((fl.lastFlashMethod = "screen"), safe(() => opts.setScreenFlash?.(true)));
      try {
        if (useScr && waitMs > 0) {
          await new Promise((r) => setTimeout(r, waitMs));
          if (
            disposed ||
            stopped ||
            (connectGen > 0 && connectGen !== activeGen) ||
            (opts.isStreamReady && !opts.isStreamReady())
          ) {
            return null;
          }
        }
        const [mirrorCamera, aspectRatio] = [
          Boolean(opts.mirrorCamera),
          str(opts.aspectRatio || "full")
        ];
        const req = { connectGen, mirrorCamera, aspectRatio, flashMode, facingMode, skipFlash };
        const res = await p.captureShot(req);
        if (!res?.ok) return null;
        const okR = !opts.isStreamReady || opts.isStreamReady();
        const bad = disposed || stopped || (connectGen > 0 && connectGen !== activeGen) || !okR;
        const imageUrl = !bad && res.fileUri ? convertNativeFileSrc(res.fileUri) : "";
        if (bad || !imageUrl) return (cleanupNativeShotFile(res.nativeFilePath), null);
        if (!skipFlash) fl.lastFlashMethod = asFlash(res.flashMethod);
        const { nativeFilePath = "", frameCropRect = null } = res;
        return { imageBlob: null, imageUrl, nativeFilePath, frameCropRect };
      } catch {
        return null;
      } finally {
        if (useScr) safe(() => opts.setScreenFlash?.(false));
      }
    },
    async getDiagnosticsStatus() {
      const d = await call(plug()?.getDiagnostics?.());
      const r = d?.mlDelegate || ml;
      const mlDelegate = r === "gpu" || r === "cpu" || r === "error" ? r : "unknown";
      const [cs, gr] = [d?.cameraStack || "camerax", d?.gpuFallbackReason ?? fbReason];
      const nativeEngine = { cameraStack: cs, mlDelegate, gpuFallbackReason: gr };
      const camera = d?.permission ? `camerax (permission: ${d.permission})` : "camerax";
      return { camera, flash: { ...fl }, backend: "native", nativeEngine };
    },
    resetDetection(resetLock = true) {
      blinkBlur.reset();
      faceSnap = null;
      if (resetLock) (lightAnalyzer.reset(), ([lastLight, lightKey, candIdx] = [null, "", 0]));
    },
    dispose() {
      disposed = true;
      this.stop();
      unbind();
      dimCbs.clear();
    }
  };
}
