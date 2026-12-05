/* global document, window */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildRotatedPreprocessedCanvas,
  prepareBorderCroppedSource
} from "../src/services/imagePreprocessService.js";
import { navigateTo } from "../src/state/store.js";
import { createCameraController } from "../src/ui/cameraController.js";
import { createDeepEveningMistLoader } from "../src/ui/mistLoader.js";
import { createScreenRouter } from "../src/ui/router.js";
import { createToastController } from "../src/ui/toastController.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();

/** @param {string} relPath */
function readRepoFile(relPath) {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

/** @param {string} dirRel @returns {string[]} */
function listJsFiles(dirRel) {
  const out = [];
  for (const entry of readdirSync(resolve(ROOT, dirRel), { withFileTypes: true })) {
    const rel = `${dirRel}/${entry.name}`;
    if (entry.isDirectory()) out.push(...listJsFiles(rel));
    else if (entry.name.endsWith(".js")) out.push(rel);
  }
  return out;
}

describe("QA Batch P01: CSS perf, tap/select UX, Mist Loader & Camera rAF/canvas regressions", () => {
  beforeEach(() => {
    installPosesMinimalDom();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("BUG-01: forbids transition: all in all CSS files and removes backdrop-filter from scrolling cards/chips", () => {
    const cssFiles = readdirSync(resolve(ROOT, "styles")).filter((f) => f.endsWith(".css"));
    for (const file of cssFiles) {
      const css = readRepoFile(`styles/${file}`);
      expect(css, `${file} contains transition: all`).not.toMatch(/transition\s*:[^;]*\ball\b/i);
    }

    const layoutCss = readRepoFile("styles/layout.css");
    const requiredDeBlurredSelectors = [
      ".pose-card",
      ".my-pack-card",
      ".idea-pack-card",
      ".ideas-hero",
      ".ideas-shelf-card",
      ".set-card",
      ".coating-card",
      ".pozy-settings-card",
      ".pill-chip:not(.is-active)",
      ".ideas-filter-chip:not(.is-active)",
      ".idea-pack-chip",
      ".my-pack-badge",
      ".user-pack-pose-idx"
    ];
    for (const sel of requiredDeBlurredSelectors) {
      expect(layoutCss, `Missing ${sel} in layout.css`).toContain(sel);
    }
    expect(layoutCss).toMatch(/backdrop-filter:\s*none/);
    expect(layoutCss).toMatch(/-webkit-backdrop-filter:\s*none/);
  });

  it("BUG-06 & BUG-20: disables tap highlight and text selection globally, preserving inputs and diagnostics log", () => {
    const layoutCss = readRepoFile("styles/layout.css");
    expect(layoutCss).toMatch(/-webkit-tap-highlight-color:\s*transparent/);
    expect(layoutCss).toMatch(/user-select:\s*none/);
    expect(layoutCss).toMatch(/-webkit-user-select:\s*none/);
    expect(layoutCss).toMatch(/-webkit-touch-callout:\s*none/);

    expect(layoutCss).toMatch(/\.app-shell\s+input/);
    expect(layoutCss).toMatch(/\.app-shell\s+textarea/);
    expect(layoutCss).toMatch(/\[contenteditable="true"\]/);
    expect(layoutCss).toMatch(/\.diagnostics-log|\[data-diagnostics-log\]/);
    expect(layoutCss).toMatch(/user-select:\s*text/);
    expect(layoutCss).toMatch(/-webkit-user-select:\s*text/);
  });

  it("BUG-16: eliminates cold-start black/topbar flash with pre-rendered boot Mist Loader and zero toasts", () => {
    const html = readRepoFile("index.html");
    expect(html).toMatch(/<main\s+class="app-shell is-camera-screen"/);
    expect(html).toMatch(
      /<div id="deep-mist-loader">\s*<div[^>]*class="deep-mist-overlay is-active is-boot"/
    );
    expect((html.match(/class="deep-mist-blob deep-mist-blob--[123]"/g) || []).length).toBe(3);

    const mistCss = readRepoFile("styles/mistLoader.css");
    expect(mistCss).toMatch(/\.deep-mist-overlay\.is-boot\s*\{[^}]*transition:\s*none/s);

    const container = document.createElement("div");
    const bootEl = document.createElement("div");
    bootEl.className = "deep-mist-overlay is-active is-boot";
    container.appendChild(bootEl);

    const toastEl = document.createElement("div");
    /** @type {ReturnType<typeof createDeepEveningMistLoader> | null} */
    let loader = null;
    const toast = createToastController(toastEl, { isBlocked: () => Boolean(loader?.isActive()) });
    loader = createDeepEveningMistLoader(container, {
      onVisibilityChange: (visible) => {
        if (visible) toast.dismiss();
      },
      playAppearSound: () => false,
      playReadySound: () => false
    });

    expect(container.querySelectorAll(".deep-mist-overlay")).toHaveLength(1);
    const token = loader.start({ mode: "camera", text: "Настраиваю камеру..." });
    toast.show("Should stay hidden");
    expect(toast.isVisible()).toBe(false);
    expect(loader.el.classList.contains("is-active")).toBe(true);
    expect(loader.complete(token, { readyText: "Готово · Можно снимать" })).toBe(true);
    expect(toast.isVisible()).toBe(false);

    loader.destroy();
    toast.destroy();
  });

  it("BUG-66: keeps Mist Loader veil density seamless across Phase 1 and Phase 2 without #34D399", () => {
    const mistCss = readRepoFile("styles/mistLoader.css");
    expect(mistCss).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    expect(mistCss).not.toMatch(/\.deep-mist-overlay\.is-ready\s+\.deep-mist-blob/);

    const bgMatch = mistCss.match(
      /\.deep-mist-overlay\s*\{[^}]*background:\s*radial-gradient\([^;]+\);/s
    );
    expect(bgMatch).not.toBeNull();
    const alphas = [...(bgMatch?.[0].matchAll(/rgba\([^)]*,\s*(0?\.\d+)\)/g) || [])].map((m) =>
      Number(m[1])
    );
    expect(alphas.length).toBeGreaterThanOrEqual(3);
    expect(alphas[0]).toBeGreaterThanOrEqual(0.88);

    expect(mistCss).toMatch(
      /\.deep-mist-overlay\.is-active,\s*\.deep-mist-overlay\[data-phase="dissolving"\]\s*\{[^}]*backdrop-filter:/s
    );
  });

  it("BUG-01: passes willReadFrequently: true to every 2D context reading getImageData", () => {
    for (const file of listJsFiles("src")) {
      const src = readRepoFile(file);
      if (src.includes(".getImageData(")) {
        expect(src, `${file} calls getImageData without willReadFrequently: true`).toContain(
          "willReadFrequently: true"
        );
      }
    }

    /** @type {Array<{ type: string, options: any }>} */
    const ctxCalls = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag) => {
      const el = origCreate(tag);
      if (tag === "canvas") {
        el.getContext = /** @type {any} */ (
          (type, opts) => {
            ctxCalls.push({ type, options: opts });
            return {
              save: vi.fn(),
              restore: vi.fn(),
              translate: vi.fn(),
              rotate: vi.fn(),
              drawImage: vi.fn(),
              getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(16 * 16 * 4) })),
              putImageData: vi.fn()
            };
          }
        );
      }
      return el;
    });

    const mockImg = /** @type {HTMLImageElement} */ (
      /** @type {unknown} */ ({ width: 64, height: 64 })
    );
    prepareBorderCroppedSource(mockImg);
    expect(ctxCalls[0]?.options).toEqual({ willReadFrequently: true });

    ctxCalls.length = 0;
    buildRotatedPreprocessedCanvas(mockImg, 90, { shadowBoost: true });
    expect(ctxCalls[0]?.options).toEqual({ willReadFrequently: true });
  });

  it("BUG-01: stops camera requestAnimationFrame immediately when routing to static screens", () => {
    /** @type {Array<(t: number) => void>} */
    const scheduledCbs = [];
    let nextRafId = 1;
    const cancelSpy = vi.fn();
    vi.stubGlobal("performance", { now: () => 100 });
    vi.stubGlobal("requestAnimationFrame", (cb) => {
      scheduledCbs.push(cb);
      return nextRafId++;
    });
    vi.stubGlobal("cancelAnimationFrame", cancelSpy);
    Object.assign(window, {
      requestAnimationFrame: globalThis.requestAnimationFrame,
      cancelAnimationFrame: cancelSpy
    });

    const mockView = /** @type {any} */ ({
      video: { srcObject: null, videoWidth: 0, videoHeight: 0, pause: vi.fn(), play: vi.fn() },
      overlayCanvas: { width: 320, height: 240, getContext: () => ({ clearRect: vi.fn() }) },
      render: vi.fn(),
      setCameraList: vi.fn(),
      setCameraSwitchState: vi.fn(),
      setCameraMirrored: vi.fn(),
      setCameraErrorInfo: vi.fn(),
      setScreenFlash: vi.fn(),
      showNotice: vi.fn(),
      clearNotice: vi.fn(),
      updateHud: vi.fn()
    });
    const ctrl = createCameraController(mockView, {
      listDevices: vi.fn().mockResolvedValue([]),
      startStream: vi.fn(() => new Promise(() => {})),
      stopStream: vi.fn()
    });

    const makeScreen = () =>
      /** @type {HTMLElement} */ (
        /** @type {unknown} */ ({ hidden: false, classList: { toggle: vi.fn() } })
      );
    const route = createScreenRouter(
      {
        hub: makeScreen(),
        ideas: makeScreen(),
        calibration: makeScreen(),
        camera: makeScreen(),
        gallery: makeScreen(),
        settings: makeScreen()
      },
      { onEnter: { camera: () => ctrl.activate() }, onLeave: { camera: () => ctrl.deactivate() } }
    );

    navigateTo("camera");
    route("camera");
    expect(scheduledCbs).toHaveLength(1);

    for (const staticScreen of /** @type {const} */ (["hub", "ideas", "gallery", "settings"])) {
      navigateTo(staticScreen);
      route(staticScreen);
      expect(cancelSpy).toHaveBeenCalledTimes(1);
      const countBeforeStaleTick = scheduledCbs.length;
      scheduledCbs[0](200);
      expect(scheduledCbs.length).toBe(countBeforeStaleTick);
    }
  });
});
