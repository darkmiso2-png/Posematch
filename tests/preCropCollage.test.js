/* global document, window, File */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  PHOTO_UPLOAD_MAX_BYTES,
  computeCropPixelRect,
  createFullCropRect,
  detectCollageGrid,
  fitAspectCropRect,
  formatCollageHeaderTitle,
  formatPreCropCtaText,
  getCollageCells,
  pluralizePoseAccusative,
  resizeCropRectByCorner,
  validatePhotoDimensions,
  validatePhotoUploadEntry
} from "../src/core/preCropLogic.js";
import * as cameraService from "../src/services/cameraService.js";
import {
  cropImageToLoadedResult,
  sampleImageCollageProbe
} from "../src/services/imageFileService.js";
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

/** @param {number} w @param {number} h @param {(x: number, y: number) => [number, number, number]} paint */
function makeRgba(w, h, paint) {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const [r, g, b] = paint(x, y);
      const p = (y * w + x) * 4;
      buf[p] = r;
      buf[p + 1] = g;
      buf[p + 2] = b;
      buf[p + 3] = 255;
    }
  }
  return buf;
}

describe("[0.12] preCropLogic: limits, crop math, <96px guard & AI-35 collage detector", () => {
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

  it("computes aspect presets, 4-corner drags, <96px protection and Russian pluralization", () => {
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

    expect([1, 2, 3, 4, 5].map(pluralizePoseAccusative)).toEqual([
      "1 позу",
      "2 позы",
      "3 позы",
      "4 позы",
      "5 поз"
    ]);
    expect(formatPreCropCtaText("crop", 1, true)).toBe("Раздвинь рамку");
    expect(formatPreCropCtaText("splitter", 0)).toBe("Выбери хотя бы один кадр");
    expect(formatPreCropCtaText("splitter", 3)).toBe("Найти 3 позы");
    expect(formatCollageHeaderTitle(3, 4)).toBe("Коллаж: 3 из 4");
    expect(formatCollageHeaderTitle(4, 4)).toBe("Коллаж из 4 кадров");
  });

  it("AI-35 detects 2x2, 1x2, 2x1 and 3-panel collages while rejecting single photos", () => {
    const [w, h] = [64, 64];
    const flat = makeRgba(w, h, () => [120, 125, 130]);
    expect(detectCollageGrid(flat, w, h).isCollage).toBe(false);

    const grad = makeRgba(w, h, (x, y) => [80 + x, 90 + y, 140]);
    expect(detectCollageGrid(grad, w, h).isCollage).toBe(false);

    const grid2x2 = makeRgba(w, h, (x, y) => {
      if (Math.abs(x - 32) <= 1 || Math.abs(y - 32) <= 1) return [250, 250, 250];
      if (x < 32 && y < 32) return [30, 60, 110];
      if (x >= 32 && y < 32) return [180, 70, 50];
      if (x < 32 && y >= 32) return [40, 140, 90];
      return [120, 50, 140];
    });
    expect(detectCollageGrid(grid2x2, w, h)).toMatchObject({ isCollage: true, layout: "2x2" });

    const borderless1x2 = makeRgba(w, h, (x) => (x < 32 ? [40, 60, 130] : [210, 140, 70]));
    expect(detectCollageGrid(borderless1x2, w, h)).toMatchObject({
      isCollage: true,
      layout: "1x2"
    });

    const split2x1 = makeRgba(w, h, (_x, y) =>
      Math.abs(y - 32) <= 1 ? [10, 10, 10] : y < 32 ? [200, 160, 110] : [60, 110, 180]
    );
    expect(detectCollageGrid(split2x1, w, h)).toMatchObject({ isCollage: true, layout: "2x1" });

    const layout3 = makeRgba(w, h, (x, y) => {
      if (Math.abs(x - 32) <= 1) return [255, 255, 255];
      if (x < 32) return [50 + (y % 7), 80, 130];
      if (Math.abs(y - 32) <= 1) return [255, 255, 255];
      return y < 32 ? [200, 90, 60] : [60, 150, 100];
    });
    expect(detectCollageGrid(layout3, w, h)).toMatchObject({ isCollage: true, layout: "3" });
    expect(getCollageCells("3")).toHaveLength(3);
    expect(getCollageCells("2x2")).toHaveLength(4);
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
          drawImage: vi.fn(),
          getImageData: () => ({ data: new Uint8ClampedArray(16 * 16 * 4) })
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

    // Timeout 10s cleans up URL and handlers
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

    // captureVideoFrame + cropImageToLoadedResult reset canvas 0x0 even if toDataURL throws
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
    expect(
      sampleImageCollageProbe(/** @type {any} */ ({ naturalWidth: 64, naturalHeight: 64 }))
    ).not.toBeNull();
    expect(canvases.at(-1)).toMatchObject({ width: 0, height: 0 });
  });
});

