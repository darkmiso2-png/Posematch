/* global document, window */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { computeAspectCrop } from "../src/core/aspectCropLogic.js";
import {
  applyMonochromeGhostSilhouette,
  buildCutoutCacheKey,
  featherAlphaMask
} from "../src/core/cutoutMaskLogic.js";
import {
  computeActiveFrameCanvasRect,
  computeObjectContainRect,
  computeVisibleCanvasRect,
  mapLandmarksToContainRect
} from "../src/core/overlayGeometryLogic.js";
import {
  OVERLAY_TRANSFORM_ORIGIN_X,
  OVERLAY_TRANSFORM_ORIGIN_Y,
  buildPhotoOverlayTransformCss,
  resolveEffectiveMirrorRef,
  transformReferenceLandmarks,
  transformTargetPointsPx
} from "../src/core/overlayTransformLogic.js";
import { shouldMirrorReferencePreview } from "../src/core/cameraMirrorLogic.js";
import { createSmoothingState } from "../src/core/poseAlignment.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { createCameraPhotoOverlay } from "../src/ui/cameraPhotoOverlay.js";
import {
  GHOST_PEAK_ALPHA,
  clearGhostSilhouetteCache,
  computeGhostLayerAlpha,
  drawGhostSilhouette
} from "../src/ui/ghostSilhouetteRenderer.js";
import { drawStageOverlay } from "../src/ui/overlayRenderer.js";
import { createCameraGuidesOverlay } from "../src/ui/screens/cameraGuidesOverlay.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

function makeMockCtx(withDrawImage = true) {
  /** @type {Array<{ globalAlpha: number, x: number, y: number }>} */
  const drawImages = [];
  /** @type {Array<{ x: number, y: number }>} */
  const arcPts = [];
  /** @type {number[]} */
  const fillAlphas = [];
  let currentAlpha = 1;
  const noop = vi.fn();
  const ctx = {
    lineCap: "butt",
    lineJoin: "miter",
    lineWidth: 1,
    strokeStyle: "",
    fillStyle: "",
    shadowColor: "",
    shadowBlur: 0,
    filter: "none",
    globalCompositeOperation: "source-over",
    get globalAlpha() {
      return currentAlpha;
    },
    set globalAlpha(v) {
      currentAlpha = v;
    },
    clearRect: noop,
    fillRect: noop,
    save: noop,
    restore: vi.fn(() => (currentAlpha = 1)),
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    rect: noop,
    clip: noop,
    stroke: noop,
    arc: vi.fn((x, y) => arcPts.push({ x, y })),
    ellipse: vi.fn((x, y) => arcPts.push({ x, y })),
    fill: vi.fn(() => fillAlphas.push(currentAlpha))
  };
  if (withDrawImage) {
    /** @type {any} */ (ctx).drawImage = vi.fn((_img, x, y) =>
      drawImages.push({ globalAlpha: currentAlpha, x, y })
    );
  }
  return { ctx: /** @type {any} */ (ctx), drawImages, arcPts, fillAlphas };
}

function makeTargetPts(w = 400, h = 600) {
  return mapLandmarksToContainRect(createDefaultSkeleton(), { x: 0, y: 0, width: w, height: h });
}

