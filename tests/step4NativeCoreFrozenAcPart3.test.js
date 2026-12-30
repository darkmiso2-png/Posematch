/* global localStorage */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ANDROID_MODEL_MANIFEST, checkAndroidModelsDir } from "../scripts/sync-android-models.mjs";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import { formatDiagnosticsReport } from "../src/core/diagnosticsLogic.js";
import {
  registerNativeCameraBackend,
  setActiveCameraAdapter
} from "../src/services/cameraSessionAdapter.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import * as diagSvc from "../src/services/diagnosticsService.js";
import { clearShots, getState, navigateTo, updateSettings } from "../src/state/store.js";
import { installAppLifecycleListeners } from "../src/ui/appLifecycleWiring.js";
import { createAppNativeWiring } from "../src/ui/appNativeWiring.js";
import { createCameraController } from "../src/ui/cameraController.js";
import { installNativeAppLifecycleAndBack } from "../src/ui/nativeBackHandler.js";
import { createDiagnosticsSection } from "../src/ui/screens/settingsDiagnosticsSection.js";
import { installNativeCameraBridgeMock } from "./helpers/nativeCameraBridgeMock.js";
import { installPosesMinimalDom } from "./posesDomMock.js";
import { clickEl, importOptional, qEl, readRel } from "./wave2AuditTestHelpers.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const flushMicro = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

