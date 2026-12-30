/* global document, window */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import { createNativeCameraSessionAdapter } from "../src/services/nativeCameraSessionAdapter.js";
import {
  registerNativeCoreRuntime,
  unregisterNativeCoreRuntime
} from "../src/services/nativeCoreRegistration.js";
import {
  getState,
  navigateTo,
  setActiveReference,
  updateRuntime,
  updateSettings
} from "../src/state/store.js";
import { createAppWelcomeWiring } from "../src/ui/appWelcomeWiring.js";
import { createCameraController } from "../src/ui/cameraController.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";
import { installOpalGlint } from "../src/ui/opalGlint.js";
import { createCameraCaptureFx } from "../src/ui/screens/cameraCaptureFx.js";
import { updateShutterAndHeaderHud } from "../src/ui/screens/cameraViewHelpers.js";
import {
  flattenLandmarks,
  installNativeCameraBridgeMock
} from "./helpers/nativeCameraBridgeMock.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = resolve(process.cwd());

/** @param {number} [startNow] */
async function createNativeOverlayHarness(startNow = 1000) {
  let curNow = startNow;
  vi.spyOn(performance, "now").mockImplementation(() => curNow);
  const mock = installNativeCameraBridgeMock();
  const adapter = createNativeCameraSessionAdapter({
    cameraPlugin: /** @type {any} */ (mock.cameraPlugin)
  });
  await adapter.initPoseEngine(vi.fn());
  await adapter.start({ preferredFacingMode: "environment" });
  const clearRect = vi.fn();
  const grad = { addColorStop: vi.fn() };
  const ctx = /** @type {any} */ (
    new Proxy(
      { clearRect, createLinearGradient: () => grad, createRadialGradient: () => grad },
      { get: (t, p) => (p in t ? /** @type {any} */ (t)[p] : vi.fn()) }
    )
  );
  const canvas = /** @type {any} */ ({
    width: 360,
    height: 480,
    clientWidth: 360,
    clientHeight: 480,
    getContext: () => ctx
  });
  const updateHud = vi.fn();
  const cameraView = /** @type {any} */ ({
    video: { videoWidth: 360, videoHeight: 480, readyState: 4, currentTime: 1 },
    overlayCanvas: canvas,
    updateHud,
    hasActivePhotoOverlay: () => false,
    hasGhostCutout: () => false
  });
  const proc = createCameraFrameProcessor(cameraView, { cameraAdapter: adapter });
  return {
    mock,
    adapter,
    canvas,
    clearRect,
    updateHud,
    proc,
    now: () => curNow,
    step: (/** @type {number} */ dt = 8) => {
      proc.processFrame(dt, curNow, true, false);
      curNow += dt;
    }
  };
}

