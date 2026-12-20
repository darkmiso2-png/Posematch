/* global document, File, Image */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { V13_ONLY_STEPS } from "../scripts/visual-qa-ref.mjs";
import { createCameraFramePipeline } from "../src/core/cameraFramePipeline.js";
import { getGallerySubhint, resolveGalleryShotView } from "../src/core/galleryV2Logic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaPrecacheList.js";
import { buildCapturedShotRecord } from "../src/core/shotRecordLogic.js";
import { DEFAULT_SILHOUETTE_OPACITY } from "../src/core/trackingModeLogic.js";
import { loadImageFile } from "../src/services/cameraService.js";
import {
  cancelCalibrationDraft,
  clearActivePose,
  getState,
  openCalibrationDraft,
  setActiveReference,
  updateSettings
} from "../src/state/store.js";
import { clearGhostSilhouetteCache } from "../src/ui/ghostSilhouetteRenderer.js";
import { createCalibrationScreen } from "../src/ui/screens/calibrationScreen.js";
import { bakeMirroredImageDataUrl } from "../src/ui/screens/calibrationViewHelpers.js";
import { createCameraDock } from "../src/ui/screens/cameraDock.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {Partial<import("../src/core/types.js").PoseReference>} [o] @returns {import("../src/core/types.js").PoseReference} */
function makePose(o = {}) {
  const lms = createDefaultSkeleton();
  return {
    id: "pose-ui-1",
    name: "Тестовая поза",
    source: /** @type {const} */ ("custom"),
    category: /** @type {const} */ ("saved"),
    framing: /** @type {const} */ ("full"),
    framingLabel: "Полный рост",
    favorite: false,
    isCustom: true,
    imageDataUrl: "data:image/jpeg;base64,AAA",
    photoUrl: "data:image/jpeg;base64,AAA",
    aspect: 0.75,
    landmarks: lms,
    autoLandmarks: lms,
    autoDetected: true,
    trackingMode: /** @type {const} */ ("skeleton"),
    createdAt: 1700000000000,
    ...o
  };
}

function makeCanvasCtxSpy() {
  const noop = vi.fn();
  const fns = Object.fromEntries(
    "clearRect fillRect save restore translate clip beginPath moveTo lineTo quadraticCurveTo closePath ellipse arc stroke fill setLineDash"
      .split(" ")
      .map((k) => [k, noop])
  );
  return {
    ...fns,
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    shadowColor: "",
    shadowBlur: 0,
    lineWidth: 1,
    lineCap: "round",
    lineJoin: "round",
    scale: vi.fn(),
    drawImage: vi.fn(),
    createLinearGradient: () => ({ addColorStop: noop })
  };
}

/** @param {Element} root @param {string} sel */
const qEl = (root, sel) => /** @type {HTMLElement} */ (root.querySelector(sel));
/** @param {Element} root @param {string} sel */
const qBtn = (root, sel) => /** @type {HTMLButtonElement} */ (root.querySelector(sel));

