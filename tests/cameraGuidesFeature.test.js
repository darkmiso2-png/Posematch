/* global document, window */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetFlashDiagnostics, withCaptureFlash } from "../src/services/cameraFlashService.js";
import { Haptics } from "../src/services/hapticsService.js";
import {
  computeHorizonRollDeg,
  createOrientationService,
  normalizeAngle180,
  requestOrientationPermission
} from "../src/services/orientationService.js";
import { createCameraGuidesOverlay } from "../src/ui/screens/cameraGuidesOverlay.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** Создаёт мок window с очередью слушателей deviceorientation / resize. */
function installWindowEvents(hasOrientation = true) {
  /** @type {Map<string, Set<(e: any) => void>>} */
  const map = new Map();
  const win = {
    ...(hasOrientation ? { DeviceOrientationEvent: class {} } : {}),
    screen: { orientation: { angle: 0 } },
    addEventListener: (/** @type {string} */ type, /** @type {(e: any) => void} */ fn) => {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type)?.add(fn);
    },
    removeEventListener: (/** @type {string} */ type, /** @type {(e: any) => void} */ fn) => {
      map.get(type)?.delete(fn);
    },
    dispatchEvent: (/** @type {{ type: string, [k: string]: any }} */ ev) => {
      map.get(ev.type)?.forEach((fn) => fn(ev));
      return true;
    }
  };
  vi.stubGlobal("window", win);
  return win;
}

/** @param {number} width @param {number} height */
function createViewportFixture(width, height) {
  const viewportBox = document.createElement("div");
  viewportBox.className = "viewport-box";
  viewportBox.getBoundingClientRect = () =>
    /** @type {DOMRect} */ ({
      width,
      height,
      top: 0,
      left: 0,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({})
    });
  const video = document.createElement("video");
  return { viewportBox, video };
}

/** @param {number | null} beta @param {number | null} gamma */
function dispatchOrientation(beta, gamma) {
  /** @type {any} */ (window).dispatchEvent({ type: "deviceorientation", beta, gamma });
}

describe("0.9b orientationService (horizon roll, hysteresis, iOS fallback)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("computes upright portrait roll across beta=90° without pole jump and handles landscape", () => {
    expect(normalizeAngle180(190)).toBe(-170);
    expect(normalizeAngle180(-190)).toBe(170);
    expect(computeHorizonRollDeg(90, 0, 0)).toBeCloseTo(0, 1);
    expect(computeHorizonRollDeg(80, -90, 0)).toBeCloseTo(-10, 1);
    expect(computeHorizonRollDeg(100, 90, 0)).toBeCloseTo(-10, 1);
    expect(computeHorizonRollDeg(0, -90, 90)).toBeCloseTo(0, 1);
    expect(computeHorizonRollDeg(0, 12, 0)).toBeCloseTo(12, 1);
  });

  it("applies hysteresis around 0° and stops cleanly on stop()", () => {
    installWindowEvents(true);
    const readings =
      /** @type {import("../src/services/orientationService.js").HorizonReading[]} */ ([]);
    const svc = createOrientationService({
      emaAlpha: 1,
      getScreenAngle: () => 0,
      onChange: (r) => readings.push(r)
    });
    svc.start();
    dispatchOrientation(90, 5);
    expect(readings.at(-1)?.isLevel).toBe(false);
    dispatchOrientation(90, 1.0);
    expect(readings.at(-1)?.isLevel).toBe(true);
    dispatchOrientation(90, 1.9);
    expect(readings.at(-1)?.isLevel).toBe(true);
    dispatchOrientation(90, 3.0);
    expect(readings.at(-1)?.isLevel).toBe(false);

    const countBeforeStop = readings.length;
    svc.stop();
    expect(svc.isActive()).toBe(false);
    dispatchOrientation(90, 0);
    expect(readings.length).toBe(countBeforeStop);
  });

  it("handles missing sensor and rejected iOS requestPermission silently", async () => {
    installWindowEvents(false);
    expect(await requestOrientationPermission()).toBe(false);
    const onChange = vi.fn();
    const svc = createOrientationService({ onChange });
    svc.start();
    expect(svc.isActive()).toBe(false);

    vi.stubGlobal("window", {
      DeviceOrientationEvent: {
        requestPermission: vi.fn().mockRejectedValue(new Error("Requires user gesture"))
      }
    });
    expect(await requestOrientationPermission()).toBe(false);
  });
});

