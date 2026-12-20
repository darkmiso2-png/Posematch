/* global document, window */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeBestTakeShotIds,
  getGallerySubhint,
  nextCompareMode,
  resolveAccuracyTier,
  resolveGalleryShotView,
  shouldResetGalleryOverlays
} from "../src/core/galleryV2Logic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import { getState } from "../src/state/store.js";
import { createGalleryScreen } from "../src/ui/screens/galleryScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/**
 * @param {string} id
 * @param {Partial<import("../src/core/types.js").CapturedShot>} [patch]
 * @returns {import("../src/core/types.js").CapturedShot}
 */
function makeShot(id, patch = {}) {
  return {
    id,
    referenceId: "pose-stand",
    referenceName: "Стоя прямо",
    imageUrl: `blob:https://pozy.local/${id}`,
    score: 91,
    userLandmarks: createDefaultSkeleton(),
    refLandmarks: createDefaultSkeleton(),
    createdAt: 1700000000000,
    ...patch
  };
}

/**
 * @param {string} id
 * @param {string} name
 * @returns {import("../src/core/types.js").PoseReference}
 */
function makePose(id, name) {
  const skel = createDefaultSkeleton();
  return {
    id,
    name,
    source: "preset",
    category: "fullbody",
    framing: "full",
    framingLabel: "Полный рост",
    photoUrl: "./assets/images/pose-stand-straight.jpg",
    imageDataUrl: "",
    aspect: 0.75,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1700000000000
  };
}

function setupGalleryDom() {
  installPosesMinimalDom();
  /** @type {any} */ (window).addEventListener = vi.fn();
  const baseCreateEl = document.createElement.bind(document);
  /** @type {any} */ (document).body = baseCreateEl("body");
  return document.createElement("section");
}

describe("galleryV2Logic: accuracy tiers, statuses and best-take calculation", () => {
  it("maps accuracy thresholds (>=85 lock, 45-84 hint, <45 neutral)", () => {
    expect(resolveAccuracyTier(100)).toBe("lock");
    expect(resolveAccuracyTier(85)).toBe("lock");
    expect(resolveAccuracyTier(84)).toBe("hint");
    expect(resolveAccuracyTier(45)).toBe("hint");
    expect(resolveAccuracyTier(44)).toBe("neutral");
    expect(resolveAccuracyTier(0)).toBe("neutral");
    expect(resolveAccuracyTier(Number.NaN)).toBe("neutral");
  });

  it("resolves free, deleted, unrecognized (score <= 0) and detected shots", () => {
    const pose = makePose("pose-stand", "Стоя прямо");

    const freeView = resolveGalleryShotView(
      makeShot("s1", { referenceId: "", score: 0 }),
      [pose],
      []
    );
    expect(freeView.status).toBe("free");
    expect(freeView.title).toBe("Свободный кадр");
    expect(freeView.canCompareRef).toBe(false);
    expect(freeView.canXray).toBe(false);

    const delView = resolveGalleryShotView(
      makeShot("s2", { referenceId: "gone", score: 78 }),
      [pose],
      []
    );
    expect(delView.status).toBe("deleted");
    expect(delView.title).toBe("Поза удалена");
    expect(delView.canCompareRef).toBe(false);
    expect(delView.canXray).toBe(false);

    const unrecView = resolveGalleryShotView(
      makeShot("s3", { referenceId: "pose-stand", score: 0 }),
      [pose],
      []
    );
    expect(unrecView.status).toBe("unrecognized");
    expect(unrecView.canCompareRef).toBe(true);
    expect(unrecView.canXray).toBe(false);
    expect(unrecView.isUnrecognized).toBe(true);
    expect(getGallerySubhint(unrecView, "off")).toBe(
      "Поза в кадре не распознана — сравни с эталоном"
    );
  });

  it("computes best-take badge only for 2+ takes of same pose with score > 0 and tie-breaks by newest", () => {
    expect(computeBestTakeShotIds([makeShot("a1", { referenceId: "p1", score: 95 })]).size).toBe(0);
    expect(
      computeBestTakeShotIds([
        makeShot("z1", { referenceId: "p1", score: 0, createdAt: 200 }),
        makeShot("z2", { referenceId: "p1", score: 90, createdAt: 100 })
      ]).size
    ).toBe(0);

    expect([
      ...computeBestTakeShotIds([
        makeShot("b1", { referenceId: "p1", score: 72, createdAt: 300 }),
        makeShot("b2", { referenceId: "p1", score: 94, createdAt: 200 }),
        makeShot("b3", { referenceId: "p1", score: 88, createdAt: 100 })
      ])
    ]).toEqual(["b2"]);

    expect([
      ...computeBestTakeShotIds([
        makeShot("t1", { referenceId: "p2", score: 91, createdAt: 1000 }),
        makeShot("t2", { referenceId: "p2", score: 91, createdAt: 2000 })
      ])
    ]).toEqual(["t2"]);
  });

  it("cycles compare mode (off -> pip -> split -> off) and resets on free/deleted/unrecognized", () => {
    expect(nextCompareMode("off", "button")).toBe("pip");
    expect(nextCompareMode("pip", "button")).toBe("split");
    expect(nextCompareMode("split", "button")).toBe("off");
    expect(nextCompareMode("pip", "pip")).toBe("split");

    const pose = makePose("pose-stand", "Стоя прямо");
    expect(
      shouldResetGalleryOverlays(
        resolveGalleryShotView(makeShot("f1", { referenceId: "", score: 0 }), [pose], [])
      )
    ).toEqual({ resetCompare: true, resetXray: true });
    expect(
      shouldResetGalleryOverlays(
        resolveGalleryShotView(makeShot("d1", { referenceId: "missing", score: 70 }), [pose], [])
      )
    ).toEqual({ resetCompare: true, resetXray: true });
    expect(
      shouldResetGalleryOverlays(
        resolveGalleryShotView(makeShot("u1", { referenceId: "pose-stand", score: 0 }), [pose], [])
      )
    ).toEqual({ resetCompare: true, resetXray: true });
  });
});

