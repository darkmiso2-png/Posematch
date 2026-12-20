/* global document, window, Event, Blob */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classifyCameraError } from "../src/core/cameraHudLogic.js";
import { getFrontMirrorToggleCopy } from "../src/core/cameraMirrorLogic.js";
import { createCalibrationSnapshot } from "../src/core/calibrationLoupeLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { encodePoseToQrPayload } from "../src/core/poseQrCodec.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioFxV13 from "../src/services/audioFxV13.js";
import * as audioVoiceService from "../src/services/audioVoiceService.js";
import { Haptics } from "../src/services/hapticsService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import { resetOrientationPermissionState } from "../src/services/orientationService.js";
import * as shotMediaService from "../src/services/shotMediaService.js";
import * as store from "../src/state/store.js";
import { createCameraBurstPlaylistFlow } from "../src/ui/cameraBurstPlaylistFlow.js";
import { createCameraCaptureCoordinator } from "../src/ui/cameraCaptureCoordinator.js";
import { createCameraController } from "../src/ui/cameraController.js";
import * as frameDraw from "../src/ui/cameraFrameOverlayDraw.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";
import { isCameraPanelOpen, watchCameraPanels } from "../src/ui/cameraPanelWatch.js";
import { createCameraPhotoOverlay } from "../src/ui/cameraPhotoOverlay.js";
import { createPoseRecorder } from "../src/ui/cameraPoseRecorder.js";
import { createCameraShotCapture } from "../src/ui/cameraShotCapture.js";
import { createCameraStreamActions } from "../src/ui/cameraStreamActions.js";
import { drawPortraitGuide } from "../src/ui/portraitGuideRenderer.js";
import { createCalibrationScreen } from "../src/ui/screens/calibrationScreen.js";
import { drawCalibrationSkeletonAndHandles } from "../src/ui/screens/calibrationSkeletonDraw.js";
import { createCameraGuidesOverlay } from "../src/ui/screens/cameraGuidesOverlay.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { createCameraShotFlight } from "../src/ui/screens/cameraShotFlight.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const rd = (/** @type {string} */ rel) => fs.readFileSync(path.resolve(rel), "utf8");
const noop = () => {};
const ret = (/** @type {any} */ v) => () => v;
const el = (/** @type {string} */ t) => /** @type {any} */ (document.createElement(t));
const q = (/** @type {any} */ r, /** @type {string} */ s) => r.querySelector(s);
const cl = (/** @type {any} */ n, /** @type {string} */ c) => n.classList.contains(c);
const clk = (/** @type {any} */ r, /** @type {string} */ s) =>
  s.split(" ").forEach((x) => q(r, x).click());
const adv = (/** @type {number} */ ms) => vi.advanceTimersByTime(ms);
const mv = (/** @type {string} */ s, /** @type {any} */ v) =>
  Object.fromEntries(s.split(" ").map((k) => [k, v]));
const fns = (/** @type {string} */ s) => Object.fromEntries(s.split(" ").map((k) => [k, vi.fn()]));
const spy = (/** @type {any} */ o, /** @type {any} */ k) => vi.spyOn(o, k).mockImplementation(noop);
const qIds = () =>
  store
    .getState()
    .presets.slice(0, 2)
    .map((p) => p.id);