afterEach(async () => {
  const reg = await importOptional("../src/services/nativeCoreRegistration.js");
  reg?.unregisterNativeCoreRuntime?.();
  registerNativeCameraBackend(null);
  setActiveCameraAdapter(null);
  setCapacitorGlobalForTest(undefined);
  updateSettings({ ...DEFAULT_SETTINGS });
  clearShots();
  navigateTo("hub");
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Step 4 Native Camera Core — Frozen Acceptance Cases (AC-817..AC-823)", () => {
  it("AC-817: styles/cameraNativeGlass.css enforces 5 transparent ancestors, hides .ambient-bg/#webcam, disables backdrop-filter on all camera/overlay selectors, and has 0 #34d399", () => {
    const cssPath = join(ROOT, "styles", "cameraNativeGlass.css");
    expect(existsSync(cssPath)).toBe(true);
    const css = readFileSync(cssPath, "utf8");
    expect(css).toContain("html.is-native-camera-active");
    for (const sel of [
      "body",
      ".app-shell",
      "#screen-camera",
      ".viewport-box",
      ".ambient-bg",
      "#webcam",
      ".clear-glass",
      ".glass",
      ".glass--strong",
      ".morph-dock",
      ".morph-dock.is-expanded",
      ".cam-pitch-gauge",
      ".cam-denied-overlay",
      ".sheet-bg::before",
      ".cache-reset-backdrop",
      ".deep-mist-overlay.is-active",
      '.deep-mist-overlay[data-phase="dissolving"]',
      "#floating-tab-bar .tab-bar",
      ".app-toast"
    ]) {
      expect(css, sel).toContain(sel);
    }
    expect(css).toMatch(/backdrop-filter\s*:\s*none/i);
    expect(css).toMatch(/-webkit-backdrop-filter\s*:\s*none/i);
    expect(css).toMatch(/display\s*:\s*none/i);
    expect(css).not.toMatch(/#34d399/i);
  });

  it("AC-818: registerNativeCoreRuntime wires native controller and awaitingPermission guards both appStateChange and visibilitychange", async () => {
    const reg = await importOptional("../src/services/nativeCoreRegistration.js");
    expect(reg?.registerNativeCoreRuntime).toBeTypeOf("function");
    const mock = installNativeCameraBridgeMock();
    reg.registerNativeCoreRuntime();

    const view = /** @type {any} */ ({
      video: {
        videoWidth: 0,
        videoHeight: 0,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
      },
      overlayCanvas: { width: 0, height: 0, getContext: () => null },
      setCameraAdapter: vi.fn(),
      isDockOpen: () => false
    });
    const ctrl = createCameraController(view);
    expect(ctrl.getCameraAdapter().kind).toBe("native");

    let awaiting = true;
    const [activate, deactivate] = [vi.fn(), vi.fn()];
    const cleanupBack = installNativeAppLifecycleAndBack(
      /** @type {any} */ ({
        getState: () => ({ currentScreen: "camera", seriesMode: false, settings: { lang: "RU" } }),
        isWelcomeOpen: () => false,
        isDocumentHidden: () => false,
        isCameraAwaitingPermission: () => awaiting,
        activateCamera: activate,
        deactivateCamera: deactivate
      })
    );
    await flushMicro();

    /** @type {Record<string, Array<() => void>>} */
    const docEv = {};
    let docHidden = false;
    vi.stubGlobal("document", {
      get hidden() {
        return docHidden;
      },
      addEventListener: (/** @type {string} */ t, /** @type {() => void} */ cb) =>
        (docEv[t] ||= []).push(cb)
    });
    vi.stubGlobal("window", { addEventListener: vi.fn() });
    const noop = vi.fn();
    installAppLifecycleListeners({
      getState: () => /** @type {any} */ ({ currentScreen: "camera" }),
      isWelcomeOpen: () => false,
      isCameraAwaitingPermission: () => awaiting,
      pauseWelcome: noop,
      destroyWelcome: noop,
      hideMistImmediate: noop,
      activateCamera: activate,
      deactivateCamera: deactivate,
      cleanupImportFlow: noop,
      disposeFaceImageLandmarker: noop,
      clearShots: noop,
      clearCutoutMemoryCache: noop,
      clearGhostSilhouetteCache: noop
    });

    mock.emitAppState(false);
    mock.emitAppState(true);
    docHidden = true;
    docEv.visibilitychange?.forEach((cb) => cb());
    docHidden = false;
    docEv.visibilitychange?.forEach((cb) => cb());
    expect([deactivate.mock.calls.length, activate.mock.calls.length]).toEqual([0, 0]);

    awaiting = false;
    mock.emitAppState(false);
    mock.emitAppState(true);
    docHidden = true;
    docEv.visibilitychange?.forEach((cb) => cb());
    expect(deactivate).toHaveBeenCalledTimes(2);
    expect(activate).toHaveBeenCalledTimes(1);
    cleanupBack();
  });

  it("AC-819: Native diagnostics works with activeAdapter=null, resetNativeAppCache clears native caches, and web preserves AC-215 resetServiceWorkerCache", async () => {
    const mock = installNativeCameraBridgeMock({
      mlDelegate: "cpu",
      gpuFallbackReason: "crash_guard",
      heavyModelReady: true
    });
    setActiveCameraAdapter(null);
    const snap = await diagSvc.collectDiagnosticsSnapshot();
    const ruReport = formatDiagnosticsReport(snap, "RU");
    const enReport = formatDiagnosticsReport(snap, "EN");
    expect(snap.backend).toBe("native");
    for (const report of [ruReport, enReport]) {
      expect(report.toLowerCase()).toContain("native");
      expect(report.toLowerCase()).toContain("camerax");
      expect(report.toLowerCase()).toContain("cpu");
      expect(report).toContain("crash_guard");
    }

    const ls = new Map([["pozy_keep", "1"]]);
    vi.stubGlobal("localStorage", {
      getItem: (/** @type {string} */ k) => ls.get(k) ?? null,
      setItem: (/** @type {string} */ k, /** @type {string} */ v) => ls.set(k, v),
      clear: () => ls.clear()
    });
    const onClearShots = vi.fn();
    mock.visionPlugin.disposeImageModels.mockRejectedValueOnce(new Error("busy"));
    const resetNative = /** @type {any} */ (diagSvc).resetNativeAppCache;
    expect(resetNative).toBeTypeOf("function");
    await resetNative({ onClearShots });
    expect(mock.mediaPlugin.purgeShotCache).toHaveBeenCalledWith({ includeCurrentSession: true });
    expect(onClearShots).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("pozy_keep")).toBe("1");

    setCapacitorGlobalForTest(null);
    installPosesMinimalDom();
    const swSpy = vi
      .spyOn(diagSvc, "resetServiceWorkerCache")
      .mockResolvedValue({ ok: true, clearedCaches: 1, unregisteredWorkers: 1 });
    const sec = createDiagnosticsSection({ onReload: vi.fn() });
    qEl(sec.el, '[data-action="reset-sw-cache"]')?.click();
    clickEl(sec.dialogEl, '[data-action="cache-reset-confirm"]');
    await flushMicro();
    expect(swSpy).toHaveBeenCalledTimes(1);
    sec.destroy();
  });

  it("AC-820: checkAndroidModelsDir validates lite+face SHA-256 manifest and rejects missing models or bundled heavy", () => {
    const tmp = mkdtempSync(join(tmpdir(), "pozy-models-"));
    try {
      expect(checkAndroidModelsDir(join(tmp, "missing")).ok).toBe(false);
      const dir = join(tmp, "models");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "pose_landmarker_lite.task"), "corrupt");
      writeFileSync(join(dir, "face_landmarker.task"), "corrupt");
      expect(checkAndroidModelsDir(dir).ok).toBe(false);
      writeFileSync(join(dir, "pose_landmarker_heavy.task"), "forbidden");
      const resHeavy = checkAndroidModelsDir(dir);
      expect(resHeavy.ok).toBe(false);
      expect(resHeavy.violations.some((v) => v.includes("pose_landmarker_heavy.task"))).toBe(true);

      const bundled = ANDROID_MODEL_MANIFEST.filter((m) => m.bundled).map((m) => m.filename);
      const unbundled = ANDROID_MODEL_MANIFEST.filter((m) => !m.bundled).map((m) => m.filename);
      expect(bundled).toEqual(["pose_landmarker_lite.task", "face_landmarker.task"]);
      expect(unbundled).toEqual(["pose_landmarker_heavy.task"]);
      for (const m of ANDROID_MODEL_MANIFEST) expect(m.sha256).toMatch(/^[a-f0-9]{64}$/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("AC-821: cameraController.syncSettings updates adapter.setPreviewMirror synchronously without restarting stream", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const setPreviewMirror = vi.fn();
    const start = vi.fn(async () => ({
      ok: true,
      deviceId: "cam-front",
      facingMode: "user",
      deviceLabel: "Передняя камера",
      error: null,
      errorInfo: null
    }));
    const adapter = /** @type {any} */ ({
      kind: "native",
      initPoseEngine: vi.fn(async () => null),
      setEngineProfile: vi.fn(async () => {}),
      start,
      stop: vi.fn(),
      isStreamReady: () => true,
      getFrameDims: () => ({ width: 720, height: 1280, aspect: 9 / 16 }),
      getFacingMode: () => "user",
      listDevices: vi.fn(async () => []),
      subscribeDeviceChange: () => () => {},
      subscribeFrameDimsChange: () => () => {},
      syncFlashDiagnostics: vi.fn(),
      getFlashDiagnostics: () => ({
        torchSupported: false,
        facingMode: "user",
        lastFlashMode: "off",
        lastFlashMethod: "none"
      }),
      turnOffTorch: vi.fn(async () => true),
      readTelemetryFrame: () => ({
        activeModel: "none",
        fresh: false,
        preparedSource: null,
        candidates: [],
        userLandmarks: null,
        userWorldLandmarks: null,
        resolveWorldLandmarks: () => null,
        faceDetection: null,
        timestampMs: 0
      }),
      detectFaceForVideo: vi.fn(),
      sampleLight: vi.fn(),
      getLastLightAnalysis: () => null,
      evaluateQualityGate: vi.fn(),
      sampleBurstSharpness: vi.fn(),
      captureShot: vi.fn(),
      getDiagnosticsStatus: vi.fn(),
      resetDetection: vi.fn(),
      dispose: vi.fn(),
      setPreviewMirror
    });
    const view = /** @type {any} */ (
      new Proxy(
        { video: {}, overlayCanvas: { getContext: () => null }, isDockOpen: () => false },
        {
          get: (t, k) => (k in t ? t[k] : (t[k] = vi.fn()))
        }
      )
    );
    updateSettings({ defaultCamera: "front", mirrorFrontCamera: true });
    navigateTo("camera");
    const ctrl = createCameraController(view, { cameraAdapter: adapter });
    ctrl.activate();
    await flushMicro();
    setPreviewMirror.mockClear();

    updateSettings({ mirrorFrontCamera: false });
    ctrl.syncSettings(getState().settings);
    expect(setPreviewMirror).toHaveBeenCalledWith(false);
    expect(start).toHaveBeenCalledTimes(1);
    ctrl.deactivate();
  });

  it("AC-822: NativeCameraSessionAdapter maps permission_denied and missing plugin in RU and EN without throwing", async () => {
    const mod = await importOptional("../src/services/nativeCameraSessionAdapter.js");
    expect(mod?.createNativeCameraSessionAdapter).toBeTypeOf("function");
    const mock = installNativeCameraBridgeMock();
    mock.cameraPlugin.start.mockResolvedValue({
      ok: false,
      errorCode: "permission_denied",
      errorMessage: "Camera permission denied"
    });
    const adapter = mod.createNativeCameraSessionAdapter();

    updateSettings({ lang: "RU" });
    const ruRes = await adapter.start({ connectGen: 1, preferredFacingMode: "environment" });
    updateSettings({ lang: "EN" });
    const enRes = await adapter.start({ connectGen: 2, preferredFacingMode: "environment" });
    expect([ruRes.ok, ruRes.errorInfo?.code, enRes.ok, enRes.errorInfo?.code]).toEqual([
      false,
      "permission",
      false,
      "permission"
    ]);
    expect(ruRes.error).not.toBe(enRes.error);
    expect(ruRes.rawError).toBeTruthy();

    installNativeCameraBridgeMock({ includeCameraPlugin: false });
    const unsupAdapter = mod.createNativeCameraSessionAdapter();
    const unsupRes = await unsupAdapter.start({
      connectGen: 3,
      preferredFacingMode: "environment"
    });
    expect([unsupRes.ok, unsupRes.errorInfo?.code]).toEqual([false, "unsupported"]);
    adapter.dispose();
    unsupAdapter.dispose();
  });

  it("AC-823: Option 2 Wi-Fi prefetch runs idle in native only, cancels on teardown, honors metered/single-flight, and manifest has ACCESS_NETWORK_STATE with 0 storage permissions", async () => {
    vi.useFakeTimers();
    const mock = installNativeCameraBridgeMock({ heavyModelReady: false, wifiUnmetered: true });
    const baseDeps = /** @type {any} */ ({
      getState: () => ({ currentScreen: "camera", seriesMode: false, settings: { lang: "RU" } }),
      navigateTo: vi.fn(),
      clearSeriesSelection: vi.fn(),
      cancelCalibrationDraft: vi.fn(),
      clearShots: vi.fn(),
      welcomeWiring: null,
      mistLoader: null,
      bottomSheet: null,
      importFlow: null,
      cameraView: {},
      ideasView: { hasOpenShelf: () => false, closeShelf: vi.fn() },
      settingsView: {},
      activateCamera: vi.fn(),
      deactivateCamera: vi.fn(),
      handleIncomingDeepLinkUrl: vi.fn(),
      handleNativeSharedPhotos: vi.fn()
    });

    const wCancel = createAppNativeWiring(baseDeps);
    wCancel.bootAppWithNativeEntry(vi.fn());
    await vi.advanceTimersByTimeAsync(100);
    wCancel.teardown();
    await vi.advanceTimersByTimeAsync(3000);
    expect(mock.visionPlugin.maybePrefetchHeavyOnWifi).toHaveBeenCalledTimes(0);

    const wRun = createAppNativeWiring(baseDeps);
    wRun.bootAppWithNativeEntry(vi.fn());
    await vi.advanceTimersByTimeAsync(2000);
    expect(mock.visionPlugin.maybePrefetchHeavyOnWifi).toHaveBeenCalledTimes(1);
    expect(await mock.visionPlugin.maybePrefetchHeavyOnWifi()).toEqual({
      started: false,
      skippedReason: "already_downloading"
    });
    wRun.teardown();

    mock.setState({ heavyDownloading: false, wifiUnmetered: false });
    expect(await mock.visionPlugin.maybePrefetchHeavyOnWifi()).toEqual({
      started: false,
      skippedReason: "metered_or_no_wifi"
    });

    setCapacitorGlobalForTest(null);
    const wWeb = createAppNativeWiring(baseDeps);
    wWeb.bootAppWithNativeEntry(vi.fn());
    await vi.advanceTimersByTimeAsync(3000);
    expect(mock.visionPlugin.maybePrefetchHeavyOnWifi).toHaveBeenCalledTimes(3);
    wWeb.teardown();

    const manifest = readRel("android/app/src/main/AndroidManifest.xml");
    expect(manifest).toContain("android.permission.ACCESS_NETWORK_STATE");
    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).not.toMatch(/WRITE_EXTERNAL_STORAGE|READ_EXTERNAL_STORAGE|READ_MEDIA_IMAGES/);
  });
});
