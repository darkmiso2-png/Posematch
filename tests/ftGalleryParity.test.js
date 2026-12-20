/* global document, window */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getGallerySubhint, resolveGalleryShotView } from "../src/core/galleryV2Logic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { getState } from "../src/state/store.js";
import { createGalleryScreen } from "../src/ui/screens/galleryScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();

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
    score: 88,
    userLandmarks: createDefaultSkeleton(),
    refLandmarks: createDefaultSkeleton(),
    createdAt: new Date(2026, 11, 7, 14, 15, 0).getTime(),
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
    photoUrl: "./assets/images/pose-stand-straight.webp",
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

/**
 * @param {string} css
 * @param {string} selectorRe
 */
function extractRule(css, selectorRe) {
  const m = css.match(new RegExp(`${selectorRe}\\s*\\{([\\s\\S]*?)\\}`));
  return m?.[1] || "";
}

describe("FT-18: 2-line .gal-meta-row layout and CSS invariants", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("uses 2-line column layout with ellipsis on title and shrink-0 on score", () => {
    const css = fs.readFileSync(path.join(ROOT, "styles/gallery.css"), "utf8");
    const metaRow = extractRule(css, "\\.gal-meta-row");
    const metaLeft = extractRule(css, "\\.gal-meta-left");
    const metaTitle = extractRule(css, "\\.gal-meta-title");
    const metaScore = extractRule(css, "\\.gal-meta-score");
    const metaDetails = extractRule(css, "\\.gal-meta-details");

    expect(metaRow).toContain("flex-direction: column");
    expect(metaRow).toContain("align-items: stretch");
    expect(metaLeft).toContain("display: flex");
    expect(metaLeft).toContain("justify-content: space-between");
    expect(metaLeft).toContain("width: 100%");
    expect(metaLeft).toContain("min-width: 0");
    expect(metaTitle).toContain("flex: 1 1 auto");
    expect(metaTitle).toContain("min-width: 0");
    expect(metaTitle).toContain("text-overflow: ellipsis");
    expect(metaScore).toContain("flex-shrink: 0");
    expect(metaDetails).toContain("display: block");
    expect(metaDetails).toContain("text-overflow: ellipsis");
  });

  it("renders title + score in row 1 and metadata details in row 2 for long/short/free titles", () => {
    const root = setupGalleryDom();
    const screen = createGalleryScreen(root);
    const longName = "Очень длинное пользовательское название позы у окна на закате";
    const poseLong = makePose("pose-long", longName);
    const poseMy2 = makePose("pose-my-2", "Моя поза 2");
    const shotLong = makeShot("s-long", { referenceId: "pose-long", score: 94 });
    const shotMy2 = makeShot("s-my2", { referenceId: "pose-my-2", score: 87 });
    const shotFree = makeShot("s-free", { referenceId: "", score: 0 });
    const base = getState();

    screen.render({
      ...base,
      presets: [poseLong, poseMy2],
      shots: [shotLong, shotMy2, shotFree],
      selectedShotId: shotLong.id
    });

    const metaRow = root.querySelector(".gal-meta-row");
    const metaLeft = metaRow?.querySelector(".gal-meta-left");
    const titleEl = metaLeft?.querySelector("#gal-meta-title");
    const scoreEl = /** @type {HTMLElement | null} */ (metaLeft?.querySelector("#gal-meta-score"));
    const detailsEl = metaRow?.querySelector("#gal-meta-details");

    expect(titleEl?.textContent).toBe(longName);
    expect(scoreEl?.textContent).toBe("94%");
    expect(scoreEl?.hidden).toBe(false);
    expect(detailsEl?.textContent).toContain(" — ");
    expect(detailsEl?.textContent).not.toContain("·");

    screen.render({
      ...base,
      presets: [poseLong, poseMy2],
      shots: [shotLong, shotMy2, shotFree],
      selectedShotId: shotMy2.id
    });
    expect(titleEl?.textContent).toBe("Моя поза 2");
    expect(scoreEl?.textContent).toBe("87%");

    screen.render({
      ...base,
      presets: [poseLong, poseMy2],
      shots: [shotLong, shotMy2, shotFree],
      selectedShotId: shotFree.id
    });
    expect(titleEl?.textContent).toBe("Свободный кадр");
    expect(scoreEl?.hidden).toBe(true);
    screen.cleanup();
  });
});

