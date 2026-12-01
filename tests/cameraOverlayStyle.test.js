/* global document, Event */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSmoothingState } from "../src/core/poseAlignment.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { normalizeSettings } from "../src/core/settingsLogic.js";
import {
  clearActivePose,
  getState,
  navigateTo,
  setActiveReference,
  startPoseQueue,
  updateRuntime,
  updateSettings
} from "../src/state/store.js";
import { drawStageOverlay } from "../src/ui/overlayRenderer.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { createToastController } from "../src/ui/toastController.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {Partial<import("../src/core/types.js").PoseReference>} [overrides] */
function makeRef(overrides = {}) {
  const skel = createDefaultSkeleton();
  return {
    id: "pose-stand-test",
    name: "Стоя прямо",
    source: /** @type {const} */ ("preset"),
    category: /** @type {const} */ ("fullbody"),
    imageDataUrl: "",
    photoUrl: "./assets/images/pose-stand-straight.jpg",
    photoPosition: "center 18%",
    aspect: 0.75,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1000,
    ...overrides
  };
}

function makeMockCtx() {
  /** @type {string[]} */
  const strokes = [];
  /** @type {number[]} */
  const alphas = [];
  let fills = 0;
  let cleared = 0;
  let currentAlpha = 1;
  let currentStroke = "";
  const ctx = {
    lineCap: "butt",
    lineJoin: "miter",
    lineWidth: 1,
    shadowColor: "",
    shadowBlur: 0,
    fillStyle: "",
    get strokeStyle() {
      return currentStroke;
    },
    set strokeStyle(v) {
      currentStroke = String(v);
    },
    get globalAlpha() {
      return currentAlpha;
    },
    set globalAlpha(v) {
      currentAlpha = v;
      alphas.push(v);
    },
    clearRect: vi.fn(() => (cleared += 1)),
    save: vi.fn(),
    restore: vi.fn(() => (currentAlpha = 1)),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(() => (fills += 1)),
    stroke: vi.fn(() => strokes.push(currentStroke))
  };
  return {
    ctx: /** @type {unknown} */ (ctx),
    strokes,
    alphas,
    getFills: () => fills,
    getCleared: () => cleared
  };
}

