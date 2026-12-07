/* global document, window */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CAMERA_HAL_RELEASE_DELAY_MS,
  CAMERA_START_TIMEOUT_MS
} from "../src/core/cameraConstraintsLogic.js";
import { resolveCameraMistText } from "../src/core/mistLoaderLogic.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import { normalizeSettings } from "../src/core/settingsLogic.js";
import { startCameraStream, stopCameraStream } from "../src/services/cameraService.js";
import { collectDiagnosticsSnapshot } from "../src/services/diagnosticsService.js";
import { getState, navigateTo, updateSettings } from "../src/state/store.js";
import { createCameraController } from "../src/ui/cameraController.js";
import { createDeepEveningMistLoader } from "../src/ui/mistLoader.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {{ deviceId?: string, facingMode?: string, label?: string, onStop?: () => void }} [opts] */
function makeStream(opts = {}) {
  const stop = vi.fn(() => opts.onStop?.());
  const track = {
    stop,
    label: opts.label ?? "Camera",
    onended: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getSettings: () => ({
      deviceId: opts.deviceId ?? "cam-1",
      facingMode: opts.facingMode ?? "environment"
    })
  };
  return {
    stream: /** @type {MediaStream} */ (
      /** @type {unknown} */ ({ getTracks: () => [track], getVideoTracks: () => [track] })
    ),
    track,
    stop
  };
}

function makeVideo(readyState = 4) {
  return /** @type {HTMLVideoElement} */ (
    /** @type {unknown} */ ({
      srcObject: null,
      readyState,
      videoWidth: 720,
      videoHeight: 1280,
      pause: vi.fn(),
      load: vi.fn(),
      play: vi.fn().mockResolvedValue(undefined),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    })
  );
}

/** @param {unknown} getUserMedia @param {unknown} [enumerateDevices] */
function stubMedia(getUserMedia, enumerateDevices = vi.fn().mockResolvedValue([])) {
  if (typeof window === "undefined") vi.stubGlobal("window", { isSecureContext: true });
  else Object.assign(window, { isSecureContext: true });
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia,
      enumerateDevices,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }
  });
}

function installTestEnv() {
  installPosesMinimalDom();
  const mq = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  Object.assign(window, {
    isSecureContext: true,
    setTimeout: (/** @type {() => void} */ fn, /** @type {number} */ ms) =>
      globalThis.setTimeout(fn, ms),
    clearTimeout: (/** @type {number} */ id) => globalThis.clearTimeout(id),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: vi.fn(),
    matchMedia: () => mq
  });
}

