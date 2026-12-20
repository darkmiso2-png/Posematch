/* global Blob, URL */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BURST_INTERVAL_MS, BURST_SHOT_COUNT } from "../src/core/constants.js";
import { mapLandmarksToContainRect } from "../src/core/overlayGeometryLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioVoiceService from "../src/services/audioVoiceService.js";
import * as shotMediaService from "../src/services/shotMediaService.js";
import {
  clearActivePose,
  clearShots,
  getState,
  navigateTo,
  setActiveReference,
  updateSettings
} from "../src/state/store.js";
import { createCameraController } from "../src/ui/cameraController.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";
import { createCameraShotCapture } from "../src/ui/cameraShotCapture.js";
import {
  clearGhostSilhouetteCache,
  drawGhostSilhouette
} from "../src/ui/ghostSilhouetteRenderer.js";

function createMockCameraView() {
  return /** @type {ReturnType<import("../src/ui/screens/cameraScreen.js").createCameraScreen>} */ (
    /** @type {unknown} */ ({
      video: {
        srcObject: null,
        videoWidth: 640,
        videoHeight: 480,
        readyState: 4,
        currentTime: 0,
        pause: vi.fn(),
        play: vi.fn().mockResolvedValue(undefined)
      },
      overlayCanvas: { width: 640, height: 480, getContext: () => ({ clearRect: vi.fn() }) },
      render: vi.fn(),
      setCameraList: vi.fn(),
      setCameraSwitchState: vi.fn(),
      setCameraMirrored: vi.fn(),
      setCameraErrorInfo: vi.fn(),
      showNotice: vi.fn(),
      clearNotice: vi.fn(),
      notifyMissingRuVoice: vi.fn(),
      updateHud: vi.fn(),
      triggerFlash: vi.fn(),
      onShotCaptured: vi.fn(),
      isDockOpen: () => false
    })
  );
}

function makeMockOffscreenClass() {
  /** @type {Array<{ width: number, height: number, filters: string[], allFilterSets: string[], clearRectCalls: number }>} */
  const created = [];
  class MockOffscreenCanvas {
    /** @param {number} w @param {number} h */
    constructor(w, h) {
      this.width = w;
      this.height = h;
      /** @type {string[]} */
      this.filters = [];
      /** @type {string[]} */
      this.allFilterSets = [];
      this.clearRectCalls = 0;
      created.push(this);
      const self = this;
      let f = "none";
      const noop = vi.fn();
      const ctx = {
        lineCap: "butt",
        lineJoin: "miter",
        lineWidth: 1,
        strokeStyle: "",
        fillStyle: "",
        globalCompositeOperation: "source-over",
        globalAlpha: 1,
        clearRect: vi.fn(() => (self.clearRectCalls += 1)),
        ...Object.fromEntries(
          "fillRect,save,restore,beginPath,closePath,moveTo,lineTo,quadraticCurveTo,stroke,arc,ellipse,fill,drawImage"
            .split(",")
            .map((k) => [k, noop])
        )
      };
      Object.defineProperty(ctx, "filter", {
        get: () => f,
        set: (val) => {
          f = String(val);
          self.allFilterSets.push(f);
          if (f !== "none") self.filters.push(f);
        }
      });
      this._ctx = ctx;
    }
    getContext() {
      return this._ctx;
    }
  }
  return { MockOffscreenCanvas, created };
}