describe("0.5a: OverlayStyle settings, Вид → Стиль dock & renderers", () => {
  /** @type {HTMLElement} */
  let root;
  let onDockOpenChange = vi.fn();

  beforeEach(() => {
    installPosesMinimalDom();
    root = document.createElement("section");
    onDockOpenChange = vi.fn();
    navigateTo("camera");
    setActiveReference(makeRef());
    updateSettings({
      captureMode: "auto",
      autoThreshold: 80,
      overlayStyle: "skeleton",
      overlayOpacity: 62,
      mirrorRef: false,
      mirrorFrontCamera: true
    });
    updateRuntime({ cameraReady: true, cameraError: null, isRecordingPose: false });
  });

  it("normalizes overlayStyle & overlayOpacity including legacy localStorage and 0 opacity", () => {
    const legacy = normalizeSettings({ autoCapture: true, threshold: 85 });
    expect(legacy.overlayStyle).toBe("skeleton");
    expect(legacy.overlayOpacity).toBe(62);

    const zero = normalizeSettings({ overlayStyle: "outline", overlayOpacity: 0 });
    expect(zero.overlayStyle).toBe("outline");
    expect(zero.overlayOpacity).toBe(0);

    const clamped = normalizeSettings({ overlayStyle: "invalid", overlayOpacity: 180 });
    expect(clamped.overlayStyle).toBe("skeleton");
    expect(clamped.overlayOpacity).toBe(100);
  });

  it("switches Режим <-> Вид without double panes, exits Focus Mode, hides Вид in free/error & emits 0 toasts", () => {
    const toastRoot = document.createElement("div");
    const toast = createToastController(toastRoot);
    const toastSpy = vi.spyOn(toast, "show");

    const view = createCameraScreen(root, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: vi.fn(),
      onCancelRecordPose: vi.fn(),
      onDockOpenChange
    });
    view.render(getState());
    view.setFocusMode(true);
    expect(view.isFocusMode()).toBe(true);

    const btnView = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-morph-view"));
    const btnMode = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-morph-mode"));
    const paneView = /** @type {HTMLElement} */ (root.querySelector("#morph-pane-view"));
    const paneMode = /** @type {HTMLElement} */ (root.querySelector("#morph-pane-mode"));

    btnView.click();
    expect(paneView.classList.contains("is-active")).toBe(true);
    expect(paneMode.classList.contains("is-active")).toBe(false);
    expect(onDockOpenChange).toHaveBeenLastCalledWith(true);
    expect(view.isFocusMode()).toBe(false);

    btnMode.click();
    expect(paneMode.classList.contains("is-active")).toBe(true);
    expect(paneView.classList.contains("is-active")).toBe(false);

    btnView.click();
    const outlineBtn = /** @type {HTMLButtonElement} */ (
      root.querySelector('[data-overlay-style="outline"]')
    );
    outlineBtn.click();
    view.render(getState());
    expect(getState().settings.overlayStyle).toBe("outline");

    const opacitySlider = /** @type {HTMLInputElement} */ (
      root.querySelector("#dock-opacity-slider")
    );
    opacitySlider.value = "40";
    opacitySlider.dispatchEvent(new Event("input"));
    view.render(getState());
    expect(getState().settings.overlayOpacity).toBe(40);
    expect(toastSpy).not.toHaveBeenCalled();

    updateRuntime({ cameraError: "Нет доступа" });
    view.render(getState());
    expect(paneView.classList.contains("is-active")).toBe(false);
    expect(onDockOpenChange).toHaveBeenLastCalledWith(false);

    updateRuntime({ cameraError: null });
    clearActivePose();
    view.render(getState());
    expect(btnView.hidden).toBe(true);
  });

  it("Убрать позу clears activeReference, poseQueue, canvas, photo overlay and closes dock", () => {
    const view = createCameraScreen(root, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: vi.fn(),
      onCancelRecordPose: vi.fn(),
      onDockOpenChange
    });
    const mockCanvas = makeMockCtx();
    view.overlayCanvas.width = 320;
    view.overlayCanvas.height = 480;
    view.overlayCanvas.getContext = /** @type {any} */ (() => mockCanvas.ctx);

    startPoseQueue(["stand-straight", "half-turn"]);
    updateSettings({ overlayStyle: "photo", overlayOpacity: 75 });
    view.render(getState());

    const photoEl = /** @type {HTMLElement} */ (root.querySelector("#cam-photo-overlay"));
    expect(photoEl.hidden).toBe(false);
    expect(view.hasActivePhotoOverlay()).toBe(true);

    const btnView = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-morph-view"));
    btnView.click();
    const clearBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-clear-pose"));
    clearBtn.click();
    view.render(getState());

    expect(getState().activeReference).toBeNull();
    expect(getState().poseQueue).toEqual([]);
    expect(photoEl.hidden).toBe(true);
    expect(view.hasActivePhotoOverlay()).toBe(false);
    expect(mockCanvas.getCleared()).toBeGreaterThan(0);
    expect(onDockOpenChange).toHaveBeenLastCalledWith(false);
    expect(btnView.hidden).toBe(true);
  });

  it("handles photo layer mirror parity, onerror fallback, and ghost soft fallback", () => {
    const view = createCameraScreen(root, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: vi.fn(),
      onCancelRecordPose: vi.fn()
    });
    updateSettings({ overlayStyle: "photo", overlayOpacity: 80, mirrorRef: false });
    view.render(getState());

    const photoWrap = /** @type {HTMLElement} */ (root.querySelector("#cam-photo-overlay"));
    const img = /** @type {HTMLImageElement} */ (photoWrap.querySelector("img"));
    expect(photoWrap.hidden).toBe(false);
    expect(img.src).toContain("pose-stand-straight.jpg");
    expect(img.classList.contains("is-mirrored")).toBe(true);

    img.dispatchEvent(new Event("error"));
    expect(photoWrap.hidden).toBe(true);
    expect(view.hasActivePhotoOverlay()).toBe(false);

    setActiveReference(makeRef({ id: "pose-2", photoUrl: "./assets/images/pose-half-turn.jpg" }));
    updateSettings({ overlayStyle: "ghost", overlayOpacity: 50 });
    view.render(getState());
    expect(photoWrap.hidden).toBe(false);
    expect(photoWrap.classList.contains("is-ghost-fallback")).toBe(true);
    expect(view.hasActivePhotoOverlay()).toBe(true);
  });

  it("renders skeleton, photo fallback, outline (strict #34D399 only in locked) & ghost fallback with opacity", () => {
    const skel = createDefaultSkeleton();
    const smooth = createSmoothingState();

    const m1 = makeMockCtx();
    const mkEv = (totalScore, worstHint, hintId, amberZone) => ({
      totalScore,
      groupScores: {
        shoulders: totalScore,
        elbows: totalScore,
        torso: totalScore,
        head: totalScore,
        hips: totalScore
      },
      segResults: new Map(),
      worstHint,
      hintId,
      amberZone
    });
    drawStageOverlay(
      /** @type {any} */ (m1.ctx),
      400,
      600,
      skel,
      skel,
      0.75,
      true,
      smooth,
      mkEv(65, "Подними левую руку", "left_arm_up", "leftArm"),
      80,
      {
        overlayStyle: "outline",
        overlayOpacity: 50,
        hasPhotoLayer: false
      }
    );
    expect(m1.alphas).toContain(0.5);
    expect(m1.strokes).toContain("#F59E0B");
    expect(m1.strokes).not.toContain("#34D399");
    expect(m1.getFills()).toBe(0);

    const m2 = makeMockCtx();
    drawStageOverlay(
      /** @type {any} */ (m2.ctx),
      400,
      600,
      skel,
      skel,
      0.75,
      true,
      smooth,
      mkEv(90, "Замри", "hold", null),
      80,
      {
        overlayStyle: "outline",
        overlayOpacity: 75,
        hasPhotoLayer: false
      }
    );
    expect(m2.strokes.every((s) => s === "#34D399")).toBe(true);

    const m3 = makeMockCtx();
    drawStageOverlay(
      /** @type {any} */ (m3.ctx),
      400,
      600,
      null,
      skel,
      0.75,
      true,
      smooth,
      null,
      80,
      {
        overlayStyle: "photo",
        overlayOpacity: 60,
        hasPhotoLayer: false
      }
    );
    expect(m3.getFills()).toBeGreaterThan(0);

    const m4 = makeMockCtx();
    drawStageOverlay(
      /** @type {any} */ (m4.ctx),
      400,
      600,
      null,
      skel,
      0.75,
      true,
      smooth,
      null,
      80,
      {
        overlayStyle: "skeleton",
        overlayOpacity: 0,
        hasPhotoLayer: false
      }
    );
    expect(m4.strokes).toHaveLength(0);
    expect(m4.getCleared()).toBe(1);
  });
});