describe("FT-19: stable header height and subhints on free/deleted shots", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("returns explicit subhints for free and deleted shots while keeping pose branches intact", () => {
    const pose = makePose("pose-stand", "Стоя прямо");
    const freeView = resolveGalleryShotView(
      makeShot("f", { referenceId: "", score: 0 }),
      [pose],
      []
    );
    const delView = resolveGalleryShotView(
      makeShot("d", { referenceId: "missing", score: 65 }),
      [pose],
      []
    );
    const unrecView = resolveGalleryShotView(
      makeShot("u", { referenceId: "pose-stand", score: 0 }),
      [pose],
      []
    );
    const detView = resolveGalleryShotView(
      makeShot("ok", { referenceId: "pose-stand", score: 90 }),
      [pose],
      []
    );

    expect(getGallerySubhint(null, "off")).toBe("");
    expect(getGallerySubhint(freeView, "off")).toBe("Свободный кадр — свайп для листания");
    expect(getGallerySubhint(delView, "off")).toBe("Поза удалена — свайп для листания");
    expect(getGallerySubhint(unrecView, "off")).toBe(
      "Поза в кадре не распознана — сравни с эталоном"
    );
    expect(getGallerySubhint(detView, "split")).toBe(
      "Сравнение с эталоном — нажми «Эталон», чтобы свернуть"
    );
    expect(getGallerySubhint(detView, "off")).toBe("Зажми кадр или закрепи скелет кнопкой ниже");
  });

  it("sets min-height: 16px on .gal-subhint and keeps #gal-subhint visible across free/deleted shots", () => {
    const css = fs.readFileSync(path.join(ROOT, "styles/gallery.css"), "utf8");
    const subhintCss = extractRule(css, "\\.gal-subhint");
    expect(subhintCss).toContain("min-height: 16px");

    const root = setupGalleryDom();
    const screen = createGalleryScreen(root);
    const pose = makePose("pose-stand", "Стоя прямо");
    const freeShot = makeShot("s-free", { referenceId: "", score: 0 });
    const delShot = makeShot("s-del", { referenceId: "removed", score: 70 });
    const base = getState();

    screen.render({
      ...base,
      presets: [pose],
      shots: [freeShot, delShot],
      selectedShotId: freeShot.id
    });
    const subhintEl = /** @type {HTMLElement} */ (root.querySelector("#gal-subhint"));
    expect(subhintEl.hidden).toBe(false);
    expect(subhintEl.textContent).toBe("Свободный кадр — свайп для листания");

    screen.render({
      ...base,
      presets: [pose],
      shots: [freeShot, delShot],
      selectedShotId: delShot.id
    });
    expect(subhintEl.hidden).toBe(false);
    expect(subhintEl.textContent).toBe("Поза удалена — свайп для листания");
    screen.cleanup();
  });
});

/**
 * @param {"pointerdown" | "pointermove" | "pointerup" | "pointercancel"} type
 * @param {number} pointerId
 * @param {number} clientX
 * @returns {any}
 */
const ptr = (type, pointerId, clientX) => ({ type, pointerId, pointerType: "touch", clientX });

