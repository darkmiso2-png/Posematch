/* global document, Event */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resolveCameraNoPoseUiState,
  shouldResetNoPoseDismissed
} from "../src/core/cameraFreeShotLogic.js";
import {
  clampOverlayOffsetToStage,
  computeDragOffsetBounds
} from "../src/core/overlayTransformLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { AudioFX } from "../src/services/audioFx.js";
import { Haptics } from "../src/services/hapticsService.js";
import {
  getState,
  navigateTo,
  resetOverlayTransform,
  setActiveReference,
  setOverlayTransform,
  updateRuntime,
  updateSettings
} from "../src/state/store.js";
import { createCameraOverlayGestures } from "../src/ui/cameraOverlayGestures.js";
import { createCameraTimerRunner } from "../src/ui/cameraTimerRunner.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {string} id */
function makeRef(id = "pose-ft-1") {
  const skel = createDefaultSkeleton();
  return {
    id,
    name: "Тест поза",
    source: /** @type {const} */ ("preset"),
    category: /** @type {const} */ ("fullbody"),
    imageDataUrl: "",
    aspect: 0.75,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1000
  };
}

describe("Wave 2 Camera Parity (FT-15, FT-21, FT-13, FT-17)", () => {
  /** @type {HTMLElement} */
  let root;

  beforeEach(() => {
    installPosesMinimalDom();
    vi.useFakeTimers();
    root = document.createElement("section");
    root.id = "screen-camera";
    navigateTo("camera");
    getState().activeReference = null;
    resetOverlayTransform();
    updateSettings({ captureMode: "auto", timer: 0, overlayStyle: "skeleton" });
    updateRuntime({ cameraReady: true, cameraError: null, isRecordingPose: false });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** @param {Record<string, any>} [extra] */
  function mountCamera(extra = {}) {
    const view = createCameraScreen(root, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: vi.fn(),
      onCancelRecordPose: vi.fn(),
      ...extra
    });
    view.render(getState());
    return view;
  }

  it("FT-15: pure state logic & full free-shot lifecycle (dismiss, clear pose, dock hidden, reset)", () => {
    expect(
      resolveCameraNoPoseUiState({
        hasPose: false,
        hasCameraError: false,
        isRecordingPose: false,
        isTimerRunning: false,
        noPoseDismissed: false,
        isCameraScreen: true
      })
    ).toEqual({ showDock: false, showNoPoseCard: true, showFreePosePill: false });

    expect(
      resolveCameraNoPoseUiState({
        hasPose: false,
        hasCameraError: false,
        isRecordingPose: false,
        isTimerRunning: false,
        noPoseDismissed: true,
        isCameraScreen: true
      })
    ).toEqual({ showDock: false, showNoPoseCard: false, showFreePosePill: true });

    expect(shouldResetNoPoseDismissed({ hasPose: true, isCameraScreen: true })).toBe(true);
    expect(shouldResetNoPoseDismissed({ hasPose: false, isCameraScreen: false })).toBe(true);
    expect(shouldResetNoPoseDismissed({ hasPose: false, isCameraScreen: true })).toBe(false);

    const dismissSpy = vi.spyOn(AudioFX, "softDismiss").mockImplementation(() => {});
    const tickSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    const view = mountCamera();

    const dockWrap = /** @type {HTMLElement} */ (root.querySelector(".morph-dock-wrap"));
    const dockEl = /** @type {HTMLElement} */ (root.querySelector("#morph-dock"));
    const modeBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-morph-mode"));
    const noPoseStage = /** @type {HTMLElement} */ (root.querySelector("#cam-nopose-stage"));
    const dismissBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-nopose-dismiss"));
    const freeWrap = /** @type {HTMLElement} */ (root.querySelector("#cam-freepose-wrap"));
    const freeBtn = /** @type {HTMLButtonElement} */ (
      root.querySelector("#btn-cam-freepose-choose")
    );
    const camBottom = /** @type {HTMLElement} */ (root.querySelector(".cam-bottom"));

    expect(dockWrap.hidden).toBe(true);
    modeBtn.click();
    expect(dockEl.classList.contains("is-expanded")).toBe(false);
    expect(noPoseStage.hidden).toBe(false);
    expect(freeWrap.hidden).toBe(true);
    const bottomChildren = Array.from(camBottom.children);
    expect(bottomChildren.indexOf(freeWrap)).toBeLessThan(
      bottomChildren.indexOf(/** @type {Element} */ (root.querySelector(".shutter-row")))
    );

    expect(dismissBtn.textContent).toBe("Снимать без позы");
    dismissBtn.click();
    expect(dismissSpy).toHaveBeenCalledTimes(1);
    expect(tickSpy).toHaveBeenCalledTimes(1);
    expect(noPoseStage.hidden).toBe(true);
    expect(freeWrap.hidden).toBe(false);
    expect(freeBtn.querySelector("span")?.textContent).toBe("Выбрать позу");

    freeBtn.click();
    expect(getState().currentScreen).toBe("hub");
    view.render(getState());
    navigateTo("camera");
    view.render(getState());
    expect(noPoseStage.hidden).toBe(false);

    setActiveReference(makeRef("pose-dock-on"));
    view.render(getState());
    expect(dockWrap.hidden).toBe(false);
    expect(noPoseStage.hidden).toBe(true);
    expect(freeWrap.hidden).toBe(true);

    root.querySelector("#btn-morph-view")?.dispatchEvent(new Event("click"));
    root.querySelector("#btn-clear-pose")?.dispatchEvent(new Event("click"));
    expect(noPoseStage.hidden).toBe(true);
    expect(freeWrap.hidden).toBe(false);
    view.cleanup();
  });

  it("FT-21: hides #cam-nopose-stage synchronously before 1st timer tick on shutter click", () => {
    updateSettings({ timer: 3 });
    /** @type {string[]} */
    const timeline = [];
    const timer = createCameraTimerRunner({
      getTimerSeconds: () => getState().settings.timer,
      isVoiceEnabled: () => false,
      isReady: () => true,
      onCountdownTick: (sec) => {
        timeline.push(`tick:${sec}`);
        view.setTimerCountdown(sec);
      },
      onComplete: vi.fn()
    });

    const view = mountCamera({
      onManualShutter: () => {
        const stage = /** @type {HTMLElement} */ (root.querySelector("#cam-nopose-stage"));
        timeline.push(
          `beforeTick:hidden=${stage.hidden}:cls=${stage.classList.contains("is-hidden")}:aria=${stage.getAttribute("aria-hidden")}`
        );
        timer.trigger();
      }
    });

    const stage = /** @type {HTMLElement} */ (root.querySelector("#cam-nopose-stage"));
    const freeWrap = /** @type {HTMLElement} */ (root.querySelector("#cam-freepose-wrap"));
    expect(stage.hidden).toBe(false);

    root.querySelector("#btn-manual-shutter")?.dispatchEvent(new Event("click"));
    expect(timeline[0]).toBe("beforeTick:hidden=true:cls=true:aria=true");
    expect(timeline[1]).toBe("tick:3");
    expect(stage.hidden).toBe(true);
    expect(freeWrap.hidden).toBe(false);

    view.setTimerCountdown(null);
    expect(stage.hidden).toBe(true);
    expect(freeWrap.hidden).toBe(false);
    timer.cancel();
    view.cleanup();
  });

  it("FT-13: syncs resetBtn immediately, captures pointer, hides drag hint and keeps Y drag bounds at 1.35x-1.5x", () => {
    setActiveReference(makeRef("pose-adjust-ft13"));
    const view = mountCamera();
    const viewport = /** @type {HTMLElement} */ (root.querySelector(".viewport-box"));
    const resetBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-adjust-reset"));
    const plusBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-scale-plus"));
    const minusBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-scale-minus"));
    const slider = /** @type {HTMLInputElement} */ (root.querySelector("#dock-scale-slider"));
    const flipBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-adjust-flip"));

    root.querySelector("#btn-morph-view")?.dispatchEvent(new Event("click"));
    root.querySelector("#btn-view-tab-adjust")?.dispatchEvent(new Event("click"));
    expect(viewport.classList.contains("is-adjust-active")).toBe(true);
    expect(resetBtn.disabled).toBe(true);

    // 1.5x via slider change & 0.6x via slider input immediately unlock Reset without external render
    slider.value = "150";
    slider.dispatchEvent(new Event("change"));
    expect(getState().overlayTransform.scale).toBe(1.5);
    expect(resetBtn.disabled).toBe(false);

    slider.value = "60";
    slider.dispatchEvent(new Event("input"));
    expect(getState().overlayTransform.scale).toBe(0.6);
    expect(resetBtn.disabled).toBe(false);

    resetBtn.click();
    expect(getState().overlayTransform).toEqual({ offsetX: 0, offsetY: 0, scale: 1, flipX: false });
    expect(resetBtn.disabled).toBe(true);

    plusBtn.click();
    expect(resetBtn.disabled).toBe(false);
    minusBtn.click();
    expect(resetBtn.disabled).toBe(true);

    flipBtn.click();
    expect(getState().overlayTransform.flipX).toBe(true);
    expect(resetBtn.disabled).toBe(false);
    resetBtn.click();
    expect(resetBtn.disabled).toBe(true);

    setOverlayTransform({ offsetX: 12, offsetY: -8 });
    view.render(getState());
    expect(resetBtn.disabled).toBe(false);
    resetBtn.click();

    // Pointer capture + immediate #cam-drag-hint hiding + resetDragHint restore
    const box = document.createElement("div");
    box.getBoundingClientRect = () =>
      /** @type {any} */ ({ left: 0, top: 0, width: 390, height: 844 });
    const captured = new Set();
    /** @type {any} */ (box).setPointerCapture = vi.fn((id) => captured.add(id));
    /** @type {any} */ (box).hasPointerCapture = vi.fn((id) => captured.has(id));
    /** @type {any} */ (box).releasePointerCapture = vi.fn((id) => captured.delete(id));
    const g = createCameraOverlayGestures({ viewportBox: box, isAdjustActive: () => true });
    g.syncHint();
    expect(g.el.classList.contains("is-show")).toBe(true);

    box.dispatchEvent(
      Object.assign(new Event("pointerdown"), { pointerId: 9, clientX: 100, clientY: 200 })
    );
    expect(/** @type {any} */ (box).setPointerCapture).toHaveBeenCalledWith(9);
    expect(g.el.classList.contains("is-show")).toBe(false);

    box.dispatchEvent(
      Object.assign(new Event("pointermove"), { pointerId: 9, clientX: 120, clientY: 230 })
    );
    box.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 9 }));
    expect(/** @type {any} */ (box).releasePointerCapture).toHaveBeenCalledWith(9);
    expect(g.el.classList.contains("is-show")).toBe(false);

    g.resetDragHint();
    expect(g.el.classList.contains("is-show")).toBe(true);

    // computeDragOffsetBounds at 1.35x and 1.5x does not collapse vertical drag to [0, 0]
    const b135 = computeDragOffsetBounds(390, 844, { left: 50, right: 340, top: 35, bottom: 809 });
    const b150 = computeDragOffsetBounds(390, 844, { left: 26, right: 364, top: -9, bottom: 853 });
    expect(b135.minY).toBeLessThan(0);
    expect(b150.minY).toBeLessThan(0);
    expect(b150.maxY).toBeGreaterThan(0);
    expect(clampOverlayOffsetToStage(0, -120, 390, 844, 1.5).offsetY).toBe(-120);
    expect(clampOverlayOffsetToStage(0, 120, 390, 844, 1.5).offsetY).toBe(120);

    g.cleanup();
    view.cleanup();
  });

  it("FT-13 lifecycle: rebinds pointer listeners and resets hasDragged after view.cleanup() and return with a pose", () => {
    const view = mountCamera();
    const viewport = /** @type {HTMLElement} */ (root.querySelector(".viewport-box"));
    viewport.getBoundingClientRect = () =>
      /** @type {any} */ ({ left: 0, top: 0, width: 390, height: 844 });

    // Уход на hub (cleanup снимает слушатели), затем возврат на Камеру с выбранной позой
    view.cleanup();
    navigateTo("hub");
    setActiveReference(makeRef("pose-return-adjust"));
    navigateTo("camera");
    view.render(getState());

    /** @type {HTMLButtonElement} */ (root.querySelector("#btn-morph-view")).click();
    /** @type {HTMLButtonElement} */ (root.querySelector("#btn-view-tab-adjust")).click();
    const hint = /** @type {HTMLElement} */ (root.querySelector("#cam-drag-hint"));
    expect(hint.classList.contains("is-show")).toBe(true);

    viewport.dispatchEvent(
      Object.assign(new Event("pointerdown"), { pointerId: 12, clientX: 120, clientY: 220 })
    );
    expect(hint.classList.contains("is-show")).toBe(false);

    viewport.dispatchEvent(
      Object.assign(new Event("pointermove"), { pointerId: 12, clientX: 170, clientY: 265 })
    );
    viewport.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 12 }));

    expect(getState().overlayTransform.offsetX).toBe(50);
    expect(getState().overlayTransform.offsetY).toBe(45);
    expect(hint.classList.contains("is-show")).toBe(false);
    view.cleanup();
  });

  it("FT-17 & CSS parity: toggles .is-stream-ready, removes 280ms loader delay and enforces CSS rules", () => {
    updateRuntime({ cameraReady: false, cameraError: null });
    const view = mountCamera();
    const viewport = /** @type {HTMLElement} */ (root.querySelector(".viewport-box"));
    expect(viewport.classList.contains("is-stream-ready")).toBe(false);

    updateRuntime({ cameraReady: true, cameraError: null });
    view.render(getState());
    expect(viewport.classList.contains("is-stream-ready")).toBe(true);

    updateRuntime({ cameraReady: true, cameraError: "Нет доступа" });
    view.render(getState());
    expect(viewport.classList.contains("is-stream-ready")).toBe(false);

    const parityCss = readFileSync(resolve(process.cwd(), "styles/cameraParity.css"), "utf8");
    expect(parityCss).toContain(".cam-nopose-dismiss");
    expect(parityCss).toContain(".cam-freepose-wrap");
    expect(parityCss).toContain(".cam-freepose-pill");
    expect(parityCss).toContain("#screen-camera .viewport-box.is-adjust-active");
    expect(parityCss).toContain("#screen-camera .viewport-box:not(.is-stream-ready) #webcam");
    expect(parityCss).toContain("::-webkit-media-controls");
    expect(parityCss).toContain("prefers-reduced-motion");
    expect(parityCss).not.toMatch(/backdrop-filter/i);
    expect(parityCss).not.toMatch(/transition:\s*all/i);
    expect(parityCss).not.toMatch(/#34d399|52,\s*211,\s*153/i);

    const mistCss = readFileSync(resolve(process.cwd(), "styles/mistLoader.css"), "utf8");
    expect(mistCss).toMatch(/\.deep-mist-overlay\.is-active\s*\{[^}]*opacity\s+0ms/s);
    expect(mistCss).toMatch(/\.deep-mist-overlay\s*\{[^}]*opacity\s+320ms\s+ease/s);
    view.cleanup();
  });
});
