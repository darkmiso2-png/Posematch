/* global document */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  getFlashDiagnosticsSnapshot,
  resetFlashDiagnostics,
  withCaptureFlash
} from "../src/services/cameraFlashService.js";
import {
  addCapturedShot,
  clearPoseQueue,
  clearShots,
  getState,
  navigateTo,
  setActiveReference,
  setPoseQueueIndex,
  startPoseQueue,
  updateRuntime,
  updateSettings
} from "../src/state/store.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();

/** @param {string} relPath */
function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

/** @param {string} id */
function makeRef(id) {
  const skel = createDefaultSkeleton();
  return {
    id,
    name: `Поза ${id}`,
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

function makeShot(id, createdAt = 1000) {
  return {
    id,
    referenceId: "",
    imageBlob: null,
    imageUrl: `blob:${id}`,
    score: 0,
    userLandmarks: null,
    refLandmarks: null,
    createdAt
  };
}

/** @param {number | null} luma */
function makeVideoWithCanvasLuma(luma) {
  const pixels =
    luma === null
      ? null
      : new Uint8ClampedArray(16 * 16 * 4).map((_, i) => (i % 4 === 3 ? 255 : luma));
  const origCreate = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((tag) => {
    if (tag === "canvas") {
      return /** @type {any} */ ({
        width: 0,
        height: 0,
        getContext: () =>
          pixels ? { drawImage: vi.fn(), getImageData: () => ({ data: pixels }) } : null
      });
    }
    return origCreate(tag);
  });
  return /** @type {HTMLVideoElement} */ (
    /** @type {unknown} */ ({ videoWidth: 1280, videoHeight: 720 })
  );
}

describe("QA Parity Wave 5: E2 Camera P2 Polish (BUG-08, 32, 46, 47, 53, 54)", () => {
  /** @type {HTMLElement} */
  let root;

  beforeEach(() => {
    installPosesMinimalDom();
    vi.useFakeTimers();
    resetFlashDiagnostics();
    clearShots();
    clearPoseQueue();
    navigateTo("camera");
    updateSettings({ captureMode: "manual", timer: 0, parktronic: true });
    updateRuntime({ cameraReady: true, cameraError: null, isRecordingPose: false, holdMs: 0 });
    root = document.createElement("section");
    root.id = "screen-camera";
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function mountScreen() {
    const view = createCameraScreen(root, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: vi.fn(),
      onCancelRecordPose: vi.fn()
    });
    view.render(getState());
    return view;
  }

  it("BUG-08: falls back to screen flash on Firefox Android (missing/throwing capabilities or rejected torch) and dark auto mode", async () => {
    const view = mountScreen();
    const screenFlashEl = /** @type {HTMLElement} */ (root.querySelector(".cam-screen-flash"));
    const events = /** @type {string[]} */ ([]);
    const setScreenFlash = (/** @type {boolean} */ active) => {
      events.push(active ? "flash:on" : "flash:off");
      view.setScreenFlash(active);
    };

    const tracks = [
      null,
      /** @type {any} */ ({ readyState: "live" }),
      /** @type {any} */ ({
        readyState: "live",
        getCapabilities: () => {
          throw new Error("Firefox Android unsupported");
        }
      }),
      /** @type {any} */ ({
        readyState: "live",
        getCapabilities: () => ({ torch: true }),
        applyConstraints: vi.fn().mockRejectedValue(new TypeError("torch unsupported"))
      })
    ];

    for (const track of tracks) {
      events.length = 0;
      await withCaptureFlash(
        { flashMode: "on", facingMode: "environment", track, delayMs: 0, setScreenFlash },
        async () => {
          expect(screenFlashEl.hidden).toBe(false);
          expect(screenFlashEl.classList.contains("is-on")).toBe(true);
          events.push("capture");
          return "ok";
        }
      );
      expect(events).toEqual(["flash:on", "capture", "flash:off"]);
      expect(screenFlashEl.hidden).toBe(true);
      expect(getFlashDiagnosticsSnapshot(track).lastFlashMethod).toBe("screen");
    }

    // Dark auto flash without lightAnalysis falls back to screen flash when torch unavailable
    events.length = 0;
    const darkVideo = makeVideoWithCanvasLuma(18);
    await expect(
      withCaptureFlash(
        {
          flashMode: "auto",
          facingMode: "environment",
          track: tracks[1],
          video: darkVideo,
          lightAnalysis: null,
          delayMs: 0,
          setScreenFlash
        },
        async () => {
          throw new Error("capture failed");
        }
      )
    ).rejects.toThrow("capture failed");
    expect(events).toEqual(["flash:on", "flash:off"]);
    expect(screenFlashEl.hidden).toBe(true);

    // Missing lightAnalysis + unavailable canvas in auto mode never throws and skips flash
    vi.restoreAllMocks();
    const noCtxVideo = makeVideoWithCanvasLuma(null);
    events.length = 0;
    await expect(
      withCaptureFlash(
        {
          flashMode: "auto",
          facingMode: "environment",
          track: null,
          video: noCtxVideo,
          lightAnalysis: null,
          delayMs: 0,
          setScreenFlash
        },
        async () => "no-ctx"
      )
    ).resolves.toBe("no-ctx");
    expect(events).toEqual([]);
    view.cleanup();
  });

  it("BUG-32: removes .thumb-count-badge from Camera gallery thumbnail and sets .cam-horizon-center width to 88px", () => {
    const view = mountScreen();
    const shot = makeShot("shot-1");
    addCapturedShot(shot);
    view.render(getState());

    const btnGallery = /** @type {HTMLButtonElement} */ (root.querySelector("#cam-btn-gallery"));
    expect(btnGallery.querySelector(".thumb-preview-img")).not.toBeNull();
    expect(btnGallery.querySelector(".thumb-count-badge")).toBeNull();
    expect(btnGallery.getAttribute("aria-label")).toBe("Открыть галерею (1)");

    const fxCss = readRel("styles/cameraFx.css");
    expect(fxCss).not.toContain(".thumb-count-badge");

    const guidesCss = readRel("styles/cameraGuides.css");
    expect(guidesCss).toMatch(/\.cam-horizon-center\s*\{[^}]*width:\s*88px;/s);
    expect(guidesCss).toMatch(/\.cam-horizon-tick\s*\{[^}]*width:\s*24px;/s);
    view.cleanup();
  });

  it("BUG-46: aligns .shutter-flash to light short blink (opacity 0.55, 160ms)", () => {
    const layoutCss = readRel("styles/layout.css");
    expect(layoutCss).toMatch(
      /\.shutter-flash\s*\{[^}]*transition:\s*opacity\s+160ms\s+ease-out;/s
    );
    expect(layoutCss).toMatch(/\.shutter-flash\.flash\s*\{[^}]*opacity:\s*0\.55;/s);
  });

  it("BUG-47: applies yellow flash accent strictly to #btn-cam-flash (.cap-btn), never .cam-right-capsule", () => {
    const view = mountScreen();
    const capsule = /** @type {HTMLElement} */ (root.querySelector(".cam-right-capsule"));
    const btnFlash = /** @type {HTMLButtonElement} */ (root.querySelector("#btn-cam-flash"));

    // off -> auto -> on
    btnFlash.click();
    expect(btnFlash.classList.contains("is-on")).toBe(true);
    expect(btnFlash.classList.contains("is-flash-on")).toBe(false);
    expect(capsule.classList.contains("is-flash-on")).toBe(false);

    btnFlash.click();
    expect(btnFlash.classList.contains("is-flash-on")).toBe(true);
    expect(capsule.classList.contains("is-flash-on")).toBe(false);
    expect(capsule.classList.contains("is-on")).toBe(false);

    const headerCss = readRel("styles/cameraHeader.css");
    expect(headerCss).toMatch(/\.cap-btn\.is-flash-on\s*\{[^}]*color:\s*#fde68a;/s);
    expect(headerCss).toMatch(/\.cap-btn\.is-flash-on:hover\s*\{[^}]*color:\s*#fde68a;/s);
    expect(headerCss).not.toMatch(/\.cam-right-capsule\.is-flash-on/);
    view.cleanup();
  });

  it("BUG-53: delays fly-shot animation until img decode/load (with timeout fallback) and keeps shutter :active pearl-white", async () => {
    const view = mountScreen();
    const viewport = /** @type {HTMLElement} */ (root.querySelector(".viewport-box"));

    /** @type {Array<() => void>} */
    const decodeResolvers = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag) => {
      const el = origCreate(tag);
      if (tag === "img") {
        /** @type {any} */ (el).complete = false;
        /** @type {any} */ (el).naturalWidth = 0;
        /** @type {any} */ (el).decode = () =>
          new Promise((res) => {
            decodeResolvers.push(() => {
              /** @type {any} */ (el).complete = true;
              /** @type {any} */ (el).naturalWidth = 320;
              res(undefined);
            });
          });
      }
      return el;
    });

    const shot1 = makeShot("shot-dec-1", 1000);
    addCapturedShot(shot1);
    view.onShotCaptured(shot1, getState().shots);

    // Пока decode не завершился — летящая карточка ещё не вставлена в DOM (нет чёрного прямоугольника)
    expect(viewport.querySelectorAll(".cam-fly-shot").length).toBe(0);

    decodeResolvers.shift()?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(viewport.querySelectorAll(".cam-fly-shot").length).toBe(1);

    // Timeout fallback если decode завис
    const shot2 = makeShot("shot-dec-2", 1001);
    addCapturedShot(shot2);
    view.onShotCaptured(shot2, getState().shots);
    expect(viewport.querySelectorAll(".cam-fly-shot").length).toBe(1);
    await vi.advanceTimersByTimeAsync(250);
    expect(viewport.querySelectorAll(".cam-fly-shot").length).toBe(2);

    // Cleanup отменяет даже ожидающий decode
    const shot3 = makeShot("shot-dec-3", 1002);
    addCapturedShot(shot3);
    view.onShotCaptured(shot3, getState().shots);
    view.cleanup();
    while (decodeResolvers.length > 0) decodeResolvers.shift()?.();
    await Promise.resolve();
    expect(viewport.querySelectorAll(".cam-fly-shot").length).toBe(0);

    const camCss = readRel("styles/camera.css");
    expect(camCss).toMatch(
      /\.shutter:active:not\(:disabled\)\s+\.shutter-core\s*\{[^}]*background:\s*linear-gradient\([^)]*#ffffff[^)]*var\(--pearl\)/s
    );
    expect(camCss).not.toMatch(/\.shutter:active[^}]*--coat-/s);
  });

  it("BUG-54: matches Wave B [3.1] playlist capsule wording (N из M <name>, 0 middots) and aria-hidden attributes across first, middle, and last steps", () => {
    const st = getState();
    const p1 = makeRef(st.presets[0].id);
    const p2 = makeRef(st.presets[1].id);
    const p3 = makeRef(st.presets[2].id);
    setActiveReference(p1);
    startPoseQueue([p1.id, p2.id, p3.id]);

    const view = mountScreen();
    const bar = /** @type {HTMLElement} */ (root.querySelector("#cam-series-bar"));

    // First: 1 из 3 <name>, prev disabled, next enabled, 0 middots
    expect(bar.querySelector(".cam-playlist-count")?.textContent).toBe("1 из 3");
    expect(bar.querySelector(".cam-playlist-name")?.textContent).toBe(st.presets[0].name);
    expect(bar.querySelector(".cam-playlist-steps")?.getAttribute("aria-hidden")).toBe("true");
    expect(bar.querySelectorAll(".cam-playlist-seg").length).toBe(3);
    expect(/** @type {HTMLButtonElement} */ (bar.querySelector("#cam-pl-prev")).disabled).toBe(
      true
    );
    expect(/** @type {HTMLButtonElement} */ (bar.querySelector("#cam-pl-next")).disabled).toBe(
      false
    );
    expect(bar.innerHTML).not.toContain("·");

    // Middle: ‹ 2 из 3 <name> ›
    setPoseQueueIndex(1);
    view.render(getState());
    expect(bar.querySelector(".cam-playlist-count")?.textContent).toBe("2 из 3");
    expect(bar.querySelector(".cam-playlist-name")?.textContent).toBe(st.presets[1].name);
    expect(bar.querySelectorAll(".queue-pill-side").length).toBe(2);
    expect(/** @type {HTMLButtonElement} */ (bar.querySelector("#cam-pl-prev")).disabled).toBe(
      false
    );
    expect(/** @type {HTMLButtonElement} */ (bar.querySelector("#cam-pl-next")).disabled).toBe(
      false
    );

    // Last: ‹ 3 из 3 <name>, next disabled
    setPoseQueueIndex(2);
    view.render(getState());
    expect(bar.querySelector(".cam-playlist-count")?.textContent).toBe("3 из 3");
    expect(bar.querySelector(".cam-playlist-name")?.textContent).toBe(st.presets[2].name);
    expect(/** @type {HTMLButtonElement} */ (bar.querySelector("#cam-pl-prev")).disabled).toBe(
      false
    );
    expect(/** @type {HTMLButtonElement} */ (bar.querySelector("#cam-pl-next")).disabled).toBe(
      true
    );
    expect(bar.innerHTML).not.toContain("·");
    view.cleanup();
  });
});