describe("galleryScreen v1.2 UI: compare cycle, Hold/Pin X-Ray, resets, Pozy empty state and CSS", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("cycles off -> pip -> split -> off, shifts pill on PiP, hides Compare on free/deleted, 0 toasts", () => {
    const root = setupGalleryDom();
    const onToast = vi.fn();
    const screen = createGalleryScreen(root, { onToast });
    const pose = makePose("pose-stand", "Стоя прямо");
    const detected = makeShot("s-det", { referenceId: "pose-stand", score: 89 });
    const freeShot = makeShot("s-free", { referenceId: "", score: 0 });
    const deletedShot = makeShot("s-del", { referenceId: "removed-id", score: 75 });

    const baseState = {
      ...getState(),
      presets: [pose],
      savedCalibrations: [],
      shots: [detected, freeShot, deletedShot],
      selectedShotId: detected.id
    };
    screen.render(baseState);

    const stage = /** @type {HTMLElement} */ (root.querySelector("#gal-stage"));
    const btnCompare = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-compare"));
    const btnSkel = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-skeleton"));

    expect(btnCompare.hidden).toBe(false);
    expect(btnSkel.hidden).toBe(false);
    expect(stage.classList.contains("has-ref-pip")).toBe(false);

    btnCompare.click();
    expect(stage.classList.contains("has-ref-pip")).toBe(true);
    expect(root.querySelector("#gal-ref-pip")).not.toBeNull();
    expect(btnCompare.classList.contains("is-active")).toBe(true);

    /** @type {HTMLButtonElement} */ (root.querySelector("#gal-ref-pip")).click();
    expect(stage.classList.contains("is-split-compare")).toBe(true);
    expect(stage.classList.contains("has-ref-pip")).toBe(false);
    expect(root.querySelector(".gal-split-view")).not.toBeNull();

    btnCompare.click();
    expect(stage.classList.contains("is-split-compare")).toBe(false);
    expect(root.querySelector("#gal-ref-pip")).toBeNull();

    btnSkel.click();
    expect(stage.classList.contains("is-xray")).toBe(true);
    expect(btnSkel.classList.contains("is-active")).toBe(true);

    btnCompare.click();
    screen.render({ ...baseState, selectedShotId: freeShot.id });
    expect(stage.classList.contains("is-xray")).toBe(false);
    expect(stage.classList.contains("has-ref-pip")).toBe(false);
    expect(btnCompare.hidden).toBe(true);
    expect(btnSkel.hidden).toBe(true);
    expect(root.querySelector("#gal-meta-title")?.textContent).toBe("Свободный кадр");

    screen.render({ ...baseState, selectedShotId: detected.id });
    btnCompare.click();
    screen.render({ ...baseState, selectedShotId: deletedShot.id });
    expect(stage.classList.contains("has-ref-pip")).toBe(false);
    expect(btnCompare.hidden).toBe(true);
    expect(root.querySelector("#gal-meta-title")?.textContent).toBe("Поза удалена");

    expect(onToast).not.toHaveBeenCalled();
    screen.cleanup();
  });

  it("handles Hold-to-X-Ray, unrecognized (0%) edge case, cleanup reset and Pozy empty state timers", () => {
    vi.useFakeTimers();
    const root = setupGalleryDom();
    const clearSpy = vi.spyOn(window, "clearTimeout");
    const onToast = vi.fn();
    const screen = createGalleryScreen(root, { onToast });
    const pose = makePose("pose-stand", "Стоя прямо");
    const detected = makeShot("s1", { referenceId: "pose-stand", score: 86 });
    const unrecognized = makeShot("s2", { referenceId: "pose-stand", score: 0 });

    const baseState = {
      ...getState(),
      presets: [pose],
      savedCalibrations: [],
      shots: [detected, unrecognized],
      selectedShotId: detected.id
    };
    screen.render(baseState);

    const stage = /** @type {HTMLElement} */ (root.querySelector("#gal-stage"));
    stage.dispatchEvent(
      /** @type {any} */ ({ type: "pointerdown", pointerId: 1, pointerType: "touch", clientX: 100 })
    );
    expect(stage.classList.contains("is-xray")).toBe(false);
    expect(root.querySelector(".gal-xray-scanner")).toBeNull();
    vi.advanceTimersByTime(180);
    expect(stage.classList.contains("is-xray")).toBe(true);
    expect(root.querySelector(".gal-xray-scanner")).not.toBeNull();
    stage.dispatchEvent(
      /** @type {any} */ ({ type: "pointerup", pointerId: 1, pointerType: "touch", clientX: 100 })
    );
    expect(stage.classList.contains("is-xray")).toBe(false);

    /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-skeleton")).click();
    expect(stage.classList.contains("is-xray")).toBe(true);

    screen.render({ ...baseState, selectedShotId: unrecognized.id });
    expect(stage.classList.contains("is-xray")).toBe(false);
    expect(/** @type {HTMLElement} */ (root.querySelector("#gal-btn-skeleton")).hidden).toBe(true);
    expect(/** @type {HTMLElement} */ (root.querySelector("#gal-btn-compare")).hidden).toBe(false);
    expect(/** @type {HTMLElement} */ (root.querySelector("#gal-unrecognized-pill")).hidden).toBe(
      false
    );
    expect(root.querySelector("#gal-meta-score")?.textContent).toBe("0%");
    expect(root.querySelector("#gal-subhint")?.textContent).toBe(
      "Поза в кадре не распознана — сравни с эталоном"
    );

    /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-compare")).click();
    expect(stage.classList.contains("has-ref-pip")).toBe(true);
    screen.cleanup();
    expect(stage.classList.contains("has-ref-pip")).toBe(false);

    screen.render({ ...baseState, shots: [], selectedShotId: null });
    expect(root.querySelector(".pozy-squircle")).not.toBeNull();
    expect(root.querySelector(".gal-empty-text")?.textContent).toBe("Здесь появятся твои снимки");
    clearSpy.mockClear();
    screen.cleanup();
    expect(clearSpy).toHaveBeenCalled();
    expect(onToast).not.toHaveBeenCalled();
  });

  it("enforces CSS tokens (--coat-* without #34D399 on chip), toast 320px and PRECACHE_URLS", () => {
    expect(PRECACHE_URLS).toContain("./styles/gallery.css");
    const css = fs.readFileSync(path.resolve(process.cwd(), "styles/gallery.css"), "utf8");
    expect(css).toContain(".app-shell.is-gallery-screen.has-gallery-shots .app-toast");
    expect(css).toContain("320px");
    expect(css).toContain(".app-shell.is-gallery-screen .topbar");

    const chipActiveMatch = css.match(/\.gal-stage-chip\.is-active\s*\{[\s\S]*?\}/);
    expect(chipActiveMatch).not.toBeNull();
    expect(chipActiveMatch?.[0]).toContain("--coat-");
    expect(chipActiveMatch?.[0].toLowerCase()).not.toContain("#34d399");
  });
});