describe("FT-22: long-press X-Ray vs short-tap closing PiP Эталон", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function mountWithOpenPip() {
    const root = setupGalleryDom();
    const onToast = vi.fn();
    const screen = createGalleryScreen(root, { onToast });
    const pose = makePose("pose-stand", "Стоя прямо");
    const shot1 = makeShot("s1", { referenceId: "pose-stand", score: 91 });
    const shot2 = makeShot("s2", { referenceId: "pose-stand", score: 85 });

    screen.render({
      ...getState(),
      presets: [pose],
      shots: [shot1, shot2],
      selectedShotId: shot1.id
    });

    const stage = /** @type {HTMLElement} */ (root.querySelector("#gal-stage"));
    const btnCompare = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-compare"));
    btnCompare.click();
    expect(stage.classList.contains("has-ref-pip")).toBe(true);
    expect(root.querySelector("#gal-ref-pip")).not.toBeNull();
    return { root, screen, stage, btnCompare, onToast };
  }

  it("keeps PiP open on long-press X-Ray (>=180ms) + pointerup + synthetic click, then lets next short tap close PiP", () => {
    vi.useFakeTimers();
    const { root, screen, stage, onToast } = mountWithOpenPip();

    stage.dispatchEvent(ptr("pointerdown", 1, 120));
    expect(stage.classList.contains("is-xray")).toBe(false);
    vi.advanceTimersByTime(180);
    expect(stage.classList.contains("is-xray")).toBe(true);
    stage.dispatchEvent(ptr("pointerup", 1, 120));
    expect(stage.classList.contains("is-xray")).toBe(false);
    expect(stage.classList.contains("has-ref-pip")).toBe(true);
    expect(root.querySelector("#gal-ref-pip")).not.toBeNull();

    const stopSpy = vi.fn();
    stage.dispatchEvent(/** @type {any} */ ({ type: "click", stopPropagation: stopSpy }));
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(stage.classList.contains("has-ref-pip")).toBe(true);
    expect(root.querySelector("#gal-ref-pip")).not.toBeNull();

    stage.dispatchEvent(ptr("pointerdown", 2, 120));
    vi.advanceTimersByTime(50);
    stage.dispatchEvent(ptr("pointerup", 2, 120));
    expect(stage.classList.contains("has-ref-pip")).toBe(false);
    expect(root.querySelector("#gal-ref-pip")).toBeNull();
    expect(onToast).not.toHaveBeenCalled();
    screen.cleanup();
  });

  it("closes PiP on short tap (<180ms) and resets fallback click suppression if browser skips click", () => {
    vi.useFakeTimers();
    const { root, screen, stage, btnCompare, onToast } = mountWithOpenPip();

    stage.dispatchEvent(ptr("pointerdown", 1, 90));
    vi.advanceTimersByTime(60);
    stage.dispatchEvent(ptr("pointerup", 1, 90));
    expect(stage.classList.contains("is-xray")).toBe(false);
    expect(stage.classList.contains("has-ref-pip")).toBe(false);
    expect(root.querySelector("#gal-ref-pip")).toBeNull();

    btnCompare.click();
    expect(stage.classList.contains("has-ref-pip")).toBe(true);

    stage.dispatchEvent(ptr("pointerdown", 2, 90));
    vi.advanceTimersByTime(190);
    stage.dispatchEvent(ptr("pointerup", 2, 90));
    expect(stage.classList.contains("has-ref-pip")).toBe(true);

    vi.advanceTimersByTime(450);
    stage.click();
    expect(stage.classList.contains("has-ref-pip")).toBe(false);
    expect(onToast).not.toHaveBeenCalled();
    screen.cleanup();
  });

  it("cancels X-Ray timer on pointercancel, swipe (>10px) and cleanup()", () => {
    vi.useFakeTimers();
    const { screen, stage } = mountWithOpenPip();
    const clearSpy = vi.spyOn(window, "clearTimeout");

    stage.dispatchEvent(ptr("pointerdown", 1, 100));
    expect(stage.classList.contains("is-xray")).toBe(false);
    clearSpy.mockClear();
    stage.dispatchEvent(ptr("pointercancel", 1, 100));
    expect(clearSpy).toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(stage.classList.contains("is-xray")).toBe(false);
    expect(stage.classList.contains("has-ref-pip")).toBe(true);

    stage.dispatchEvent(ptr("pointerdown", 2, 100));
    clearSpy.mockClear();
    stage.dispatchEvent(ptr("pointermove", 2, 124));
    expect(clearSpy).toHaveBeenCalled();
    expect(stage.classList.contains("is-xray")).toBe(false);
    vi.advanceTimersByTime(220);
    stage.dispatchEvent(ptr("pointerup", 2, 124));
    expect(stage.classList.contains("has-ref-pip")).toBe(true);

    stage.dispatchEvent(ptr("pointerdown", 3, 100));
    clearSpy.mockClear();
    screen.cleanup();
    expect(clearSpy).toHaveBeenCalled();
    expect(stage.classList.contains("is-xray")).toBe(false);
    expect(stage.classList.contains("has-ref-pip")).toBe(false);
  });

  it("suppresses trailing click after short drag (20px) so PiP stays open, while normal tap still closes PiP", () => {
    vi.useFakeTimers();
    const { screen, stage, onToast } = mountWithOpenPip();

    stage.dispatchEvent(ptr("pointerdown", 5, 100));
    stage.dispatchEvent(ptr("pointermove", 5, 120));
    stage.dispatchEvent(ptr("pointerup", 5, 120));
    stage.click();

    expect(stage.classList.contains("has-ref-pip")).toBe(true);

    stage.dispatchEvent(ptr("pointerdown", 6, 100));
    vi.advanceTimersByTime(40);
    stage.dispatchEvent(ptr("pointerup", 6, 100));
    expect(stage.classList.contains("has-ref-pip")).toBe(false);
    expect(onToast).not.toHaveBeenCalled();
    screen.cleanup();
  });
});
