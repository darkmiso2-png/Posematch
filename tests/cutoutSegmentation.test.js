/* global Blob, document, Event */
import { describe, expect, it, vi } from "vitest";
import {
  buildCutoutCacheKey,
  buildSoftAlphaMask,
  computeCutoutTargetSize,
  computeMaskCoverage,
  smoothstep
} from "../src/core/cutoutMaskLogic.js";
import { createCutoutCacheService } from "../src/services/cutoutCacheService.js";
import { createCameraPhotoOverlay } from "../src/ui/cameraPhotoOverlay.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const mockForVisionTasks = vi.fn();
const mockCreateFromOptions = vi.fn();

vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: {
    forVisionTasks: (...args) => mockForVisionTasks(...args)
  },
  PoseLandmarker: {
    createFromOptions: (...args) => mockCreateFromOptions(...args)
  }
}));

const flushMicrotasks = () => new Promise((r) => setTimeout(r, 0));

describe("cutoutMaskLogic (0.5b)", () => {
  it("computes smoothstep without NaN and clamps to [0..1]", () => {
    expect(smoothstep(0.32, 0.68, 0.1)).toBe(0);
    expect(smoothstep(0.32, 0.68, 0.9)).toBe(1);
    expect(smoothstep(0.32, 0.68, 0.5)).toBeCloseTo(0.5, 4);
    expect(smoothstep(0.32, 0.68, Number.NaN)).toBe(0);
  });

  it("resizes confidence mask bilinearly and rejects empty/tiny masks", () => {
    const tiny = new Float32Array(100);
    tiny[0] = 1;
    expect(computeMaskCoverage(tiny)).toBe(0.01);
    expect(buildSoftAlphaMask(tiny, 10, 10, 20, 20)).toBeNull();

    const mask = new Float32Array([0, 1, Number.NaN, 1]);
    const res = buildSoftAlphaMask(mask, 2, 2, 4, 4);
    expect(res).not.toBeNull();
    expect(res?.alpha.length).toBe(16);
    expect(res?.alpha.every((v) => Number.isFinite(v) && v >= 0 && v <= 255)).toBe(true);
    expect(Math.max(...(res?.alpha || []))).toBe(255);
    expect(Math.min(...(res?.alpha || []))).toBe(0);
  });

  it("caps target dimensions and builds deterministic cache keys", () => {
    expect(computeCutoutTargetSize(1920, 1080, 960)).toEqual({ width: 960, height: 540 });
    expect(computeCutoutTargetSize(480, 640, 960)).toEqual({ width: 480, height: 640 });
    const k1 = buildCutoutCacheKey("pose-1", "./assets/images/a.jpg");
    const k2 = buildCutoutCacheKey("pose-1", "./assets/images/b.jpg");
    expect(k1).not.toBe(k2);
    expect(k1.startsWith("pose-1::")).toBe(true);
  });
});