describe("FT-12: Linear Ghost opacity, offscreen feathering, LRU cache & raster cutout", () => {
  afterEach(() => {
    clearGhostSilhouetteCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("computes strictly linear alpha curve without threshold jump and caps at GHOST_PEAK_ALPHA", () => {
    expect(GHOST_PEAK_ALPHA).toBe(0.54);
    expect(computeGhostLayerAlpha(0)).toBe(0);
    expect(computeGhostLayerAlpha(-15)).toBe(0);
    expect(computeGhostLayerAlpha(3)).toBeCloseTo(0.03 * 0.54, 6);
    expect(computeGhostLayerAlpha(7)).toBeCloseTo(0.07 * 0.54, 6);
    expect(computeGhostLayerAlpha(14)).toBeCloseTo(0.14 * 0.54, 6);
    expect(computeGhostLayerAlpha(90)).toBeCloseTo(0.9 * 0.54, 6);
    expect(computeGhostLayerAlpha(100)).toBeCloseTo(0.54, 6);
    expect(computeGhostLayerAlpha(160)).toBeCloseTo(0.54, 6);
    expect(computeGhostLayerAlpha(3, 1)).toBeCloseTo(0.03, 6);
    expect(computeGhostLayerAlpha(100, 1)).toBe(1);
  });

  it("uses bounded LRU offscreen canvas cache (max 8) with 1.25px feathering and zero-leak clear", () => {
    const created = [];
    class MockOffscreenCanvas {
      /** @param {number} w @param {number} h */
      constructor(w, h) {
        this.width = w;
        this.height = h;
        /** @type {string[]} */
        this.filters = [];
        created.push(this);
        const self = this;
        const base = makeMockCtx(true).ctx;
        let f = "none";
        Object.defineProperty(base, "filter", {
          get: () => f,
          set: (val) => ((f = String(val)), f !== "none" && self.filters.push(f))
        });
        this._ctx = base;
      }
      getContext() {
        return this._ctx;
      }
    }
    vi.stubGlobal("OffscreenCanvas", MockOffscreenCanvas);

    const target = makeMockCtx(true);
    const pts = makeTargetPts(400, 600);

    drawGhostSilhouette(target.ctx, { width: 400, height: 600, targetPts: pts, overlayOpacity: 0 });
    expect(target.drawImages).toHaveLength(0);
    expect(created).toHaveLength(0);

    for (let i = 0; i < 10; i++) {
      drawGhostSilhouette(target.ctx, {
        width: 400,
        height: 600,
        targetPts: pts,
        overlayOpacity: 50,
        cacheKey: `pose-${i}`
      });
    }
    const entries = created.filter((c) => c.filters.length > 0);
    expect(entries).toHaveLength(8);
    expect(entries[0].filters).toContain("blur(1.25px)");
    expect(entries[0].filters.length).toBeGreaterThanOrEqual(2);
    expect(entries[0].width).toBe(400);
    expect(entries[7].width).toBe(400);
    expect(target.drawImages).toHaveLength(10);
    expect(target.drawImages[0].globalAlpha).toBeCloseTo(0.27, 5);

    const countBeforeHit = created.length;
    drawGhostSilhouette(target.ctx, {
      width: 400,
      height: 600,
      targetPts: pts,
      overlayOpacity: 100,
      cacheKey: "pose-9"
    });
    expect(created.length).toBe(countBeforeHit);
    expect(target.drawImages.at(-1)?.globalAlpha).toBeCloseTo(0.54, 5);

    clearGhostSilhouetteCache();
    expect(created.every((c) => c.width === 0 && c.height === 0)).toBe(true);
  });

  it("falls back safely without OffscreenCanvas / ctx.filter and supports excludedJoints", () => {
    const target = makeMockCtx(false);
    const pts = makeTargetPts(400, 600);
    drawGhostSilhouette(target.ctx, {
      width: 400,
      height: 600,
      targetPts: pts,
      overlayOpacity: 100,
      excludedJoints: new Set([25, 26, 27, 28]),
      dimmedAlpha: 0.25
    });
    expect(target.fillAlphas.length).toBeGreaterThan(2);
    expect(target.fillAlphas).toContain(0.54);
    expect(target.fillAlphas.some((a) => Math.abs(a - 0.54 * 0.25) < 1e-6)).toBe(true);
  });

  it("feathers alpha mask, lowers raster ghost peak density, bumps key g3_ and enforces linear DOM opacity", async () => {
    const raw = new Uint8ClampedArray(49);
    raw[24] = 255; // center (3,3) of 7x7
    const feathered = featherAlphaMask(raw, 7, 7, 1.25);
    expect(feathered[24]).toBeLessThan(255);
    expect(feathered[23]).toBeGreaterThan(0);
    expect(feathered[0]).toBe(0);
    const solid = new Uint8ClampedArray(49).fill(255);
    expect(featherAlphaMask(solid, 7, 7, 1.25)[24]).toBe(255);

    const px = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]);
    applyMonochromeGhostSilhouette(px, new Uint8ClampedArray([255, 180]));
    expect(px[3]).toBe(Math.round(255 * 0.48));
    expect(px[7]).toBe(Math.round(180 * 0.62));
    expect(buildCutoutCacheKey("p1", "./a.jpg")).toContain("::g3_");

    installPosesMinimalDom();
    const box = document.createElement("div");
    const canvas = document.createElement("canvas");
    box.appendChild(canvas);
    const overlay = createCameraPhotoOverlay(box, canvas, {
      getCutoutUrl: async () => "blob:ghost-cutout-linear"
    });
    const ref = /** @type {any} */ ({ id: "p-lin", photoUrl: "./assets/images/a.jpg" });
    for (const pct of [0, 3, 7, 14, 90, 100]) {
      overlay.sync({
        ref,
        overlayStyle: "ghost",
        overlayOpacity: pct,
        mirrorRef: false,
        effectiveCameraMirror: false,
        hasCameraError: false
      });
      await new Promise((r) => setTimeout(r, 0));
      expect(Number(overlay.el.style.opacity)).toBeCloseTo(pct / 100, 6);
    }

    const overlaysCss = readFileSync("styles/cameraOverlays.css", "utf8");
    const styleCss = readFileSync("styles/cameraStyleOverlay.css", "utf8");
    expect(overlaysCss).not.toMatch(/backdrop-filter|filter\s*:/i);
    expect(styleCss).not.toMatch(/\.is-ghost-cutout[^{]*\{[^}]*filter\s*:/s);
  });
});

describe("FT-14: Unified coordinate system across Photo, Skeleton, Ghost & Outline", () => {
  it("aligns head and shoulders at scale=1.5 with flipped=true across 4:3, 16:9, 1:1 & full without head clipping", () => {
    expect(OVERLAY_TRANSFORM_ORIGIN_X).toBe(0.5);
    expect(OVERLAY_TRANSFORM_ORIGIN_Y).toBe(0.25);

    const overlaysCss = readFileSync("styles/cameraOverlays.css", "utf8");
    expect(overlaysCss).toContain("transform-origin: 50% 25%;");

    const ref = createDefaultSkeleton();
    const refAspect = 896 / 1200;
    const stageW = 390;
    const stageH = 844;
    const canvasW = 720;
    const canvasH = 1280;
    const transform = { offsetX: 18, offsetY: 12, scale: 1.5, flipX: true };

    for (const aspectRatio of /** @type {const} */ (["4:3", "16:9", "1:1", "full"])) {
      for (const camMirror of [false, true]) {
        const effMirrorRef = resolveEffectiveMirrorRef(false, transform.flipX);
        const effRefLms = transformReferenceLandmarks(ref, effMirrorRef);

        const m = makeMockCtx(true);
        drawStageOverlay(
          m.ctx,
          canvasW,
          canvasH,
          null,
          effRefLms,
          refAspect,
          false,
          createSmoothingState(),
          null,
          80,
          {
            overlayStyle: "skeleton",
            overlayOpacity: 80,
            overlayTransform: transform,
            effectiveCameraMirror: camMirror,
            stageWidth: stageW,
            stageHeight: stageH,
            aspectRatio
          }
        );

        const vis = computeVisibleCanvasRect(canvasW, canvasH, stageW, stageH);
        const ratioX = vis.width / stageW;
        const ratioY = vis.height / stageH;
        const frameRect = computeActiveFrameCanvasRect(
          canvasW,
          canvasH,
          stageW,
          stageH,
          aspectRatio
        );
        const containRect = computeObjectContainRect(frameRect, refAspect);
        const canvasPts = transformTargetPointsPx(
          mapLandmarksToContainRect(effRefLms, containRect),
          canvasW,
          canvasH,
          transform,
          camMirror,
          stageW,
          stageH,
          frameRect
        );

        // Convert canvas pts (applying #overlay-canvas CSS scaleX(-1) when camMirror=true) to stage px
        const toStageX = (cx) => {
          const rawStageX = (cx - vis.x) / ratioX;
          return camMirror ? stageW - rawStageX : rawStageX;
        };
        const toStageY = (cy) => (cy - vis.y) / ratioY;

        const crop = computeAspectCrop(stageW, stageH, aspectRatio);
        if (!crop) throw new Error("crop missing");
        const domContain = computeObjectContainRect(
          { x: crop.sx, y: crop.sy, width: crop.sw, height: crop.sh },
          refAspect
        );
        const mirroredImg = shouldMirrorReferencePreview(effMirrorRef, camMirror);
        const sign = mirroredImg ? -1 : 1;
        const ox = crop.sx + crop.sw * 0.5;
        const oy = crop.sy + crop.sh * 0.25;
        expect(buildPhotoOverlayTransformCss(transform, mirroredImg)).toBe(
          `translate(18px, 12px) scale(1.5) scaleX(${sign})`
        );

        for (const jointIdx of [0, 11, 12]) {
          const photoIdx = effMirrorRef
            ? jointIdx === 11
              ? 12
              : jointIdx === 12
                ? 11
                : jointIdx
            : jointIdx;
          const photoStageX =
            ox +
            (domContain.x + ref[photoIdx].x * domContain.width - ox) * transform.scale * sign +
            transform.offsetX;
          const photoStageY =
            oy +
            (domContain.y + ref[photoIdx].y * domContain.height - oy) * transform.scale +
            transform.offsetY;
          expect(toStageX(canvasPts[jointIdx].x)).toBeCloseTo(photoStageX, 3);
          expect(toStageY(canvasPts[jointIdx].y)).toBeCloseTo(photoStageY, 3);
        }

        // Verify zero top head clipping at scale=1.5 inside active frame
        expect(toStageY(canvasPts[0].y)).toBeGreaterThanOrEqual(crop.sy);
      }
    }
  });

  it("re-attaches ResizeObserver and window resize after cleanup() -> sync() cycle", () => {
    installPosesMinimalDom();
    /** @type {Array<() => void>} */
    const roCallbacks = [];
    const disconnectSpy = vi.fn();
    const observeSpy = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class MockResizeObserver {
        /** @param {() => void} cb */
        constructor(cb) {
          roCallbacks.push(cb);
        }
        observe = observeSpy;
        disconnect = disconnectSpy;
      }
    );

    let boxW = 390;
    let boxH = 844;
    const viewportBox = /** @type {any} */ (document.createElement("div"));
    viewportBox.getBoundingClientRect = () => ({ width: boxW, height: boxH });
    const photoOverlay = document.createElement("div");
    photoOverlay.id = "cam-photo-overlay";
    viewportBox.appendChild(photoOverlay);
    const video = /** @type {any} */ (document.createElement("video"));

    /** @type {Set<() => void>} */
    const winResizeListeners = new Set();
    /** @type {any} */ (window).addEventListener = (
      /** @type {string} */ ev,
      /** @type {any} */ fn
    ) => {
      if (ev === "resize") winResizeListeners.add(fn);
    };
    /** @type {any} */ (window).removeEventListener = (
      /** @type {string} */ ev,
      /** @type {any} */ fn
    ) => {
      if (ev === "resize") winResizeListeners.delete(fn);
    };

    const guides = createCameraGuidesOverlay({ viewportBox, video });
    expect(observeSpy).toHaveBeenCalledTimes(1);
    expect(winResizeListeners.size).toBe(1);

    guides.sync({
      grid: false,
      horizonLevel: false,
      aspectRatio: "4:3",
      hasCameraError: false,
      isCameraScreen: true
    });
    const firstTop = photoOverlay.style.top;

    guides.cleanup();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(winResizeListeners.size).toBe(0);

    // Re-entering camera via sync() re-attaches both ResizeObserver and window.resize
    guides.sync({
      grid: false,
      horizonLevel: false,
      aspectRatio: "4:3",
      hasCameraError: false,
      isCameraScreen: true
    });
    expect(observeSpy).toHaveBeenCalledTimes(2);
    expect(winResizeListeners.size).toBe(1);

    boxW = 390;
    boxH = 600;
    roCallbacks[roCallbacks.length - 1]();
    const afterRoTop = photoOverlay.style.top;
    expect(afterRoTop).not.toBe(firstTop);

    boxH = 720;
    for (const fn of winResizeListeners) fn();
    expect(photoOverlay.style.top).not.toBe(afterRoTop);

    guides.cleanup();
  });

  it("does not clear vector Ghost LRU cache on repeated hide() when photo overlay is already hidden", () => {
    installPosesMinimalDom();
    /** @type {any[]} */
    const created = [];
    vi.stubGlobal(
      "OffscreenCanvas",
      class MockOffscreenCanvas {
        /** @param {number} w @param {number} h */
        constructor(w, h) {
          this.width = w;
          this.height = h;
          created.push(this);
        }
        getContext() {
          return makeMockCtx(true).ctx;
        }
      }
    );

    const viewportBox = document.createElement("div");
    const canvas = document.createElement("canvas");
    viewportBox.appendChild(canvas);
    const overlay = createCameraPhotoOverlay(viewportBox, canvas);

    const pts = makeTargetPts(300, 400);
    const mock = makeMockCtx(true);
    drawGhostSilhouette(mock.ctx, { width: 300, height: 400, targetPts: pts, overlayOpacity: 60 });
    const createdAfterFirstDraw = created.length;

    // QR pose without photo in Ghost mode triggers sync() -> hide() repeatedly
    const qrPose = /** @type {any} */ ({ id: "qr-no-photo", name: "QR", imageDataUrl: "" });
    overlay.sync({
      ref: qrPose,
      overlayStyle: "ghost",
      overlayOpacity: 40,
      mirrorRef: false,
      effectiveCameraMirror: false,
      hasCameraError: false
    });
    // First sync changes activePoseId -> clears once; rebuild cache now
    drawGhostSilhouette(mock.ctx, { width: 300, height: 400, targetPts: pts, overlayOpacity: 40 });
    const afterRebuild = created.length;
    expect(afterRebuild).toBeGreaterThanOrEqual(createdAfterFirstDraw);

    // Repeated sync/hide on the same photo-less pose (e.g. opacity slider tick) keeps cache warm
    overlay.sync({
      ref: qrPose,
      overlayStyle: "ghost",
      overlayOpacity: 45,
      mirrorRef: false,
      effectiveCameraMirror: false,
      hasCameraError: false
    });
    overlay.hide();
    drawGhostSilhouette(mock.ctx, { width: 300, height: 400, targetPts: pts, overlayOpacity: 45 });
    expect(created.length).toBe(afterRebuild);
  });
});