describe("trackingMode [0.13] — calibration UI, camera, gallery & static contracts", () => {
  const origURL = globalThis.URL;
  const origImage = globalThis.Image;

  beforeEach(() => {
    installPosesMinimalDom();
    clearGhostSilhouetteCache();
    updateSettings({
      overlayStyle: "skeleton",
      overlayOpacity: DEFAULT_SILHOUETTE_OPACITY,
      captureMode: "auto"
    });
  });

  afterEach(() => {
    cancelCalibrationDraft();
    clearActivePose();
    globalThis.URL = origURL;
    globalThis.Image = origImage;
    vi.restoreAllMocks();
  });

  it("handles 2-tab mode UI, sparse rescue, pointer release, cleanup re-enter and SVG guard", async () => {
    const createObjUrl = vi.fn(() => "blob:never");
    globalThis.URL = /** @type {any} */ ({
      createObjectURL: createObjUrl,
      revokeObjectURL: vi.fn()
    });
    await expect(
      loadImageFile(new File(["<svg/>"], "evil.svg", { type: "image/svg+xml" }))
    ).rejects.toThrow();
    expect(createObjUrl).not.toHaveBeenCalled();

    /** @type {any[]} */
    const createdImages = [];
    globalThis.Image = /** @type {any} */ (
      class {
        constructor() {
          this.naturalWidth = 360;
          this.naturalHeight = 480;
          this.onload = null;
          this.onerror = null;
          createdImages.push(this);
        }
      }
    );

    const origCreateEl = document.createElement.bind(document);
    /** @type {any[]} */
    const bakedCanvases = [];
    vi.spyOn(document, "createElement").mockImplementation((tag) => {
      const el = origCreateEl(tag);
      if (tag === "canvas") {
        /** @type {any} */ (el).getContext = () => makeCanvasCtxSpy();
        /** @type {any} */ (el).toDataURL = () => "data:image/jpeg;base64,MIRRORED";
        bakedCanvases.push(el);
      }
      return el;
    });

    expect(bakeMirroredImageDataUrl(/** @type {any} */ (new Image()), 360, 480)).toBe(
      "data:image/jpeg;base64,MIRRORED"
    );
    expect(bakedCanvases.at(-1)?.width).toBe(0);
    expect(bakedCanvases.at(-1)?.height).toBe(0);

    const root = document.createElement("section");
    const getCutoutUrl = vi.fn().mockResolvedValue(null);
    const screen = createCalibrationScreen(root, { getCutoutUrl });

    expect(Array.from(root.querySelectorAll(".calib-mode-btn")).map((b) => b.textContent)).toEqual([
      "Скелет",
      "Силуэт",
      "Портрет"
    ]);
    expect(root.querySelector('[data-tracking-mode="face"]')).not.toBeNull();

    const draft = makePose({ id: "calib-ui-1", autoDetected: false, trackingMode: "skeleton" });
    openCalibrationDraft(draft);
    screen.render(getState());

    const canvas = /** @type {any} */ (root.querySelector("#calib-canvas"));
    const releaseSpy = vi.fn();
    canvas.setPointerCapture = vi.fn();
    canvas.hasPointerCapture = vi.fn(() => true);
    canvas.releasePointerCapture = releaseSpy;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 420 });
    canvas.dispatchEvent({
      type: "pointerdown",
      pointerId: 7,
      pointerType: "touch",
      button: 0,
      clientX: draft.landmarks[0].x * 320,
      clientY: draft.landmarks[0].y * 420
    });

    qBtn(root, "#calib-mode-silhouette").click();
    expect(releaseSpy).toHaveBeenCalledWith(7);
    expect([
      qBtn(root, "#calib-btn-qr").getAttribute("aria-disabled") === "true",
      qEl(root, ".calib-framing-bar").classList.contains("is-hidden-mode"),
      qEl(root, ".calib-canvas-slot").classList.contains("is-no-framing-bar"),
      qEl(root, ".calib-hidden-box").classList.contains("is-collapsed"),
      !qEl(root, "#calib-sil-opacity-bar").hidden,
      qEl(root, ".calib-dock").classList.contains("calib-dock--2"),
      root.querySelector(".calib-pozy-strip .pozy-squircle") !== null
    ]).toEqual([true, true, true, true, true, true, true]);

    await vi.waitFor(() => expect(getCutoutUrl).toHaveBeenCalledTimes(1));
    expect(root.querySelector("#calib-status-chip")).toBeNull();
    await vi.waitFor(() =>
      expect(qEl(root, ".calib-pozy-text").textContent).toBe(
        "Фон слился с фигурой — оставил мягкий контур позы поверх кадра"
      )
    );

    qBtn(root, "#calib-mode-skeleton").click();
    expect(qEl(root, ".calib-canvas-slot").classList.contains("is-no-framing-bar")).toBe(false);
    for (const pt of getState().draftCalibration?.landmarks || []) pt.visibility = 0;
    screen.render(getState());
    expect(qEl(root, "#calib-sparse-card").hidden).toBe(false);
    expect(qBtn(root, "#calib-btn-confirm").disabled).toBe(true);

    qBtn(root, "#calib-btn-switch-silhouette").click();
    expect(qBtn(root, "#calib-btn-confirm").disabled).toBe(false);

    const pendingBeforeCleanup = createdImages.at(-1);
    const cutoutsBeforeReenter = getCutoutUrl.mock.calls.length;
    screen.cleanup();
    expect(pendingBeforeCleanup.onload).toBeNull();
    expect(pendingBeforeCleanup.onerror).toBeNull();

    const imgsBeforeReenter = createdImages.length;
    screen.render(getState());
    expect(createdImages.length).toBeGreaterThan(imgsBeforeReenter);
    expect(getCutoutUrl).toHaveBeenCalledTimes(cutoutsBeforeReenter + 1);
  });

  it("supports silhouette in Camera HUD/docks, Gallery and satisfies static contracts", () => {
    const silPose = makePose({ id: "cam-sil-1", trackingMode: "silhouette" });
    const st = getState();
    const dec = createCameraFramePipeline().evaluateFrame({
      ref: silPose,
      userLandmarks: createDefaultSkeleton(),
      userWorldLandmarks: null,
      videoAspect: 0.75,
      mirrorCamera: true,
      dtMs: 16,
      timestamp: 1000,
      streamReady: true,
      isTimerRunning: false,
      settings: st.settings,
      overlayTransform: st.overlayTransform,
      runtime: st.runtime
    });
    expect([dec.mode, dec.trackingState]).toEqual(["silhouette", "free"]);

    const camRoot = document.createElement("section");
    const noop = vi.fn();
    const camView = createCameraScreen(camRoot, {
      onSelectCamera: noop,
      onSwitchCamera: noop,
      onRetryCamera: noop,
      onManualShutter: noop
    });
    setActiveReference(silPose);
    camView.render(getState());
    camView.updateHud(0, "Снимок сохранён!", 0, "free");
    expect([
      qEl(camRoot, "#hud-pill").hidden,
      qEl(camRoot, "#hud-pill").classList.contains("is-hidden"),
      qEl(camRoot, "#hud-hint").textContent
    ]).toEqual([true, true, ""]);

    const dock = createCameraDock();
    dock.render(getState());
    expect([
      qBtn(dock.el, '[data-mode="auto"]').hidden,
      qBtn(dock.el, '[data-mode="auto"]').disabled,
      qEl(dock.el, ".morph-mode-track").classList.contains("is-no-pose"),
      dock.el.querySelector('[data-overlay-style="skeleton"]') === null,
      dock.el.querySelector('[data-overlay-style="outline"]') === null,
      !qBtn(dock.el, '[data-overlay-style="ghost"]').hidden,
      !qBtn(dock.el, '[data-overlay-style="photo"]').hidden
    ]).toEqual([true, true, true, true, true, true, true]);

    const shot = buildCapturedShotRecord({
      activeRef: silPose,
      mirrorRefSetting: false,
      overlayFlipX: false,
      userLandmarks: null,
      mirrorCamera: false,
      score: 0,
      frame: { imageBlob: null, imageUrl: "blob:s" }
    });
    const galView = resolveGalleryShotView(shot, [], [silPose]);
    expect(galView).toMatchObject({
      status: "silhouette",
      canCompareRef: true,
      canXray: false,
      showScore: false,
      isUnrecognized: false
    });
    expect(getGallerySubhint(galView, "off")).toBe("Съёмка по силуэту — сравни с эталоном");

    const modeCss = fs.readFileSync(path.resolve("styles/calibrationMode.css"), "utf8");
    const needCss = ["flex: 0 0 auto", "height: 38px", "--coat-rim-1", "bottom: 42px"];
    const banCss = ["#34d399", "top: 10px", "calibCutoutShimmer", "is-cutout-loading"];
    expect(needCss.every((s) => modeCss.includes(s))).toBe(true);
    expect(banCss.every((s) => !modeCss.toLowerCase().includes(s.toLowerCase()))).toBe(true);
    expect(fs.readFileSync(path.resolve("index.html"), "utf8")).toContain("calibrationMode.css");

    const precacheExpected =
      "./src/core/runtimeTypes.js ./src/core/trackingModeLogic.js ./src/core/shotRecordLogic.js ./src/ui/cameraPanelWatch.js ./src/ui/screens/cameraDockHelpers.js ./src/ui/screens/calibrationNameSync.js ./src/ui/screens/calibrationStageSync.js ./src/ui/screens/calibrationCutoutLoader.js ./src/ui/screens/calibrationModeDom.js ./styles/calibrationMode.css".split(
        " "
      );
    expect(precacheExpected.every((rel) => PRECACHE_URLS.includes(rel))).toBe(true);
    const v13 = [
      "calibration:v13-calib-mode-skeleton",
      "calibration:v13-calib-mode-silhouette",
      "calibration:v13-calib-ghost-raster"
    ];
    expect(v13.every((s) => V13_ONLY_STEPS.has(s))).toBe(true);
  });
});