describe("mediapipeService cutout segmentation isolation (0.5b)", () => {
  it("keeps VIDEO mode outputSegmentationMasks:false, reuses FilesetResolver and always closes masks", async () => {
    vi.resetModules();
    mockForVisionTasks.mockReset().mockResolvedValue({ wasm: true });

    const closeMask1 = vi.fn();
    const closeMask2 = vi.fn();
    const closeRes = vi.fn();
    const segDetect = vi.fn().mockReturnValue({
      segmentationMasks: [
        {
          width: 2,
          height: 2,
          getAsFloat32Array: () => new Float32Array([1, 1, 0, 0]),
          close: closeMask1
        },
        { width: 2, height: 2, getAsFloat32Array: () => new Float32Array(4), close: closeMask2 }
      ],
      close: closeRes
    });

    mockCreateFromOptions.mockReset().mockImplementation(async (_v, opts) => {
      if (opts.runningMode === "VIDEO") return { detectForVideo: vi.fn() };
      return { detect: segDetect };
    });

    const mp = await import("../src/services/mediapipeService.js");
    await mp.initPoseLandmarker(() => {});
    const mask = await mp.segmentPersonMaskOnImage(/** @type {any} */ ({}));

    expect(mockForVisionTasks).toHaveBeenCalledTimes(1);
    const videoOpts = mockCreateFromOptions.mock.calls[0][1];
    const segOpts = mockCreateFromOptions.mock.calls[1][1];
    expect(videoOpts.runningMode).toBe("VIDEO");
    expect(videoOpts.outputSegmentationMasks).toBe(false);
    expect(segOpts.runningMode).toBe("IMAGE");
    expect(segOpts.outputSegmentationMasks).toBe(true);
    expect(mask?.width).toBe(2);
    expect(mask?.coverage).toBe(0.5);
    expect(closeMask1).toHaveBeenCalledTimes(1);
    expect(closeMask2).toHaveBeenCalledTimes(1);
    expect(closeRes).toHaveBeenCalledTimes(1);

    const errClose = vi.fn();
    segDetect.mockReturnValueOnce({
      segmentationMasks: [
        {
          width: 2,
          height: 2,
          getAsFloat32Array: () => {
            throw new Error("wasm read fail");
          },
          close: errClose
        }
      ]
    });
    const failed = await mp.segmentPersonMaskOnImage(/** @type {any} */ ({}));
    expect(failed).toBeNull();
    expect(errClose).toHaveBeenCalledTimes(1);
  });
});

describe("cutoutCacheService (0.5b)", () => {
  it("deduplicates parallel inFlight requests and works without IndexedDB", async () => {
    /** @type {(b: Blob | null) => void} */
    let resolveBlob = () => {};
    const buildBlob = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveBlob = resolve;
        })
    );
    let seq = 0;
    const createObjectUrl = vi.fn(() => `blob:cutout-${++seq}`);
    const revokeObjectUrl = vi.fn();

    const cache = createCutoutCacheService({
      maxMemoryEntries: 2,
      buildBlob,
      createObjectUrl,
      revokeObjectUrl,
      idbFactory: null
    });

    const p1 = cache.getOrCreateCutoutUrl("pose-a", "./a.jpg");
    const p2 = cache.getOrCreateCutoutUrl("pose-a", "./a.jpg");
    await flushMicrotasks();
    resolveBlob(new Blob(["ok"], { type: "image/webp" }));
    const [u1, u2] = await Promise.all([p1, p2]);

    expect(buildBlob).toHaveBeenCalledTimes(1);
    expect(u1).toBe("blob:cutout-1");
    expect(u2).toBe("blob:cutout-1");

    buildBlob.mockResolvedValue(new Blob(["ok"], { type: "image/webp" }));
    await cache.getOrCreateCutoutUrl("pose-b", "./b.jpg");
    await cache.getOrCreateCutoutUrl("pose-c", "./c.jpg");
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:cutout-1");

    cache.invalidateCutout("pose-b");
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:cutout-2");
  });

  it("discards stale Blob and never leaks ObjectURL when invalidated mid-flight", async () => {
    /** @type {(b: Blob | null) => void} */
    let resolveBlob = () => {};
    const buildBlob = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveBlob = resolve;
        })
    );
    const createObjectUrl = vi.fn(() => "blob:never-created");
    const revokeObjectUrl = vi.fn();

    const cache = createCutoutCacheService({
      buildBlob,
      createObjectUrl,
      revokeObjectUrl,
      idbFactory: null
    });

    const pending = cache.getOrCreateCutoutUrl("pose-del", "./del.jpg");
    await flushMicrotasks();
    cache.invalidateCutout("pose-del");
    resolveBlob(new Blob(["stale"], { type: "image/webp" }));

    expect(await pending).toBeNull();
    expect(createObjectUrl).not.toHaveBeenCalled();
  });
});

