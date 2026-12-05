/* global Blob */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveNextCameraTarget } from "../src/core/cameraSwitchLogic.js";
import { formatDiagnosticsReport } from "../src/core/diagnosticsLogic.js";
import { AudioFX } from "../src/services/audioFx.js";
import {
  FLASH_STABILIZE_DELAY_MS,
  getFlashDiagnosticsSnapshot,
  resetFlashDiagnostics,
  syncFlashDiagnostics,
  turnOffTorchSafe,
  withCaptureFlash
} from "../src/services/cameraFlashService.js";
import * as shotMediaService from "../src/services/shotMediaService.js";
import { clearShots, getState, updateSettings } from "../src/state/store.js";
import { createCameraShotCapture } from "../src/ui/cameraShotCapture.js";

/**
 * @param {{
 *   torch?: boolean | undefined,
 *   omitGetCapabilities?: boolean,
 *   readyState?: "live" | "ended",
 *   rejectErrorName?: string
 * }} [opts]
 */
function createMockTrack(opts = {}) {
  const applyConstraints = opts.rejectErrorName
    ? vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error(opts.rejectErrorName), { name: opts.rejectErrorName })
        )
    : vi.fn().mockResolvedValue(undefined);
  const track = /** @type {Record<string, unknown>} */ ({
    readyState: opts.readyState || "live",
    applyConstraints
  });
  if (!opts.omitGetCapabilities) {
    track.getCapabilities = () => (opts.torch === undefined ? {} : { torch: opts.torch });
  }
  return {
    track: /** @type {MediaStreamTrack} */ (/** @type {unknown} */ (track)),
    applyConstraints
  };
}

/** @param {number} luma */
function createMockVideoForLuma(luma) {
  const pixels = new Uint8ClampedArray(16 * 16 * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = luma;
    pixels[i + 1] = luma;
    pixels[i + 2] = luma;
    pixels[i + 3] = 255;
  }
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      drawImage: vi.fn(),
      getImageData: () => ({ data: pixels })
    })
  };
  vi.stubGlobal("document", { createElement: () => canvas });
  return {
    canvas,
    video: /** @type {HTMLVideoElement} */ (
      /** @type {unknown} */ ({ videoWidth: 1280, videoHeight: 720 })
    )
  };
}

/** @param {"ok" | "too_dark"} status @param {number} globalLuma */
function makeLightAnalysis(status, globalLuma) {
  return /** @type {import("../src/core/engineTypes.js").FrameLightAnalysisResult} */ ({
    status,
    rawStatus: status,
    hintId: status === "too_dark" ? "light_too_dark" : null,
    valid: true,
    metrics: {
      globalLuma,
      faceLuma: null,
      torsoLuma: null,
      backgroundLuma: null,
      faceClipRatio: 0,
      figureBgContrast: null,
      hasFace: false,
      hasTorso: false
    }
  });
}

