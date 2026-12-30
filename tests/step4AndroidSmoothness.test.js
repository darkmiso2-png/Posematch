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

const ROOT = resolve(process.cwd());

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

  it("skips duplicate native 120Hz canvas redraws in both detected (retargeting) and silhouette+mirrorRef", async () => {
    let curNow = 1000;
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
        {
          clearRect,
          createLinearGradient: () => grad,
          createRadialGradient: () => grad
        },
        {
          get(target, prop) {
            if (prop in target) return /** @type {any} */ (target)[prop];
            return vi.fn();
          }
        }
      )
    );
    const canvas = /** @type {any} */ ({
      width: 360,
      height: 480,
      clientWidth: 360,
      clientHeight: 480,
      getContext: () => ctx
    });
    const cameraView = /** @type {any} */ ({
      video: { videoWidth: 360, videoHeight: 480, readyState: 4, currentTime: 1 },
      overlayCanvas: canvas,
      updateHud: vi.fn(),
      hasActivePhotoOverlay: () => false,
      hasGhostCutout: () => false
    });

    const skel = createDefaultSkeleton();
    const proc = createCameraFrameProcessor(cameraView, { cameraAdapter: adapter });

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
    mock.emitTelemetry({
      frameId: 1,
      activeModel: "pose",
      candidatesFlat: [flattenLandmarks(skel)],
      frameDims: { width: 360, height: 480 }
    });
    proc.processFrame(8, curNow, true, false);
    proc.processFrame(8, (curNow += 8), true, false);
    proc.processFrame(8, (curNow += 8), true, false);
    proc.processFrame(8, (curNow += 8), true, false);
    expect(clearRect).toHaveBeenCalledTimes(1);

    clearRect.mockClear();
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
    proc.processFrame(8, (curNow += 8), true, false);
    proc.processFrame(8, (curNow += 8), true, false);
    proc.processFrame(8, (curNow += 8), true, false);
    expect(clearRect).toHaveBeenCalledTimes(1);
    updateSettings({ overlayOpacity: 60 });
    proc.processFrame(8, (curNow += 8), true, false);
    expect(clearRect).toHaveBeenCalledTimes(2);
    adapter.dispose();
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
