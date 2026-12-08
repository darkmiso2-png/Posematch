/* global document */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAnatomyValidator } from "../src/core/anatomyValidator.js";
import { createCameraFramePipeline } from "../src/core/cameraFramePipeline.js";
import { applyMonochromeGhostSilhouette } from "../src/core/cutoutMaskLogic.js";
import { createDefaultOverlayTransform } from "../src/core/overlayTransformLogic.js";
import { createSmoothingState } from "../src/core/poseAlignment.js";
import { cloneLandmarks, createDefaultSkeleton } from "../src/core/poseMath.js";
import { normalizeSettings } from "../src/core/settingsLogic.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import { getState, setActiveReference, updateSettings } from "../src/state/store.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";
import { createCameraPhotoOverlay } from "../src/ui/cameraPhotoOverlay.js";
import { drawStageOverlay } from "../src/ui/overlayRenderer.js";
import { buildInitialPresets } from "../src/ui/presetRenderer.js";
import { createCameraGuidesOverlay } from "../src/ui/screens/cameraGuidesOverlay.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {number} scale @param {number} [vis] */
function makeScaledPose(scale, vis = 1) {
  return cloneLandmarks(createDefaultSkeleton()).map((p) => ({
    ...p,
    x: 0.5 + (p.x - 0.5) * scale,
    y: 0.5 + (p.y - 0.5) * scale,
    visibility: (p.visibility ?? 1) > 0 ? vis : 0
  }));
}

function makeTrackingCtx() {
  /** @type {Array<{ x: number, y: number }>} */
  const arcPts = [];
  /** @type {Array<[number, number, number, number]>} */
  const clipRects = [];
  let clipCalls = 0;
  let fillCalls = 0;
  const noop = vi.fn();
  const ctx = {
    lineCap: "butt",
    lineJoin: "miter",
    lineWidth: 1,
    strokeStyle: "",
    fillStyle: "",
    shadowColor: "",
    shadowBlur: 0,
    globalAlpha: 1,
    clearRect: noop,
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    stroke: noop,
    rect: vi.fn((x, y, w, h) => clipRects.push([x, y, w, h])),
    clip: vi.fn(() => (clipCalls += 1)),
    arc: vi.fn((x, y) => arcPts.push({ x, y })),
    ellipse: vi.fn((x, y) => arcPts.push({ x, y })),
    fill: vi.fn(() => (fillCalls += 1))
  };
  return {
    ctx: /** @type {any} */ (ctx),
    arcPts,
    clipRects,
    getClipCalls: () => clipCalls,
    getFillCalls: () => fillCalls
  };
}

