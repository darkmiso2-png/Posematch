/* global Blob, document, window */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildSilhouetteDrawOps,
  computeAnatomicalHeadOval
} from "../src/core/overlayGeometryLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { createInitialState } from "../src/state/storeHelpers.js";
import { shareQrPose } from "../src/ui/poseQrSheetView.js";
import { createGallerySplitScrubber } from "../src/ui/screens/gallerySplitScrubber.js";
import { shareGalleryShot } from "../src/ui/screens/galleryShareAction.js";
import { bindMyPacksRowFade, renderMyPacksShelf } from "../src/ui/screens/posesMyPacksShelf.js";
import { createSeriesDockController } from "../src/ui/screens/posesSeriesDock.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

describe("Wave 3 Geometry, Scrubber, Share & Lifecycle Boundary Tests", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("handles anatomical head oval boundaries (inverted neck, low visibility, buildSilhouetteDrawOps 5-tuple)", () => {
    const pts = createDefaultSkeleton().map((p) => ({
      x: p.x * 400,
      y: p.y * 600,
      active: true
    }));
    const ops = buildSilhouetteDrawOps(pts, 28, undefined, false);
    expect(ops?.head).toHaveLength(5);
    expect(Number.isFinite(ops?.head?.[4])).toBe(true);

    // Inverted pose (nose below shoulders) still returns valid finite oval
    const upsideDown = pts.map((p) => ({ ...p, y: 600 - p.y }));
    const inv = computeAnatomicalHeadOval(upsideDown, 28);
    expect(inv).not.toBeNull();
    expect(Number.isFinite(inv?.rotation)).toBe(true);
    expect((inv?.ry || 0) > (inv?.rx || 0)).toBe(true);

    // Inactive nose -> returns null cleanly
    const hidden = pts.map((p, idx) => (idx === 0 ? { ...p, active: false } : p));
    expect(computeAnatomicalHeadOval(hidden, 28)).toBeNull();
  });

  it("clamps gallery 50/50 scrubber across keyboard and programmatic updates and resets to 50%", () => {
    installPosesMinimalDom();
    const onChange = vi.fn();
    const scrubber = createGallerySplitScrubber(onChange);
    const thumb = /** @type {HTMLElement | null} */ (scrubber.el.querySelector(".gal-split-thumb"));
    expect(thumb?.getAttribute("aria-valuenow")).toBe("50");

    scrubber.setRatio(0.01, true);
    expect(scrubber.getRatio()).toBeCloseTo(0.05, 4);
    expect(thumb?.getAttribute("aria-valuenow")).toBe("5");

    scrubber.setRatio(0.99, true);
    expect(scrubber.getRatio()).toBeCloseTo(0.95, 4);
    expect(thumb?.getAttribute("aria-valuenow")).toBe("95");

    thumb?.dispatchEvent(
      /** @type {any} */ ({ type: "keydown", key: "Home", preventDefault: vi.fn() })
    );
    expect(scrubber.getRatio()).toBeCloseTo(0.05, 4);
    thumb?.dispatchEvent(
      /** @type {any} */ ({ type: "keydown", key: "End", preventDefault: vi.fn() })
    );
    expect(scrubber.getRatio()).toBeCloseTo(0.95, 4);

    scrubber.reset();
    expect(scrubber.getRatio()).toBeCloseTo(0.5, 4);
    expect(thumb?.getAttribute("aria-valuenow")).toBe("50");
  });

  it("aborts shareGalleryShot cleanly when screen becomes inactive mid-await and falls back on share error", async () => {
    let active = true;
    /** @type {(b: Blob | null) => void} */
    let resolveBlob = () => {};
    const onDownloadFallback = vi.fn(() => true);
    const onToast = vi.fn();
    const share = vi.fn().mockResolvedValue(undefined);

    const pending = shareGalleryShot(/** @type {any} */ ({ id: "s1", referenceName: "Стоя" }), {
      resolveBlob: () =>
        new Promise((r) => {
          resolveBlob = r;
        }),
      onDownloadFallback,
      onToast,
      isActive: () => active,
      navigatorObj: { share, canShare: () => true }
    });

    active = false;
    resolveBlob(new Blob(["img"], { type: "image/jpeg" }));
    expect(await pending).toEqual({ ok: false, method: "aborted" });
    expect(share).not.toHaveBeenCalled();
    expect(onDownloadFallback).not.toHaveBeenCalled();
    expect(onToast).not.toHaveBeenCalled();

    // Non-AbortError from navigator.share falls back safely to download
    const resFallback = await shareGalleryShot(
      /** @type {any} */ ({ id: "s2", referenceName: "Портрет" }),
      {
        resolveBlob: async () => new Blob(["img"], { type: "image/jpeg" }),
        onDownloadFallback,
        onToast,
        isActive: () => true,
        navigatorObj: {
          share: vi.fn().mockRejectedValue(new Error("NotAllowedError")),
          canShare: () => true
        }
      }
    );
    expect(resFallback).toEqual({ ok: true, method: "download" });
    expect(onDownloadFallback).toHaveBeenCalledTimes(1);
    expect(onToast).toHaveBeenCalledWith("Снимок сохранён", { star: true });
  });

  it("re-attaches bindMyPacksRowFade after init -> cleanup -> re-enter even on cache-hit shelf", () => {
    installPosesMinimalDom();
    const host = document.createElement("div");
    const mkPack = (/** @type {string} */ id) =>
      /** @type {any} */ ({
        id,
        title: `Подборка ${id}`,
        source: "custom",
        accentBg: "#111",
        poses: [{ id: `${id}-p`, framing: "full", landmarks: createDefaultSkeleton() }]
      });

    renderMyPacksShelf(host, {
      visible: true,
      myPacks: [mkPack("a"), mkPack("b")],
      onOpenMyPack: vi.fn()
    });
    const row = /** @type {any} */ (host.querySelector(".my-packs-row"));
    Object.assign(row, { scrollWidth: 420, clientWidth: 200, scrollLeft: 100 });

    const fade = bindMyPacksRowFade(host);
    fade.sync();
    expect(row.classList.contains("is-fade-both")).toBe(true);

    fade.destroy();
    row.scrollLeft = 220;
    row.dispatchEvent(/** @type {any} */ ({ type: "scroll" }));
    expect(row.classList.contains("is-fade-left")).toBe(false);

    // Re-enter with identical myPacks (cache hit) -> sync() rebinds scroll listener cleanly
    renderMyPacksShelf(host, {
      visible: true,
      myPacks: [mkPack("a"), mkPack("b")],
      onOpenMyPack: vi.fn()
    });
    fade.sync();
    expect(row.classList.contains("is-fade-left")).toBe(true);
    fade.destroy();
  });

  it("binds window.visualViewport only while saving series pack and resets --vv-bottom-offset on cleanup", () => {
    installPosesMinimalDom();
    /** @type {Record<string, Array<() => void>>} */
    const vvMap = { resize: [], scroll: [] };
    const vv = {
      height: 500,
      offsetTop: 0,
      addEventListener: vi.fn((ev, fn) => vvMap[ev]?.push(fn)),
      removeEventListener: vi.fn((ev, fn) => {
        vvMap[ev] = (vvMap[ev] || []).filter((f) => f !== fn);
      })
    };
    Object.assign(window, { innerHeight: 800, visualViewport: vv });

    const dockWrap = document.createElement("div");
    const state = createInitialState();
    state.seriesMode = true;
    state.seriesIds = [state.presets[0].id];

    const ctrl = createSeriesDockController(dockWrap, {
      getState: () => state,
      toggleSeriesPose: vi.fn(),
      clearSeriesSelection: vi.fn(),
      startPoseQueue: vi.fn(),
      navigateTo: vi.fn(),
      addCustomUserPack: vi.fn(() => ({ ok: /** @type {const} */ (false), error: "err" })),
      setHubFilter: vi.fn(),
      setHubFavOnly: vi.fn()
    });

    ctrl.render(state);
    expect(vv.addEventListener).not.toHaveBeenCalled();

    /** @type {HTMLButtonElement | null} */ (dockWrap.querySelector(".series-save-btn"))?.click();
    expect(vv.addEventListener).toHaveBeenCalledTimes(2);
    expect(dockWrap.style.setProperty).toHaveBeenLastCalledWith("--vv-bottom-offset", "300px");

    vv.height = 600;
    vvMap.resize.forEach((fn) => fn());
    expect(dockWrap.style.setProperty).toHaveBeenLastCalledWith("--vv-bottom-offset", "200px");

    ctrl.cleanup();
    expect(vv.removeEventListener).toHaveBeenCalledTimes(2);
    expect(dockWrap.style.setProperty).toHaveBeenLastCalledWith("--vv-bottom-offset", "0px");
  });

  it("shares QR PNG file via Web Share API when supported and aborts cleanly if disposed", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const res = await shareQrPose({
      shareUrl: "https://pozy.app/#idea=sig-runway-walk",
      title: "Подиум",
      text: "Поза",
      navigatorObj: { share, canShare: () => true },
      renderPngBlob: async () => new Blob(["png"], { type: "image/png" }),
      isDisposed: () => false
    });
    expect(res).toEqual({ ok: true, method: "share-file" });
    expect(share).toHaveBeenCalledTimes(1);

    const aborted = await shareQrPose({
      shareUrl: "https://pozy.app/#idea=sig-runway-walk",
      title: "Подиум",
      text: "Поза",
      navigatorObj: { share: vi.fn() },
      isDisposed: () => true
    });
    expect(aborted).toEqual({ ok: false, method: "aborted" });
  });
});