const pose = (/** @type {Record<string, any>} */ o = {}) => {
  const l = createDefaultSkeleton();
  const b = { ...store.getState().presets[0], id: "b1", name: "Тест", source: "custom" };
  const extra = { trackingMode: "skeleton", landmarks: l, autoLandmarks: l.map((p) => ({ ...p })) };
  return /** @type {any} */ ({ ...b, ...extra, ...o });
};
function badHovers(/** @type {string} */ css) {
  const out = /** @type {string[]} */ ([]);
  let [d, hd] = [0, -1];
  for (const l of css.replace(/\/\*[\s\S]*?\*\//g, "").split(/\r?\n/)) {
    if (/@media[^{]*hover\s*:\s*hover/i.test(l)) hd = d + 1;
    if (/:hover\b/.test(l) && (hd < 0 || d < hd)) out.push(l.trim());
    for (const c of l) {
      if (c === "{") d++;
      else if (c === "}") [hd, d] = [d === hd ? -1 : hd, Math.max(0, d - 1)];
    }
  }
  return out;
}
function makeCtx() {
  const [strokes, alphas] = [/** @type {string[]} */ ([]), /** @type {number[]} */ ([])];
  const m1 = "clearRect fillRect save restore translate rotate scale clip drawImage beginPath rect";
  const m2 =
    "moveTo lineTo quadraticCurveTo closePath ellipse arc stroke fill fillText setLineDash";
  const ctx = fns(`${m1} ${m2}`);
  ctx.createLinearGradient = vi.fn(() => ({ addColorStop: vi.fn() }));
  Object.defineProperties(ctx, {
    strokeStyle: { set: (v) => void strokes.push(String(v)), get: () => strokes.at(-1) || "" },
    globalAlpha: { set: (v) => void alphas.push(Number(v)), get: () => alphas.at(-1) ?? 1 }
  });
  return { ctx: /** @type {any} */ (ctx), strokes, alphas };
}
function makeCamView(/** @type {any} */ ctx) {
  const [v, c] = [el("video"), el("canvas")];
  Object.assign(v, { videoWidth: 640, videoHeight: 480, readyState: 4, currentTime: 1 });
  Object.assign(c, { width: 640, height: 480, getContext: ret(ctx) });
  const k = "updateHud triggerFlash showNotice clearNotice setCameraErrorInfo setCameraList";
  const m = fns(`${k} setCameraSwitchState setCameraMirrored`);
  const f = mv("isDockOpen hasActivePhotoOverlay hasGhostCutout", ret(false));
  return /** @type {any} */ ({ video: v, overlayCanvas: c, ...f, ...m });
}

describe("Basket 1 (@camera-calib): Camera & Calibration", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    store.clearShots();
    store.clearPoseQueue();
    store.navigateTo("camera");
    store.updateSettings({ captureMode: "auto", timer: 0, overlayOpacity: 62, voice: true });
    store.updateRuntime({ cameraReady: true, cameraError: null, isRecordingPose: false });
    store.getState().runtime.shutterCooldownMs = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetOrientationPermissionState();
    store.cancelCalibrationDraft();
  });

  it("enforces Grid shutter, dock/calib contrast, zero blur/emerald leaks & @media(hover)", () => {
    const checks = /** @type {[string, RegExp][]} */ ([
      ["cameraViewportChrome", /\.shutter-row\s*\{[^}]*display:\s*grid;[^}]*1fr auto 1fr;/s],
      ["cameraViewportChrome", /\.cam-switch\s*\{[^}]*grid-column:\s*1;[^}]*start;/s],
      ["camera", /\.shutter\s*\{[^}]*grid-column:\s*2;[^}]*center;/s],
      ["camera", /\.thumb-btn\s*\{[^}]*grid-column:\s*3;[^}]*end;/s],
      ["cameraDock", /\.morph-head\s*\{[^}]*gap:\s*8px;/s],
      ["cameraDock", /\.morph-dock\.is-expanded\s*\{[^}]*6px 6px 10px;/s],
      ["cameraDock", /\.thresh-shell\.is-hidden\s*\{[^}]*margin-top:\s*-8px;/s],
      ["cameraStyleOverlay", /\.adj-chip:disabled\s*\{[^}]*0\.62/s],
      ["cameraFx", /\.morph-dock-wrap\.is-dock-open\s*\{\s*opacity:\s*1;/s],
      ["calibration", /\.calib-framing-bar\s*\{[^}]*rgba\(12,\s*15,\s*22,\s*0\.78\)/s]
    ]);
    for (const [f, re] of checks) expect(rd(`styles/${f}.css`), f).toMatch(re);
    const chrome = rd("styles/cameraViewportChrome.css");
    expect(chrome).not.toMatch(/#34d399|52,\s*211,\s*153|backdrop-filter/i);
    const pitch = rd("styles/cameraPitchGauge.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const pRest = pitch.replace(/\.cam-pitch-wrap\.is-locked[\s\S]*?\.cam-pitch-perm-wrap/g, "");
    expect(pRest).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    const s0 = "camera cameraViewportChrome cameraDock cameraFx cameraHeader";
    const s1 = "cameraNoPose cameraParity cameraPitchGauge cameraStyleOverlay";
    for (const f of `${s0} ${s1}`.split(" ")) expect(badHovers(rd(`styles/${f}.css`))).toEqual([]);
    expect(rd("src/ui/screens/cameraScreenBindings.js")).not.toContain("ensureAudioContext");
  });
  it("checks poseQueue, silhouette/noPose+burst, #opalGrad, dock reset, pitch & copy", async () => {
    vi.useFakeTimers();
    store.startPoseQueue(qIds());
    store.setActiveReference(store.getState().presets[0]);
    expect([store.getState().poseQueue.length, store.getState().poseQueueIndex]).toEqual([0, 0]);
    const root = el("section");
    const a = fns("onSwitchCamera onRetryCamera onManualShutter onCancelRecordPose");
    const view = createCameraScreen(root, /** @type {any} */ (a));
    const stp = q(root, "#opalGrad").children.map((/** @type {any} */ s) => s.style.stopColor);
    const cs = ["c1, #FBCFE8", "c2, #FDE68A", "c3, #F5B8D4", "c4, #C7D2FE"];
    expect(stp).toEqual(cs.map((x) => `var(--coat-${x})`));
    store.updateSettings({ captureMode: "burst" });
    store.setActiveReference(pose({ id: "sil-1", trackingMode: "silhouette" }));
    view.render(store.getState());
    expect(cl(q(root, ".thresh-shell"), "is-hidden")).toBe(true);
    clk(root, "#btn-morph-view #btn-view-tab-adjust #btn-morph-view-close");
    const mp = q(root, "#morph-pane-view");
    expect([view.isDockOpen(), cl(mp, "is-closing")]).toEqual([false, true]);
    adv(360);
    expect(cl(q(root, "#btn-view-tab-style"), "is-active")).toBe(true);
    store.getState().activeReference = null;
    view.render(store.getState());
    expect(cl(q(root, "#btn-manual-shutter"), "is-burst-mode")).toBe(false);
    const [takeShot, onShotSaved] = [vi.fn().mockResolvedValue(true), vi.fn()];
    const kt = "isCameraViewActive isVideoStreamReady getEffectiveMirrorCamera";
    const cd = /** @type {any} */ (mv(kt, ret(true)));
    Object.assign(cd, mv("getUserLandmarks getLastFaceBlendshapes", ret(null)));
    Object.assign(cd, { cameraView: view, takeShot, onShotSaved, onSeriesPoseStep: noop });
    Object.assign(cd, { lightSampler: { getLastAnalysis: ret(null) }, getLastScore: ret(0) });
    cd.getActiveFacingMode = ret("user");
    const fired = await createCameraCaptureCoordinator(cd).triggerCapture(0, true, true);
    expect([fired, takeShot.mock.calls.length]).toEqual([true, 1]);
    expect(onShotSaved).toHaveBeenCalledWith({ mode: "manual", score: 0 });
    const errT = (/** @type {string} */ name) => {
      const info = classifyCameraError({ name });
      view.setCameraErrorInfo(info);
      store.updateRuntime({ cameraReady: false, cameraError: info.message });
      view.render(store.getState());
      return q(root, "#camera-error-title").textContent;
    };
    expect(errT("NotAllowedError")).toBe("Нет доступа к камере");
    expect(errT("NotReadableError")).toBe("Камера занята");
    view.cleanup();
    vi.stubGlobal("window", { ...window, DeviceOrientationEvent: { requestPermission: vi.fn() } });
    const [vp, bottom, dock, onPerm] = [el("div"), el("div"), el("div"), vi.fn()];
    bottom.appendChild(dock);
    const gD = { viewportBox: vp, video: el("video"), bottomEl: bottom, dockEl: dock };
    const guides = createCameraGuidesOverlay({ ...gD, onPitchPermissionChange: onPerm });
    const gS = /** @type {any} */ (mv("grid horizonLevel hasCameraError", false));
    Object.assign(gS, { aspectRatio: "full", isCameraScreen: true, targetPitchDeg: -15 });
    guides.sync(gS);
    const vis = () => guides.isPitchPermissionPillVisible();
    const dismiss = q(bottom, "#cam-pitch-dismiss");
    expect([vis(), dismiss.getAttribute("aria-label")]).toEqual([true, "Скрыть"]);
    dismiss.click();
    const afterClick = [vis(), onPerm.mock.calls.length];
    guides.cleanup();
    guides.sync(gS);
    expect([...afterClick, vis()]).toEqual([false, 1, true]);
    guides.cleanup();
    const bad1 = "Откройте|Используйте|Разрешите|Проверьте|Попробуйте|Освободите";
    const badRe = new RegExp(`${bad1}|Нажмите|Подключите|Встаньте|getUserMedia`, "i");
    const ns = "NotAllowedError NotFoundError CameraStartTimeoutError NotReadableError Other";
    const msgs = [classifyCameraError(null, true, false), classifyCameraError(null, false, true)];
    for (const info of [...msgs, ...ns.split(" ").map((name) => classifyCameraError({ name }))])
      expect(info.message).not.toMatch(badRe);
    const mIn = /** @type {any} */ (mv("canToggleMirror savedPreference effectiveMirror", true));
    Object.assign(mIn, { normalizedFacing: "user", isRearCamera: false });
    expect(getFrontMirrorToggleCopy(mIn).ariaLabel).not.toMatch(badRe);
  });
  it("removes 60fps DOM reads, syncs anchor speech & enforces focusLock + cooldown", () => {
    const csSpy = vi.fn(() => ({ getPropertyValue: (k) => (k === "--coat-c1" ? "#111" : "#222") }));
    vi.stubGlobal("window", { ...window, getComputedStyle: csSpy });
    const [cache, canvas, vp] = [frameDraw.createCoatingPaletteCache(), el("canvas"), el("div")];
    expect(cache.get(canvas, "opal")).toEqual({ c1: "#111", c2: "#222" });
    cache.get(canvas, "opal");
    cache.get(canvas, "amber");
    expect(csSpy).toHaveBeenCalledTimes(2);
    const po = createCameraPhotoOverlay(vp, canvas, { getCutoutUrl: async () => "blob:c" });
    expect(po.hasGhostCutout()).toBe(false);
    const vpQuery = vi.spyOn(vp, "querySelector");
    vp.appendChild(canvas);
    const st = store.getState();
    const sm = { initialized: false, cx: 0, cy: 0, torsoPx: 0 };
    const ov = /** @type {any} */ (mv("userLandmarks evaluation faceEvaluation", null));
    Object.assign(ov, mv("isFaceFrame effectiveMirrorRef mirrorCamera", false));
    Object.assign(ov, { ctx: makeCtx().ctx, canvas, ref: pose(), decisionMode: "waiting" });
    Object.assign(ov, { cameraView: makeCamView(makeCtx().ctx), refLms: createDefaultSkeleton() });
    Object.assign(ov, { trackingMode: "skeleton", smoothing: sm, settings: st.settings });
    ov.overlayTransform = st.overlayTransform;
    frameDraw.renderCameraFrameOverlay(ov);
    expect(vpQuery).not.toHaveBeenCalled();
    const docQuery = vi.fn();
    /** @type {any} */ (document).querySelector = docQuery;
    const panelView = /** @type {any} */ ({ isDockOpen: ret(false), overlayCanvas: canvas });
    expect([isCameraPanelOpen(panelView), docQuery.mock.calls.length]).toEqual([false, 0]);
    const dockNode = Object.assign(el("div"), { id: "morph-dock" });
    vp.appendChild(dockNode);
    const obsSpy = vi.fn();
    vi.stubGlobal("Node", dockNode.constructor);
    vi.stubGlobal("MutationObserver", vi.fn(ret({ observe: obsSpy, disconnect: noop })));
    const stopWatch = watchCameraPanels(panelView, noop);
    const obsOpts = { attributes: true, attributeFilter: ["class"], subtree: false };
    expect(obsSpy).toHaveBeenCalledWith(dockNode, obsOpts);
    stopWatch();
    const hIn = /** @type {any} */ (mv("gateBlocked suppressFeedback", false));
    Object.assign(hIn, mv("shouldSpeakHint hasVoicePresence", true), { gazeVoiceHint: null });
    hIn.anchorDrift = { drifted: true, hint: "Вернись на отметку", hintId: "spot_return_anchor" };
    hIn.resolvedHint = { hint: "Левую руку выше", hintId: "left_arm_up", isPitchHint: false };
    const h = frameDraw.resolveFrameHudAndSpeech(hIn);
    expect(`${h.displayHint}:${h.activeSpeech?.id}`).toBe("Вернись на отметку:spot_return_anchor");
    store.setActiveReference(pose());
    const [lockSpy, pingSpy] = [spy(Haptics, "focusLock"), spy(AudioFX, "proximityPing")];
    const rstSpy = spy(AudioFX, "resetProximityGate");
    vi.spyOn(mediapipeService, "detectPosesOnVideo").mockReturnValue([createDefaultSkeleton()]);
    const proc = createCameraFrameProcessor(makeCamView(makeCtx().ctx));
    proc.processFrame(16, 1000, true, false);
    proc.processFrame(16, 1020, true, false);
    expect(lockSpy).toHaveBeenCalledTimes(1);
    store.getState().runtime.shutterCooldownMs = 500;
    pingSpy.mockClear();
    rstSpy.mockClear();
    proc.processFrame(16, 1040, true, false);
    expect([pingSpy.mock.calls.length, rstSpy.mock.calls.length > 0]).toEqual([0, true]);
  });
  it("wires Haptics.shutter, burst droplet, playlist voice, recorder, stream & MistLoader", async () => {
    vi.useFakeTimers();
    const order = /** @type {string[]} */ ([]);
    vi.spyOn(AudioFX, "shutter").mockImplementation(() => order.push("audio"));
    vi.spyOn(Haptics, "shutter").mockImplementation(() => order.push("haptic"));
    const blobOk = { imageBlob: new Blob(["x"]), imageUrl: "blob:ok" };
    vi.spyOn(shotMediaService, "captureVideoFrameBlob").mockResolvedValue(blobOk);
    const view = makeCamView(makeCtx().ctx);
    const ok = await createCameraShotCapture(view, ret(null)).takeShot(88, false, true);
    expect([ok, ...order]).toEqual([true, "audio", "haptic"]);
    const [dropSpy, tickSpy] = [spy(AudioFX, "photoLandDroplet"), spy(Haptics, "tick")];
    const flight = createCameraShotFlight({ viewportBox: el("div"), btnGallery: el("button") });
    flight.triggerShotFlight(/** @type {any} */ ({ id: "s1", burstGroupId: "bg-1" }), []);
    adv(400);
    expect([dropSpy.mock.calls.length, tickSpy.mock.calls.length > 0]).toEqual([0, true]);
    flight.cleanup();
    const speakHint = vi.fn();
    let camActive = true;
    store.startPoseQueue(qIds());
    const flow = createCameraBurstPlaylistFlow({ isCameraViewActive: () => camActive, speakHint });
    const nSp = () => speakHint.mock.calls.length;
    flow.handleSingleShotFinished();
    adv(200);
    flow.cancelPlaylistAdvance(true);
    adv(200);
    expect(nSp()).toBe(0);
    flow.handleSingleShotFinished();
    adv(240);
    expect(speakHint).toHaveBeenCalledWith("Следующая поза", "playlist_next_pose");
    store.setPoseQueueIndex(0);
    flow.schedulePlaylistPostShot(true);
    adv(379);
    const c379 = nSp();
    adv(1);
    const c380 = nSp();
    store.setPoseQueueIndex(1);
    camActive = false;
    flow.handleSingleShotFinished();
    adv(400);
    expect([c379, c380, nSp()]).toEqual([1, 2, 2]);
    flow.cleanup();
    const [thudSpy, cdSpy] = [spy(audioFxV13, "playErrorThud"), spy(AudioFX, "countdownTick")];
    const r0 = { cameraView: view, isStreamReady: ret(true), isCameraMirrored: ret(false) };
    const rec = createPoseRecorder({ ...r0, ensureConnect: noop, getUserLandmarks: ret(null) });
    rec.request();
    rec.step(3100);
    expect([cdSpy.mock.calls[0]?.[0], thudSpy.mock.calls[0]?.[0]]).toEqual([true, false]);
    thudSpy.mockClear();
    const listEmpty = vi.fn().mockResolvedValue([]);
    const sd = /** @type {any} */ (mv("deactivate clearDetectionState clearRecorderPending", noop));
    Object.assign(sd, { cameraView: view, listDevices: listEmpty, stopStream: vi.fn() });
    sd.startStream = vi.fn().mockResolvedValue({ ok: false, error: "fail" });
    Object.assign(sd, { isActive: ret(true), getSessionToken: ret(1) });
    await createCameraStreamActions(sd).connectCamera();
    expect(thudSpy).toHaveBeenCalledWith(false);
    vi.stubGlobal("requestAnimationFrame", ret(1));
    vi.stubGlobal("cancelAnimationFrame", noop);
    spy(audioVoiceService, "setSpeechPaused");
    const hideImmediate = vi.fn();
    const mL = /** @type {any} */ ({ start: ret(1), complete: noop, hideImmediate });
    Object.assign(mL, { isActive: ret(true), getState: ret({ mode: "photo" }) });
    const abort = vi.fn().mockResolvedValue({ ok: false, aborted: true });
    const cD = { listDevices: listEmpty, startStream: abort, stopStream: vi.fn(), mistLoader: mL };
    const ctrl = createCameraController(view, cD);
    ctrl.activate();
    store.navigateTo("calibration");
    ctrl.deactivate();
    const cCal = hideImmediate.mock.calls.length;
    store.navigateTo("camera");
    ctrl.activate();
    store.navigateTo("hub");
    ctrl.deactivate();
    expect([cCal, hideImmediate.mock.calls.length]).toEqual([0, 1]);
  });
  it("enforces Calibration QR <2, disabled states, trackingMode, undo, opacity & halos", async () => {
    vi.stubGlobal("Image", vi.fn(ret({ naturalWidth: 320, naturalHeight: 420, src: "" })));
    store.updateSettings({ overlayOpacity: 45 });
    const hidden = createDefaultSkeleton().map((p) => ({ ...p, visibility: 0 }));
    expect(() => encodePoseToQrPayload(pose({ landmarks: hidden }))).toThrow();
    expect(createCalibrationSnapshot(hidden, true, false, -15).targetPitchDeg).toBe(-15);
    const root = el("section");
    const noFace = vi.fn().mockResolvedValue({ found: false, faceData: null });
    const screen = createCalibrationScreen(root, { detectFaceOnImage: noFace });
    const thudSpy = spy(audioFxV13, "playErrorThud");
    store.navigateTo("camera");
    store.openCalibrationDraft(pose({ id: "cal-b1", trackingMode: "skeleton" }));
    screen.render(store.getState());
    const draft = /** @type {any} */ (store.getState().draftCalibration);
    expect([store.getCalibrationReturnScreen(), draft.trackingMode]).toEqual([
      "camera",
      "skeleton"
    ]);
    expect(q(root, "#calib-btn-cancel").innerHTML).toContain("Камера");
    const [pb, mb] = [q(root, "#calib-btn-pitch"), q(root, "#calib-btn-mirror")];
    const [ub, rb] = [q(root, "#calib-btn-undo"), q(root, "#calib-btn-reset")];
    pb.click();
    const pOn = cl(pb, "is-active");
    ub.click();
    expect([pOn, cl(pb, "is-active")]).toEqual([true, false]);
    q(root, "#calib-mode-silhouette").click();
    const sil = q(root, "#calib-sil-opacity");
    expect(draft.trackingMode).toBe("silhouette");
    expect([sil.value, rb.disabled]).toEqual(["45", true]);
    sil.value = "80";
    sil.dispatchEvent(new Event("input"));
    rb.click();
    expect(sil.value).toBe("45");
    clk(root, "#calib-btn-mirror #calib-mode-skeleton #calib-btn-undo");
    expect(cl(mb, "is-active")).toBe(false);
    draft.landmarks = hidden;
    screen.render(store.getState());
    q(root, "#calib-btn-confirm").click();
    expect([q(root, "#calib-btn-qr").disabled, thudSpy.mock.calls[0]?.[0]]).toEqual([true, true]);
    q(root, "#calib-mode-face").click();
    await Promise.resolve().then(noop);
    screen.render(store.getState());
    const d = q(root, ".calib-dock");
    expect([cl(d, "calib-dock--2"), q(root, "#calib-face-style-oval").disabled]).toEqual([
      true,
      true
    ]);
    expect([mb.disabled, pb.disabled]).toEqual([true, true]);
    screen.cleanup();
    draft.name = "Свежее имя";
    screen.render(store.getState());
    expect(q(root, "#calib-name-input").value).toBe("Свежее имя");
    const [sk, fc] = [makeCtx(), makeCtx()];
    const [p, lms] = [{ c1: "#c7d2fe", c2: "#f9a8d4" }, createDefaultSkeleton()];
    drawCalibrationSkeletonAndHandles(sk.ctx, 320, 420, lms, -1, p, "full", "skeleton", 1, false);
    const faceData = store.getState().presets.find((x) => x.faceData)?.faceData || null;
    const f0 = { width: 390, height: 844, faceData, guideStyle: /** @type {const} */ ("oval") };
    drawPortraitGuide(fc.ctx, { ...f0, isEmpty: true, opacity: 100 });
    const hasHalo = (/** @type {string[]} */ a) => a.some((s) => s.includes("rgba(10, 13, 20"));
    expect([hasHalo(sk.strokes), hasHalo(fc.strokes)]).toEqual([true, true]);
    expect(Math.max(...fc.alphas)).toBeLessThanOrEqual(0.45);
  });
});
