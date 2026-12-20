/* global document */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  clearPoseQueue,
  getState,
  navigateTo,
  setActiveReference,
  startPoseQueue,
  updateRuntime,
  updateSettings
} from "../src/state/store.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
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

describe("QA Wave 4 Regression: Camera Flow (BUG-48, BUG-58, BUG-63, BUG-03, BUG-04, BUG-31)", () => {
  /** @type {HTMLElement} */
  let appShell;
  /** @type {HTMLElement} */
  let root;

  beforeEach(() => {
    installPosesMinimalDom();
    vi.useFakeTimers();
    appShell = document.createElement("main");
    appShell.className = "app-shell is-camera-screen";
    root = document.createElement("section");
    root.id = "screen-camera";
    appShell.appendChild(root);
    clearPoseQueue();
    navigateTo("camera");
    updateSettings({
      captureMode: "auto",
      autoThreshold: 80,
      timer: 0,
      parktronic: true
    });
    updateRuntime({ cameraReady: true, cameraError: null, holdMs: 0 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** @param {Record<string, any>} [extra] */
  function mountCamera(extra = {}) {
    const view = createCameraScreen(root, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: vi.fn(),
      onDockOpenChange: vi.fn(),
      onSeriesPoseStep: vi.fn(),
      ...extra
    });
    view.render(getState());
    return view;
  }

  it("BUG-48: keeps series pill visible when capture toast shows and lifts toast above series bar via .has-series-bar", () => {
    const st = getState();
    const p1 = makeRef(st.presets[0].id, "Поза 1");
    const p2 = makeRef(st.presets[1].id, "Поза 2");
    setActiveReference(p1);
    startPoseQueue([p1.id, p2.id]);

    const view = mountCamera();
    const bar = /** @type {HTMLElement} */ (root.querySelector("#cam-series-bar"));
    expect(bar.hidden).toBe(false);
    expect(root.classList.contains("has-series-bar")).toBe(true);
    expect(appShell.classList.contains("has-series-bar")).toBe(true);

    view.setSeriesToastHidden(true);
    expect(bar.hidden).toBe(false);
    expect(bar.classList.contains("is-toast-hidden")).toBe(false);
    expect(bar.getAttribute("aria-hidden")).not.toBe("true");

    const css = readFileSync(resolve(process.cwd(), "styles/camera.css"), "utf8");
    expect(css).toContain(".app-shell.is-camera-screen.has-series-bar .app-toast");
    expect(css).toMatch(/has-series-bar\s+\.app-toast\s*\{[^}]*bottom:\s*calc\(21[0-9]px/s);

    getState().activeReference = null;
    view.render(getState());
    expect(root.classList.contains("has-series-bar")).toBe(false);
    expect(appShell.classList.contains("has-series-bar")).toBe(false);
    view.cleanup();
  });

  it("BUG-58: renders live .cam-peek-pose during horizontal swipe and restores touch-action", () => {
    const st = getState();
    const p1 = makeRef(st.presets[0].id, "Поза 1");
    const p2 = makeRef(st.presets[1].id, "Поза 2");
    const p3 = makeRef(st.presets[2].id, "Поза 3");
    setActiveReference(p1);
    startPoseQueue([p1.id, p2.id, p3.id]);

    const view = mountCamera();
    const viewport = /** @type {HTMLElement} */ (root.querySelector(".viewport-box"));
    expect(viewport.classList.contains("is-series-swipeable")).toBe(true);

    const fxCss = readFileSync(resolve(process.cwd(), "styles/cameraFx.css"), "utf8");
    expect(fxCss).toContain(".cam-peek-pose");
    expect(fxCss).toContain("touch-action: none");

    sendPointer(viewport, {
      type: "pointerdown",
      pointerId: 7,
      clientX: 260,
      clientY: 320,
      target: viewport
    });
    sendPointer(viewport, {
      type: "pointermove",
      pointerId: 7,
      clientX: 190,
      clientY: 324
    });

    const peek = /** @type {HTMLElement | null} */ (root.querySelector(".cam-peek-pose"));
    expect(peek).not.toBeNull();
    expect(peek?.hidden).toBe(false);
    expect(peek?.classList.contains("is-dragging")).toBe(true);
    expect(Number(peek?.style.opacity || 0)).toBeGreaterThan(0);

    sendPointer(viewport, { type: "pointerup", pointerId: 7 });
    expect(getState().poseQueueIndex).toBe(1);
    expect(peek?.classList.contains("is-dragging")).toBe(false);
    expect(peek?.hidden).toBe(true);
    view.cleanup();
  });

  it("BUG-63: shows .cam-nopose-card when activeReference is null, wires actions & hides Авто mode", () => {
    getState().activeReference = null;
    const onOpenUploadPhoto = vi.fn();
    const view = mountCamera({ onOpenUploadPhoto });

    const card = /** @type {HTMLElement | null} */ (root.querySelector(".cam-nopose-card"));
    expect(card).not.toBeNull();
    expect(card?.querySelector(".pozy-squircle")).not.toBeNull();

    const btnIdeas = /** @type {HTMLButtonElement | null} */ (
      root.querySelector("#btn-nopose-ideas")
    );
    const btnChoose = /** @type {HTMLButtonElement | null} */ (
      root.querySelector("#btn-nopose-choose")
    );
    const btnUpload = /** @type {HTMLButtonElement | null} */ (
      root.querySelector("#btn-nopose-upload")
    );
    expect(btnIdeas?.querySelector(".cam-ai-title")?.textContent).toContain("Подкинь идею");
    expect(btnChoose?.querySelector("span")?.textContent).toContain("Выбрать позу");
    expect(btnUpload?.querySelector("span")?.textContent).toContain("Из фото");

    const autoBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelector('button[data-mode="auto"]')
    );
    expect(autoBtn?.hidden || autoBtn?.disabled).toBe(true);
    const modeLabel = root
      .querySelector("#btn-morph-mode")
      ?.querySelector(".morph-trigger-lbl")?.textContent;
    expect(modeLabel).toBe("Ручной");

    btnUpload?.click();
    expect(onOpenUploadPhoto).toHaveBeenCalledTimes(1);

    btnChoose?.click();
    expect(getState().currentScreen).toBe("hub");

    // Убрать позу в «Режим» переводит в свободную съёмку (+ Выбрать позу) без возврата карточки
    navigateTo("camera");
    setActiveReference(makeRef("pose-clear-test"));
    view.render(getState());
    expect(root.querySelector("#cam-nopose-stage")?.hasAttribute("hidden")).toBe(true);

    root.querySelector("#btn-morph-mode")?.dispatchEvent(/** @type {any} */ ({ type: "click" }));
    root.querySelector("#btn-clear-pose")?.dispatchEvent(/** @type {any} */ ({ type: "click" }));
    expect(getState().activeReference).toBeNull();
    expect(root.querySelector("#cam-nopose-stage")?.hasAttribute("hidden")).toBe(true);
    expect(
      root.querySelector("#btn-cam-freepose-choose")?.parentElement?.hasAttribute("hidden")
    ).toBe(false);
    view.cleanup();

    // Без onOpenUploadPhoto кнопка «Загрузить фото» переводит в «hub»
    const fallbackView = mountCamera();
    root.querySelector("#btn-nopose-upload")?.dispatchEvent(/** @type {any} */ ({ type: "click" }));
    expect(getState().currentScreen).toBe("hub");
    fallbackView.cleanup();
  });

  it("BUG-03: keeps closing dock pane visible during CSS collapse to eliminate empty black bar flash", () => {
    setActiveReference(makeRef("pose-dock-close"));
    const view = mountCamera();
    const viewBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-morph-view"));
    const viewClose = /** @type {HTMLButtonElement} */ (
      root.querySelector("#btn-morph-view-close")
    );
    const viewPane = /** @type {HTMLElement} */ (root.querySelector("#morph-pane-view"));

    viewBtn.click();
    expect(viewPane.classList.contains("is-active")).toBe(true);
    expect(view.isDockOpen()).toBe(true);

    viewClose.click();
    expect(view.isDockOpen()).toBe(false);
    expect(viewPane.classList.contains("is-active")).toBe(false);
    expect(viewPane.classList.contains("is-closing")).toBe(true);

    vi.advanceTimersByTime(400);
    expect(viewPane.classList.contains("is-closing")).toBe(false);

    const styleCss = readFileSync(resolve(process.cwd(), "styles/cameraStyleOverlay.css"), "utf8");
    expect(styleCss).toContain(".morph-pane.is-closing");
    view.cleanup();
  });

  it("BUG-04: dismisses toasts on opening Вид / Режим съёмки and exposes isDockOpen()", () => {
    setActiveReference(makeRef("pose-toast-dock"));
    const onCancelToasts = vi.fn();
    const view = mountCamera({ onCancelToasts });
    expect(view.isDockOpen()).toBe(false);

    root.querySelector("#btn-morph-view")?.dispatchEvent(/** @type {any} */ ({ type: "click" }));
    expect(view.isDockOpen()).toBe(true);
    expect(onCancelToasts).toHaveBeenCalledTimes(1);

    root
      .querySelector("#btn-morph-view-close")
      ?.dispatchEvent(/** @type {any} */ ({ type: "click" }));
    expect(view.isDockOpen()).toBe(false);

    root.querySelector("#btn-morph-mode")?.dispatchEvent(/** @type {any} */ ({ type: "click" }));
    expect(view.isDockOpen()).toBe(true);
    expect(onCancelToasts).toHaveBeenCalledTimes(2);

    const camCss = readFileSync(resolve(process.cwd(), "styles/camera.css"), "utf8");
    expect(camCss).toMatch(/has-morph-open\s+\.app-toast\s*\{[^}]*z-index:\s*2[0-7]/s);
    view.cleanup();
  });

  it("BUG-31: enforces 0% hidden, 1-44% #CBD5E1/#F8FAFC, 45..threshold-1 #F59E0B, >=threshold #34D399", () => {
    setActiveReference(makeRef("pose-hud-tiers"));
    updateSettings({ autoThreshold: 80 });
    const view = mountCamera();
    const hudPill = /** @type {HTMLElement} */ (root.querySelector("#hud-pill"));
    const hudScore = /** @type {HTMLElement} */ (root.querySelector("#hud-score"));
    const hudHint = /** @type {HTMLElement} */ (root.querySelector("#hud-hint"));
    const fgCircle = /** @type {SVGCircleElement} */ (root.querySelector("#hud-ring-fg"));

    // 0% -> пилюля скрыта, подсказка «Встань в кадр»
    view.updateHud(0, "", 0, "in_frame");
    expect(hudPill.classList.contains("is-hidden")).toBe(true);
    expect(hudHint.textContent).toBe("Встань в кадр");

    // 1-44% -> нейтрально серебристый #CBD5E1 / #F8FAFC (НЕ янтарный!)
    view.updateHud(28, "Отойди чуть дальше", 0, "in_frame");
    expect(hudPill.classList.contains("is-hidden")).toBe(false);
    expect(hudPill.classList.contains("is-hint")).toBe(false);
    expect(hudPill.classList.contains("is-lock")).toBe(false);
    expect(fgCircle.style.stroke).toBe("#CBD5E1");
    expect(hudScore.style.color).toBe("#F8FAFC");
    expect(hudHint.classList.contains("is-hint")).toBe(false);

    // 45..threshold-1 -> янтарный #F59E0B
    view.updateHud(45, "Подними руку", 0, "in_frame");
    expect(hudPill.classList.contains("is-hint")).toBe(true);
    expect(fgCircle.style.stroke).toBe("#F59E0B");
    expect(hudHint.classList.contains("is-hint")).toBe(true);

    // >= threshold -> изумрудный #34D399
    view.updateHud(80, "Держи...", 200, "locked");
    expect(hudPill.classList.contains("is-lock")).toBe(true);
    expect(fgCircle.style.stroke).toBe("#34D399");
    expect(hudScore.style.color).toBe("#34D399");
    view.cleanup();
  });
});
