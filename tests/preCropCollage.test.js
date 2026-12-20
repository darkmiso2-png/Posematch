/* global document, window, File */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  PHOTO_UPLOAD_MAX_BYTES,
  computeCropPixelRect,
  createFullCropRect,
  fitAspectCropRect,
  formatPreCropCtaText,
  getPreCropMentorTip,
  panCropRect,
  resizeCropRectByCorner,
  validatePhotoDimensions,
  validatePhotoUploadEntry
} from "../src/core/preCropLogic.js";
import * as cameraService from "../src/services/cameraService.js";
import { cropImageToLoadedResult } from "../src/services/imageFileService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import {
  deleteCustomPose,
  getState,
  importPosesCollection,
  navigateTo,
  openCalibrationDraft,
  saveImportedPoseBatch,
  setHubFavOnly,
  setHubFilter
} from "../src/state/store.js";
import { createImportFlowController } from "../src/ui/importFlowController.js";
import { createDeepEveningMistLoader } from "../src/ui/mistLoader.js";
import { createPreCropOverlay } from "../src/ui/preCropOverlay.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

describe("[0.12] preCropLogic: limits, crop math, pan & <96px guard", () => {
  it("validates photo MIME, <=20MB (with MockFile without .size) and <=24MP dimensions", () => {
    expect(validatePhotoUploadEntry({ name: "a.jpg", type: "image/jpeg" }).ok).toBe(true);
    expect(
      validatePhotoUploadEntry({ name: "a.svg", type: "image/svg+xml", size: 120 })
    ).toMatchObject({
      ok: false,
      reason: "mime"
    });
    expect(
      validatePhotoUploadEntry({ name: "empty.png", type: "image/png", size: 0 })
    ).toMatchObject({
      ok: false,
      reason: "empty"
    });
    const big = validatePhotoUploadEntry({
      name: "huge.jpg",
      type: "image/jpeg",
      size: Math.round(24.8 * 1024 * 1024)
    });
    expect(big.ok).toBe(false);
    if (!big.ok) {
      expect(big.reason).toBe("size");
      expect(big.title).toContain("24,8 МБ");
    }
    expect(
      validatePhotoUploadEntry({
        name: "ok.webp",
        type: "image/webp",
        size: PHOTO_UPLOAD_MAX_BYTES
      }).ok
    ).toBe(true);
    expect(validatePhotoDimensions(4000, 6000).ok).toBe(true);
    expect(validatePhotoDimensions(5000, 5000)).toMatchObject({ ok: false, reason: "pixels" });
  });

  it("computes aspect presets, 4-corner drags, pan clamping, <96px guard & mentor tips", () => {
    const r34 = fitAspectCropRect(16 / 9, "3:4");
    expect(r34.h).toBe(1);
    expect(r34.w).toBeCloseTo(3 / 4 / (16 / 9), 4);
    expect(fitAspectCropRect(0.75, "free")).toEqual(createFullCropRect());

    const shrunk = resizeCropRectByCorner(createFullCropRect(), "br", 0.08, 0.08, {
      minNorm: 0.04
    });
    expect(shrunk.w).toBeCloseTo(0.08, 3);
    expect(computeCropPixelRect(shrunk, 800, 800).tooSmall).toBe(true);
    expect(computeCropPixelRect(createFullCropRect(), 800, 800).tooSmall).toBe(false);

    const locked = resizeCropRectByCorner(fitAspectCropRect(1, "1:1"), "tl", 0.3, 0.2, {
      ratioId: "1:1",
      imgAspect: 1
    });
    expect(locked.w).toBeCloseTo(locked.h, 3);

    const panned = panCropRect({ x: 0.1, y: 0.1, w: 0.5, h: 0.4 }, 0.6, -0.3);
    expect(panned).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.4 });

    expect(formatPreCropCtaText(false)).toBe("Найти позу");
    expect(formatPreCropCtaText(true)).toBe("Раздвинь рамку");
    expect(getPreCropMentorTip("free")).toContain("одного человека");
    expect(getPreCropMentorTip("3:4")).toContain("3:4");
    expect(getPreCropMentorTip("free", true)).toContain("слишком маленькая");
  });
});

