/* global document, Event */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  getState,
  navigateTo,
  setActiveReference,
  updateRuntime,
  updateSettings
} from "../src/state/store.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

function makeRef() {
  const skel = createDefaultSkeleton();
  return {
    id: "pose-test-v2",
    name: "Тестовая поза",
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

describe("Camera v2 UI: header, 4 HUD states, denied overlay, dock & toast safe zones", () => {
  /** @type {HTMLElement} */
  let root;
  let onSwitchCamera = vi.fn();
  let onRetryCamera = vi.fn();
  let onManualShutter = vi.fn();
  let onDockOpenChange = vi.fn();

  beforeEach(() => {
    installPosesMinimalDom();
    root = document.createElement("section");
    onSwitchCamera = vi.fn();
    onRetryCamera = vi.fn();
    onManualShutter = vi.fn();
    onDockOpenChange = vi.fn();
    navigateTo("camera");
    setActiveReference(makeRef());
    updateSettings({ captureMode: "auto", autoThreshold: 80, timer: 0, parktronic: true });
    updateRuntime({ cameraReady: true, cameraError: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function mountScreen() {
    const view = createCameraScreen(root, {
      onSwitchCamera,
      onRetryCamera,
      onManualShutter,
      onDockOpenChange
    });
    view.render(getState());
    return view;
  }

  it("renders single-line header with clickable optical #hud-pill", () => {
    const view = mountScreen();
    const hudPill = /** @type {HTMLElement} */ (root.querySelector("#hud-pill"));
    expect(hudPill).not.toBeNull();
    expect(hudPill.tagName).toBe("BUTTON");
    expect(hudPill.classList.contains("is-optical")).toBe(true);

    const btnTimer = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-cam-timer"));
    btnTimer.click();
    view.render(getState());
    expect(getState().settings.timer).toBe(3);
    expect(btnTimer.classList.contains("is-on")).toBe(true);
    btnTimer.click();
    expect(getState().settings.timer).toBe(5);

    const btnFlash = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-cam-flash"));
    btnFlash.click();
    expect(btnFlash.classList.contains("is-on")).toBe(true);
    btnFlash.click();
    expect(btnFlash.classList.contains("is-flash-on")).toBe(true);

    const btnSettings = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-cam-settings"));
    btnSettings.click();
    expect(getState().currentScreen).toBe("settings");

    navigateTo("camera");
    const btnHub = /** @type {HTMLButtonElement} */ (root.querySelector("#cam-btn-hub"));
    btnHub.click();
    expect(getState().currentScreen).toBe("hub");
    view.cleanup();
  });

  it("handles 4 HUD tracking states (free, waiting, in_frame, locked with strict #34D399)", () => {
    const view = mountScreen();
    const hudPill = /** @type {HTMLElement} */ (root.querySelector("#hud-pill"));
    const hudScore = /** @type {HTMLElement} */ (root.querySelector("#hud-score"));
    const hudHint = /** @type {HTMLElement} */ (root.querySelector("#hud-hint"));
    const fgCircle = /** @type {SVGCircleElement} */ (root.querySelector("#hud-ring-fg"));
    const btnShutter = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-manual-shutter"));

    getState().activeReference = null;
    view.render(getState());
    view.updateHud(0, "", 0, "free");
    expect(hudPill.hidden).toBe(true);
    expect(hudHint.classList.contains("is-hidden")).toBe(true);
    expect(btnShutter.disabled).toBe(false);

    setActiveReference(makeRef());
    view.render(getState());
    view.updateHud(0, "Встань в кадр", 0, "waiting");
    expect(hudPill.classList.contains("is-hidden")).toBe(true);
    expect(hudHint.textContent).toBe("Встань в кадр");
    expect(hudHint.classList.contains("is-hidden")).toBe(false);

    view.updateHud(74, "Выровняй плечи", 0, "in_frame");
    expect(hudPill.classList.contains("is-hidden")).toBe(false);
    expect(hudPill.classList.contains("is-lock")).toBe(false);
    expect(hudScore.textContent).toBe("74%");
    expect(fgCircle.style.stroke).not.toBe("#34D399");
    expect(hudScore.style.color).not.toBe("#34D399");

    view.updateHud(88, "Замри", 400, "locked");
    expect(hudPill.classList.contains("is-lock")).toBe(true);
    expect(hudHint.classList.contains("is-lock")).toBe(true);
    expect(fgCircle.style.stroke).toBe("#34D399");
    expect(hudScore.style.color).toBe("#34D399");
    view.cleanup();
  });

  it("renders Camera Access Denied overlay with puzzled Pozy, hides HUD and blocks shutter", () => {
    const view = mountScreen();
    view.setCameraErrorInfo({
      code: "permission",
      title: "Нет разрешения",
      message: "Доступ запрещён",
      canRetry: true
    });
    updateRuntime({ cameraReady: false, cameraError: "Доступ запрещён" });
    view.render(getState());

    const fallback = /** @type {HTMLElement} */ (root.querySelector("#camera-fallback"));
    const title = /** @type {HTMLElement} */ (root.querySelector("#camera-error-title"));
    const sub = /** @type {HTMLElement} */ (root.querySelector("#camera-error-msg"));
    const btnRetry = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-retry-cam"));
    const btnHub = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-fallback-hub"));
    const btnShutter = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-manual-shutter"));
    const hudPill = /** @type {HTMLElement} */ (root.querySelector("#hud-pill"));

    const squircle = /** @type {HTMLElement} */ (fallback.querySelector(".pozy-squircle"));
    expect(fallback.hidden).toBe(false);
    expect(squircle).not.toBeNull();
    expect(squircle.classList.contains("pozy-squircle--lg")).toBe(true);
    expect(squircle.dataset.emotion).toBe("puzzled");
    expect(
      squircle.querySelector(".pozy-eyes-group")?.querySelectorAll("path").length
    ).toBeGreaterThanOrEqual(2);
    expect(title.textContent).toBe("Нет доступа к камере");
    expect(sub.textContent).toContain("Дай заглянуть в камеру");
    expect(btnRetry.textContent).toBe("Включить камеру");
    expect(btnHub.textContent).toBe("Позы");
    expect(btnShutter.disabled).toBe(true);
    expect(hudPill.hidden).toBe(true);

    btnRetry.click();
    expect(onRetryCamera).toHaveBeenCalledTimes(1);
    btnHub.click();
    expect(getState().currentScreen).toBe("hub");
    view.cleanup();
  });

  it("switches captureMode and autoThreshold (70-95%) in morph dock without emitting toasts", () => {
    const view = mountScreen();
    const trigger = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-morph-mode"));
    const dock = /** @type {HTMLElement} */ (root.querySelector("#morph-dock"));
    const slider = /** @type {HTMLInputElement} */ (root.querySelector("#dock-threshold-slider"));
    const threshShell = /** @type {HTMLElement} */ (root.querySelector(".thresh-shell"));

    trigger.click();
    expect(dock.classList.contains("is-expanded")).toBe(true);
    expect(onDockOpenChange).toHaveBeenLastCalledWith(true);

    const btnManual = /** @type {HTMLButtonElement} */ (
      root.querySelector('button[data-mode="manual"]')
    );
    const btnBurst = /** @type {HTMLButtonElement} */ (
      root.querySelector('button[data-mode="burst"]')
    );

    btnManual.click();
    view.render(getState());
    expect(getState().settings.captureMode).toBe("manual");
    expect(threshShell.classList.contains("is-hidden")).toBe(true);

    btnBurst.click();
    view.render(getState());
    expect(getState().settings.captureMode).toBe("burst");
    expect(threshShell.classList.contains("is-hidden")).toBe(false);

    slider.value = "90";
    slider.dispatchEvent(new Event("input"));
    view.render(getState());
    expect(getState().settings.autoThreshold).toBe(90);
    expect(getState().settings.threshold).toBe(90);

    const closeBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-morph-close"));
    closeBtn.click();
    expect(dock.classList.contains("is-expanded")).toBe(false);
    expect(onDockOpenChange).toHaveBeenLastCalledWith(false);
    view.cleanup();
  });

  it("switches Передняя / Задняя camera and keeps 168px / 292px toast safe zones in CSS", () => {
    const view = mountScreen();
    const btnSwitch = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-switch-camera"));
    expect(btnSwitch.hidden).toBe(true);

    view.setCameraList(
      [
        /** @type {MediaDeviceInfo} */ ({ deviceId: "f1", label: "Передняя камера" }),
        /** @type {MediaDeviceInfo} */ ({ deviceId: "r1", label: "Задняя камера" })
      ],
      "f1",
      "user"
    );
    expect(btnSwitch.hidden).toBe(false);
    expect(btnSwitch.title).toContain("Задняя");
    expect(`${btnSwitch.title} ${btnSwitch.getAttribute("aria-label")}`).not.toMatch(/фронт|тыл/i);

    btnSwitch.click();
    expect(onSwitchCamera).toHaveBeenCalledTimes(1);

    const css = readFileSync(resolve(process.cwd(), "styles/camera.css"), "utf8");
    expect(css).toContain(".app-shell.is-camera-screen .topbar");
    expect(css).toContain("168px");
    expect(css).toContain("292px");
    view.cleanup();
  });
});