describe("0.9b cameraGuidesOverlay (grid, aspect mask, horizon, countdown, screen flash)", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    installWindowEvents(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("fits 3×3 grid strictly inside active aspectRatio crop and hides mask on full", () => {
    const { viewportBox, video } = createViewportFixture(390, 844);
    const guides = createCameraGuidesOverlay({ viewportBox, video });
    const grid = /** @type {HTMLElement} */ (viewportBox.querySelector(".cam-grid"));
    const mask = /** @type {HTMLElement} */ (viewportBox.querySelector(".cam-aspect-mask"));
    const topBar = /** @type {HTMLElement} */ (viewportBox.querySelector(".cam-aspect-bar--top"));

    guides.sync({
      grid: true,
      horizonLevel: false,
      aspectRatio: "full",
      hasCameraError: false,
      isCameraScreen: true
    });
    expect(grid.classList.contains("is-on")).toBe(true);
    expect(mask.hidden).toBe(true);
    expect(mask.classList.contains("is-on")).toBe(false);
    expect(grid.style.width).toBe("100%");
    expect(grid.style.height).toBe("100%");

    guides.sync({
      grid: true,
      horizonLevel: false,
      aspectRatio: "1:1",
      hasCameraError: false,
      isCameraScreen: true
    });
    expect(mask.hidden).toBe(false);
    expect(mask.classList.contains("is-on")).toBe(true);
    const topPct11 = Number.parseFloat(topBar.style.height);
    expect(topPct11).toBeGreaterThan(25);
    expect(grid.style.top).toBe(topBar.style.height);
    expect(Number.parseFloat(grid.style.height)).toBeCloseTo((390 / 844) * 100, 1);

    guides.sync({
      grid: false,
      horizonLevel: false,
      aspectRatio: "4:3",
      hasCameraError: false,
      isCameraScreen: true
    });
    expect(grid.classList.contains("is-on")).toBe(false);
    expect(Number.parseFloat(topBar.style.height)).toBeLessThan(topPct11);

    // Безопасный fallback при 0×0 rect (jsdom без layout) — без NaN
    const zeroBox = createViewportFixture(0, 0);
    const zeroGuides = createCameraGuidesOverlay(zeroBox);
    zeroGuides.sync({
      grid: true,
      horizonLevel: false,
      aspectRatio: "1:1",
      hasCameraError: false,
      isCameraScreen: true
    });
    const zeroGrid = /** @type {HTMLElement} */ (zeroBox.viewportBox.querySelector(".cam-grid"));
    expect(zeroGrid.style.top).not.toContain("NaN");
    expect(Number.parseFloat(zeroGrid.style.height)).toBeGreaterThan(0);

    guides.cleanup();
    zeroGuides.cleanup();
  });

  it("rotates horizon, toggles .is-level strictly at 0° and fires single Haptics.tick()", () => {
    vi.stubGlobal("navigator", { vibrate: vi.fn(() => true) });
    const tickSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    const { viewportBox, video } = createViewportFixture(390, 844);
    const guides = createCameraGuidesOverlay({ viewportBox, video });
    const horizon = /** @type {HTMLElement} */ (viewportBox.querySelector(".cam-horizon"));
    const center = /** @type {HTMLElement} */ (viewportBox.querySelector(".cam-horizon-center"));

    guides.sync({
      grid: false,
      horizonLevel: true,
      aspectRatio: "full",
      hasCameraError: false,
      isCameraScreen: true
    });
    expect(horizon.classList.contains("is-on")).toBe(true);
    expect(horizon.classList.contains("is-level")).toBe(false);

    dispatchOrientation(90, 12);
    expect(horizon.classList.contains("is-level")).toBe(false);
    expect(center.style.transform).toContain("rotate(");
    expect(tickSpy).not.toHaveBeenCalled();

    // Плавный вход в 0° несколькими событиями
    for (let i = 0; i < 12; i += 1) dispatchOrientation(90, 0);
    expect(horizon.classList.contains("is-level")).toBe(true);
    expect(tickSpy).toHaveBeenCalledTimes(1);

    // Повторные события в 0° не спамят Haptics.tick()
    dispatchOrientation(90, 0.2);
    dispatchOrientation(90, -0.3);
    expect(tickSpy).toHaveBeenCalledTimes(1);

    guides.cleanup();
  });

  it("shows countdown 3→2→1, hides on null/error/cleanup and guards screen flash", async () => {
    const { viewportBox, video } = createViewportFixture(390, 844);
    const guides = createCameraGuidesOverlay({ viewportBox, video });
    const countdown = /** @type {HTMLElement} */ (viewportBox.querySelector(".cam-countdown"));
    const flashEl = /** @type {HTMLElement} */ (viewportBox.querySelector(".cam-screen-flash"));

    guides.sync({
      grid: true,
      horizonLevel: true,
      aspectRatio: "1:1",
      hasCameraError: false,
      isCameraScreen: true
    });

    for (const sec of [3, 2, 1]) {
      guides.setTimerCountdown(sec);
      expect(countdown.hidden).toBe(false);
      expect(countdown.classList.contains("is-on")).toBe(true);
      expect(countdown.textContent).toBe(String(sec));
    }
    guides.setTimerCountdown(null);
    expect(countdown.hidden).toBe(true);
    expect(countdown.textContent).toBe("");

    // Экранная вспышка при off не срабатывает; на передней и задней без torch включается и очищается в finally
    resetFlashDiagnostics();
    const screenFlashLog = /** @type {boolean[]} */ ([]);
    const setScreenFlash = (/** @type {boolean} */ on) => {
      screenFlashLog.push(on);
      guides.setScreenFlash(on);
    };

    await withCaptureFlash(
      { flashMode: "off", facingMode: "user", track: null, delayMs: 0, setScreenFlash },
      async () => "ok"
    );
    expect(screenFlashLog).toEqual([]);
    expect(flashEl.hidden).toBe(true);

    await withCaptureFlash(
      { flashMode: "on", facingMode: "environment", track: null, delayMs: 0, setScreenFlash },
      async () => {
        expect(flashEl.hidden).toBe(false);
        expect(flashEl.classList.contains("is-on")).toBe(true);
        return "ok";
      }
    );
    expect(screenFlashLog).toEqual([true, false]);
    expect(flashEl.hidden).toBe(true);

    await withCaptureFlash(
      { flashMode: "on", facingMode: "user", track: null, delayMs: 0, setScreenFlash },
      async () => {
        expect(flashEl.hidden).toBe(false);
        return "ok";
      }
    );
    expect(screenFlashLog).toEqual([true, false, true, false]);
    expect(flashEl.hidden).toBe(true);

    // Состояние «Нет доступа к камере» скрывает сетку, маску, горизонт и отсчёт
    guides.setTimerCountdown(2);
    guides.sync({
      grid: true,
      horizonLevel: true,
      aspectRatio: "1:1",
      hasCameraError: true,
      isCameraScreen: true
    });
    expect(viewportBox.querySelector(".cam-grid")?.classList.contains("is-on")).toBe(false);
    expect(viewportBox.querySelector(".cam-horizon")?.classList.contains("is-on")).toBe(false);
    expect(/** @type {HTMLElement} */ (viewportBox.querySelector(".cam-aspect-mask")).hidden).toBe(
      true
    );
    expect(countdown.hidden).toBe(true);

    guides.setScreenFlash(true);
    guides.cleanup();
    expect(flashEl.hidden).toBe(true);
  });

  it("keeps pointer-events: none and strict #34d399 only on .is-level in styles/cameraGuides.css", () => {
    const css = readFileSync("styles/cameraGuides.css", "utf8");
    for (const sel of [
      ".cam-grid",
      ".cam-aspect-mask",
      ".cam-horizon",
      ".cam-countdown",
      ".cam-screen-flash"
    ]) {
      const idx = css.indexOf(`${sel} {`);
      expect(idx).toBeGreaterThan(-1);
      const block = css.slice(idx, css.indexOf("}", idx));
      expect(block).toContain("pointer-events: none;");
    }
    expect(css).toContain(".cam-horizon.is-level .cam-horizon-center");
    expect(css).toContain("#34d399");
    expect(css).toContain("prefers-reduced-motion: reduce");
  });
});
