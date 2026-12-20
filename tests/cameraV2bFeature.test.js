/* global document */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  addCapturedShot,
  clearPoseQueue,
  clearShots,
  getState,
  navigateTo,
  setActiveReference,
  startPoseQueue,
  updateRuntime,
  updateSettings
} from "../src/state/store.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { createToastController } from "../src/ui/toastController.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/**
 * @param {HTMLElement} el
 * @param {Record<string, any>} ev
 */
function sendPointer(el, ev) {
  el.dispatchEvent(/** @type {any} */ (ev));
}

/** @param {string} id @param {string} name */
function makeRef(id, name = "Тестовая поза") {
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

describe("Camera v2b: series 1/N + swipe, 0.8s hold arc, flight + thumb hop, focus mode, toast rotation", () => {
  /** @type {HTMLElement} */
  let root;
  let onSeriesPoseStep = vi.fn();

  beforeEach(() => {
    installPosesMinimalDom();
    vi.useFakeTimers();
    root = document.createElement("section");
    root.id = "screen-camera";
    onSeriesPoseStep = vi.fn();
    clearShots();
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

  function mountScreen() {
    const view = createCameraScreen(root, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: vi.fn(),
      onCancelRecordPose: vi.fn(),
      onDockOpenChange: vi.fn(),
      onSeriesPoseStep
    });
    view.render(getState());
    return view;
  }

  it("manages 1/N series pill visibility, click stepping, horizontal swipe and ignores vertical/control swipes", () => {
    const st = getState();
    const p1 = makeRef(st.presets[0].id, "Поза 1");
    const p2 = makeRef(st.presets[1].id, "Поза 2");
    const p3 = makeRef(st.presets[2].id, "Поза 3");
    setActiveReference(p1);

    const view = mountScreen();
    const bar = /** @type {HTMLElement} */ (root.querySelector("#cam-series-bar"));
    expect(bar.hidden).toBe(true);

    startPoseQueue([p1.id, p2.id, p3.id]);
    view.render(getState());
    expect(bar.hidden).toBe(false);
    expect(bar.querySelector(".cam-playlist-count")?.textContent).toBe("1 из 3");
    expect(bar.querySelector(".cam-playlist-name")?.textContent).toBe(st.presets[0].name);
    expect(bar.innerHTML).not.toContain("·");

    const nextBtn = /** @type {HTMLButtonElement} */ (bar.querySelector("#cam-pl-next"));
    nextBtn.click();
    view.render(getState());
    expect(getState().poseQueueIndex).toBe(1);
    expect(onSeriesPoseStep).toHaveBeenCalledTimes(1);
    expect(bar.querySelector(".cam-playlist-count")?.textContent).toBe("2 из 3");
    expect(bar.querySelector(".cam-playlist-name")?.textContent).toBe(st.presets[1].name);

    const viewport = /** @type {HTMLElement} */ (root.querySelector(".viewport-box"));
    // Горизонтальный свайп влево -> следующая поза (2 -> 3)
    sendPointer(viewport, { type: "pointerdown", clientX: 240, clientY: 300, target: viewport });
    sendPointer(viewport, { type: "pointermove", clientX: 150, clientY: 305 });
    sendPointer(viewport, { type: "pointerup" });
    view.render(getState());
    expect(getState().poseQueueIndex).toBe(2);
    expect(bar.querySelector(".cam-playlist-count")?.textContent).toBe("3 из 3");
    expect(bar.querySelector(".cam-playlist-name")?.textContent).toBe(st.presets[2].name);

    // Вертикальный свайп должен игнорироваться
    sendPointer(viewport, { type: "pointerdown", clientX: 200, clientY: 200, target: viewport });
    sendPointer(viewport, { type: "pointermove", clientX: 215, clientY: 320 });
    sendPointer(viewport, { type: "pointerup" });
    expect(getState().poseQueueIndex).toBe(2);

    // Свайп, начатый на кнопке шапки, должен игнорироваться
    const btnHub = /** @type {HTMLButtonElement} */ (root.querySelector("#cam-btn-hub"));
    sendPointer(viewport, { type: "pointerdown", clientX: 120, clientY: 20, target: btnHub });
    sendPointer(viewport, { type: "pointermove", clientX: 240, clientY: 20 });
    sendPointer(viewport, { type: "pointerup" });
    expect(getState().poseQueueIndex).toBe(2);

    // В свободной съёмке плашка скрывается
    getState().activeReference = null;
    view.render(getState());
    expect(bar.hidden).toBe(true);
    view.cleanup();
  });
  it("renders 0.8s hold arc strictly in auto/burst locked state and resets in manual/waiting/in_frame/free", () => {
    setActiveReference(makeRef("pose-arc-1"));
    const view = mountScreen();
    const btnShutter = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-manual-shutter"));
    const ringProgress = /** @type {SVGCircleElement} */ (
      root.querySelector("#shutter-ring-progress")
    );

    // auto + locked -> дуга растёт и окрашена в #34D399
    view.updateHud(88, "Держи...", 400, "locked");
    expect(btnShutter.classList.contains("is-holding")).toBe(true);
    expect(btnShutter.classList.contains("is-locking")).toBe(true);
    expect(ringProgress.style.stroke).toBe("#34D399");
    expect(Number(ringProgress.style.strokeDashoffset)).toBeLessThan(207);

    // in_frame -> дуга сброшена
    view.updateHud(72, "Подними руку", 400, "in_frame");
    expect(btnShutter.classList.contains("is-holding")).toBe(false);
    expect(btnShutter.classList.contains("is-locking")).toBe(false);

    // manual -> дуга сброшена даже при locked
    updateSettings({ captureMode: "manual" });
    view.updateHud(92, "Отлично", 600, "locked");
    expect(btnShutter.classList.contains("is-holding")).toBe(false);

    // free -> дуга сброшена
    updateSettings({ captureMode: "burst" });
    getState().activeReference = null;
    view.updateHud(0, "", 500, "free");
    expect(btnShutter.classList.contains("is-holding")).toBe(false);
    view.cleanup();
  });

  it("animates shot flight and thumb hop without DOM leaks during 3x burst and cleans up", () => {
    const view = mountScreen();
    const viewport = /** @type {HTMLElement} */ (root.querySelector(".viewport-box"));
    const btnGallery = /** @type {HTMLButtonElement} */ (root.querySelector("#cam-btn-gallery"));

    for (let i = 0; i < 3; i += 1) {
      const shot = {
        id: `shot-b-${i}`,
        referenceId: "",
        imageBlob: null,
        imageUrl: `blob:shot-${i}`,
        score: 0,
        userLandmarks: null,
        refLandmarks: null,
        createdAt: 1000 + i
      };
      addCapturedShot(shot);
      view.onShotCaptured(shot, getState().shots);
      if (i < 2) vi.advanceTimersByTime(125);
    }

    expect(viewport.querySelectorAll(".cam-fly-shot").length).toBe(3);
    expect(btnGallery.querySelector(".thumb-count-badge")).toBeNull();

    // На 335мс от последнего кадра запускается прыжок миниатюры
    vi.advanceTimersByTime(340);
    expect(
      btnGallery.classList.contains("is-shot-pop-a") ||
        btnGallery.classList.contains("is-shot-pop-b")
    ).toBe(true);

    // После 440мс все летящие узлы удалены
    vi.advanceTimersByTime(500);
    expect(viewport.querySelectorAll(".cam-fly-shot").length).toBe(0);

    // Проверка cleanup во время активного полёта
    const extraShot = {
      id: "shot-cleanup",
      referenceId: "",
      imageBlob: null,
      imageUrl: "blob:shot-cleanup",
      score: 0,
      userLandmarks: null,
      refLandmarks: null,
      createdAt: 2000
    };
    view.onShotCaptured(extraShot, getState().shots);
    expect(viewport.querySelectorAll(".cam-fly-shot").length).toBe(1);
    view.cleanup();
    expect(viewport.querySelectorAll(".cam-fly-shot").length).toBe(0);
  });

  it("toggles Focus Mode on empty viewfinder tap, ignores controls and resets on dock open / cleanup", () => {
    setActiveReference(makeRef("pose-focus-1"));
    const view = mountScreen();
    const viewport = /** @type {HTMLElement} */ (root.querySelector(".viewport-box"));

    // Тап по свободной области включает Focus Mode
    sendPointer(viewport, { type: "pointerdown", clientX: 160, clientY: 240, target: viewport });
    sendPointer(viewport, { type: "pointerup" });
    expect(root.classList.contains("cam-focus-mode")).toBe(true);

    // Тап по кнопке шапки не выключает и не переключает Focus Mode
    const btnSettings = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-cam-settings"));
    sendPointer(viewport, {
      type: "pointerdown",
      clientX: 300,
      clientY: 20,
      target: btnSettings
    });
    sendPointer(viewport, { type: "pointerup" });
    expect(root.classList.contains("cam-focus-mode")).toBe(true);

    // Открытие дока выводит из Focus Mode, и тап по видоискателю при открытом доке игнорируется
    const btnMorph = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-morph-mode"));
    btnMorph.click();
    expect(root.classList.contains("cam-focus-mode")).toBe(false);
    sendPointer(viewport, { type: "pointerdown", clientX: 160, clientY: 240, target: viewport });
    sendPointer(viewport, { type: "pointerup" });
    expect(root.classList.contains("cam-focus-mode")).toBe(false);

    // Закрываем док, снова включаем Focus Mode и проверяем сброс на cleanup()
    const btnClose = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-morph-close"));
    btnClose.click();
    sendPointer(viewport, { type: "pointerdown", clientX: 160, clientY: 240, target: viewport });
    sendPointer(viewport, { type: "pointerup" });
    expect(root.classList.contains("cam-focus-mode")).toBe(true);
    view.cleanup();
    expect(root.classList.contains("cam-focus-mode")).toBe(false);
  });

  it("rotates capture toasts without immediate repeats or stacking, and blocks mode-switch toasts", () => {
    const toastEl = document.createElement("div");
    let sheetOpen = false;
    const visibilityLog = /** @type {boolean[]} */ ([]);
    const toast = createToastController(toastEl, {
      isBlocked: () => sheetOpen,
      onVisibilityChange: (v) => visibilityLog.push(v)
    });

    const texts = new Set();
    for (let i = 0; i < 6; i += 1) {
      toast.showCaptureToast({ mode: "manual" });
      texts.add(toastEl.children[1]?.textContent);
    }
    expect(texts.size).toBeGreaterThan(2);

    // Очередь без наслоения
    toast.dismiss();
    toast.show("Первый", { queue: true, durationMs: 1000 });
    toast.show("Второй", { queue: true, durationMs: 1000 });
    expect(toastEl.children[1]?.textContent).toBe("Первый");
    vi.advanceTimersByTime(1000);
    expect(toastEl.children[1]?.textContent).toBe("Второй");
    vi.advanceTimersByTime(1000);
    expect(toast.isVisible()).toBe(false);

    // Гигиена: поверх открытой шторки тосты не рисуются
    sheetOpen = true;
    expect(toast.showCaptureToast({ mode: "auto", score: 88 })).toBe(false);

    // При переключении режима съёмки в доке тосты не вызываются
    const view = mountScreen();
    const burstBtn = /** @type {HTMLButtonElement} */ (root.querySelector('[data-mode="burst"]'));
    burstBtn.click();
    expect(getState().settings.captureMode).toBe("burst");
    expect(visibilityLog.at(-1)).toBe(false);

    toast.destroy();
    view.cleanup();
  });
});
