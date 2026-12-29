/* global document, window */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import { getAllI18nEntries } from "../src/core/i18n.js";
import { getLocalizedPackTitle, getLocalizedPoseName } from "../src/core/i18nCatalogEn.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { createWebCameraSessionAdapter } from "../src/services/webCameraSessionAdapter.js";
import {
  clearActivePose,
  clearShots,
  getState,
  navigateTo,
  openCalibrationDraft,
  updateRuntime,
  updateSettings
} from "../src/state/store.js";
import { createAppSheetsWiring } from "../src/ui/appSheetsWiring.js";
import { renderImportPosesSheet } from "../src/ui/bottomSheetViews.js";
import { createCameraController } from "../src/ui/cameraController.js";
import { createCameraFrameGates } from "../src/ui/cameraFrameGates.js";
import { createDeepEveningMistLoader } from "../src/ui/mistLoader.js";
import { createCalibrationScreen } from "../src/ui/screens/calibrationScreen.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { buildPoseCard, updatePoseCard } from "../src/ui/screens/posesViewHelpers.js";
import { createToastController } from "../src/ui/toastController.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const flush = () => new Promise((r) => setTimeout(r, 0));

function installTestEnv() {
  installPosesMinimalDom();
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn(() => 1)
  );
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  Object.assign(document, {
    hidden: false,
    documentElement: Object.assign(document.createElement("html"), { lang: "ru" }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  });
  Object.assign(window, {
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    matchMedia: vi.fn(() => ({ matches: false })),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  });
  vi.stubGlobal(
    "Image",
    class MockImage {
      constructor() {
        this.src = "";
        this.naturalWidth = 600;
        this.naturalHeight = 800;
        this.complete = false;
      }
      addEventListener() {}
      removeEventListener() {}
    }
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
}

function makeNativeAdapterMock(overrides = {}) {
  let [activeDimsSubs, totalDimsSubCalls, streamReady] = [0, 0, false];
  return {
    get activeDimsSubs() {
      return activeDimsSubs;
    },
    get totalDimsSubCalls() {
      return totalDimsSubCalls;
    },
    setReady(/** @type {boolean} */ v) {
      streamReady = v;
    },
    adapter: {
      kind: /** @type {const} */ ("native"),
      initPoseEngine: vi.fn(async () => ({ ok: true, backend: "native" })),
      setEngineProfile: vi.fn(async () => {}),
      start: vi.fn(async () => {
        streamReady = true;
        return { ok: true, deviceId: "nat-1", facingMode: "environment", deviceLabel: "Native" };
      }),
      stop: vi.fn(() => void (streamReady = false)),
      isStreamReady: vi.fn(() => streamReady),
      getFrameDims: vi.fn(() => ({ width: 720, height: 1280, aspect: 720 / 1280 })),
      getFacingMode: vi.fn(() => /** @type {const} */ ("environment")),
      listDevices: vi.fn(async () => []),
      subscribeDeviceChange: vi.fn(() => vi.fn()),
      subscribeFrameDimsChange: vi.fn(() => {
        totalDimsSubCalls += 1;
        activeDimsSubs += 1;
        let alive = true;
        return () => {
          if (alive) ((alive = false), (activeDimsSubs -= 1));
        };
      }),
      syncFlashDiagnostics: vi.fn(),
      getFlashDiagnostics: vi.fn(() => ({ torchSupported: true, method: "torch" })),
      turnOffTorch: vi.fn(async () => {}),
      readTelemetryFrame: vi.fn(() => ({
        activeModel: /** @type {const} */ ("none"),
        fresh: false,
        preparedSource: null,
        candidates: [],
        userLandmarks: null,
        userWorldLandmarks: null,
        resolveWorldLandmarks: () => null,
        faceDetection: null,
        timestampMs: 0
      })),
      detectFaceForVideo: vi.fn(() => ({
        blendshapes: null,
        faceLandmarks: null,
        transformationMatrix: null,
        attempted: false,
        status: /** @type {const} */ ("idle")
      })),
      sampleLight: vi.fn(() => ({ analysis: null, sampled: false, sampledAt: 0 })),
      getLastLightAnalysis: vi.fn(() => null),
      evaluateQualityGate: vi.fn(() => ({
        blocked: false,
        reason: null,
        yielded: false,
        hintId: null,
        hint: ""
      })),
      sampleBurstSharpness: vi.fn(() => 100),
      captureShot: vi.fn(async () => ({
        imageBlob: /** @type {any} */ ({ size: 10 }),
        imageUrl: "blob:shot"
      })),
      getDiagnosticsStatus: vi.fn(async () => ({
        camera: "native (ready)",
        flash: { torchSupported: true, method: "torch" },
        backend: /** @type {const} */ ("native")
      })),
      resetDetection: vi.fn(),
      dispose: vi.fn(),
      ...overrides
    }
  };
}

function makeCameraHarness(adapterOverrides = {}) {
  const mock = makeNativeAdapterMock(adapterOverrides);
  const camView = createCameraScreen(document.createElement("section"), {
    onSwitchCamera: vi.fn(),
    onRetryCamera: vi.fn(),
    onManualShutter: vi.fn()
  });
  navigateTo("camera");
  const ctrl = createCameraController(camView, {
    cameraAdapter: /** @type {any} */ (mock.adapter)
  });
  return { mock, camView, ctrl };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  updateSettings({ ...DEFAULT_SETTINGS });
  updateRuntime({ cameraReady: false, cameraError: null });
  clearShots();
  clearActivePose();
  navigateTo("hub");
});

