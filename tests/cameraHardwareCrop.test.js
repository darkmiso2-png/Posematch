/* global Blob */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeAspectCrop } from "../src/core/aspectCropLogic.js";
import { speakRussianHint } from "../src/services/audioVoiceService.js";
import {
  applyTorchState,
  buildVideoConstraints,
  requestVideoStreamWithHdFallback,
  resolveFlashAction,
  turnOffTorchSafe
} from "../src/services/cameraHardwareService.js";
import { captureVideoFrameBlob } from "../src/services/shotMediaService.js";
import { getState, updateRuntime, updateSettings } from "../src/state/store.js";
import { createCameraController } from "../src/ui/cameraController.js";
import { createCameraTimerRunner } from "../src/ui/cameraTimerRunner.js";

/** @param {{ torch?: boolean, rejectApply?: boolean }} [opts] */
function createMockTrack(opts = {}) {
  const applyConstraints = opts.rejectApply
    ? vi.fn().mockRejectedValue(new Error("torch denied"))
    : vi.fn().mockResolvedValue(undefined);
  const track = /** @type {unknown} */ ({
    getCapabilities: () => (opts.torch ? { torch: true } : {}),
    applyConstraints
  });
  return { track: /** @type {MediaStreamTrack} */ (track), applyConstraints };
}

describe("0.9a aspectCropLogic & shotMediaService crop", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("computes centered crops for landscape and portrait video without HD downscale", () => {
    /** @type {[number, number, string, number[]][]} */
    const cases = [
      [1920, 1080, "1:1", [420, 0, 1080, 1080, 1080, 1080]],
      [1920, 1080, "4:3", [240, 0, 1440, 1080, 1440, 1080]],
      [1920, 1080, "full", [0, 0, 1920, 1080, 1920, 1080]],
      [1080, 1920, "4:3", [0, 240, 1080, 1440, 1080, 1440]],
      [1080, 1920, "16:9", [0, 0, 1080, 1920, 1080, 1920]],
      [1080, 1920, "1:1", [0, 420, 1080, 1080, 1080, 1080]]
    ];
    for (const [w, h, ratio, [sx, sy, sw, sh, targetWidth, targetHeight]] of cases) {
      expect(computeAspectCrop(w, h, ratio)).toEqual({ sx, sy, sw, sh, targetWidth, targetHeight });
    }
    const r916 = computeAspectCrop(1920, 1080, "9:16");
    expect(r916?.targetHeight).toBe(1080);
    expect(r916?.targetWidth).toBe(608);
    expect(Math.round((r916?.sx || 0) * 2 + (r916?.sw || 0))).toBe(1920);
  });

  it("guards against zero, negative and NaN video dimensions", () => {
    expect(computeAspectCrop(0, 1080, "1:1")).toBeNull();
    expect(computeAspectCrop(1920, 0, "4:3")).toBeNull();
    expect(computeAspectCrop(-100, 1080, "full")).toBeNull();
    expect(computeAspectCrop(Number.NaN, 1080, "1:1")).toBeNull();
    expect(computeAspectCrop(1920, Number.POSITIVE_INFINITY, "4:3")).toBeNull();
  });

  it("applies 9-arg drawImage crop in shotMediaService with and without mirroring", async () => {
    const drawImage = vi.fn();
    const translate = vi.fn();
    const scale = vi.fn();
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage, translate, scale }),
      toBlob: (/** @type {(b: Blob | null) => void} */ cb) =>
        cb(new Blob(["jpg"], { type: "image/jpeg" }))
    };
    vi.stubGlobal("document", { createElement: () => fakeCanvas });
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:cropped"),
      revokeObjectURL: vi.fn()
    });

    const video = /** @type {HTMLVideoElement} */ (
      /** @type {unknown} */ ({ videoWidth: 1920, videoHeight: 1080 })
    );

    const resNormal = await captureVideoFrameBlob(video, false, "image/jpeg", 0.92, "1:1");
    expect(resNormal?.imageUrl).toBe("blob:cropped");
    expect(fakeCanvas.width).toBe(1080);
    expect(fakeCanvas.height).toBe(1080);
    expect(translate).not.toHaveBeenCalled();
    expect(drawImage).toHaveBeenLastCalledWith(video, 420, 0, 1080, 1080, 0, 0, 1080, 1080);

    const resMirrored = await captureVideoFrameBlob(video, true, "image/jpeg", 0.92, "1:1");
    expect(resMirrored?.imageUrl).toBe("blob:cropped");
    expect(translate).toHaveBeenCalledWith(1080, 0);
    expect(scale).toHaveBeenCalledWith(-1, 1);
    expect(drawImage).toHaveBeenLastCalledWith(video, 420, 0, 1080, 1080, 0, 0, 1080, 1080);
  });
});

