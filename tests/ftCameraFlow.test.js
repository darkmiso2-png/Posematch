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
import * as audioVoiceService from "../src/services/audioVoiceService.js";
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
    updateRuntime({ cameraReady: true, cameraError: null });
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
      ...extra
    });
    view.render(getState());
    return view;
  }

  it("FT-15: pure state logic & open viewfinder 3-action bar lifecycle (re-enter, clear pose, voice guard)", () => {
    const baseInput = {
      hasPose: false,
      hasCameraError: false,
      isTimerRunning: false,
      noPoseDismissed: false,
      isCameraScreen: true
    };
    expect(resolveCameraNoPoseUiState(baseInput)).toEqual({
      showDock: false,
      showNoPoseCard: false,
      showFreePosePill: true
    });
    expect(resolveCameraNoPoseUiState({ ...baseInput, isTimerRunning: true })).toEqual({
      showDock: false,
      showNoPoseCard: false,
      showFreePosePill: false
    });
    expect(shouldResetNoPoseDismissed({ hasPose: true, isCameraScreen: true })).toBe(true);
    expect(shouldResetNoPoseDismissed({ hasPose: false, isCameraScreen: false })).toBe(true);
    expect(shouldResetNoPoseDismissed({ hasPose: false, isCameraScreen: true })).toBe(false);

    const dropletSpy = vi.spyOn(AudioFX, "opticalDroplet").mockImplementation(() => {});
    const tabSpy = vi.spyOn(AudioFX, "tabClick").mockImplementation(() => {});
    const tapSpy = vi.spyOn(Haptics, "tap").mockImplementation(() => {});
    const tickSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    const onOpenUploadPhoto = vi.fn();
    const view = mountCamera({ onOpenUploadPhoto });

    expect(root.querySelector("#cam-nopose-stage")).toBeNull();
    expect(root.querySelector(".cam-nopose-card")).toBeNull();

    const dockWrap = /** @type {HTMLElement} */ (root.querySelector(".morph-dock-wrap"));
    const dockEl = /** @type {HTMLElement} */ (root.querySelector("#morph-dock"));
    const modeBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-morph-mode"));
    const freeWrap = /** @type {HTMLElement} */ (root.querySelector("#cam-freepose-wrap"));
    const ideasBtn = /** @type {HTMLButtonElement} */ (
      root.querySelector("#btn-cam-freepose-ideas")
    );
    const freeBtn = /** @type {HTMLButtonElement} */ (
      root.querySelector("#btn-cam-freepose-choose")
    );
    const uploadBtn = /** @type {HTMLButtonElement} */ (
      root.querySelector("#btn-cam-freepose-upload")
    );
    const camBottom = /** @type {HTMLElement} */ (root.querySelector(".cam-bottom"));

    expect(dockWrap.hidden).toBe(true);
    modeBtn.click();
    expect(dockEl.classList.contains("is-expanded")).toBe(false);
    expect(freeWrap.hidden).toBe(false);
    const bottomChildren = Array.from(camBottom.children);
    expect(bottomChildren.indexOf(freeWrap)).toBeLessThan(
      bottomChildren.indexOf(/** @type {Element} */ (root.querySelector(".shutter-row")))
    );

    expect(ideasBtn.querySelector(".pozy-squircle")).toBeTruthy();
    expect(ideasBtn.textContent).toBe("Подкинь идею");
    expect(freeBtn.querySelector("span")?.textContent).toBe("Позы");
    expect(uploadBtn.querySelector("span")?.textContent).toBe("Из фото");

    ideasBtn.click();
    expect(dropletSpy).toHaveBeenCalledWith(true);
    expect(tapSpy).toHaveBeenCalledTimes(1);
    expect(getState().currentScreen).toBe("ideas");

    navigateTo("camera");
    view.render(getState());
    uploadBtn.click();
    expect(onOpenUploadPhoto).toHaveBeenCalledTimes(1);
    expect(tabSpy).toHaveBeenCalled();
    expect(tickSpy).toHaveBeenCalled();

    freeBtn.click();
    expect(getState().currentScreen).toBe("hub");
    view.cleanup();

    // Guard notifyMissingRuVoice strictly to currentScreen === "camera" && settings.voice
    const camNotice = /** @type {HTMLElement} */ (root.querySelector("#cam-notice"));
    updateSettings({ voice: true });
    navigateTo("settings");
    audioVoiceService.primeSpeechSynthesis({ speakTest: true });
    expect(camNotice.hidden).toBe(true);

    // Re-enter camera preserves mascot DOM after view.cleanup() -> setActive(false)
    navigateTo("camera");
    view.render(getState());
    audioVoiceService.primeSpeechSynthesis({ speakTest: true });
    expect(camNotice.hidden).toBe(false);
    expect(freeWrap.hidden).toBe(false);
    expect(ideasBtn.querySelector(".pozy-squircle")).toBeTruthy();

    setActiveReference(makeRef("pose-dock-on"));
    view.render(getState());
    expect(dockWrap.hidden).toBe(false);
    expect(freeWrap.hidden).toBe(true);

    root.querySelector("#btn-morph-view")?.dispatchEvent(new Event("click"));
    root.querySelector("#btn-clear-pose")?.dispatchEvent(new Event("click"));
    expect(dockWrap.hidden).toBe(true);
    expect(freeWrap.hidden).toBe(false);
    view.cleanup();
  });

  it("FT-21: hides #cam-freepose-wrap synchronously before 1st timer tick and disarms on early exit", () => {
    updateSettings({ timer: 3 });
    /** @type {string[]} */
    const timeline = [];
    let allowTrigger = true;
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
        const free = /** @type {HTMLElement} */ (root.querySelector("#cam-freepose-wrap"));
        timeline.push(
          `beforeTick:hidden=${free.hidden}:cls=${free.classList.contains("is-hidden")}:aria=${free.getAttribute("aria-hidden")}`
        );
        if (allowTrigger) timer.trigger();
      }
    });

    const freeWrap = /** @type {HTMLElement} */ (root.querySelector("#cam-freepose-wrap"));
    expect(freeWrap.hidden).toBe(false);

    root.querySelector("#btn-manual-shutter")?.dispatchEvent(new Event("click"));
    expect(timeline[0]).toBe("beforeTick:hidden=true:cls=true:aria=true");
    expect(timeline[1]).toBe("tick:3");
    expect(freeWrap.hidden).toBe(true);

    // Ignored shutter tap mid-countdown must keep bar hidden
    allowTrigger = false;
    root.querySelector("#btn-manual-shutter")?.dispatchEvent(new Event("click"));
    expect(freeWrap.hidden).toBe(true);

    view.setTimerCountdown(null);
    expect(freeWrap.hidden).toBe(false);

    // Early exit without timer start must immediately disarm
    root.querySelector("#btn-manual-shutter")?.dispatchEvent(new Event("click"));
    expect(freeWrap.hidden).toBe(false);
    timer.cancel();
    view.cleanup();
  });

  it("FT-13: syncs resetBtn immediately, captures pointer without duplicate drag hint and keeps Y drag bounds at 1.35x-1.5x", () => {
    setActiveReference(makeRef("pose-adjust-ft13"));
    const view = mountCamera();
    const viewport = /** @type {HTMLElement} */ (root.querySelector(".viewport-box"));
    const resetBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-adjust-reset"));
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

    slider.value = "110";
    slider.dispatchEvent(new Event("input"));
    expect(resetBtn.disabled).toBe(false);
    slider.value = "100";
    slider.dispatchEvent(new Event("input"));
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

    // Pointer capture without duplicate #cam-drag-hint over viewfinder
    const box = document.createElement("div");
    box.getBoundingClientRect = () =>
      /** @type {any} */ ({ left: 0, top: 0, width: 390, height: 844 });
    const captured = new Set();
    /** @type {any} */ (box).setPointerCapture = vi.fn((id) => captured.add(id));
    /** @type {any} */ (box).hasPointerCapture = vi.fn((id) => captured.has(id));
    /** @type {any} */ (box).releasePointerCapture = vi.fn((id) => captured.delete(id));
    const g = createCameraOverlayGestures({ viewportBox: box, isAdjustActive: () => true });
    g.syncHint();
    expect(box.querySelector("#cam-drag-hint")).toBeNull();
    expect(box.classList.contains("is-adjust-active")).toBe(true);

    box.dispatchEvent(
      Object.assign(new Event("pointerdown"), { pointerId: 9, clientX: 100, clientY: 200 })
    );
    expect(/** @type {any} */ (box).setPointerCapture).toHaveBeenCalledWith(9);

    box.dispatchEvent(
      Object.assign(new Event("pointermove"), { pointerId: 9, clientX: 120, clientY: 230 })
    );
    box.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 9 }));
    expect(/** @type {any} */ (box).releasePointerCapture).toHaveBeenCalledWith(9);

    g.resetDragHint();
    expect(box.classList.contains("is-adjust-active")).toBe(true);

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
    expect(root.querySelector("#cam-drag-hint")).toBeNull();
    expect(viewport.classList.contains("is-adjust-active")).toBe(true);

    viewport.dispatchEvent(
      Object.assign(new Event("pointerdown"), { pointerId: 12, clientX: 120, clientY: 220 })
    );

    viewport.dispatchEvent(
      Object.assign(new Event("pointermove"), { pointerId: 12, clientX: 170, clientY: 265 })
    );
    viewport.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 12 }));

    expect(getState().overlayTransform.offsetX).toBe(50);
    expect(getState().overlayTransform.offsetY).toBe(45);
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
    expect(parityCss).not.toContain(".cam-nopose-dismiss");
    expect(parityCss).toContain(".cam-freepose-wrap");
    expect(parityCss).toContain(".cam-freepose-bar");
    expect(parityCss).toContain(".cam-freepose-btn");
    expect(parityCss).toContain(".cam-freepose-btn--ideas");
    expect(parityCss).toMatch(/min-height:\s*44px/);
    expect(parityCss).toMatch(/@media\s*\(max-width:\s*380px\)/);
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
