/* global document, window, Event, File */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MIST_COPY, MIST_TIMINGS } from "../src/core/mistLoaderLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import * as cameraService from "../src/services/cameraService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import {
  deleteCustomPose,
  getState,
  navigateTo,
  openCalibrationDraft,
  renameCustomPose,
  updateRuntime
} from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { createCameraController } from "../src/ui/cameraController.js";
import { createDeepEveningMistLoader } from "../src/ui/mistLoader.js";
import { registerPosesSheetViews } from "../src/ui/posesSheetViews.js";
import { createToastController } from "../src/ui/toastController.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

function installIntegrationDom() {
  installPosesMinimalDom();
  const mq = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  Object.assign(window, {
    setTimeout: (/** @type {() => void} */ fn, /** @type {number} */ ms) =>
      globalThis.setTimeout(fn, ms),
    clearTimeout: (/** @type {number} */ id) => globalThis.clearTimeout(id),
    requestAnimationFrame: (/** @type {(t: number) => void} */ cb) => (cb(0), 1),
    cancelAnimationFrame: vi.fn(),
    matchMedia: () => mq
  });
}

describe("0.10 integrations: camera connect/error/deactivate, uploadPhoto & PWA/CSS invariants", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installIntegrationDom();
    navigateTo("camera");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows loader on camera connect, morphs on success, hides immediately on error or deactivate", async () => {
    const loader = createDeepEveningMistLoader(document.createElement("div"), {
      playAppearSound: () => false,
      playReadySound: () => false
    });
    const toast = createToastController(document.createElement("div"), {
      isBlocked: () => loader.isActive()
    });
    const mockView = /** @type {any} */ ({
      video: { srcObject: null, videoWidth: 640, videoHeight: 480, pause: vi.fn(), play: vi.fn() },
      overlayCanvas: { width: 640, height: 480, getContext: () => ({ clearRect: vi.fn() }) },
      render: vi.fn(),
      setCameraList: vi.fn(),
      setCameraSwitchState: vi.fn(),
      setCameraMirrored: vi.fn(),
      setCameraErrorInfo: vi.fn(),
      showNotice: vi.fn(),
      clearNotice: vi.fn(),
      updateHud: vi.fn()
    });
    const startStream = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        deviceId: "cam-1",
        facingMode: "user",
        deviceLabel: "Передняя",
        error: null,
        errorInfo: null
      })
      .mockResolvedValueOnce({
        ok: false,
        deviceId: "",
        facingMode: "",
        deviceLabel: "",
        error: "Доступ запрещён",
        errorInfo: { code: "permission", canRetry: true }
      })
      .mockResolvedValue({
        ok: true,
        deviceId: "cam-1",
        facingMode: "user",
        deviceLabel: "Передняя",
        error: null,
        errorInfo: null
      });

    const ctrl = createCameraController(mockView, {
      listDevices: vi.fn().mockResolvedValue([{ deviceId: "cam-1", label: "Передняя" }]),
      startStream,
      stopStream: vi.fn(),
      mistLoader: loader
    });

    ctrl.activate();
    expect(loader.isActive()).toBe(true);
    expect(loader.getState().text).toBe(MIST_COPY.cameraConnect);
    toast.show("Не должен появиться");
    expect(toast.isVisible()).toBe(false);

    await vi.waitFor(() => expect(loader.getState().phase).toBe("ready"));
    await vi.advanceTimersByTimeAsync(MIST_TIMINGS.READY_HOLD_MS + MIST_TIMINGS.DISSOLVE_MS);
    expect(loader.isActive()).toBe(false);

    void ctrl.connectCamera("cam-1");
    await vi.waitFor(() => expect(loader.isActive()).toBe(false));
    expect(loader.getState().phase).toBe("idle");

    ctrl.deactivate();
    ctrl.activate();
    expect(loader.isActive()).toBe(true);
    ctrl.deactivate();
    expect(loader.isActive()).toBe(false);

    const listDevices = vi.fn().mockResolvedValue([
      { deviceId: "cam-1", label: "Передняя" },
      { deviceId: "cam-2", label: "Задняя" }
    ]);
    mockView.setCameraList.mockClear();
    startStream.mockResolvedValueOnce({
      ok: true,
      deviceId: "cam-1",
      facingMode: "user",
      deviceLabel: "Передняя",
      error: null,
      errorInfo: null
    });
    const swCtrl = createCameraController(mockView, {
      listDevices,
      startStream,
      stopStream: vi.fn(),
      mistLoader: loader
    });
    swCtrl.activate();
    await vi.waitFor(() => expect(mockView.setCameraList).toHaveBeenCalledTimes(1));
    startStream.mockResolvedValueOnce({
      ok: true,
      deviceId: "cam-2",
      facingMode: "environment",
      deviceLabel: "Задняя",
      error: null,
      errorInfo: null
    });
    const swPromise = swCtrl.switchCamera();
    expect(loader.getState().text).toBe("Переключаю на заднюю...");
    await swPromise;
    expect(loader.getState().phase).toBe("ready");
    expect(loader.getState().text).toBe(MIST_COPY.cameraReady);
    swCtrl.deactivate();

    loader.destroy();
    toast.destroy();
  });

  it("handles uploadPhoto mist lifecycle, mpStatus loading hide and stale cancel safety", async () => {
    const sheetEl = document.createElement("div");
    const loader = createDeepEveningMistLoader(document.createElement("div"), {
      playAppearSound: () => false,
      playReadySound: () => false
    });
    const sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    const openCalibSpy = vi.fn(openCalibrationDraft);
    registerPosesSheetViews(sheet, {
      getState,
      openCalibrationDraft: openCalibSpy,
      renameCustomPose,
      deleteCustomPose,
      mistLoader: loader
    });

    vi.spyOn(cameraService, "loadImageFile").mockResolvedValue({
      img: /** @type {HTMLImageElement} */ ({}),
      dataUrl: "data:image/jpeg;base64,CCC",
      aspect: 0.75
    });
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValueOnce(createDefaultSkeleton());

    sheet.open("uploadPhoto");
    const input = /** @type {HTMLInputElement} */ (sheetEl.querySelector('input[type="file"]'));
    const goodFile = new File(["img"], "pose.jpg", { type: "image/jpeg" });
    Object.defineProperty(input, "files", { value: [goodFile], configurable: true });
    input.dispatchEvent(new Event("change"));
    expect(loader.isActive()).toBe(true);
    expect(loader.getState().text).toBe(MIST_COPY.photoAnalyze);

    await vi.waitFor(() => expect(loader.getState().phase).toBe("ready"));
    expect(openCalibSpy).toHaveBeenCalledTimes(1);
    expect(loader.getState().text).toBe(MIST_COPY.photoReadyDetected);

    vi.spyOn(mediapipeService, "detectPoseOnImage").mockImplementationOnce(async () => {
      loader.hideImmediate();
      return createDefaultSkeleton();
    });
    sheet.open("uploadPhoto");
    const input2 = /** @type {HTMLInputElement} */ (sheetEl.querySelector('input[type="file"]'));
    Object.defineProperty(input2, "files", { value: [goodFile], configurable: true });
    input2.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(loader.getState().phase).toBe("idle"));
    expect(openCalibSpy).toHaveBeenCalledTimes(1);

    updateRuntime({ mpStatus: "loading" });
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValueOnce(null);
    sheet.open("uploadPhoto");
    const input3 = /** @type {HTMLInputElement} */ (sheetEl.querySelector('input[type="file"]'));
    Object.defineProperty(input3, "files", { value: [goodFile], configurable: true });
    input3.dispatchEvent(new Event("change"));
    await vi.waitFor(() =>
      expect(sheetEl.querySelector(".pose-sheet-error")?.hasAttribute("hidden")).toBe(false)
    );
    expect(loader.isActive()).toBe(false);
    updateRuntime({ mpStatus: "gpu" });

    sheet.destroy();
    loader.destroy();
  });

  it("enforces zero #34D399 in loader CSS and precaches all new files in PRECACHE_URLS", () => {
    const css = readFileSync(resolve(process.cwd(), "styles/mistLoader.css"), "utf8");
    expect(css).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    expect(css).toContain(".mist-pill-sheen");
    expect(css).toContain(".mist-dot-ring");
    expect(css).toContain("prefers-reduced-motion");
    expect(css).toContain("--coat-");

    expect(PRECACHE_URLS).toContain("./styles/mistLoader.css");
    expect(PRECACHE_URLS).toContain("./src/core/mistLoaderLogic.js");
    expect(PRECACHE_URLS).toContain("./src/services/mistLoaderAudio.js");
    expect(PRECACHE_URLS).toContain("./src/ui/mistLoader.js");
  });
});
