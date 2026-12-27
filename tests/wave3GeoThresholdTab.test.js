/* global Blob, document, window */
import { afterEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import {
  buildSilhouetteDrawOps,
  computeAnatomicalHeadOval
} from "../src/core/overlayGeometryLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import * as shotMediaService from "../src/services/shotMediaService.js";
import { createInitialState } from "../src/state/storeHelpers.js";
import { renderIdeaPoseDetailSheet } from "../src/ui/ideasPoseDetailView.js";
import { renderIdeaSurpriseSheet } from "../src/ui/ideasSurpriseSheetView.js";
import { shareQrPose } from "../src/ui/poseQrSheetView.js";
import { createGallerySplitScrubber } from "../src/ui/screens/gallerySplitScrubber.js";
import {
  bindGalleryActionButtons,
  shareGalleryShot
} from "../src/ui/screens/galleryShareAction.js";
import { bindMyPacksRowFade, renderMyPacksShelf } from "../src/ui/screens/posesMyPacksShelf.js";
import { createSeriesDockController } from "../src/ui/screens/posesSeriesDock.js";
import { installPosesMinimalDom } from "./posesDomMock.js";
import { makeSheetCtx } from "./wave3AuditTestHelpers.js";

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
    expect(thumb?.getAttribute("aria-valuemin")).toBe("5");
    expect(thumb?.getAttribute("aria-valuemax")).toBe("95");
    expect(thumb?.getAttribute("aria-valuenow")).toBe("50");

    // Pointer capture & dragging are cancelled when reset() runs mid-drag
    const track = /** @type {any} */ (scrubber.el.querySelector(".gal-split-track"));
    track.getBoundingClientRect = () => ({ left: 0, width: 200 });
    track.hasPointerCapture = () => true;
    const relSpy = vi.fn();
    track.releasePointerCapture = relSpy;
    track.dispatchEvent({ type: "pointerdown", pointerId: 9, pointerType: "touch", clientX: 160 });
    expect(scrubber.getRatio()).toBeCloseTo(0.8, 3);
    scrubber.reset();
    expect(relSpy).toHaveBeenCalledWith(9);
    expect(scrubber.getRatio()).toBeCloseTo(0.5, 4);
    track.dispatchEvent({ type: "pointermove", pointerId: 9, pointerType: "touch", clientX: 190 });
    expect(scrubber.getRatio()).toBeCloseTo(0.5, 4);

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

    // Codex P1-1: PNG share error AFTER sheet closed must NOT fall through to URL-only navigator.share()
    let closedMidShare = false;
    const shareMock = vi.fn(async () => {
      closedMidShare = true;
      throw new Error("ShareFailed");
    });
    const copyMock = vi.fn(async () => true);
    const resMidClose = await shareQrPose({
      shareUrl: "https://pozy.app/#idea=edit-sil-coat",
      title: "Силуэт",
      text: "Поза",
      navigatorObj: { share: shareMock, canShare: () => true },
      renderPngBlob: async () => new Blob(["png"], { type: "image/png" }),
      copyText: copyMock,
      isDisposed: () => closedMidShare
    });
    expect(resMidClose).toEqual({ ok: false, method: "aborted" });
    expect(shareMock).toHaveBeenCalledTimes(1);
    expect(copyMock).not.toHaveBeenCalled();
  });

  it("Codex P1-2: invalidates stale Gallery share after leave -> reset -> re-enter same shot", async () => {
    installPosesMinimalDom();
    /** @type {(b: Blob | null) => void} */
    let resolveStaleBlob = () => {};
    vi.spyOn(shotMediaService, "resolveShotBlob").mockImplementation(
      () =>
        new Promise((r) => {
          resolveStaleBlob = r;
        })
    );
    const saveShot = vi.fn(() => true);
    const onToast = vi.fn();
    const shot = /** @type {any} */ ({ id: "same-shot", referenceName: "Стоя" });
    const dom = {
      btnDownload: /** @type {HTMLButtonElement} */ (document.createElement("button")),
      btnShare: /** @type {HTMLButtonElement} */ (document.createElement("button")),
      btnDelete: /** @type {HTMLButtonElement} */ (document.createElement("button"))
    };
    let screenActive = true;
    const ctrl = bindGalleryActionButtons(dom, {
      getCurrentShot: () => shot,
      getCurrentTitle: () => "Стоя",
      isScreenActive: () => screenActive,
      saveShot,
      requestDelete: vi.fn(),
      onToast
    });

    dom.btnShare.click();
    screenActive = false;
    ctrl.reset();
    screenActive = true;

    resolveStaleBlob(new Blob(["img"], { type: "image/jpeg" }));
    await Promise.resolve();
    await Promise.resolve();
    expect(saveShot).not.toHaveBeenCalled();
    expect(onToast).not.toHaveBeenCalled();
  });

  it("Codex P1-3 & P2-3: shows live error after flushPendingThrow() rerender and inline notice on save success", () => {
    installPosesMinimalDom();
    vi.useFakeTimers();
    const cleanups = /** @type {Array<() => void>} */ ([]);
    const panel = document.createElement("div");
    const firstPose = IDEA_PACKS[0].poses[0];
    /** @type {string[]} */
    let ideaSetIds = [firstPose.id];
    let shouldFail = true;
    const onSaveIdeaSet = vi.fn(() => {
      if (shouldFail) return { ok: false, error: "Мало памяти для подборки" };
      ideaSetIds = [];
      return { ok: true };
    });

    renderIdeaSurpriseSheet(
      panel,
      {},
      makeSheetCtx(cleanups),
      /** @type {any} */ ({
        getState: () => ({ ...createInitialState(), ideaSetIds: [...ideaSetIds] }),
        onAddIdeaSetPose: (/** @type {string} */ id) => {
          if (!ideaSetIds.includes(id)) ideaSetIds.push(id);
          return { ok: true, added: true, ids: [...ideaSetIds] };
        },
        onSaveIdeaSet,
        onAddIdeaPack: () => ({ ok: true }),
        onShootIdeaPack: vi.fn(),
        onShootUserPack: vi.fn(),
        onRemoveUserPack: vi.fn()
      }),
      vi.fn(() => true)
    );

    /** @type {HTMLButtonElement | null} */ (panel.querySelector(".surprise-add-btn"))?.click();
    /** @type {HTMLButtonElement | null} */ (panel.querySelector(".surprise-save-my-btn"))?.click();
    const liveErr = /** @type {HTMLElement | null} */ (panel.querySelector(".pose-sheet-error"));
    expect(liveErr?.hidden).toBe(false);
    expect(liveErr?.textContent).toBe("Мало памяти для подборки");

    shouldFail = false;
    /** @type {HTMLButtonElement | null} */ (panel.querySelector(".surprise-save-my-btn"))?.click();
    const notice = /** @type {HTMLElement | null} */ (panel.querySelector(".surprise-save-notice"));
    expect(notice?.textContent).toContain("Сохранено в «Мои подборки»");
    for (const fn of cleanups) fn();
    vi.useRealTimers();
  });

  it("Codex P2-2: restores keyboard focus to navigation arrow after stepping pose in ideaPoseDetail", () => {
    installPosesMinimalDom();
    const cleanups = /** @type {Array<() => void>} */ ([]);
    const panel = document.createElement("div");
    const pack = IDEA_PACKS[0];
    renderIdeaPoseDetailSheet(
      panel,
      { packId: pack.id, poseId: pack.poses[0].id },
      makeSheetCtx(cleanups),
      /** @type {any} */ ({
        getState: () => createInitialState(),
        onAddIdeaPack: () => ({ ok: true }),
        onShootIdeaPack: vi.fn(),
        onShootUserPack: vi.fn(),
        onRemoveUserPack: vi.fn()
      }),
      vi.fn(() => true)
    );
    const nextBtn1 = /** @type {any} */ (panel.querySelector(".pose-detail-next-btn"));
    Object.defineProperty(document, "activeElement", { value: nextBtn1, configurable: true });
    let focusedNext = false;
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag) => {
      const el = /** @type {any} */ (origCreate(tag));
      el.focus = () => {
        if (el.classList?.contains?.("pose-detail-next-btn")) focusedNext = true;
      };
      return el;
    });
    nextBtn1.click();
    expect(focusedNext).toBe(true);
    for (const fn of cleanups) fn();
  });
});