describe("0.9a cameraHardwareService HD-constraints & torch", () => {
  it("builds HD/base constraints and falls back from HD on OverconstrainedError", async () => {
    expect(buildVideoConstraints({ hdQuality: true, preferredFacingMode: "environment" })).toEqual({
      width: { ideal: 1920 },
      height: { ideal: 1080 },
      facingMode: { ideal: "environment" }
    });
    expect(buildVideoConstraints({ hdQuality: false, deviceId: "cam-1" })).toEqual({
      deviceId: { exact: "cam-1" },
      width: { ideal: 1280 },
      height: { ideal: 720 }
    });

    const fakeStream = /** @type {MediaStream} */ (/** @type {unknown} */ ({ id: "fallback" }));
    const overErr = Object.assign(new Error("Too high"), { name: "OverconstrainedError" });
    const req = vi.fn().mockRejectedValueOnce(overErr).mockResolvedValueOnce(fakeStream);

    const stream = await requestVideoStreamWithHdFallback(req, {
      hdQuality: true,
      preferredFacingMode: "environment"
    });
    expect(stream).toBe(fakeStream);
    expect(req).toHaveBeenCalledTimes(2);
    expect(req.mock.calls[0][0]).toMatchObject({
      width: { ideal: 1920 },
      height: { ideal: 1080 }
    });
    expect(req.mock.calls[1][0]).toMatchObject({
      width: { ideal: 1280 },
      height: { ideal: 720 }
    });
  });

  it("resolves flash actions and handles torch on/off, front camera fallback and errors safely", async () => {
    const rearTorch = createMockTrack({ torch: true });
    const rearNoTorch = createMockTrack({ torch: false });
    const rearReject = createMockTrack({ torch: true, rejectApply: true });

    expect(resolveFlashAction("on", "environment", rearTorch.track)).toMatchObject({
      useHardwareTorch: true,
      torchContinuous: true,
      torchPulse: false,
      needsScreenFlash: false
    });
    expect(resolveFlashAction("auto", "environment", rearTorch.track)).toMatchObject({
      useHardwareTorch: true,
      torchContinuous: false,
      torchPulse: true,
      needsScreenFlash: false
    });
    expect(resolveFlashAction("on", "user", rearTorch.track)).toMatchObject({
      useHardwareTorch: false,
      needsScreenFlash: true
    });
    expect(resolveFlashAction("on", "environment", rearNoTorch.track)).toMatchObject({
      useHardwareTorch: false,
      needsScreenFlash: false
    });

    expect(await applyTorchState(rearTorch.track, true, "environment")).toBe(true);
    expect(rearTorch.applyConstraints).toHaveBeenCalledWith({ advanced: [{ torch: true }] });
    expect(await applyTorchState(rearTorch.track, true, "user")).toBe(false);
    expect(await applyTorchState(rearReject.track, true, "environment")).toBe(false);
    expect(await turnOffTorchSafe(rearTorch.track)).toBe(true);
    expect(rearTorch.applyConstraints).toHaveBeenLastCalledWith({
      advanced: [{ torch: false }]
    });
  });
});