describe("Slice 2b: Capture URL cleanup & offscreen canvas release", () => {
  beforeEach(() => (clearShots(), navigateTo("camera")));
  afterEach(() => (vi.restoreAllMocks(), vi.unstubAllGlobals(), clearShots()));

  it("revokes blob URL and skips saving/shutter if stream becomes unready during capture", async () => {
    const view = createMockCameraView();
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const shutterSpy = vi.spyOn(AudioFX, "shutter").mockImplementation(() => {});
    vi.spyOn(shotMediaService, "captureVideoFrameBlob").mockResolvedValue({
      imageBlob: new Blob(["x"], { type: "image/jpeg" }),
      imageUrl: "blob:stale-frame-1"
    });
    let calls = 0;
    const shotCapture = createCameraShotCapture(view, () => null, {
      isStreamReady: () => ++calls === 1
    });
    expect(await shotCapture.takeShot(85, true, true)).toBe(false);
    expect(revokeSpy).toHaveBeenCalledWith("blob:stale-frame-1");
    expect(shutterSpy).not.toHaveBeenCalled();
    expect(view.triggerFlash).not.toHaveBeenCalled();
    expect(view.onShotCaptured).not.toHaveBeenCalled();
    expect(getState().shots).toHaveLength(0);
  });

  it("revokes blob URL if an error is thrown before addCapturedShot", async () => {
    const view = createMockCameraView();
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(AudioFX, "shutter").mockImplementation(() => {
      throw new Error("AudioContext failed");
    });
    vi.spyOn(shotMediaService, "captureVideoFrameBlob").mockResolvedValue({
      imageBlob: new Blob(["x"], { type: "image/jpeg" }),
      imageUrl: "blob:error-frame-2"
    });
    const shotCapture = createCameraShotCapture(view, () => null);
    expect(await shotCapture.takeShot(90, false, true)).toBe(false);
    expect(revokeSpy).toHaveBeenCalledWith("blob:error-frame-2");
    expect(getState().shots).toHaveLength(0);
  });

  it("zeros offscreen canvas dimensions in finally even when toBlob fails or throws", async () => {
    const offCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({ translate: vi.fn(), scale: vi.fn(), drawImage: vi.fn() }),
      toBlob: vi.fn((cb) => cb(null)),
      toDataURL: vi.fn(() => "")
    };
    vi.stubGlobal("document", { createElement: () => offCanvas });
    const video = /** @type {HTMLVideoElement} */ (
      /** @type {unknown} */ ({ videoWidth: 640, videoHeight: 480 })
    );
    expect(await shotMediaService.captureVideoFrameBlob(video, true, "image/jpeg", 0.9)).toBeNull();
    expect(offCanvas.width).toBe(0);
    expect(offCanvas.height).toBe(0);

    offCanvas.toBlob = vi.fn(() => {
      throw new Error("toBlob crash");
    });
    await expect(
      shotMediaService.captureVideoFrameBlob(video, false, "image/jpeg", 0.9)
    ).rejects.toThrow("toBlob crash");
    expect(offCanvas.width).toBe(0);
    expect(offCanvas.height).toBe(0);
  });
});