describe("BUG-18: Skeleton & Outline strictly match Photo object-contain rect", () => {
  it("maps skeleton landmarks onto exact object-contain rect of uploaded photo inside active crop", () => {
    const ref = createDefaultSkeleton();
    const m = makeTrackingCtx();
    // 640x480 canvas in 400x800 stage -> visW=240, visH=480, visX=200; 1:1 crop -> x=200,y=120,w=240,h=240
    // Photo aspect=0.5 -> contain rect: x=260, y=120, w=120, h=240
    drawStageOverlay(m.ctx, 640, 480, null, ref, 0.5, true, createSmoothingState(), null, 80, {
      overlayStyle: "skeleton",
      overlayOpacity: 80,
      stageWidth: 400,
      stageHeight: 800,
      aspectRatio: "1:1"
    });
    expect(m.arcPts[0].x).toBeCloseTo(260 + ref[0].x * 120, 1);
    expect(m.arcPts[0].y).toBeCloseTo(120 + ref[0].y * 240, 1);
  });

  it("uses object-fit: contain and center center for photo overlay & matches preset photo aspect", () => {
    const css = readFileSync("styles/cameraStyleOverlay.css", "utf8");
    const i = css.indexOf(".cam-photo-overlay-img {");
    const imgBlock = css.slice(i, css.indexOf("}", i));
    expect(imgBlock).toContain("object-fit: contain;");
    expect(imgBlock).toContain("object-position: center center;");

    installPosesMinimalDom();
    try {
      const box = document.createElement("div");
      const canvas = document.createElement("canvas");
      box.appendChild(canvas);
      const ov = createCameraPhotoOverlay(box, canvas);
      const presets = buildInitialPresets();
      expect(presets[0].aspect).toBeCloseTo(896 / 1200, 3);
      ov.sync({
        ref: presets[0],
        overlayStyle: "photo",
        overlayOpacity: 70,
        mirrorRef: false,
        effectiveCameraMirror: false,
        hasCameraError: false
      });
      expect(ov.img.style.objectPosition).toBe("center center");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("BUG-35: Ghost mode renders soft monochrome silhouette without colored photo", () => {
  it("strips photo colors and background into monochrome translucent silhouette", () => {
    const pixels = new Uint8ClampedArray([255, 20, 10, 255, 30, 220, 40, 255, 10, 40, 255, 255]);
    const alpha = new Uint8ClampedArray([0, 255, 180]);
    applyMonochromeGhostSilhouette(pixels, alpha);
    expect([pixels[0], pixels[1], pixels[2], pixels[3]]).toEqual([0, 0, 0, 0]);
    expect(pixels[4]).toBeGreaterThanOrEqual(220);
    expect(Math.abs(pixels[4] - pixels[6])).toBeLessThanOrEqual(20);
    expect(pixels[7]).toBeGreaterThan(0);
    expect(pixels[7]).toBeLessThan(255);
    expect(pixels[11]).toBeGreaterThan(0);

    const css = readFileSync("styles/cameraStyleOverlay.css", "utf8");
    const fb = css.indexOf(".cam-photo-overlay.is-ghost-fallback .cam-photo-overlay-img");
    expect(css.slice(fb, css.indexOf("}", fb))).toContain("opacity: 0;");
    const cut = css.indexOf(".cam-photo-overlay.is-ghost-cutout .cam-photo-overlay-img");
    expect(css.slice(cut, css.indexOf("}", cut))).not.toMatch(/filter\s*:/i);
  });

  it("draws filled soft monochrome ghost silhouette on canvas until cutout is ready", () => {
    const ref = createDefaultSkeleton();
    const sm = createSmoothingState();
    const mFallback = makeTrackingCtx();
    drawStageOverlay(mFallback.ctx, 400, 600, null, ref, 0.75, true, sm, null, 80, {
      overlayStyle: "ghost",
      overlayOpacity: 70,
      hasPhotoLayer: true,
      hasGhostCutout: false
    });
    expect(mFallback.getFillCalls()).toBeGreaterThan(0);

    const mReady = makeTrackingCtx();
    drawStageOverlay(mReady.ctx, 400, 600, null, ref, 0.75, true, sm, null, 80, {
      overlayStyle: "ghost",
      overlayOpacity: 70,
      hasPhotoLayer: true,
      hasGhostCutout: true
    });
    expect(mReady.getFillCalls()).toBe(0);
  });
});

describe("BUG-36: Strict clip-rect for all overlay modes & no scale jumps on detection", () => {
  it("clips canvas overlays to active aspect frame even with Adjust zoom/pan", () => {
    const ref = createDefaultSkeleton();
    const m = makeTrackingCtx();
    drawStageOverlay(m.ctx, 640, 480, null, ref, 0.75, true, createSmoothingState(), null, 80, {
      overlayStyle: "outline",
      overlayOpacity: 80,
      stageWidth: 400,
      stageHeight: 800,
      aspectRatio: "1:1",
      overlayTransform: { offsetX: 80, offsetY: -80, scale: 1.5, flipX: false }
    });
    expect(m.getClipCalls()).toBe(1);
    expect(m.clipRects[0]).toEqual([200, 120, 240, 240]);
  });

  it("syncs #cam-photo-overlay bounds to active aspect crop box in cameraGuidesOverlay", () => {
    installPosesMinimalDom();
    try {
      const box = document.createElement("div");
      box.getBoundingClientRect = () =>
        /** @type {any} */ ({ width: 390, height: 844, top: 0, left: 0, right: 390, bottom: 844 });
      const canvas = document.createElement("canvas");
      box.appendChild(canvas);
      const photoOv = createCameraPhotoOverlay(box, canvas);
      const guides = createCameraGuidesOverlay({
        viewportBox: box,
        video: document.createElement("video")
      });

      guides.sync({
        grid: true,
        horizonLevel: false,
        aspectRatio: "1:1",
        hasCameraError: false,
        isCameraScreen: true
      });
      const grid = /** @type {HTMLElement} */ (box.querySelector(".cam-grid"));
      expect(photoOv.el.style.top).toBe(grid.style.top);
      expect(photoOv.el.style.height).toBe(grid.style.height);
      expect(photoOv.el.style.left).toBe(grid.style.left);
      expect(photoOv.el.style.width).toBe(grid.style.width);
      guides.cleanup();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps skeleton scale stable without jumping when a small user pose appears", () => {
    const ref = createDefaultSkeleton();
    const sm = createSmoothingState();
    const mWait = makeTrackingCtx();
    const mDet = makeTrackingCtx();
    const opts = {
      overlayStyle: /** @type {const} */ ("skeleton"),
      overlayOpacity: 80,
      stageWidth: 400,
      stageHeight: 800,
      aspectRatio: /** @type {const} */ ("4:3")
    };
    drawStageOverlay(mWait.ctx, 400, 800, null, ref, 0.75, true, sm, null, 80, opts);
    drawStageOverlay(
      mDet.ctx,
      400,
      800,
      makeScaledPose(0.25, 0.9),
      ref,
      0.75,
      true,
      sm,
      null,
      80,
      opts
    );
    expect(mDet.arcPts[0].x).toBeCloseTo(mWait.arcPts[0].x, 1);
    expect(mDet.arcPts[0].y).toBeCloseTo(mWait.arcPts[0].y, 1);
  });
});

describe("BUG-05: Strict false-positive rejection & parktronic presence debounce", () => {
  afterEach(() => vi.restoreAllMocks());

  it("rejects micro-skeletons (tiny bbox/scale) and low-visibility phantom detections", () => {
    const validator = createAnatomyValidator();
    const microRes = validator.validate(makeScaledPose(0.15, 0.95), 100, 1);
    expect(microRes.valid).toBe(false);
    expect(microRes.reasons).toContain("degenerate_scale");

    const lowVisRes = validator.validate(makeScaledPose(1.0, 0.42), 200, 1);
    expect(lowVisRes.valid).toBe(false);
    expect(lowVisRes.reasons).toContain("degenerate_scale");
  });

  it("debounces parktronic proximity pings against 1-2 frame false flickers", () => {
    const st = getState();
    const savedRef = st.activeReference;
    setActiveReference(st.presets[0]);
    updateSettings({ parktronic: true, audioFxEnabled: true });

    const validPose = makeScaledPose(1.0, 0.95);
    /** @type {import("../src/core/types.js").JointPoint[][]} */
    let cands = [];
    vi.spyOn(mediapipeService, "detectPosesOnVideo").mockImplementation(() => cands);
    const pingSpy = vi.spyOn(AudioFX, "proximityPing").mockImplementation(() => {});

    const ctx = makeTrackingCtx().ctx;
    const video = { videoWidth: 640, videoHeight: 480, readyState: 4, currentTime: 0 };
    const overlayCanvas = { width: 640, height: 480, getContext: () => ctx };
    const processor = createCameraFrameProcessor(
      /** @type {any} */ ({
        video,
        overlayCanvas,
        updateHud: vi.fn(),
        triggerFlash: vi.fn(),
        notifyMissingRuVoice: vi.fn()
      })
    );

    for (let i = 1; i <= 2; i++) {
      video.currentTime = i;
      cands = [validPose];
      processor.processFrame(33, i * 33, true, true);
    }
    expect(pingSpy).not.toHaveBeenCalled();

    video.currentTime = 3;
    cands = [];
    processor.processFrame(33, 99, true, true);
    video.currentTime = 4;
    cands = [validPose];
    processor.processFrame(33, 132, true, true);
    expect(pingSpy).not.toHaveBeenCalled();

    for (let i = 5; i <= 12; i++) {
      video.currentTime = i;
      cands = [validPose];
      processor.processFrame(40, i * 40, true, true);
    }
    expect(pingSpy).toHaveBeenCalled();
    if (savedRef) setActiveReference(savedRef);
  });

  it("raises VIDEO confidence thresholds in mediapipeService and gates first-frame proximity", () => {
    const src = readFileSync("src/services/mediapipeService.js", "utf8");
    expect(src).toMatch(/VIDEO_POSE_DETECTION_CONFIDENCE\s*=\s*0\.[67]/);
    expect(src).toMatch(/VIDEO_POSE_PRESENCE_CONFIDENCE\s*=\s*0\.[67]/);
    const pipeline = createCameraFramePipeline();
    const res = pipeline.evaluateFrame({
      ref: {
        id: "r1",
        name: "Test",
        source: "preset",
        category: "fullbody",
        imageDataUrl: "",
        aspect: 0.75,
        landmarks: createDefaultSkeleton(),
        autoLandmarks: createDefaultSkeleton(),
        autoDetected: true,
        createdAt: 1
      },
      userLandmarks: makeScaledPose(1, 0.95),
      userWorldLandmarks: null,
      videoAspect: 0.75,
      mirrorCamera: false,
      dtMs: 33,
      timestamp: 100,
      streamReady: true,
      isTimerRunning: false,
      settings: normalizeSettings(null),
      overlayTransform: createDefaultOverlayTransform(),
      runtime: {
        mpStatus: "gpu",
        mpMessage: "",
        cameraReady: true,
        cameraError: null,
        isRecordingPose: false,
        countdownSec: 0,
        holdMs: 0,
        shutterCooldownMs: 0
      }
    });
    expect(res.shouldPingProximity).toBe(false);
  });
});
