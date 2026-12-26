/* global document */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "../src/state/storeHelpers.js";
import { createFloatingTabBar } from "../src/ui/floatingTabBar.js";
import { computeIsPozyArmed } from "../src/ui/floatingTabBarArmed.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();

/** @param {string} relPath */
function readRepoFile(relPath) {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

/** @param {any} root */
function collectElements(root) {
  /** @type {any[]} */
  const out = [];
  const walk = (n) => {
    for (const c of n?.children || []) {
      out.push(c);
      walk(c);
    }
  };
  walk(root);
  return out;
}

describe("FT-07: Floating TabBar Pozy Armed Choreography", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installPosesMinimalDom();
    const baseCreateElement = document.createElement;
    document.createElement = (/** @type {string} */ tag) => {
      const el = /** @type {any} */ (baseCreateElement(tag));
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("computeIsPozyArmed truth table: armed ONLY on hub + activeReference + !seriesMode", () => {
    const base = createInitialState();
    const ref = base.presets[0];

    expect(
      computeIsPozyArmed({ ...base, currentScreen: "hub", activeReference: ref, seriesMode: false })
    ).toBe(true);
    expect(
      computeIsPozyArmed({
        ...base,
        currentScreen: "hub",
        activeReference: null,
        seriesMode: false
      })
    ).toBe(false);
    expect(
      computeIsPozyArmed({ ...base, currentScreen: "hub", activeReference: ref, seriesMode: true })
    ).toBe(false);
    for (const screen of /** @type {const} */ ([
      "ideas",
      "gallery",
      "settings",
      "camera",
      "calibration"
    ])) {
      expect(
        computeIsPozyArmed({
          ...base,
          currentScreen: screen,
          activeReference: ref,
          seriesMode: false
        })
      ).toBe(false);
    }
  });

  it("triggers happy (∩ ∩ + 2 sparkles), pulse wave & pulseSeq, then resets to idle after 1150ms", () => {
    const container = document.createElement("div");
    const scrim = document.createElement("div");
    const tabBar = createFloatingTabBar({
      container: /** @type {any} */ (container),
      scrimEl: /** @type {any} */ (scrim),
      onNavigate: vi.fn()
    });

    const state = createInitialState();
    state.currentScreen = "hub";
    state.activeReference = null;
    tabBar.render(state);

    const nav = container.children[0];
    const camSlot = /** @type {any} */ (nav.querySelector(".tab-cam-slot"));
    const camBtn = /** @type {any} */ (nav.querySelector(".tab-cam-btn"));
    const camLabel = /** @type {any} */ (nav.querySelector(".tab-cam-label"));
    const squircle = /** @type {any} */ (nav.querySelector(".pozy-squircle"));

    expect(camLabel.textContent).toBe("Камера");
    expect(camLabel.classList.contains("is-visible")).toBe(true);
    expect(camLabel.classList.contains("is-armed")).toBe(false);
    expect(camBtn.getAttribute("aria-label")).toBe("Открыть камеру");
    expect(squircle.dataset.emotion).toBe("idle");

    state.activeReference = state.presets[0];
    tabBar.render(state);

    expect(camSlot.classList.contains("is-armed")).toBe(true);
    expect(camBtn.classList.contains("is-armed")).toBe(true);
    expect(camBtn.classList.contains("is-reacting")).toBe(true);
    expect(camLabel.textContent).toBe("Снять");
    expect(camLabel.classList.contains("is-visible")).toBe(true);
    expect(camLabel.classList.contains("is-armed")).toBe(true);
    expect(camBtn.getAttribute("aria-label")).toBe("Снимать выбранную позу");
    expect(camSlot.dataset.pulseSeq).toBe("1");

    expect(squircle.dataset.emotion).toBe("happy");
    expect(squircle.classList.contains("is-happy")).toBe(true);
    expect(squircle.querySelector(".pozy-squircle-wave")).not.toBeNull();

    const eyesGroup = squircle.querySelector(".pozy-eyes-group");
    const eyePaths = (eyesGroup?.children || []).filter(
      (/** @type {any} */ n) => n.tagName === "PATH"
    );
    expect(eyePaths).toHaveLength(2);
    expect(eyePaths[0].getAttribute("d")).toBe("M 16.3 37.4 C 18.6 31.2 24.4 31.2 26.7 37.0");
    expect(eyePaths[1].getAttribute("d")).toBe("M 47.7 37.4 C 45.4 31.2 39.6 31.2 37.3 37.0");

    const visibleSparkles = collectElements(squircle).filter(
      (n) => n.classList?.contains("pozy-sparkle-stage") && n.classList?.contains("is-visible")
    );
    expect(visibleSparkles).toHaveLength(2);

    vi.advanceTimersByTime(1149);
    expect(camBtn.classList.contains("is-reacting")).toBe(true);
    expect(squircle.dataset.emotion).toBe("happy");

    vi.advanceTimersByTime(1);
    expect(camBtn.classList.contains("is-reacting")).toBe(false);
    expect(squircle.dataset.emotion).toBe("idle");
    expect(camBtn.classList.contains("is-armed")).toBe(true);
    expect(camLabel.classList.contains("is-visible")).toBe(true);

    tabBar.destroy();
  });

  it("rapid pose switching restarts 1150ms timer cleanly and increments pulseSeq", () => {
    const container = document.createElement("div");
    const tabBar = createFloatingTabBar({
      container: /** @type {any} */ (container),
      onNavigate: vi.fn()
    });
    const state = createInitialState();
    state.currentScreen = "hub";
    state.activeReference = state.presets[0];
    tabBar.render(state);

    const nav = container.children[0];
    const camSlot = /** @type {any} */ (nav.querySelector(".tab-cam-slot"));
    const camBtn = /** @type {any} */ (nav.querySelector(".tab-cam-btn"));
    const squircle = /** @type {any} */ (nav.querySelector(".pozy-squircle"));

    expect(camSlot.dataset.pulseSeq).toBe("1");
    vi.advanceTimersByTime(600);

    state.activeReference = state.presets[1];
    tabBar.render(state);
    expect(camSlot.dataset.pulseSeq).toBe("2");
    expect(camBtn.classList.contains("is-reacting")).toBe(true);
    expect(squircle.dataset.emotion).toBe("happy");

    vi.advanceTimersByTime(600);
    expect(camBtn.classList.contains("is-reacting")).toBe(true);
    expect(squircle.dataset.emotion).toBe("happy");

    vi.advanceTimersByTime(550);
    expect(camBtn.classList.contains("is-reacting")).toBe(false);
    expect(squircle.dataset.emotion).toBe("idle");

    tabBar.destroy();
  });

  it("disarms immediately on null activeReference, seriesMode=true, leaving hub, and cleans up on destroy()", () => {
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
    const camSlot = /** @type {any} */ (nav.querySelector(".tab-cam-slot"));
    const camBtn = /** @type {any} */ (nav.querySelector(".tab-cam-btn"));
    const camLabel = /** @type {any} */ (nav.querySelector(".tab-cam-label"));
    const squircle = /** @type {any} */ (nav.querySelector(".pozy-squircle"));

    // 1) activeReference = null mid-reaction
    state.activeReference = null;
    tabBar.render(state);
    expect(camSlot.classList.contains("is-armed")).toBe(false);
    expect(camBtn.classList.contains("is-reacting")).toBe(false);
    expect(camLabel.classList.contains("is-visible")).toBe(true);
    expect(camLabel.classList.contains("is-armed")).toBe(false);
    expect(camLabel.textContent).toBe("Камера");
    expect(squircle.dataset.emotion).toBe("idle");

    // 2) seriesMode = true mid-reaction
    state.activeReference = state.presets[0];
    tabBar.render(state);
    expect(camBtn.classList.contains("is-reacting")).toBe(true);
    state.seriesMode = true;
    tabBar.render(state);
    expect(camSlot.classList.contains("is-armed")).toBe(false);
    expect(camBtn.classList.contains("is-reacting")).toBe(false);
    expect(camLabel.classList.contains("is-visible")).toBe(true);
    expect(camLabel.classList.contains("is-armed")).toBe(false);
    expect(camLabel.textContent).toBe("Камера");
    expect(squircle.dataset.emotion).toBe("idle");

    // 3) leaving hub mid-reaction
    state.seriesMode = false;
    tabBar.render(state);
    expect(camBtn.classList.contains("is-reacting")).toBe(true);
    state.currentScreen = "gallery";
    tabBar.render(state);
    expect(camSlot.classList.contains("is-armed")).toBe(false);
    expect(camBtn.classList.contains("is-reacting")).toBe(false);
    expect(camLabel.classList.contains("is-visible")).toBe(true);
    expect(camLabel.classList.contains("is-armed")).toBe(false);
    expect(camLabel.textContent).toBe("Камера");
    expect(squircle.dataset.emotion).toBe("idle");

    // 4) camBtn click cancels reaction and launches camera after 185ms
    state.currentScreen = "hub";
    tabBar.render(state);
    expect(camBtn.classList.contains("is-reacting")).toBe(true);
    camBtn.click();
    expect(camBtn.classList.contains("is-reacting")).toBe(false);
    expect(camBtn.classList.contains("is-flashing")).toBe(true);
    expect(squircle.dataset.emotion).toBe("happy");
    vi.advanceTimersByTime(185);
    expect(onNavigate).toHaveBeenCalledWith("camera");
    expect(squircle.dataset.emotion).toBe("idle");

    // 5) destroy() clears active reaction timer
    state.activeReference = state.presets[1];
    tabBar.render(state);
    expect(camBtn.classList.contains("is-reacting")).toBe(true);
    tabBar.destroy();
    vi.advanceTimersByTime(2000);
    expect(camBtn.classList.contains("is-reacting")).toBe(true);
  });

  it("styles/tabBarArmed.css defines Lens Coating armed rules, reduced-motion, landscape, and zero #34D399", () => {
    const css = readRepoFile("styles/tabBarArmed.css");
    expect(css).not.toMatch(/#34d399/i);
    expect(css).not.toMatch(/transition:\s*all/i);
    expect(css).toMatch(/\.tab-cam-btn\.is-armed\s*\{[^}]*transform:\s*translateY\(-7px\)/s);
    expect(css).toContain("pozyArmedBreath");
    expect(css).toContain("@keyframes pozyArmedPerk");
    expect(css).toContain("translateY(-11px)");
    expect(css).toMatch(/@media\s*\(orientation:\s*landscape\)\s*and\s*\(max-height:\s*520px\)/);
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*\.tab-cam-label\.is-visible\s*\{[^}]*opacity:\s*0\.92;[^}]*transform:\s*translate\(-50%,\s*0\)/
    );
  });
});