describe("QA Regression: Firefox Android / GeckoView front camera hang & flip visibility", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    updateSettings(normalizeSettings(null));
    navigateTo("camera");
  });

  afterEach(() => {
    stopCameraStream();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("times out hung getUserMedia after 6000ms, hides Mist Loader, logs to Diagnostics and rolls back with toast", async () => {
    installTestEnv();
    const rear = makeStream({ deviceId: "rear-0", facingMode: "environment", label: "Rear" });
    const cams = [
      { kind: "videoinput", deviceId: "rear-0", label: "camera2 0, facing back" },
      { kind: "videoinput", deviceId: "front-1", label: "camera2 1, facing front" }
    ];
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(rear.stream)
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(rear.stream);
    stubMedia(getUserMedia, vi.fn().mockResolvedValue(cams));
    updateSettings({ defaultCamera: "rear", activeDeviceId: "" });

    const loader = createDeepEveningMistLoader(document.createElement("div"), {
      playAppearSound: () => false,
      playReadySound: () => false
    });
    const onToast = vi.fn();
    const view = /** @type {any} */ ({
      video: makeVideo(4),
      overlayCanvas: { width: 720, height: 1280, getContext: () => ({ clearRect: vi.fn() }) },
      render: vi.fn(),
      setCameraList: vi.fn(),
      setCameraSwitchState: vi.fn(),
      setCameraMirrored: vi.fn(),
      setCameraErrorInfo: vi.fn(),
      showNotice: vi.fn(),
      clearNotice: vi.fn(),
      updateHud: vi.fn()
    });
    const ctrl = createCameraController(view, { onToast, mistLoader: loader });

    ctrl.activate();
    await vi.advanceTimersByTimeAsync(CAMERA_HAL_RELEASE_DELAY_MS + 10);
    expect(getState().runtime.cameraReady).toBe(true);

    const swPromise = ctrl.switchCamera();
    expect(loader.isActive()).toBe(true);
    expect(loader.getState().text).toBe("Передняя камера...");

    await vi.advanceTimersByTimeAsync(CAMERA_HAL_RELEASE_DELAY_MS + CAMERA_START_TIMEOUT_MS + 300);
    await swPromise;

    expect(loader.isActive()).toBe(false);
    expect(getState().runtime.cameraReady).toBe(true);
    expect(getState().runtime.cameraError).toBeNull();
    expect(onToast).toHaveBeenCalledWith(expect.stringContaining("Передняя"), {
      tone: "error",
      durationMs: 3200
    });
    const diag = await collectDiagnosticsSnapshot();
    expect(
      diag.errors.some(
        (e) => e.source === "camera" && e.message.includes("CameraStartTimeoutError")
      )
    ).toBe(true);
    ctrl.deactivate();
    loader.destroy();
  });

  it("enforces strict HAL release order: track.stop -> srcObject=null -> video.load -> 250ms -> getUserMedia", async () => {
    /** @type {string[]} */
    const events = [];
    const first = makeStream({
      deviceId: "rear-0",
      facingMode: "environment",
      onStop: () => events.push("track.stop")
    });
    const second = makeStream({ deviceId: "front-1", facingMode: "user" });
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(first.stream)
      .mockImplementationOnce(async () => (events.push("getUserMedia"), second.stream));
    stubMedia(getUserMedia);

    /** @type {MediaStream | null} */
    let backingSrc = null;
    const video = /** @type {HTMLVideoElement} */ (
      /** @type {unknown} */ ({
        readyState: 4,
        pause: vi.fn(),
        load: vi.fn(() => events.push("video.load")),
        play: vi.fn().mockResolvedValue(undefined),
        get srcObject() {
          return backingSrc;
        },
        set srcObject(val) {
          backingSrc = val;
          if (val === null) events.push("srcObject=null");
        }
      })
    );

    const p1 = startCameraStream(video, "", undefined, "environment");
    await vi.advanceTimersByTimeAsync(CAMERA_HAL_RELEASE_DELAY_MS);
    await p1;
    events.length = 0;

    const p2 = startCameraStream(video, "", undefined, "user");
    await vi.advanceTimersByTimeAsync(CAMERA_HAL_RELEASE_DELAY_MS - 1);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await p2;
    expect(events).toEqual(["track.stop", "srcObject=null", "video.load", "getUserMedia"]);
  });

  it("does not hang on readyState >= 1 and times out safely if readyState === 0 stalls", async () => {
    const fastStream = makeStream({ deviceId: "front-1", facingMode: "user" });
    const stalledStream = makeStream({ deviceId: "front-2", facingMode: "user" });
    stubMedia(
      vi.fn().mockResolvedValueOnce(fastStream.stream).mockResolvedValueOnce(stalledStream.stream)
    );

    const readyVideo = makeVideo(2);
    const fastPromise = startCameraStream(readyVideo, "", undefined, "user");
    await vi.advanceTimersByTimeAsync(CAMERA_HAL_RELEASE_DELAY_MS);
    expect((await fastPromise).ok).toBe(true);
    expect(readyVideo.addEventListener).not.toHaveBeenCalled();

    const stalledVideo = makeVideo(0);
    const stalledPromise = startCameraStream(stalledVideo, "", undefined, "user");
    await vi.advanceTimersByTimeAsync(CAMERA_HAL_RELEASE_DELAY_MS + CAMERA_START_TIMEOUT_MS);
    const stalledRes = await stalledPromise;
    expect(stalledRes.ok).toBe(false);
    expect(stalledRes.timedOut).toBe(true);
    expect(stalledVideo.addEventListener).toHaveBeenCalledWith(
      "loadedmetadata",
      expect.any(Function),
      { once: true }
    );
    expect(stalledVideo.removeEventListener).toHaveBeenCalledWith(
      "loadedmetadata",
      expect.any(Function)
    );
    expect(stalledStream.stop).toHaveBeenCalled();
  });

  it("applies exact->ideal->deviceId cascade for user without rear fallback and retries NotReadableError once", async () => {
    const overErr = Object.assign(new Error("Overconstrained"), { name: "OverconstrainedError" });
    const busyErr = Object.assign(new Error("Busy"), { name: "NotReadableError" });
    const abortErr = Object.assign(new Error("Aborted"), { name: "AbortError" });
    const frontStream = makeStream({ deviceId: "front-id", facingMode: "user", label: "Front" });
    const cams = [
      { kind: "videoinput", deviceId: "rear-id", label: "camera2 0, facing back" },
      { kind: "videoinput", deviceId: "front-id", label: "camera2 1, facing front" }
    ];

    const gumCascade = vi
      .fn()
      .mockRejectedValueOnce(overErr)
      .mockRejectedValueOnce(overErr)
      .mockResolvedValueOnce(frontStream.stream);
    stubMedia(gumCascade, vi.fn().mockResolvedValue(cams));
    const pCascade = startCameraStream(makeVideo(4), "", undefined, "user");
    await vi.advanceTimersByTimeAsync(CAMERA_HAL_RELEASE_DELAY_MS);
    expect((await pCascade).ok).toBe(true);
    expect(gumCascade.mock.calls.map((c) => c[0].video)).toEqual([
      { facingMode: { exact: "user" } },
      { facingMode: { ideal: "user" } },
      { deviceId: { exact: "front-id" } }
    ]);

    const gumNoFront = vi.fn().mockRejectedValue(overErr);
    stubMedia(gumNoFront, vi.fn().mockResolvedValue([cams[0]]));
    const pNoFront = startCameraStream(makeVideo(4), "", undefined, "user");
    await vi.advanceTimersByTimeAsync(CAMERA_HAL_RELEASE_DELAY_MS);
    expect((await pNoFront).ok).toBe(false);
    expect(gumNoFront).toHaveBeenCalledTimes(2);

    const gumRetry = vi
      .fn()
      .mockRejectedValueOnce(busyErr)
      .mockResolvedValueOnce(frontStream.stream)
      .mockRejectedValueOnce(abortErr)
      .mockResolvedValueOnce(frontStream.stream);
    stubMedia(gumRetry);
    const pBusy = startCameraStream(makeVideo(4), "", undefined, "user");
    await vi.advanceTimersByTimeAsync(CAMERA_HAL_RELEASE_DELAY_MS + 250);
    expect((await pBusy).ok).toBe(true);
    const pAbort = startCameraStream(makeVideo(4), "", undefined, "user");
    await vi.advanceTimersByTimeAsync(CAMERA_HAL_RELEASE_DELAY_MS + 250);
    expect((await pAbort).ok).toBe(true);
    expect(gumRetry).toHaveBeenCalledTimes(4);
  });

  it("reveals flip button immediately on first Camera entry when devices settle, with short Mist copy & precache", async () => {
    installTestEnv();
    const rear = makeStream({ deviceId: "rear-0", facingMode: "environment", label: "Rear" });
    const listDevices = vi
      .fn()
      .mockResolvedValueOnce([{ kind: "videoinput", deviceId: "rear-0", label: "Rear" }])
      .mockResolvedValueOnce([
        { kind: "videoinput", deviceId: "rear-0", label: "Rear" },
        { kind: "videoinput", deviceId: "front-1", label: "Front" }
      ]);
    stubMedia(vi.fn().mockResolvedValue(rear.stream), listDevices);

    const root = document.createElement("section");
    const screen = createCameraScreen(root, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: vi.fn(),
      onCancelRecordPose: vi.fn()
    });
    const ctrl = createCameraController(screen, { listDevices });
    ctrl.activate();

    await vi.advanceTimersByTimeAsync(CAMERA_HAL_RELEASE_DELAY_MS + 10);
    const btnSwitch = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-switch-camera"));
    expect(btnSwitch.hidden).toBe(true);

    await vi.advanceTimersByTimeAsync(320);
    expect(listDevices).toHaveBeenCalledTimes(2);
    expect(btnSwitch.hidden).toBe(false);

    expect(resolveCameraMistText(true, "user")).toBe("Передняя камера...");
    expect(resolveCameraMistText(true, "environment")).toBe("Задняя камера...");
    expect(PRECACHE_URLS).toContain("./src/core/cameraConstraintsLogic.js");
    const logicSrc = readFileSync(
      resolve(process.cwd(), "src/core/cameraConstraintsLogic.js"),
      "utf8"
    );
    expect(logicSrc).not.toMatch(/\b(document|window|navigator|localStorage)\b/);

    ctrl.deactivate();
    screen.cleanup();
  });
});