describe("[0.12] imageFileService guards & canvas 0x0 cleanup", () => {
  const origURL = globalThis.URL;
  const origImage = globalThis.Image;

  beforeEach(() => installPosesMinimalDom());
  afterEach(() => {
    vi.useRealTimers();
    globalThis.URL = origURL;
    globalThis.Image = origImage;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("enforces 20MB before ObjectURL, 24MP before canvas, 10s timeout & 0x0 in finally", async () => {
    const createUrl = vi.fn(() => "blob:photo-1");
    const revokeUrl = vi.fn();
    globalThis.URL = /** @type {any} */ ({
      createObjectURL: createUrl,
      revokeObjectURL: revokeUrl
    });

    const hugeFile = Object.assign(new File(["x"], "big.jpg", { type: "image/jpeg" }), {
      size: PHOTO_UPLOAD_MAX_BYTES + 10
    });
    await expect(cameraService.loadImageFile(hugeFile)).rejects.toThrow(/20 МБ/);
    expect(createUrl).not.toHaveBeenCalled();

    /** @type {any[]} */
    const canvases = [];
    const origCreate = document.createElement.bind(document);
    let throwToDataUrl = false;
    vi.spyOn(document, "createElement").mockImplementation((tag) => {
      const el = origCreate(tag);
      if (tag === "canvas") {
        /** @type {any} */ (el).getContext = () => ({
          translate: vi.fn(),
          scale: vi.fn(),
          drawImage: vi.fn()
        });
        /** @type {any} */ (el).toDataURL = () => {
          if (throwToDataUrl) throw new Error("SecurityError");
          return "data:image/jpeg;base64,OK";
        };
        canvases.push(el);
      }
      return el;
    });

    globalThis.Image = /** @type {any} */ (
      class {
        constructor() {
          this.naturalWidth = 6000;
          this.naturalHeight = 5000;
          /** @type {(() => void) | null} */
          this.onload = null;
          /** @type {(() => void) | null} */
          this.onerror = null;
        }
        set src(_v) {
          queueMicrotask(() => this.onload?.());
        }
      }
    );
    await expect(
      cameraService.loadImageFile(new File(["x"], "bomb.jpg", { type: "image/jpeg" }))
    ).rejects.toThrow(/24 Мп/);
    expect(revokeUrl).toHaveBeenCalledWith("blob:photo-1");
    expect(canvases).toHaveLength(0);

    vi.useFakeTimers();
    /** @type {any} */
    let hangingImg = null;
    globalThis.Image = /** @type {any} */ (
      class {
        constructor() {
          this.onload = null;
          this.onerror = null;
          hangingImg = this;
        }
        set src(_v) {}
      }
    );
    const pending = cameraService.loadImageFile(
      new File(["x"], "slow.jpg", { type: "image/jpeg" })
    );
    const caught = pending.catch((e) => e);
    await vi.advanceTimersByTimeAsync(10_005);
    const err = await caught;
    expect(err.code).toBe("timeout");
    expect(hangingImg.onload).toBeNull();
    expect(hangingImg.onerror).toBeNull();
    vi.useRealTimers();

    throwToDataUrl = true;
    expect(
      cameraService.captureVideoFrame(/** @type {any} */ ({ videoWidth: 640, videoHeight: 480 }))
    ).toBeNull();
    expect(canvases.at(-1)).toMatchObject({ width: 0, height: 0 });

    throwToDataUrl = false;
    globalThis.Image = /** @type {any} */ (
      class {
        constructor() {
          this.naturalWidth = 400;
          this.naturalHeight = 600;
          /** @type {(() => void) | null} */
          this.onload = null;
          /** @type {(() => void) | null} */
          this.onerror = null;
        }
        set src(_v) {
          queueMicrotask(() => this.onload?.());
        }
      }
    );
    const cropped = await cropImageToLoadedResult(
      /** @type {any} */ ({ naturalWidth: 400, naturalHeight: 600 }),
      { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }
    );
    expect(cropped.dataUrl).toBe("data:image/jpeg;base64,OK");
    expect(canvases.at(-1)).toMatchObject({ width: 0, height: 0 });
  });
});

describe("[0.12] Pre-Crop single-pose UI, pointerCapture, pan & Share Target batch", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    /** @type {Record<string, Array<(e?: any) => void>>} */
    const winListeners = {};
    Object.assign(window, {
      addEventListener: (/** @type {string} */ ev, /** @type {any} */ fn) => {
        winListeners[ev] = winListeners[ev] || [];
        winListeners[ev].push(fn);
      },
      removeEventListener: (/** @type {string} */ ev, /** @type {any} */ fn) => {
        winListeners[ev] = (winListeners[ev] || []).filter((f) => f !== fn);
      },
      dispatchEvent: (/** @type {any} */ ev) => {
        for (const fn of [...(winListeners[ev.type] || [])]) fn(ev);
      },
      matchMedia: () => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
      })
    });
    navigateTo("hub");
  });

  afterEach(() => {
    for (const p of [...getState().savedCalibrations]) deleteCustomPose(p.id);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("handles corner drag + pointerCapture release, frame pan, <96px block & 0 collage UI", () => {
    const root = document.createElement("div");
    const onConfirm = vi.fn();
    const overlay = createPreCropOverlay(root, { onConfirm });
    const loaded = {
      img: /** @type {any} */ ({ naturalWidth: 400, naturalHeight: 400 }),
      dataUrl: "data:image/jpeg;base64,AAA",
      aspect: 1,
      width: 400,
      height: 400
    };

    overlay.open({ loaded });
    expect(overlay.isOpen()).toBe(true);
    expect(root.querySelector("#precrop-title")?.textContent).toBe("Выдели позу");
    expect(root.querySelector("#precrop-mode-track")).toBeNull();
    expect(root.querySelector("#precrop-splitter-wrap")).toBeNull();
    expect(root.querySelector("#precrop-grid-bar")).toBeNull();

    const frame = /** @type {any} */ (root.querySelector("#precrop-photo-frame"));
    frame.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200 });
    const br = /** @type {any} */ (root.querySelector(".precrop-handle--br"));
    br.setPointerCapture = vi.fn();
    br.hasPointerCapture = vi.fn(() => true);
    br.releasePointerCapture = vi.fn();

    br.dispatchEvent({ type: "pointerdown", pointerId: 9 });
    expect(br.setPointerCapture).toHaveBeenCalledWith(9);
    root
      .querySelector("#precrop-stage")
      ?.dispatchEvent(
        /** @type {any} */ ({ type: "pointermove", pointerId: 9, clientX: 20, clientY: 20 })
      );
    expect(/** @type {HTMLButtonElement} */ (root.querySelector("#precrop-cta")).disabled).toBe(
      true
    );
    expect(root.querySelector("#precrop-cta")?.textContent).toBe("Раздвинь рамку");
    expect(root.querySelector("#precrop-inline-err")?.hasAttribute("hidden")).toBe(false);

    overlay.close(false);
    expect(br.releasePointerCapture).toHaveBeenCalledWith(9);

    // Re-open, pick 3:4 and confirm single rect
    overlay.open({ loaded });
    const ratio34 = Array.from(root.querySelectorAll(".precrop-chip")).find(
      (b) => /** @type {HTMLElement} */ (b).dataset.ratio === "3:4"
    );
    /** @type {HTMLButtonElement} */ (ratio34).click();
    expect(overlay.getStateSnapshot().ratioId).toBe("3:4");
    /** @type {HTMLButtonElement} */ (root.querySelector("#precrop-cta")).click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm.mock.calls[0][0].rect.w).toBeCloseTo(0.75, 2);
    overlay.cleanup();
  });

  it("Share Target batch 2..4 saves atomically, reports quota cleanly & enforces CSS hygiene", async () => {
    const preCropRoot = document.createElement("div");
    const mistLoader = createDeepEveningMistLoader(document.createElement("div"), {
      playAppearSound: () => false,
      playReadySound: () => false
    });
    const onToast = vi.fn();
    const openSheet = vi.fn(() => true);
    let failQuota = true;

    vi.spyOn(cameraService, "loadImageFile").mockImplementation(async () => ({
      img: /** @type {any} */ ({ naturalWidth: 300, naturalHeight: 400 }),
      dataUrl: "data:image/jpeg;base64,SHARED",
      aspect: 0.75,
      width: 300,
      height: 400
    }));
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValue(createDefaultSkeleton());

    const flow = createImportFlowController({
      preCropContainer: preCropRoot,
      getState,
      importPosesCollection,
      openCalibrationDraft,
      saveImportedPoseBatch: (poses) =>
        failQuota
          ? { ok: false, error: "Quota", quotaExceeded: true }
          : saveImportedPoseBatch(poses),
      setHubFilter,
      setHubFavOnly,
      navigateTo,
      closeSheet: vi.fn(),
      openSheet,
      onToast,
      mistLoader
    });

    const files = [
      new File(["1"], "a.jpg", { type: "image/jpeg" }),
      new File(["2"], "b.jpg", { type: "image/jpeg" }),
      new File(["3"], "c.jpg", { type: "image/jpeg" })
    ];
    await flow.handleShareTargetConfirm(files);
    expect(openSheet).toHaveBeenCalledWith("uploadPhoto", { initialAlert: "quota" });
    expect(getState().savedCalibrations).toHaveLength(0);

    failQuota = false;
    await flow.handleShareTargetConfirm(files);
    expect(getState().savedCalibrations).toHaveLength(3);
    expect(onToast).toHaveBeenCalledWith("Добавлено поз: 3", { star: true });

    for (const cssPath of ["styles/preCrop.css", "styles/importSheets.css"]) {
      const css = readFileSync(resolve(process.cwd(), cssPath), "utf8");
      expect(css).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    }
    const importCss = readFileSync(resolve(process.cwd(), "styles/importSheets.css"), "utf8");
    expect(importCss).not.toContain(".precrop-dock .seg-track--2");
    expect(importCss).not.toContain(".upload-share-tip");
    expect(importCss.trimEnd().split("\n").length).toBeLessThan(343);

    flow.cleanup();
    mistLoader.destroy();
  });
});
