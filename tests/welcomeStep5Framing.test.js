/* global document, Event, window */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeWelcomeStep5FrameTransform } from "../src/core/welcomeLogic.js";
import { AudioFX } from "../src/services/audioFx.js";
import { createWelcomeOverlay } from "../src/ui/welcomeOverlay.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/**
 * @param {HTMLInputElement | null} slider
 * @param {number} val
 */
function dispatchSliderInput(slider, val) {
  if (!slider) throw new Error("Expected #wb-match-slider to exist");
  slider.value = String(val);
  slider.dispatchEvent(new Event("input"));
}

describe("WELCOME-V13 Step 5 — Frozen Acceptance Cases (AC-16..AC-22)", () => {
  /** @type {Map<string, Set<Function>>} */
  let winListeners;
  /** @type {Map<number, (ts: number) => void>} */
  let rafQueue;
  let rafSeq = 0;
  /** @type {ReturnType<typeof vi.fn>} */
  let cancelRafSpy;

  /** @param {number} ts */
  function flushRaf(ts) {
    const pending = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of pending) cb(ts);
  }

  beforeEach(() => {
    installPosesMinimalDom();
    winListeners = new Map();
    rafQueue = new Map();
    rafSeq = 0;
    cancelRafSpy = vi.fn((id) => {
      rafQueue.delete(id);
    });
    const requestRaf = vi.fn((cb) => {
      const id = (rafSeq += 1);
      rafQueue.set(id, cb);
      return id;
    });
    Object.assign(window, {
      addEventListener: vi.fn((ev, fn) => {
        if (!winListeners.has(ev)) winListeners.set(ev, new Set());
        winListeners.get(ev)?.add(fn);
      }),
      removeEventListener: vi.fn((ev, fn) => {
        winListeners.get(ev)?.delete(fn);
      }),
      requestAnimationFrame: requestRaf,
      cancelAnimationFrame: cancelRafSpy,
      matchMedia: () => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
      }),
      speechSynthesis: { speak: vi.fn(), cancel: vi.fn() }
    });
    vi.stubGlobal("requestAnimationFrame", requestRaf);
    vi.stubGlobal("cancelAnimationFrame", cancelRafSpy);
    AudioFX.setEnabled(true);
    AudioFX.setSoundProfile("kalimba");
    AudioFX.setShutterSoundId("crystal");
  });

  afterEach(() => {
    AudioFX.setEnabled(true);
    AudioFX.setSoundProfile("kalimba");
    AudioFX.setShutterSoundId("crystal");
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("AC-16: computeWelcomeStep5FrameTransform returns search framing at 42% on 390x844", () => {
    const tf = computeWelcomeStep5FrameTransform({
      score: 42,
      stageW: 390,
      stageH: 844,
      imgW: 600,
      imgH: 800
    });
    expect(tf.tier).toBe("search");
    expect(tf.score).toBe(42);
    expect(tf.dx).toBeLessThan(0);
    expect(tf.dy).toBeGreaterThan(0);
    expect(tf.rollDeg).toBeLessThan(0);
    expect(tf.camScale).toBeGreaterThan(1.1);
    expect(tf.camScale).toBeLessThanOrEqual(1.19);
    expect(tf.pitchDeg).toBe(-12);
    expect(tf.pitchDotTop).toBe(79.2);
    expect(tf.cw).toBeCloseTo(633, 1);
    expect(tf.ch).toBe(844);
    expect(tf.ox).toBeCloseTo(-121.5, 1);
    expect(tf.oy).toBe(0);
  });

  it("AC-17: computeWelcomeStep5FrameTransform returns hint framing at 68% and safe corner scale at 83% SE", () => {
    const tf68 = computeWelcomeStep5FrameTransform({
      score: 68,
      stageW: 390,
      stageH: 844,
      imgW: 600,
      imgH: 800
    });
    expect(tf68.tier).toBe("hint");
    expect(Math.abs(tf68.dx)).toBeLessThan(28);
    expect(Math.abs(tf68.rollDeg)).toBeLessThan(7.2);
    expect(tf68.camScale).toBeGreaterThan(1);
    expect(tf68.camScale).toBeLessThan(1.15);

    const tf83Se = computeWelcomeStep5FrameTransform({
      score: 83,
      stageW: 375,
      stageH: 667,
      imgW: 600,
      imgH: 800
    });
    expect(tf83Se.tier).toBe("hint");
    expect(tf83Se.camScale).toBeGreaterThanOrEqual(1.04);
  });

  it("AC-18: computeWelcomeStep5FrameTransform returns exact 1:1 lock transform at 85% and 88%", () => {
    for (const score of [85, 88]) {
      const tf = computeWelcomeStep5FrameTransform({
        score,
        stageW: 390,
        stageH: 844,
        imgW: 600,
        imgH: 800
      });
      expect(tf.tier).toBe("lock");
      expect(tf.dx).toBe(0);
      expect(tf.dy).toBe(0);
      expect(tf.rollDeg).toBe(0);
      expect(tf.pitchDeg).toBe(0);
      expect(tf.pitchDotTop).toBe(50);
      expect(tf.camScale).toBe(1);
    }
  });

  it("AC-19: computeWelcomeStep5FrameTransform sanitizes NaN and non-positive dimensions safely", () => {
    const tf = computeWelcomeStep5FrameTransform({
      score: Number.NaN,
      stageW: 0,
      stageH: -10,
      imgW: Number.NaN,
      imgH: 0
    });
    expect(tf.tier).toBe("search");
    expect(tf.score).toBe(42);
    for (const val of [
      tf.score,
      tf.gap,
      tf.dx,
      tf.dy,
      tf.rollDeg,
      tf.camScale,
      tf.pitchDeg,
      tf.pitchDotTop,
      tf.sc,
      tf.cw,
      tf.ch,
      tf.ox,
      tf.oy,
      tf.pivX,
      tf.pivY
    ]) {
      expect(Number.isFinite(val)).toBe(true);
    }
  });

  it("AC-20: Step 5 opens at 42% with 0 deviceorientation listeners, unlocked slider, and translated photo layer", () => {
    vi.stubGlobal("DeviceOrientationEvent", class MockDoe {});
    const root = document.createElement("div");
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step5" });

    const stage = root.querySelector("#wb-step3-wrapper");
    const slider = /** @type {HTMLInputElement | null} */ (root.querySelector("#wb-match-slider"));
    const hudPct = root.querySelector("#wb-hud-pct");
    const photoLayer = /** @type {HTMLElement | null} */ (
      root.querySelector("#wb-photo-cam-layer")
    );

    expect(hudPct?.textContent).toBe("42%");
    expect(slider?.value).toBe("42");
    expect(slider?.disabled).toBe(false);
    expect(winListeners.get("deviceorientation")?.size ?? 0).toBe(0);
    expect(stage?.classList.contains("is-locked")).toBe(false);
    expect(typeof photoLayer?.style.transform).toBe("string");
    expect(photoLayer?.style.transform).toContain("translate3d");

    overlay.destroy();
  });

  it("AC-21: Step 5 slider handles interrupted hold and full 0.8s auto-shutter with drag 88->92 and reset", () => {
    let fakeNow = 1000;
    vi.spyOn(Date, "now").mockImplementation(() => fakeNow);
    const kalimbaSpy = vi.spyOn(AudioFX, "kalimbaReadyChord");
    const shutterSpy = vi.spyOn(AudioFX, "shutter");

    const root = document.createElement("div");
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step5" });
    flushRaf(0);

    const stage = root.querySelector("#wb-step3-wrapper");
    const slider = /** @type {HTMLInputElement | null} */ (root.querySelector("#wb-match-slider"));
    const photoLayer = /** @type {HTMLElement | null} */ (
      root.querySelector("#wb-photo-cam-layer")
    );

    // (a) Interrupted hold: 88 -> ts=200 -> 60
    cancelRafSpy.mockClear();
    dispatchSliderInput(slider, 88);
    flushRaf(200);
    dispatchSliderInput(slider, 60);
    expect(cancelRafSpy).toHaveBeenCalled();
    expect(stage?.classList.contains("is-holding")).toBe(false);
    expect(stage?.classList.contains("is-locked")).toBe(false);
    expect(shutterSpy).toHaveBeenCalledTimes(0);

    // (b) Full 0.8s hold: 88 -> ts=0 -> ts=400 (+ drag to 92) -> ts=800 -> 60
    fakeNow += 400;
    kalimbaSpy.mockClear();
    dispatchSliderInput(slider, 88);
    flushRaf(0);
    expect(stage?.classList.contains("is-locked")).toBe(true);
    expect(stage?.classList.contains("is-holding")).toBe(true);
    expect(stage?.classList.contains("is-captured")).toBe(false);
    expect(kalimbaSpy).toHaveBeenCalledWith(true);
    expect(shutterSpy).toHaveBeenCalledTimes(0);

    flushRaf(400);
    dispatchSliderInput(slider, 92);
    expect(stage?.classList.contains("is-holding")).toBe(true);
    expect(stage?.classList.contains("is-captured")).toBe(false);
    expect(shutterSpy).toHaveBeenCalledTimes(0);
    expect(kalimbaSpy).toHaveBeenCalledTimes(1);

    flushRaf(800);
    expect(stage?.classList.contains("is-holding")).toBe(false);
    expect(stage?.classList.contains("is-locked")).toBe(true);
    expect(stage?.classList.contains("is-captured")).toBe(true);
    expect(shutterSpy).toHaveBeenCalledTimes(1);
    expect(shutterSpy).toHaveBeenCalledWith(false);
    expect(photoLayer?.style.transform).toBe("none");

    dispatchSliderInput(slider, 60);
    expect(stage?.classList.contains("is-locked")).toBe(false);
    expect(stage?.classList.contains("is-captured")).toBe(false);

    overlay.destroy();
  });

  it("AC-22: Step 5 -> Step 4, offline ph.onerror, and pauseTransient/destroy clean photo inline styles and cancel holdRaf", () => {
    const root = document.createElement("div");
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step5" });
    flushRaf(0);

    const photoLayer = /** @type {HTMLElement | null} */ (
      root.querySelector("#wb-photo-cam-layer")
    );
    const photoImg = /** @type {HTMLImageElement | null} */ (root.querySelector("#wb-hero-photo"));
    const slider = /** @type {HTMLInputElement | null} */ (root.querySelector("#wb-match-slider"));
    expect(photoImg?.classList.contains("is-cam-framed")).toBe(true);
    expect(photoLayer?.style.transform).toContain("translate3d");

    overlay.goToStep("v13-welcome-step4", -1);
    expect(photoImg?.classList.contains("is-cam-framed")).toBe(false);
    expect(photoLayer?.style.transform).toBe("");
    expect(photoLayer?.style.transformOrigin).toBe("");
    expect(photoImg?.style.left).toBe("");
    expect(photoImg?.style.top).toBe("");
    expect(photoImg?.style.width).toBe("");
    expect(photoImg?.style.height).toBe("");

    overlay.goToStep("v13-welcome-step5", 1);
    expect(photoImg?.classList.contains("is-cam-framed")).toBe(true);
    /** @type {any} */ (photoImg)?.onerror?.();
    expect(root.querySelector("#wb-hud-state")?.textContent).toBe("Офлайн");
    expect(
      root
        .querySelector("#wb-s3-whisper-text")
        ?.parentElement?.classList.contains("wb-mentor-strip--warn")
    ).toBe(true);
    expect(slider?.disabled).toBe(false);

    cancelRafSpy.mockClear();
    dispatchSliderInput(slider, 88);
    overlay.pauseTransient();
    expect(cancelRafSpy).toHaveBeenCalled();
    expect(photoImg?.classList.contains("is-cam-framed")).toBe(false);
    expect(photoLayer?.style.transform).toBe("");
    expect(photoLayer?.style.transformOrigin).toBe("");
    expect(photoImg?.style.left).toBe("");
    expect(photoImg?.style.top).toBe("");
    expect(photoImg?.style.width).toBe("");
    expect(photoImg?.style.height).toBe("");

    overlay.goToStep("v13-welcome-step5", 1);
    cancelRafSpy.mockClear();
    dispatchSliderInput(slider, 88);
    overlay.destroy();
    expect(cancelRafSpy).toHaveBeenCalled();
    expect(photoImg?.classList.contains("is-cam-framed")).toBe(false);
    expect(photoLayer?.style.transform).toBe("");
    expect(photoLayer?.style.transformOrigin).toBe("");
    expect(photoImg?.style.left).toBe("");
    expect(photoImg?.style.top).toBe("");
    expect(photoImg?.style.width).toBe("");
    expect(photoImg?.style.height).toBe("");
  });
});