describe("[0.12] Pre-Crop UI, pointerCapture, collage batch & quota preservation", () => {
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

  it("handles corner drag + pointerCapture release, <96px block and AI-35 collage selection", () => {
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

    overlay.open({
      loaded,
      detection: { isCollage: false, layout: null, confidence: 0, seamX: 0.5, seamY: 0.5 }
    });
    expect(overlay.isOpen()).toBe(true);
    expect(root.querySelector("#precrop-title")?.textContent).toBe("Обрезка");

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

    // Collage auto-selects Коллаж tab and toggles cells with 0 CLS
    overlay.open({
      loaded,
      detection: { isCollage: true, layout: "2x2", confidence: 0.9, seamX: 0.5, seamY: 0.5 }
    });
    expect(root.querySelector("#precrop-title")?.textContent).toBe("Коллаж из 4 кадров");
    expect(root.querySelector("#precrop-cta")?.textContent).toBe("Найти 4 позы");
    const cells = root.querySelectorAll(".precrop-cell");
    /** @type {HTMLButtonElement} */ (cells[2]).click();
    expect(root.querySelector("#precrop-title")?.textContent).toBe("Коллаж: 3 из 4");
    expect(root.querySelector("#precrop-cta")?.textContent).toBe("Найти 3 позы");
    expect(root.querySelectorAll(".precrop-cell")[2].classList.contains("is-excluded")).toBe(true);
    /** @type {HTMLButtonElement} */ (root.querySelector("#precrop-cta")).click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm.mock.calls[0][0].rects).toHaveLength(3);
    overlay.cleanup();
  });

  it("batch 2..4 preserves cells on quotaExceeded, saves atomically on success & bans #34D399", async () => {
    const preCropRoot = document.createElement("div");
    const mistLoader = createDeepEveningMistLoader(document.createElement("div"), {
      playAppearSound: () => false,
      playReadySound: () => false
    });
    const onToast = vi.fn();
    const openSheet = vi.fn(() => true);
    let failQuota = true;

    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValue(createDefaultSkeleton());
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag) => {
      const el = origCreate(tag);
      if (tag === "canvas") {
        /** @type {any} */ (el).getContext = () => ({ drawImage: vi.fn() });
        /** @type {any} */ (el).toDataURL = () => "data:image/jpeg;base64,CELL";
      }
      return el;
    });
    const origImage = globalThis.Image;
    globalThis.Image = /** @type {any} */ (
      class {
        constructor() {
          this.naturalWidth = 300;
          this.naturalHeight = 400;
          /** @type {(() => void) | null} */
          this.onload = null;
        }
        set src(_v) {
          queueMicrotask(() => this.onload?.());
        }
      }
    );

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

    await flow.openPreCrop(
      {
        img: /** @type {any} */ ({ naturalWidth: 600, naturalHeight: 600 }),
        dataUrl: "data:image/jpeg;base64,COLLAGE",
        aspect: 1,
        width: 600,
        height: 600
      },
      { initialMode: "splitter" }
    );
    // Exclude cell 4 -> 3 active cells
    /** @type {HTMLButtonElement} */ (preCropRoot.querySelectorAll(".precrop-cell")[3]).click();
    /** @type {HTMLButtonElement} */ (preCropRoot.querySelector("#precrop-cta")).click();

    await vi.waitFor(() =>
      expect(preCropRoot.querySelector("#precrop-quota-slot")?.hasAttribute("hidden")).toBe(false)
    );
    expect(flow.isPreCropOpen()).toBe(true);
    expect(preCropRoot.querySelectorAll(".precrop-cell")[3].classList.contains("is-excluded")).toBe(
      true
    );
    expect(getState().savedCalibrations).toHaveLength(0);

    // Retry when storage has space -> atomic save + hub(mine) + toast
    failQuota = false;
    /** @type {HTMLButtonElement} */ (preCropRoot.querySelector("#precrop-cta")).click();
    await vi.waitFor(() => expect(flow.isPreCropOpen()).toBe(false));
    expect(getState().savedCalibrations).toHaveLength(3);
    expect(getState().currentScreen).toBe("hub");
    expect(getState().hubFilter).toBe("mine");
    expect(onToast).toHaveBeenCalledWith("Добавлено поз: 3", { star: true });

    for (const cssPath of ["styles/preCrop.css", "styles/importSheets.css"]) {
      const css = readFileSync(resolve(process.cwd(), cssPath), "utf8");
      expect(css).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    }
    const importCss = readFileSync(resolve(process.cwd(), "styles/importSheets.css"), "utf8");
    expect(importCss).toMatch(/\.precrop-dock\s+\.seg-track--2\s*\{[^}]*flex:\s*0\s+0\s+auto/s);

    globalThis.Image = origImage;
    flow.cleanup();
    mistLoader.destroy();
  });
});