describe("cameraPhotoOverlay ghost cutout & race guards (0.5b)", () => {
  const poseA = /** @type {any} */ ({ id: "pose-a", photoUrl: "./assets/images/pose-a.jpg" });
  const poseB = /** @type {any} */ ({ id: "pose-b", photoUrl: "./assets/images/pose-b.jpg" });

  it("upgrades fallback -> cutout without flicker on opacity/mirror updates", async () => {
    installPosesMinimalDom();
    try {
      /** @type {(u: string | null) => void} */
      let resolveCutout = () => {};
      const getCutoutUrl = vi.fn(
        () =>
          new Promise((resolve) => {
            resolveCutout = resolve;
          })
      );
      const box = document.createElement("div");
      const canvas = document.createElement("canvas");
      box.appendChild(canvas);

      const overlay = createCameraPhotoOverlay(box, canvas, { getCutoutUrl });
      overlay.sync({
        ref: poseA,
        overlayStyle: "ghost",
        overlayOpacity: 70,
        mirrorRef: true,
        effectiveCameraMirror: false,
        hasCameraError: false
      });
      expect(overlay.el.classList.contains("is-ghost-fallback")).toBe(true);
      expect(overlay.el.classList.contains("is-ghost-cutout")).toBe(false);
      expect(overlay.img.classList.contains("is-mirrored")).toBe(true);

      resolveCutout("blob:pose-a-cutout");
      await flushMicrotasks();

      expect(overlay.el.classList.contains("is-ghost-cutout")).toBe(true);
      expect(overlay.el.classList.contains("is-ghost-fallback")).toBe(false);
      expect(overlay.img.src).toBe("blob:pose-a-cutout");

      overlay.sync({
        ref: poseA,
        overlayStyle: "ghost",
        overlayOpacity: 45,
        mirrorRef: false,
        effectiveCameraMirror: false,
        hasCameraError: false
      });
      expect(getCutoutUrl).toHaveBeenCalledTimes(1);
      expect(overlay.el.classList.contains("is-ghost-cutout")).toBe(true);
      expect(overlay.el.style.opacity).toBe("0.45");
      expect(overlay.img.classList.contains("is-mirrored")).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("ignores stale cutout after pose/style change or hide() and handles cutout vs photo errors", async () => {
    installPosesMinimalDom();
    try {
      /** @type {((u: string | null) => void)[]} */
      const resolvers = [];
      const getCutoutUrl = vi.fn(() => new Promise((resolve) => resolvers.push(resolve)));
      const onPhotoError = vi.fn();
      const box = document.createElement("div");
      const canvas = document.createElement("canvas");
      box.appendChild(canvas);

      const overlay = createCameraPhotoOverlay(box, canvas, { getCutoutUrl, onPhotoError });
      const base = {
        overlayStyle: /** @type {const} */ ("ghost"),
        overlayOpacity: 62,
        mirrorRef: false,
        effectiveCameraMirror: false,
        hasCameraError: false
      };

      overlay.sync({ ...base, ref: poseA });
      overlay.sync({ ...base, ref: poseB });
      resolvers[0]("blob:stale-pose-a");
      await flushMicrotasks();
      expect(overlay.img.src).toBe(poseB.photoUrl);
      expect(overlay.el.classList.contains("is-ghost-fallback")).toBe(true);

      resolvers[1]("blob:bad-cutout-b");
      await flushMicrotasks();
      expect(overlay.el.classList.contains("is-ghost-cutout")).toBe(true);
      overlay.img.dispatchEvent(new Event("error"));
      expect(overlay.el.classList.contains("is-ghost-fallback")).toBe(true);
      expect(overlay.img.src).toBe(poseB.photoUrl);
      expect(onPhotoError).not.toHaveBeenCalled();

      overlay.img.dispatchEvent(new Event("error"));
      expect(overlay.hasActivePhoto()).toBe(false);
      expect(onPhotoError).toHaveBeenCalledTimes(1);

      overlay.sync({ ...base, ref: poseA });
      overlay.hide();
      resolvers[2]?.("blob:late-after-hide");
      await flushMicrotasks();
      expect(overlay.hasActivePhoto()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