describe("Step 2 Codex Review Regressions (B1..B8)", () => {
  it("B1: stale camera start from session A does not stop active session B", async () => {
    installTestEnv();
    /** @type {any} */
    let resolveA = null;
    let startCall = 0;
    const { mock, camView, ctrl } = makeCameraHarness({
      start: vi.fn(() => {
        startCall += 1;
        if (startCall === 1) return new Promise((res) => void (resolveA = res));
        mock.setReady(true);
        return Promise.resolve({
          ok: true,
          deviceId: "cam-B",
          facingMode: "environment",
          deviceLabel: "Back"
        });
      })
    });

    ctrl.activate();
    ctrl.deactivate();
    expect(mock.adapter.stop).toHaveBeenCalledTimes(1);

    ctrl.activate();
    await flush();
    expect([getState().runtime.cameraReady, mock.adapter.isStreamReady()]).toEqual([true, true]);

    resolveA?.({ ok: true, deviceId: "cam-A", facingMode: "user", deviceLabel: "Front" });
    await flush();

    expect(mock.adapter.stop).toHaveBeenCalledTimes(1);
    expect([getState().runtime.cameraReady, mock.adapter.isStreamReady()]).toEqual([true, true]);
    ctrl.deactivate();
    camView.cleanup();
  });

  it("B2: stale captureShot from session A is discarded and revoked after re-entering session B", async () => {
    installTestEnv();
    const revokeSpy = vi.fn();
    vi.stubGlobal("URL", { createObjectURL: vi.fn(), revokeObjectURL: revokeSpy });
    /** @type {any} */
    let resolveShotA = null;
    const { mock, camView, ctrl } = makeCameraHarness({
      captureShot: vi.fn(() => new Promise((res) => void (resolveShotA = res)))
    });

    ctrl.activate();
    await flush();
    const shotPromise = ctrl.takeManualShot();
    await flush();

    ctrl.deactivate();
    ctrl.activate();
    await flush();
    expect(mock.adapter.isStreamReady()).toBe(true);

    resolveShotA?.({ imageBlob: /** @type {any} */ ({ size: 42 }), imageUrl: "blob:A" });
    await shotPromise;

    expect(getState().shots).toHaveLength(0);
    expect(revokeSpy).toHaveBeenCalledWith("blob:A");
    ctrl.deactivate();
    camView.cleanup();
  });

  it("B3: Web adapter AI-04 blink/blur gate resets accumulated timer after tracking loss", () => {
    installTestEnv();
    const video = /** @type {any} */ ({ videoWidth: 640, videoHeight: 480, readyState: 4 });
    const webAdapter = createWebCameraSessionAdapter({ video });
    const gates = createCameraFrameGates({ cameraAdapter: webAdapter });
    const lms = createDefaultSkeleton();
    const blinkFace = {
      blendshapes: [
        { categoryName: "eyeBlinkLeft", score: 0.9 },
        { categoryName: "eyeBlinkRight", score: 0.9 }
      ],
      faceLandmarks: null,
      transformationMatrix: null,
      attempted: true,
      status: /** @type {const} */ ("gpu")
    };
    vi.spyOn(webAdapter, "detectFaceForVideo").mockReturnValue(blinkFace);

    /** @param {number} now @param {number} dtMs */
    const stepAt = (now, dtMs) =>
      gates.evaluateGates({
        decision: /** @type {any} */ ({
          mode: "detected",
          score: 92,
          shouldShoot: true,
          trackingState: "locked",
          holdMs: 800,
          cooldownMs: 0,
          hint: "",
          hintId: "",
          hasVoicePresence: true,
          shouldPingProximity: false
        }),
        ref: getState().presets[0],
        video,
        preparedSource: video,
        candidates: [lms],
        userLandmarks: lms,
        threshold: 85,
        captureMode: "auto",
        shootingRole: "solo",
        isTimerRunning: false,
        dtMs,
        now,
        lastTimestamp: now,
        engineProfile: "advanced",
        facingMode: "environment",
        trackingMode: "skeleton",
        preDetectedFace: blinkFace,
        preDetectedFaceTimestampMs: now
      }).qGate;

    expect(stepAt(1000, 1700)).toMatchObject({ blocked: true, yielded: false });
    gates.resetForWaiting();
    expect(stepAt(1200, 100)).toMatchObject({ blocked: true, yielded: false });
    expect(stepAt(1400, 1600)).toMatchObject({ blocked: true, yielded: false });
    expect(stepAt(1600, 100)).toMatchObject({ blocked: false, yielded: true });

    gates.dispose();
    webAdapter.dispose();
  });

  it("B4: frameDimsChange subscription follows 1 -> 0 -> 1 -> 0 across deactivate/activate without route leave", async () => {
    installTestEnv();
    const { mock, camView, ctrl } = makeCameraHarness();

    ctrl.activate();
    await flush();
    expect(mock.activeDimsSubs).toBe(1);

    ctrl.deactivate();
    expect(mock.activeDimsSubs).toBe(0);

    ctrl.activate();
    await flush();
    expect([mock.activeDimsSubs, mock.totalDimsSubCalls]).toEqual([1, 2]);

    ctrl.deactivate();
    expect(mock.activeDimsSubs).toBe(0);
    camView.cleanup();
  });

  it("B5: uiLang QuotaExceededError closes bottom sheet so localized error toast is actually shown", () => {
    installTestEnv();
    const [sheetEl, preCropEl, mistEl, toastEl] = [
      document.createElement("div"),
      document.createElement("div"),
      document.createElement("div"),
      document.createElement("div")
    ];
    const mist = createDeepEveningMistLoader(mistEl);
    /** @type {ReturnType<typeof createAppSheetsWiring> | null} */
    let wiring = null;
    const toast = createToastController(toastEl, {
      isBlocked: () => Boolean(wiring?.bottomSheet?.isOpen())
    });
    const showSpy = vi.spyOn(toast, "show");
    wiring = createAppSheetsWiring({
      sheetEl,
      preCropEl,
      mistLoader: mist,
      onBeforeOpenSheet: vi.fn(),
      onToast: (txt, opts) => toast.show(txt, opts)
    });

    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        const err = new Error("Quota exceeded");
        err.name = "QuotaExceededError";
        throw err;
      },
      removeItem: () => {}
    });

    wiring.bottomSheet?.open("uiLang", {});
    expect(wiring.bottomSheet?.isOpen()).toBe(true);
    const enBtn = Array.from(sheetEl.querySelectorAll("button")).find(
      (b) => /** @type {any} */ (b).dataset?.lang === "EN"
    );
    enBtn?.click();

    expect(wiring.bottomSheet?.isOpen()).toBe(false);
    expect(showSpy).toHaveBeenCalledTimes(1);
    expect(showSpy.mock.results[0]?.value).toBe(true);
    mist.destroy();
  });

  it("B6: Calibration confirm with empty edited name triggers empty_name focus instead of restoring old name", () => {
    installTestEnv();
    updateSettings({ lang: "EN" });
    const root = document.createElement("section");
    const screen = createCalibrationScreen(root, {
      onOpenShareQr: vi.fn(),
      onOpenUploadPhoto: vi.fn()
    });
    openCalibrationDraft({
      ...getState().presets[0],
      id: "draft-b6",
      name: "Initial Pose",
      landmarks: createDefaultSkeleton()
    });
    screen.render(getState());

    const titleBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#calib-title-btn"));
    const nameInput = /** @type {HTMLInputElement} */ (root.querySelector("#calib-name-input"));
    const confirmBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#calib-btn-confirm"));
    const notice = /** @type {HTMLElement} */ (root.querySelector("#calib-notice"));
    const focusSpy = vi.spyOn(nameInput, "focus");

    titleBtn.click();
    nameInput.value = "   ";
    confirmBtn.click();

    expect(getState().draftCalibration).not.toBeNull();
    expect(notice.hidden).toBe(false);
    expect(notice.textContent || "").not.toMatch(/[А-Яа-яЁё]/);
    expect(nameInput.hidden).toBe(false);
    expect(focusSpy).toHaveBeenCalled();
    screen.cleanup();
  });

  it("B7 & B8: import sheet uses structured reason only, custom names survive EN collisions, and i18n has 0 forbidden camera words", () => {
    installTestEnv();
    updateSettings({ lang: "EN" });

    const customPose = {
      ...getState().presets[0],
      id: "demo-window",
      name: "My Test",
      isCustom: true
    };
    expect(getLocalizedPoseName(customPose, "EN")).toBe("My Test");
    expect(
      getLocalizedPackTitle(
        { id: "pack-edit-silhouette", title: "My Custom Pack", source: "custom" },
        "EN"
      )
    ).toBe("My Custom Pack");

    const handlers = {
      seriesMode: false,
      seriesIds: [],
      selectedPoseId: null,
      hubFilter: /** @type {const} */ ("all"),
      lang: /** @type {const} */ ("EN"),
      onPrimaryClick: vi.fn(),
      onToggleFavorite: vi.fn(),
      onOpenOptions: vi.fn()
    };
    const card = buildPoseCard(customPose, handlers);
    expect(card.querySelector(".pose-title")?.textContent).toBe("My Test");
    updatePoseCard(card, customPose, handlers);
    expect(card.querySelector(".pose-title")?.textContent).toBe("My Test");

    const sheetSrc = fs.readFileSync(path.resolve("src/ui/importPosesSheetView.js"), "utf8");
    expect(sheetSrc).not.toContain("200 поз");
    expect(sheetSrc).not.toContain("5 МБ");

    const panel = document.createElement("div");
    renderImportPosesSheet(panel, {
      uiLang: "EN",
      close: vi.fn(),
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => ({ ok: false, reason: "limit", error: "Too many items" })
    });
    const ta = /** @type {HTMLTextAreaElement} */ (panel.querySelector("textarea"));
    const form = panel.querySelector("form");
    ta.value = '{"app":"Pozy","poses":[]}';
    form?.dispatchEvent(/** @type {any} */ ({ type: "submit", preventDefault() {} }));
    expect(panel.querySelector(".upload-alert-card")).not.toBeNull();

    const forbiddenRu = /(фронт|фронтальн|тыл|тылов)/i;
    for (const [key, pair] of getAllI18nEntries()) {
      expect(pair.ru, key).not.toMatch(forbiddenRu);
    }
  });
});
