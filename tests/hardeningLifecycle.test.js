/* global document */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { AudioFX } from "../src/services/audioFx.js";
import {
  clearPoseQueue,
  getState,
  navigateTo,
  setActiveReference,
  startPoseQueue,
  updateRuntime,
  updateSettings
} from "../src/state/store.js";
import { createInitialState } from "../src/state/storeHelpers.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { createFloatingTabBar } from "../src/ui/floatingTabBar.js";
import { createViewportPointerBinder } from "../src/ui/screens/cameraPointerBinder.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { createCameraSeriesBar } from "../src/ui/screens/cameraSeriesBar.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {string} id @param {string} name */
function makeRef(id, name = "Поза") {
  const skel = createDefaultSkeleton();
  return {
    id,
    name,
    source: /** @type {const} */ ("preset"),
    category: /** @type {const} */ ("portrait"),
    imageDataUrl: "",
    aspect: 0.75,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1000
  };
}

/** @param {HTMLElement} el @param {Record<string, any>} ev */
function sendPointer(el, ev) {
  el.dispatchEvent(/** @type {any} */ (ev));
}

describe("Hardening Slice #1: UI Lifecycle & Navigation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installPosesMinimalDom();
    const baseCreateElement = document.createElement;
    document.createElement = (/** @type {string} */ tag) => {
      const el = /** @type {any} */ (baseCreateElement(tag));
      /** @type {Record<string, Array<(e?: any) => void>>} */
      const ls = {};
      el.addEventListener = (/** @type {string} */ ev, /** @type {any} */ fn) => {
        ls[ev] = ls[ev] || [];
        ls[ev].push(fn);
      };
      el.removeEventListener = (/** @type {string} */ ev, /** @type {any} */ fn) => {
        if (!ls[ev]) return;
        ls[ev] = ls[ev].filter((f) => f !== fn);
      };
      el.dispatchEvent = (/** @type {any} */ ev) => {
        const evt = Object.assign(
          { target: el, preventDefault: vi.fn(), stopPropagation: vi.fn() },
          ev
        );
        [...(ls[ev.type] || [])].forEach((fn) => fn(evt));
        return true;
      };
      if (!el.remove) {
        el.remove = () => {
          const list = el.parentElement?.children;
          if (Array.isArray(list)) {
            const idx = list.indexOf(el);
            if (idx >= 0) list.splice(idx, 1);
          }
        };
      }
      return el;
    };
    clearPoseQueue();
    navigateTo("camera");
    updateSettings({ captureMode: "auto", autoThreshold: 80, timer: 0, parktronic: true });
    updateRuntime({ cameraReady: true, cameraError: null, isRecordingPose: false, holdMs: 0 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("createViewportPointerBinder is idempotent and preserves exact listener options", () => {
    const target = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const fnA = vi.fn();
    const fnB = vi.fn();
    const opts = { passive: true, capture: true };
    const binder = createViewportPointerBinder(/** @type {any} */ (target), [
      ["pointerdown", fnA],
      ["pointermove", fnB, opts]
    ]);

    expect(binder.isBound()).toBe(false);
    binder.setBound(false);
    expect(target.removeEventListener).not.toHaveBeenCalled();

    binder.setBound(true);
    binder.setBound(true);
    expect(binder.isBound()).toBe(true);
    expect(target.addEventListener).toHaveBeenCalledTimes(2);
    expect(target.addEventListener).toHaveBeenNthCalledWith(1, "pointerdown", fnA);
    expect(target.addEventListener).toHaveBeenNthCalledWith(2, "pointermove", fnB, opts);

    binder.setBound(false);
    binder.setBound(false);
    expect(binder.isBound()).toBe(false);
    expect(target.removeEventListener).toHaveBeenCalledTimes(2);
    expect(target.removeEventListener).toHaveBeenNthCalledWith(1, "pointerdown", fnA);
    expect(target.removeEventListener).toHaveBeenNthCalledWith(2, "pointermove", fnB, opts);
  });

  it("seriesBar: rebinds cleanly after cleanup(), avoids duplicate listeners, and releases capture on cleanup during drag", () => {
    const st = getState();
    const p1 = makeRef(st.presets[0].id, "Поза 1");
    const p2 = makeRef(st.presets[1].id, "Поза 2");
    setActiveReference(p1);
    startPoseQueue([p1.id, p2.id]);

    const viewportBox = /** @type {any} */ (document.createElement("div"));
    viewportBox.setPointerCapture = vi.fn();
    viewportBox.releasePointerCapture = vi.fn();
    const bottomEl = document.createElement("div");
    const dockEl = document.createElement("div");
    bottomEl.appendChild(dockEl);

    const addSpy = vi.spyOn(viewportBox, "addEventListener");
    const onStepPose = vi.fn();
    const seriesBar = createCameraSeriesBar({
      viewportBox,
      bottomEl,
      dockEl,
      onStepPose
    });
    expect(addSpy).toHaveBeenCalledTimes(4);

    // Drag partway so pointer capture becomes active, then cleanup() mid-drag
    sendPointer(viewportBox, {
      type: "pointerdown",
      pointerId: 11,
      clientX: 250,
      clientY: 300,
      target: viewportBox
    });
    sendPointer(viewportBox, { type: "pointermove", pointerId: 11, clientX: 220, clientY: 300 });
    expect(viewportBox.setPointerCapture).toHaveBeenCalledWith(11);

    seriesBar.cleanup();
    expect(viewportBox.releasePointerCapture).toHaveBeenCalledWith(11);

    // Re-enter camera: multiple render() / syncSwipeable() calls must bind once (no duplicates)
    addSpy.mockClear();
    seriesBar.render(getState());
    seriesBar.render(getState());
    seriesBar.syncSwipeable(getState());
    expect(addSpy).toHaveBeenCalledTimes(4);

    // Horizontal swipe advances series pose
    sendPointer(viewportBox, {
      type: "pointerdown",
      pointerId: 12,
      clientX: 260,
      clientY: 300,
      target: viewportBox
    });
    sendPointer(viewportBox, { type: "pointermove", pointerId: 12, clientX: 180, clientY: 304 });
    sendPointer(viewportBox, { type: "pointerup", pointerId: 12 });

    expect(getState().poseQueueIndex).toBe(1);
    expect(onStepPose).toHaveBeenCalledTimes(1);
    expect(onStepPose).toHaveBeenCalledWith(1, 1);
    seriesBar.cleanup();
  });

  it("captureFx: re-entering camera after cleanup() restores Focus Mode tap without duplicating listeners", () => {
    const appShell = document.createElement("main");
    appShell.className = "app-shell is-camera-screen";
    const root = document.createElement("section");
    root.id = "screen-camera";
    appShell.appendChild(root);

    const view = createCameraScreen(root, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: vi.fn(),
      onCancelRecordPose: vi.fn()
    });
    view.render(getState());

    const viewport = /** @type {HTMLElement} */ (root.querySelector(".viewport-box"));
    const addSpy = vi.spyOn(viewport, "addEventListener");

    view.cleanup();
    expect(view.isFocusMode()).toBe(false);

    // Simulate re-entering Camera screen multiple renders (calls captureFx.ensureListeners)
    navigateTo("camera");
    view.render(getState());
    view.render(getState());
    // 4 listeners from seriesBar + 4 listeners from captureFx, bound once total
    expect(addSpy).toHaveBeenCalledTimes(8);

    // Tap empty zone toggles Focus Mode cleanly to true (if duplicated, would toggle twice -> false)
    sendPointer(viewport, {
      type: "pointerdown",
      pointerId: 3,
      clientX: 180,
      clientY: 280,
      target: viewport
    });
    sendPointer(viewport, { type: "pointerup", pointerId: 3 });

    expect(view.isFocusMode()).toBe(true);
    expect(root.classList.contains("cam-focus-mode")).toBe(true);
    view.cleanup();
  });

  it("floatingTabBar: tapping another tab within 185ms cancels Pozy camera launch", () => {
    const container = document.createElement("div");
    const onNavigate = vi.fn();
    const tabBar = createFloatingTabBar({
      container: /** @type {any} */ (container),
      onNavigate
    });

    const state = createInitialState();
    state.currentScreen = "hub";
    state.activeReference = state.presets[0];
    tabBar.render(state);

    const nav = container.children[0];
    const camBtn = /** @type {any} */ (nav.querySelector(".tab-cam-btn"));
    const ideasBtn = /** @type {any} */ (
      Array.from(nav.children).find((/** @type {any} */ c) => c.dataset?.tab === "ideas")
    );

    camBtn.click();
    expect(camBtn.classList.contains("is-flashing")).toBe(true);

    vi.advanceTimersByTime(100);
    ideasBtn.click();
    expect(onNavigate).toHaveBeenCalledWith("ideas");
    expect(camBtn.classList.contains("is-flashing")).toBe(false);

    vi.advanceTimersByTime(200);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).not.toHaveBeenCalledWith("camera");
    tabBar.destroy();
  });

  it("floatingTabBar + bottomSheet: opening sheet within 185ms cancels launch, and close(false) on route change is silent when already closed", () => {
    const softDismissSpy = vi.spyOn(AudioFX, "softDismiss");
    const sheetContainer = document.createElement("div");
    const tabContainer = document.createElement("div");
    const onNavigate = vi.fn();

    /** @type {ReturnType<typeof createFloatingTabBar> | null} */
    let tabBar = null;
    const bottomSheet = createBottomSheetController({
      container: /** @type {any} */ (sheetContainer),
      getUiLang: () => "RU",
      onBeforeOpen: () => tabBar?.cancelLaunch(),
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });

    tabBar = createFloatingTabBar({
      container: /** @type {any} */ (tabContainer),
      canLaunchCamera: () => !bottomSheet.isOpen(),
      onNavigate
    });

    const state = createInitialState();
    state.currentScreen = "hub";
    state.activeReference = state.presets[0];
    tabBar.render(state);

    const camBtn = /** @type {any} */ (tabContainer.children[0].querySelector(".tab-cam-btn"));
    camBtn.click();
    expect(camBtn.classList.contains("is-flashing")).toBe(true);

    vi.advanceTimersByTime(100);
    expect(bottomSheet.open("privacy")).toBe(true);
    expect(bottomSheet.isOpen()).toBe(true);
    expect(camBtn.classList.contains("is-flashing")).toBe(false);

    vi.advanceTimersByTime(200);
    expect(onNavigate).not.toHaveBeenCalledWith("camera");

    // Closing via screen change (explicit = false) closes open sheet without softDismiss sound
    bottomSheet.close(false);
    expect(bottomSheet.isOpen()).toBe(false);
    expect(softDismissSpy).not.toHaveBeenCalled();

    // Calling close(false) when already closed is also silent
    bottomSheet.close(false);
    expect(softDismissSpy).not.toHaveBeenCalled();

    // Even if canLaunchCamera becomes false independently before 185ms, timer skips navigation
    camBtn.click();
    vi.spyOn(bottomSheet, "isOpen").mockReturnValue(true);
    vi.advanceTimersByTime(185);
    expect(onNavigate).not.toHaveBeenCalledWith("camera");

    bottomSheet.destroy();
    tabBar.destroy();
  });
});