describe("0.9a cameraTimerRunner & cameraController lifecycle cancellation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    updateRuntime({ cameraReady: false, cameraError: null });
    updateSettings({ timer: 0, voiceHints: false });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("ticks every 1000ms, speaks t3/t2/t1 with immediate=true and respects disabled voice", () => {
    const ticks = /** @type {(number | null)[]} */ ([]);
    const onComplete = vi.fn();
    const speakHint = vi.fn(() => ({ ok: true }));
    const playTick = vi.fn();
    const hapticTick = vi.fn();

    const runner = createCameraTimerRunner({
      getTimerSeconds: () => 5,
      isVoiceEnabled: () => true,
      isReady: () => true,
      onCountdownTick: (sec) => ticks.push(sec),
      onComplete,
      speakHint,
      playTick,
      hapticTick
    });

    expect(runner.trigger()).toBe("started");
    expect(ticks).toEqual([5]);
    expect(speakHint).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(ticks).toEqual([5, 4]);
    expect(speakHint).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(speakHint).toHaveBeenLastCalledWith("Три", true, expect.any(Number), 0, "t3", true);
    vi.advanceTimersByTime(1000);
    expect(speakHint).toHaveBeenLastCalledWith("Два", true, expect.any(Number), 0, "t2", true);
    vi.advanceTimersByTime(1000);
    expect(speakHint).toHaveBeenLastCalledWith("Один", true, expect.any(Number), 0, "t1", true);
    vi.advanceTimersByTime(1000);
    expect(ticks).toEqual([5, 4, 3, 2, 1, null]);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(playTick).toHaveBeenCalledTimes(5);
    expect(hapticTick).toHaveBeenCalledTimes(5);
    expect(speakRussianHint("Три", false, Date.now(), 0, "t3", true)).toEqual({
      ok: false,
      reason: "disabled"
    });
  });

  it("cancels countdown on second tap or timer=0 without firing capture", () => {
    const ticks = /** @type {(number | null)[]} */ ([]);
    const onComplete = vi.fn();
    const runner = createCameraTimerRunner({
      getTimerSeconds: () => 3,
      isVoiceEnabled: () => false,
      isReady: () => true,
      onCountdownTick: (sec) => ticks.push(sec),
      onComplete,
      playTick: vi.fn(),
      hapticTick: vi.fn()
    });
    expect(runner.trigger()).toBe("started");
    vi.advanceTimersByTime(1000);
    expect(runner.trigger()).toBe("cancelled");
    expect(ticks).toEqual([3, 2, null]);
    vi.advanceTimersByTime(5000);
    expect(onComplete).not.toHaveBeenCalled();
    expect(runner.trigger()).toBe("started");
    runner.syncTimerSetting(0);
    expect(runner.isRunning()).toBe(false);
    expect(ticks.at(-1)).toBeNull();
  });

  it("cancels countdown on deactivate, switchCamera, selectCamera and track ended", async () => {
    /** @type {(() => void) | undefined} */
    let capturedOnEnded;
    const countdownLog = /** @type {(number | null)[]} */ ([]);
    const startStream = vi.fn(async (_v, devId, onEnded) => {
      capturedOnEnded = onEnded;
      return {
        ok: true,
        deviceId: devId || "cam-rear",
        facingMode: "environment",
        deviceLabel: "Back Camera",
        error: null,
        errorInfo: null
      };
    });
    const listDevices = vi.fn().mockResolvedValue([
      { kind: "videoinput", deviceId: "cam-rear", label: "Back Camera" },
      { kind: "videoinput", deviceId: "cam-front", label: "Front Camera" }
    ]);
    const noop = vi.fn();
    const fakeView = /** @type {any} */ ({
      video: { videoWidth: 1280, videoHeight: 720, readyState: 4, currentTime: 1 },
      overlayCanvas: { width: 1280, height: 720, getContext: () => ({ clearRect: noop }) },
      updateHud: noop,
      setCameraErrorInfo: noop,
      setCameraMirrored: noop,
      setCameraList: noop,
      setCameraSwitchState: noop,
      showNotice: noop,
      clearNotice: noop,
      triggerFlash: noop,
      setTimerCountdown: vi.fn((sec) => countdownLog.push(sec))
    });
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn(() => 1)
    );
    vi.stubGlobal("cancelAnimationFrame", noop);
    getState().currentScreen = "camera";
    updateSettings({ timer: 3, voiceHints: false });
    const ctrl = createCameraController(fakeView, { listDevices, startStream, stopStream: noop });
    ctrl.activate();
    await vi.runOnlyPendingTimersAsync();
    updateRuntime({ cameraReady: true, cameraError: null });

    for (const action of [
      () => ctrl.switchCamera(),
      () => ctrl.selectCamera("cam-rear"),
      async () => {
        capturedOnEnded?.();
        await vi.runOnlyPendingTimersAsync();
      },
      () => ctrl.deactivate()
    ]) {
      await ctrl.takeManualShot();
      expect(countdownLog.at(-1)).toBe(3);
      await action();
      expect(countdownLog.at(-1)).toBeNull();
    }
  });
});