describe("Slice 2b: Sequential burst runner & camera exit toast guard", () => {
  const origRaf = globalThis.requestAnimationFrame;
  const origCaf = globalThis.cancelAnimationFrame;

  beforeEach(() => {
    vi.useFakeTimers();
    clearShots();
    navigateTo("camera");
    setActiveReference(getState().presets[0]);
    updateSettings({ captureMode: "burst", timer: 0, voice: false });
    globalThis.requestAnimationFrame = vi.fn(() => 1);
    globalThis.cancelAnimationFrame = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCaf;
    clearShots();
    clearActivePose();
    updateSettings({ captureMode: "auto" });
  });

  function createBurstController(onShotSaved = vi.fn()) {
    const view = createMockCameraView();
    vi.spyOn(audioVoiceService, "speakRussianHint").mockReturnValue({
      ok: false,
      reason: "disabled"
    });
    vi.spyOn(AudioFX, "shutter").mockImplementation(() => {});
    const controller = createCameraController(view, {
      listDevices: vi.fn(async () => [
        /** @type {MediaDeviceInfo} */ ({ deviceId: "f1", label: "Front", kind: "videoinput" }),
        /** @type {MediaDeviceInfo} */ ({ deviceId: "r1", label: "Back", kind: "videoinput" })
      ]),
      startStream: vi.fn(async () => ({
        ok: true,
        aborted: false,
        error: null,
        errorInfo: null,
        deviceId: "f1",
        deviceLabel: "Front",
        facingMode: "user"
      })),
      stopStream: vi.fn(),
      onShotSaved
    });
    return { controller, onShotSaved };
  }

  it("captures slow burst frames strictly sequentially and clears isBursting after last frame", async () => {
    let activeCalls = 0;
    let maxConcurrent = 0;
    let callIdx = 0;
    const slowMs = BURST_INTERVAL_MS * 2;
    const captureSpy = vi
      .spyOn(shotMediaService, "captureVideoFrameBlob")
      .mockImplementation(async () => {
        activeCalls += 1;
        maxConcurrent = Math.max(maxConcurrent, activeCalls);
        const id = ++callIdx;
        await new Promise((r) => setTimeout(r, slowMs));
        activeCalls -= 1;
        return { imageBlob: new Blob(["jpg"], { type: "image/jpeg" }), imageUrl: `blob:s-${id}` };
      });

    const { controller, onShotSaved } = createBurstController();
    controller.activate();
    await Promise.resolve();
    await Promise.resolve();

    const firstDone = controller.takeManualShot();
    await vi.advanceTimersByTimeAsync(slowMs);
    await firstDone;
    expect(captureSpy).toHaveBeenCalledTimes(1);
    await controller.takeManualShot();
    expect(captureSpy).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(BURST_INTERVAL_MS);
    expect(captureSpy).toHaveBeenCalledTimes(2);
    await controller.takeManualShot();
    expect(captureSpy).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(slowMs + BURST_INTERVAL_MS);
    expect(captureSpy).toHaveBeenCalledTimes(BURST_SHOT_COUNT);
    await controller.takeManualShot();
    expect(captureSpy).toHaveBeenCalledTimes(BURST_SHOT_COUNT);

    await vi.advanceTimersByTimeAsync(slowMs);
    expect(maxConcurrent).toBe(1);
    expect(onShotSaved).toHaveBeenCalledWith({
      mode: "burst",
      score: 0,
      burstCount: BURST_SHOT_COUNT
    });

    const nextBurst = controller.takeManualShot();
    await vi.advanceTimersByTimeAsync(slowMs);
    await nextBurst;
    expect(captureSpy).toHaveBeenCalledTimes(BURST_SHOT_COUNT + 1);
    await vi.advanceTimersByTimeAsync((BURST_INTERVAL_MS + slowMs) * 2);
  });

  it("reports actual savedCount on partial failure/cancel on camera and suppresses toast on deactivate", async () => {
    let callIdx = 0;
    vi.spyOn(shotMediaService, "captureVideoFrameBlob").mockImplementation(async () => {
      callIdx += 1;
      if (callIdx === 2) return null;
      return {
        imageBlob: new Blob(["jpg"], { type: "image/jpeg" }),
        imageUrl: `blob:p-${callIdx}`
      };
    });

    const { controller, onShotSaved } = createBurstController();
    controller.activate();
    await Promise.resolve();
    await Promise.resolve();

    await controller.takeManualShot();
    await vi.advanceTimersByTimeAsync(BURST_INTERVAL_MS * 3);
    expect(onShotSaved).toHaveBeenCalledTimes(1);
    expect(onShotSaved).toHaveBeenLastCalledWith({ mode: "burst", score: 0, burstCount: 2 });

    onShotSaved.mockClear();
    callIdx = 0;
    await controller.takeManualShot();
    await vi.advanceTimersByTimeAsync(BURST_INTERVAL_MS);
    const switching = controller.switchCamera();
    await vi.advanceTimersByTimeAsync(BURST_INTERVAL_MS * 2);
    await switching;
    expect(onShotSaved).toHaveBeenCalledTimes(1);
    expect(onShotSaved).toHaveBeenLastCalledWith({ mode: "burst", score: 0, burstCount: 1 });

    onShotSaved.mockClear();
    await controller.takeManualShot();
    controller.deactivate();
    await vi.advanceTimersByTimeAsync(BURST_INTERVAL_MS * 3);
    expect(onShotSaved).not.toHaveBeenCalled();
  });
});

describe("Slice 2b: Ghost LRU surface pooling & resetForSession cleanup", () => {
  afterEach(() => (clearGhostSilhouetteCache(), vi.unstubAllGlobals(), vi.restoreAllMocks()));

  it("reuses evicted surfaces with filter reset + clearRect and releases on resetForSession", () => {
    const { MockOffscreenCanvas, created } = makeMockOffscreenClass();
    vi.stubGlobal("OffscreenCanvas", MockOffscreenCanvas);
    const pts = mapLandmarksToContainRect(createDefaultSkeleton(), {
      x: 0,
      y: 0,
      width: 400,
      height: 600
    });
    const targetCtx = /** @type {CanvasRenderingContext2D} */ (
      /** @type {unknown} */ ({
        save: vi.fn(),
        restore: vi.fn(),
        drawImage: vi.fn(),
        globalAlpha: 1
      })
    );
    for (let i = 0; i < 10; i += 1) {
      drawGhostSilhouette(targetCtx, {
        width: 400,
        height: 600,
        targetPts: pts,
        overlayOpacity: 60,
        cacheKey: `pool-${i}`
      });
    }
    const entryCanvases = created.filter((c) => c.filters.length > 0);
    expect(entryCanvases).toHaveLength(8);
    expect(created).toHaveLength(9);
    expect(entryCanvases[0].allFilterSets).toEqual([
      "blur(1.25px)",
      "none",
      "none",
      "blur(1.25px)",
      "none"
    ]);
    expect(entryCanvases[0].clearRectCalls).toBe(3);

    const processor = createCameraFrameProcessor(createMockCameraView());
    processor.resetForSession();
    expect(created.every((c) => c.width === 0 && c.height === 0)).toBe(true);
  });
});