afterEach(() => {
  unregisterNativeCoreRuntime();
  setCapacitorGlobalForTest(undefined);
  updateSettings({ ...DEFAULT_SETTINGS });
  updateRuntime({ cameraReady: false, cameraError: null, holdMs: 0, shutterCooldownMs: 0 });
  setActiveReference(/** @type {any} */ (null));
  navigateTo("hub");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Step 4 Android Smoothness (zero-visual-loss UI, Welcome defer, CameraX/HUD)", () => {
  it("disables 120Hz --opal-angle on native Android and pauses/throttles on web visibilitychange", () => {
    installNativeCameraBridgeMock();
    const raf = vi.fn(() => 1);
    const addEvt = vi.fn();
    vi.stubGlobal("window", {
      requestAnimationFrame: raf,
      cancelAnimationFrame: vi.fn(),
      addEventListener: addEvt,
      removeEventListener: vi.fn()
    });
    const setProperty = vi.fn();
    const el = /** @type {any} */ ({ style: { setProperty } });
    const cleanupNative = installOpalGlint(el);
    expect(setProperty).toHaveBeenCalledWith("--opal-angle", "135deg");
    expect(raf).not.toHaveBeenCalled();
    expect(addEvt).not.toHaveBeenCalled();
    cleanupNative();

    setCapacitorGlobalForTest(undefined);
    /** @type {Array<(ts: number) => void>} */
    const rafQueue = [];
    /** @type {any} */
    let visCb = null;
    const cancelRaf = vi.fn();
    const docRemove = vi.fn();
    let hidden = false;
    vi.stubGlobal("window", {
      requestAnimationFrame: vi.fn((cb) => (rafQueue.push(cb), rafQueue.length)),
      cancelAnimationFrame: cancelRaf,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    });
    vi.stubGlobal("document", {
      get hidden() {
        return hidden;
      },
      addEventListener: vi.fn((ev, cb) => {
        if (ev === "visibilitychange") visCb = cb;
      }),
      removeEventListener: docRemove
    });
    setProperty.mockClear();
    const cleanupWeb = installOpalGlint(el);
    rafQueue.shift()?.(100);
    rafQueue.shift()?.(110);
    expect(setProperty).toHaveBeenCalledTimes(1);
    rafQueue.shift()?.(170);
    expect(setProperty).toHaveBeenCalledTimes(2);
    hidden = true;
    visCb?.();
    expect(cancelRaf).toHaveBeenCalled();
    hidden = false;
    visCb?.();
    expect(rafQueue.length).toBeGreaterThan(0);
    cleanupWeb();
    expect(docRemove).toHaveBeenCalledWith("visibilitychange", visCb);
  });

  it("toggles html.is-native-android safely with/without document and preserves frosted glass CSS", () => {
    installNativeCameraBridgeMock();
    expect(() => registerNativeCoreRuntime()).not.toThrow();
    expect(() => unregisterNativeCoreRuntime()).not.toThrow();

    const toggle = vi.fn();
    vi.stubGlobal("document", { documentElement: { classList: { toggle } } });
    registerNativeCoreRuntime();
    expect(toggle).toHaveBeenCalledWith("is-native-android", true);
    unregisterNativeCoreRuntime();
    expect(toggle).toHaveBeenCalledWith("is-native-android", false);

    const css = readFileSync(resolve(ROOT, "styles/cameraNativeGlass.css"), "utf8");
    expect(css).toContain("html.is-native-android .app-shell");
    expect(css).toContain("transition: none;");
    expect(css).toContain("html.is-native-android .ambient-bg span");
    expect(css).toContain("radial-gradient(circle, var(--coat-ambient-1)");
    expect(css).toContain("html.is-native-android .wb-lens-halo");
    expect(css).toContain("html.is-native-android .deep-mist-overlay::before");
    expect(css).not.toMatch(/html\.is-native-android[^}]*backdrop-filter\s*:\s*none/i);
    expect(css).not.toMatch(/#34d399/i);

    const manifest = readFileSync(
      resolve(ROOT, "android/app/src/main/AndroidManifest.xml"),
      "utf8"
    );
    expect(manifest).toContain('android:name="libOpenCL.so" android:required="false"');
    const gradle = readFileSync(resolve(ROOT, "android/app/build.gradle"), "utf8");
    expect(gradle).toMatch(/versionCode\s+2\b/);
  });

  it("defers ML init while Welcome is open, runs one-shot on activate/close, and never on destroy", async () => {
    const mock = installNativeCameraBridgeMock();
    registerNativeCoreRuntime();
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn(() => 1)
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const view = /** @type {any} */ ({
      video: {
        videoWidth: 0,
        videoHeight: 0,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
      },
      overlayCanvas: { width: 0, height: 0, getContext: () => null },
      setCameraAdapter: vi.fn(),
      setCameraSwitchState: vi.fn(),
      setCameraMirrored: vi.fn(),
      renderCameraList: vi.fn(),
      setCountdownValue: vi.fn(),
      setScreenFlash: vi.fn(),
      setBurstRingState: vi.fn(),
      syncGalleryThumb: vi.fn(),
      updateHud: vi.fn(),
      setCameraErrorInfo: vi.fn(),
      isDockOpen: () => false
    });
    const ctrl = createCameraController(view);
    const onStatus = vi.fn();
    ctrl.deferPoseEngineInit(onStatus);
    expect(mock.cameraPlugin.initPoseEngine).not.toHaveBeenCalled();

    navigateTo("camera");
    ctrl.activate();
    await Promise.resolve();
    expect(mock.cameraPlugin.initPoseEngine).toHaveBeenCalledTimes(1);
    await ctrl.ensurePoseEngineInit();
    expect(mock.cameraPlugin.initPoseEngine).toHaveBeenCalledTimes(1);
    ctrl.deactivate();

    const onClosed = vi.fn();
    const wiring = createAppWelcomeWiring({
      welcomeRoot: null,
      appShell: null,
      tabBarWrap: null,
      screens: /** @type {any} */ ({}),
      mistLoader: null,
      bottomSheet: null,
      getState,
      navigateTo,
      updateSettings,
      onActivateCamera: vi.fn(),
      onResumeSettings: vi.fn(),
      onClosed
    });
    wiring.close();
    wiring.destroy();
    expect(onClosed).not.toHaveBeenCalled();
  });

  it("AC-826: real open Welcome overlay invokes onClosed once on close(), 0 on repeat close(), and 0 on destroy()", () => {
    installPosesMinimalDom();
    Object.assign(window, {
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      cancelAnimationFrame: vi.fn(),
      matchMedia: () => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
      })
    });
    const onClosed = vi.fn();
    const wiring = createAppWelcomeWiring({
      welcomeRoot: document.createElement("div"),
      appShell: document.createElement("div"),
      tabBarWrap: document.createElement("div"),
      screens: /** @type {any} */ ({}),
      mistLoader: null,
      bottomSheet: null,
      getState,
      navigateTo,
      updateSettings,
      onActivateCamera: vi.fn(),
      onResumeSettings: vi.fn(),
      onClosed
    });
    try {
      expect(wiring.maybeOpenOnColdStart({ search: "", hash: "" })).toBe(true);
      expect(wiring.isOpen()).toBe(true);
      expect(onClosed).not.toHaveBeenCalled();

      wiring.close();
      expect(wiring.isOpen()).toBe(false);
      expect(onClosed).toHaveBeenCalledTimes(1);

      wiring.close();
      expect(onClosed).toHaveBeenCalledTimes(1);

      wiring.openReplay();
      expect(wiring.isOpen()).toBe(true);
      wiring.destroy();
      expect(wiring.isOpen()).toBe(false);
      expect(onClosed).toHaveBeenCalledTimes(1);
    } finally {
      wiring.destroy();
    }
  });

  it("skips duplicate native 120Hz canvas redraws in both detected (retargeting) and silhouette+mirrorRef", async () => {
    const h = await createNativeOverlayHarness();
    const skel = createDefaultSkeleton();
    updateSettings({ mirrorRef: true });
    setActiveReference(
      /** @type {any} */ ({
        id: "pose-1",
        name: "Test",
        aspect: 0.75,
        landmarks: skel,
        autoLandmarks: skel,
        trackingMode: "skeleton"
      })
    );
    h.mock.emitTelemetry({
      frameId: 1,
      activeModel: "pose",
      candidatesFlat: [flattenLandmarks(skel)],
      frameDims: { width: 360, height: 480 }
    });
    h.step(8);
    h.step(8);
    h.step(8);
    h.step(8);
    expect(h.clearRect).toHaveBeenCalledTimes(1);

    h.clearRect.mockClear();
    setActiveReference(
      /** @type {any} */ ({
        id: "sil-1",
        name: "Sil",
        aspect: 0.75,
        landmarks: skel,
        autoLandmarks: skel,
        trackingMode: "silhouette"
      })
    );
    h.step(8);
    h.step(8);
    h.step(8);
    expect(h.clearRect).toHaveBeenCalledTimes(1);
    updateSettings({ overlayOpacity: 60 });
    h.step(8);
    expect(h.clearRect).toHaveBeenCalledTimes(2);
    h.adapter.dispose();
  });

  it("AC-824: redraws silhouette overlay when clientWidth/clientHeight resizes without canvas buffer change", async () => {
    const h = await createNativeOverlayHarness();
    const skel = createDefaultSkeleton();
    setActiveReference(
      /** @type {any} */ ({
        id: "sil-resize",
        name: "Sil Resize",
        aspect: 0.75,
        landmarks: skel,
        autoLandmarks: skel,
        trackingMode: "silhouette"
      })
    );
    h.step(8);
    h.step(8);
    expect(h.clearRect).toHaveBeenCalledTimes(1);

    h.canvas.clientWidth = 420;
    h.canvas.clientHeight = 560;
    h.step(8);
    expect(h.clearRect).toHaveBeenCalledTimes(2);
    h.step(8);
    expect(h.clearRect).toHaveBeenCalledTimes(2);
    h.adapter.dispose();
  });

  it("AC-825: keeps redrawing detected skeleton while bodyRatioRetargeter EMA moves refLms, then skips duplicates once settled", async () => {
    const h = await createNativeOverlayHarness();
    const skel = createDefaultSkeleton();
    const longArms = skel.map((pt, idx) => {
      if (idx === 13 || idx === 15) {
        const sh = skel[11];
        return { ...pt, x: sh.x + (pt.x - sh.x) * 1.35, y: sh.y + (pt.y - sh.y) * 1.35 };
      }
      if (idx === 14 || idx === 16) {
        const sh = skel[12];
        return { ...pt, x: sh.x + (pt.x - sh.x) * 1.35, y: sh.y + (pt.y - sh.y) * 1.35 };
      }
      return { ...pt };
    });
    setActiveReference(
      /** @type {any} */ ({
        id: "pose-ema",
        name: "EMA Retarget",
        aspect: 0.75,
        landmarks: skel,
        autoLandmarks: skel,
        trackingMode: "skeleton"
      })
    );
    h.mock.emitTelemetry({
      frameId: 1,
      activeModel: "pose",
      candidatesFlat: [flattenLandmarks(longArms)],
      frameDims: { width: 360, height: 480 }
    });
    for (let i = 0; i < 6; i += 1) h.step(5);
    expect(h.proc.getUserLandmarks()).not.toBeNull();
    expect(h.updateHud.mock.calls.some((c) => c[3] === "waiting")).toBe(false);
    expect(h.clearRect.mock.calls.length).toBeGreaterThanOrEqual(4);

    for (let i = 0; i < 45; i += 1) h.step(5);
    h.clearRect.mockClear();
    for (let i = 0; i < 5; i += 1) h.step(5);
    expect(h.now() - 1000).toBeLessThan(450);
    expect(h.proc.getUserLandmarks()).not.toBeNull();
    expect(h.updateHud.mock.calls.some((c) => c[3] === "waiting")).toBe(false);
    expect(h.clearRect).not.toHaveBeenCalled();
    h.adapter.dispose();
  });

  it("memoizes HUD ticks/hold arc and resets hold cache on cameraCaptureFx.cleanup()", () => {
    const tickBg = /** @type {any} */ ({ setAttribute: vi.fn() });
    const tickFg = /** @type {any} */ ({ setAttribute: vi.fn() });
    const makeCls = () => ({ toggle: vi.fn() });
    const els = /** @type {any} */ ({
      hudPill: { hidden: false, tabIndex: 0, classList: makeCls(), setAttribute: vi.fn() },
      fgCircle: { style: {} },
      tickGroup: { classList: makeCls() },
      tickBg,
      tickFg,
      hudScore: { textContent: "", style: {} },
      hudStatusLabel: { textContent: "" },
      hudHint: { textContent: "", classList: makeCls() },
      ringProgress: { style: { strokeDashoffset: "50.00" } },
      btnShutter: { classList: makeCls() }
    });
    const input = /** @type {any} */ ({
      trackingState: "locked",
      score: 92,
      hint: "Отлично",
      holdMs: 0,
      threshold: 85,
      captureMode: "auto",
      shootingRole: "solo",
      hasCameraError: false,
      ringRadius: 33,
      lang: "RU",
      skipShutterRing: true
    });
    for (let i = 0; i < 10; i += 1) updateShutterAndHeaderHud(els, input);
    expect(tickBg.setAttribute).toHaveBeenCalledTimes(4);
    expect(tickFg.setAttribute).toHaveBeenCalledTimes(4);
    expect(els.ringProgress.style.strokeDashoffset).toBe("50.00");
    expect(els.btnShutter.classList.toggle).not.toHaveBeenCalled();

    vi.stubGlobal("document", {
      createElementNS: () => ({
        setAttribute: vi.fn(),
        appendChild: vi.fn(),
        classList: makeCls(),
        style: {}
      })
    });
    const btnShutter = /** @type {any} */ ({
      classList: makeCls(),
      querySelector: () => null,
      appendChild: vi.fn()
    });
    const ringProgress = /** @type {any} */ ({ style: { strokeDashoffset: "", stroke: "" } });
    const fx = createCameraCaptureFx({
      screenRoot: /** @type {any} */ ({ classList: makeCls() }),
      viewportBox: /** @type {any} */ ({ addEventListener: vi.fn(), removeEventListener: vi.fn() }),
      btnShutter,
      ringProgress,
      btnGallery: /** @type {any} */ ({
        querySelector: () => null,
        classList: { add: vi.fn(), remove: vi.fn(), toggle: vi.fn() }
      })
    });
    fx.updateHoldArc({
      holdMs: 0,
      trackingState: "free",
      captureMode: "manual",
      hasCameraError: false
    });
    fx.updateHoldArc({
      holdMs: 0,
      trackingState: "free",
      captureMode: "manual",
      hasCameraError: false
    });
    expect(btnShutter.classList.toggle).toHaveBeenCalledTimes(2);
    ringProgress.style.strokeDashoffset = "99.99";
    fx.cleanup();
    expect(ringProgress.style.strokeDashoffset).toBe("207.35");
  });
});