describe("cameraFlashService: rear torch, screen fallback, auto mode & diagnostics", () => {
  beforeEach(() => {
    resetFlashDiagnostics();
    clearShots();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("fires torch: true -> 180ms AE delay -> capture -> torch: false in finally on rear camera", async () => {
    vi.useFakeTimers();
    const { track, applyConstraints } = createMockTrack({ torch: true });
    const setScreenFlash = vi.fn();
    const captureFn = vi.fn(async () => "frame-ok");

    const promise = withCaptureFlash(
      { flashMode: "on", facingMode: "environment", track, setScreenFlash },
      captureFn
    );

    await Promise.resolve();
    expect(applyConstraints).toHaveBeenCalledTimes(1);
    expect(applyConstraints).toHaveBeenNthCalledWith(1, { advanced: [{ torch: true }] });
    expect(setScreenFlash).not.toHaveBeenCalled();
    expect(captureFn).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(FLASH_STABILIZE_DELAY_MS - 20);
    expect(captureFn).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(20);
    await expect(promise).resolves.toBe("frame-ok");

    expect(captureFn).toHaveBeenCalledTimes(1);
    expect(applyConstraints).toHaveBeenCalledTimes(2);
    expect(applyConstraints).toHaveBeenNthCalledWith(2, { advanced: [{ torch: false }] });
    expect(getFlashDiagnosticsSnapshot(track)).toEqual({
      torchSupported: true,
      facingMode: "environment",
      lastFlashMode: "on",
      lastFlashMethod: "torch"
    });
  });

  it("guarantees torch: false in finally even if capture throws", async () => {
    const { track, applyConstraints } = createMockTrack({ torch: true });

    await expect(
      withCaptureFlash(
        { flashMode: "on", facingMode: "environment", track, delayMs: 0 },
        async () => {
          throw new Error("toBlob failed");
        }
      )
    ).rejects.toThrow("toBlob failed");

    expect(applyConstraints).toHaveBeenCalledTimes(2);
    expect(applyConstraints).toHaveBeenNthCalledWith(1, { advanced: [{ torch: true }] });
    expect(applyConstraints).toHaveBeenNthCalledWith(2, { advanced: [{ torch: false }] });
  });

  it("falls back to screen flash on rear without torch and on front camera without torch calls", async () => {
    const setScreenFlash = vi.fn();
    const rearFalse = createMockTrack({ torch: false });
    const rearUndef = createMockTrack({ torch: undefined });
    const rearNoCaps = createMockTrack({ omitGetCapabilities: true });
    const frontWithTorch = createMockTrack({ torch: true });

    for (const [facing, mock] of /** @type {const} */ ([
      ["environment", rearFalse],
      ["environment", rearUndef],
      ["environment", rearNoCaps],
      ["user", frontWithTorch]
    ])) {
      setScreenFlash.mockClear();
      await withCaptureFlash(
        { flashMode: "on", facingMode: facing, track: mock.track, delayMs: 0, setScreenFlash },
        async () => "ok"
      );
      expect(mock.applyConstraints).not.toHaveBeenCalled();
      expect(setScreenFlash.mock.calls).toEqual([[true], [false]]);
      expect(getFlashDiagnosticsSnapshot(mock.track).lastFlashMethod).toBe("screen");
    }
  });

  it("does not trigger torch or screen flash when flashMode is off", async () => {
    const { track, applyConstraints } = createMockTrack({ torch: true });
    const setScreenFlash = vi.fn();
    const captureFn = vi.fn(async () => "off-ok");

    await expect(
      withCaptureFlash(
        { flashMode: "off", facingMode: "environment", track, setScreenFlash },
        captureFn
      )
    ).resolves.toBe("off-ok");

    expect(captureFn).toHaveBeenCalledTimes(1);
    expect(applyConstraints).not.toHaveBeenCalled();
    expect(setScreenFlash).not.toHaveBeenCalled();
    expect(getFlashDiagnosticsSnapshot(track)).toMatchObject({
      torchSupported: true,
      lastFlashMode: "off",
      lastFlashMethod: "none"
    });
  });

  it("fires auto flash only when dark (2.1 lightAnalysis and 16x16 canvas fallback)", async () => {
    const { track, applyConstraints } = createMockTrack({ torch: true });
    const setScreenFlash = vi.fn();

    await withCaptureFlash(
      {
        flashMode: "auto",
        facingMode: "environment",
        track,
        lightAnalysis: makeLightAnalysis("ok", 140),
        delayMs: 0,
        setScreenFlash
      },
      async () => "bright"
    );
    expect(applyConstraints).not.toHaveBeenCalled();
    expect(getFlashDiagnosticsSnapshot(track).lastFlashMethod).toBe("none");

    await withCaptureFlash(
      {
        flashMode: "auto",
        facingMode: "environment",
        track,
        lightAnalysis: makeLightAnalysis("too_dark", 28),
        delayMs: 0,
        setScreenFlash
      },
      async () => "dark"
    );
    expect(applyConstraints).toHaveBeenCalledTimes(2);
    expect(getFlashDiagnosticsSnapshot(track).lastFlashMethod).toBe("torch");

    applyConstraints.mockClear();
    const bright = createMockVideoForLuma(180);
    await withCaptureFlash(
      { flashMode: "auto", facingMode: "environment", track, video: bright.video, delayMs: 0 },
      async () => "bright-fallback"
    );
    expect(applyConstraints).not.toHaveBeenCalled();
    expect(bright.canvas.width).toBe(0);
    expect(bright.canvas.height).toBe(0);

    const dark = createMockVideoForLuma(20);
    await withCaptureFlash(
      { flashMode: "auto", facingMode: "environment", track, video: dark.video, delayMs: 0 },
      async () => "dark-fallback"
    );
    expect(applyConstraints).toHaveBeenCalledTimes(2);
    expect(dark.canvas.width).toBe(0);
    expect(dark.canvas.height).toBe(0);
  });

  it("falls back to screen flash on OverconstrainedError / NotSupportedError and guards ended tracks", async () => {
    const setScreenFlash = vi.fn();
    for (const errName of ["OverconstrainedError", "NotSupportedError"]) {
      setScreenFlash.mockClear();
      const { track, applyConstraints } = createMockTrack({
        torch: true,
        rejectErrorName: errName
      });
      const res = await withCaptureFlash(
        { flashMode: "on", facingMode: "environment", track, delayMs: 0, setScreenFlash },
        async () => "recovered"
      );
      expect(res).toBe("recovered");
      expect(applyConstraints).toHaveBeenCalledTimes(1);
      expect(setScreenFlash.mock.calls).toEqual([[true], [false]]);
      expect(getFlashDiagnosticsSnapshot(track).lastFlashMethod).toBe("screen");
    }

    const ended = createMockTrack({ torch: true, readyState: "ended" });
    expect(await turnOffTorchSafe(ended.track, true)).toBe(false);
    expect(ended.applyConstraints).not.toHaveBeenCalled();
  });

  it("integrates with createCameraShotCapture in correct order and recovers on capture failure", async () => {
    const { track, applyConstraints } = createMockTrack({ torch: true });
    const events = /** @type {string[]} */ ([]);
    applyConstraints.mockImplementation(async (c) => {
      const val = /** @type {{ advanced: { torch: boolean }[] }} */ (c).advanced[0].torch;
      events.push(val ? "torch:on" : "torch:off");
    });
    vi.spyOn(AudioFX, "shutter").mockImplementation(() => {});
    const captureSpy = vi
      .spyOn(shotMediaService, "captureVideoFrameBlob")
      .mockImplementation(async () => {
        events.push("capture");
        return { imageBlob: new Blob(["jpg"], { type: "image/jpeg" }), imageUrl: "blob:shot-1" };
      });

    const view = /** @type {any} */ ({
      video: { videoWidth: 1280, videoHeight: 720 },
      triggerFlash: vi.fn(),
      setScreenFlash: vi.fn(),
      onShotCaptured: vi.fn()
    });
    updateSettings({ aspectRatio: "4:3" });
    const shotCapture = createCameraShotCapture(view, () => null, {
      getFlashMode: () => "on",
      getFacingMode: () => "environment",
      getTrack: () => track,
      delayMs: 0
    });

    expect(await shotCapture.takeShot(90, false, true)).toBe(true);
    expect(events).toEqual(["torch:on", "capture", "torch:off"]);
    expect(getState().shots).toHaveLength(1);

    events.length = 0;
    captureSpy.mockRejectedValueOnce(new Error("canvas crash"));
    expect(await shotCapture.takeShot(90, false, true)).toBe(false);
    expect(events).toEqual(["torch:on", "torch:off"]);
    expect(await shotCapture.takeShot(90, false, true)).toBe(true);
  });

  it("exports flash diagnostics with Передняя/Задняя labels and prefers primary Android rear lens", () => {
    const rearTrack = createMockTrack({ torch: true }).track;
    syncFlashDiagnostics(rearTrack, "environment", "auto");
    const report = formatDiagnosticsReport({
      appVersion: "Pozy v1.2",
      cacheName: "posematch-shell-v2",
      userAgent: "Android",
      platform: "Linux",
      webgl: "webgl2",
      camera: "available",
      flash: getFlashDiagnosticsSnapshot(rearTrack),
      serviceWorker: "active",
      errors: []
    });
    expect(report).toContain("Вспышка: torch=да, камера=Задняя, режим=auto");
    expect(report).not.toMatch(/фронт|тыл/i);

    const devices = [
      { deviceId: "front-1", label: "camera2 1, facing front" },
      { deviceId: "rear-uw", label: "camera2 2, facing back ultra-wide 0.5x" },
      { deviceId: "rear-main", label: "camera2 0, facing back" },
      { deviceId: "rear-macro", label: "Back Macro Camera" }
    ];
    expect(resolveNextCameraTarget(devices, "front-1", "user")).toEqual({
      deviceId: "rear-main",
      targetFacing: "environment"
    });
  });
});
