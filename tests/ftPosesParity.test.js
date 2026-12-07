/* global document, Event */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  addIdeaPack,
  clearActivePose,
  clearPoseQueue,
  clearSeriesSelection,
  getState,
  navigateTo,
  removeUserPack,
  setHubFavOnly,
  setHubFilter,
  setSeriesMode,
  subscribe
} from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { registerIdeasSheetViews } from "../src/ui/ideasSheetViews.js";
import { renderMyPacksShelf } from "../src/ui/screens/posesMyPacksShelf.js";
import { createPosesScreen } from "../src/ui/screens/posesScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();

/** @param {string} relPath */
function readRepoFile(relPath) {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

describe("Wave 1 Poses Parity (FT-01..FT-06, FT-10)", () => {
  /** @type {() => void} */
  let unsub = () => {};

  beforeEach(() => {
    vi.useFakeTimers();
    installPosesMinimalDom();
    clearActivePose();
    clearPoseQueue();
    clearSeriesSelection();
    setHubFilter("all");
    setHubFavOnly(false);
    navigateTo("hub");
  });

  afterEach(() => {
    unsub();
    for (const p of [...getState().myPacks]) removeUserPack(p.id);
    clearActivePose();
    clearPoseQueue();
    clearSeriesSelection();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("FT-01, FT-03, FT-04, FT-06, FT-10: CSS parity rules without #34D399, backdrop-filter, or transition: all", () => {
    const css = readRepoFile("styles/posesParity.css");
    expect(css).not.toMatch(/#34d399/i);
    expect(css).not.toContain("backdrop-filter");
    expect(css).not.toMatch(/transition\s*:\s*all/i);

    expect(css).toContain(".pose-card:hover.opal::before");
    expect(css).toContain("opacity: 0.72");
    expect(css).toContain(".card-rim-sweep");
    expect(css).toContain("@keyframes cardRimSweep");
    expect(css).toContain(".pose-card.is-active-pose");
    expect(css).toContain(".pose-card.is-series-selected");
    expect(css).toContain(".pose-stage::after");
    expect(css).toContain(".pose-stage-btn > svg");
    expect(css).toContain(".pose-stage.has-photo::after");
    expect(css).toContain(".pose-active-badge");
    expect(css).toContain("prefers-reduced-motion: reduce");

    expect(css).toMatch(
      /\.poses-scroll-body\.is-series-mode\s+\.fav-dot-anchor\s*\{[^}]*display:\s*none/s
    );
    expect(css).toMatch(/\.pose-meta\s*\{[^}]*gap:\s*2px;[^}]*padding:\s*9px 6px 10px 10px;/s);
    expect(css).toMatch(
      /\.pose-sub\s*\{[^}]*font-size:\s*10\.5px;[^}]*letter-spacing:\s*-0\.015em;/s
    );
    expect(css).toMatch(
      /\.pose-more-btn\s*\{[^}]*width:\s*24px;[^}]*height:\s*28px;[^}]*margin-right:\s*-2px;/s
    );
    expect(css).toMatch(/#screen-hub\s+\.filter-row\s*\{[^}]*calc\(100% - 34px\)/s);
    expect(css).toContain("-webkit-mask-image");
    expect(css).toContain("mask-image");
    expect(css).toMatch(/\.my-pack-stage\s+\.pose-cover-fallback\s*\{[^}]*z-index:\s*0;/s);
    expect(css).toMatch(
      /\.my-pack-stage\s+\.pose-ref-photo\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*1;/s
    );
    expect(css).toMatch(/\.my-pack-stage\s+\.pose-photo-scrim\s*\{[^}]*z-index:\s*2;/s);
  });

  it("FT-01: тап по stage и meta запускает .card-rim-sweep на 380мс и повторный тап снимает .is-active-pose", () => {
    const root = document.createElement("section");
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });
    unsub = subscribe((s) => screen.render(s));
    screen.render(getState());

    const firstId = getState().presets[0].id;
    const card = /** @type {HTMLElement} */ (
      root.querySelector(`.pose-card[data-pose-id="${firstId}"]`)
    );
    const stageBtn = /** @type {HTMLButtonElement} */ (card.querySelector(".pose-stage-btn"));
    const metaBtn = /** @type {HTMLButtonElement} */ (card.querySelector(".pose-meta-text"));

    stageBtn.click();
    expect(card.classList.contains("is-active-pose")).toBe(true);
    expect(card.querySelector(".pose-active-badge")).not.toBeNull();
    expect(card.children[0]?.classList.contains("card-rim-sweep")).toBe(true);
    expect(card.querySelectorAll(".card-rim-sweep")).toHaveLength(1);

    vi.advanceTimersByTime(380);
    expect(card.querySelector(".card-rim-sweep")).toBeNull();

    metaBtn.click();
    expect(card.classList.contains("is-active-pose")).toBe(false);
    expect(card.querySelector(".pose-active-badge")).toBeNull();
    expect(card.children[0]?.classList.contains("card-rim-sweep")).toBe(true);

    vi.advanceTimersByTime(380);
    expect(card.querySelector(".card-rim-sweep")).toBeNull();

    stageBtn.click();
    expect(card.querySelector(".card-rim-sweep")).not.toBeNull();
    screen.cleanup();
  });

  it("FT-02: полка «Мои подборки» мемоизирована — DOM и <img> сохраняют идентичность при тапах по позам", () => {
    addIdeaPack(IDEA_PACKS[0]);
    addIdeaPack(IDEA_PACKS[1]);

    const root = document.createElement("section");
    const onOpenMyPack = vi.fn();
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn(),
      onOpenMyPack
    });
    unsub = subscribe((s) => screen.render(s));
    screen.render(getState());

    const host = /** @type {HTMLElement} */ (root.querySelector(".my-packs-host"));
    const cardsBefore = Array.from(host.querySelectorAll(".my-pack-card"));
    const imgsBefore = Array.from(host.querySelectorAll("img.pose-ref-photo"));
    expect(cardsBefore.length).toBe(2);

    const replaceSpy = vi.spyOn(host, "replaceChildren");
    const poseBtns = root.querySelectorAll(".pose-stage-btn");
    /** @type {HTMLButtonElement} */ (poseBtns[0]).click();
    /** @type {HTMLButtonElement} */ (poseBtns[1]).click();
    /** @type {HTMLButtonElement} */ (poseBtns[1]).click();

    expect(replaceSpy).not.toHaveBeenCalled();
    const cardsAfter = Array.from(host.querySelectorAll(".my-pack-card"));
    const imgsAfter = Array.from(host.querySelectorAll("img.pose-ref-photo"));
    expect(cardsAfter[0]).toBe(cardsBefore[0]);
    expect(cardsAfter[1]).toBe(cardsBefore[1]);
    expect(imgsAfter[0]).toBe(imgsBefore[0]);
    expect(imgsAfter[1]).toBe(imgsBefore[1]);

    /** @type {HTMLButtonElement} */ (cardsAfter[0]).click();
    expect(onOpenMyPack).toHaveBeenCalledWith(getState().myPacks[0].id);

    const standaloneHost = document.createElement("div");
    const hostSpy = vi.spyOn(standaloneHost, "replaceChildren");
    const packs = getState().myPacks;
    renderMyPacksShelf(standaloneHost, { visible: false, myPacks: packs, onOpenMyPack: vi.fn() });
    expect(hostSpy).not.toHaveBeenCalled();

    const cb1 = vi.fn();
    const cb2 = vi.fn();
    renderMyPacksShelf(standaloneHost, { visible: true, myPacks: packs, onOpenMyPack: cb1 });
    expect(hostSpy).toHaveBeenCalledTimes(1);
    const cardEl = standaloneHost.querySelector(".my-pack-card");

    renderMyPacksShelf(standaloneHost, { visible: true, myPacks: packs, onOpenMyPack: cb2 });
    expect(hostSpy).toHaveBeenCalledTimes(1);
    expect(standaloneHost.querySelector(".my-pack-card")).toBe(cardEl);
    /** @type {HTMLButtonElement | null} */ (cardEl)?.click();
    expect(cb1).not.toHaveBeenCalled();
    expect(cb2).toHaveBeenCalledWith(packs[0].id);

    renderMyPacksShelf(standaloneHost, { visible: false, myPacks: packs, onOpenMyPack: cb2 });
    renderMyPacksShelf(standaloneHost, { visible: false, myPacks: packs, onOpenMyPack: cb2 });
    expect(hostSpy).toHaveBeenCalledTimes(2);
    screen.cleanup();
  });

  it("FT-03: в seriesMode скрывается #poses-btn-series (одна кнопка Отмена) и ♡ на карточках, при выходе восстанавливается", () => {
    const root = document.createElement("section");
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });
    unsub = subscribe((s) => screen.render(s));
    screen.render(getState());

    const seriesTrigger = /** @type {HTMLButtonElement} */ (
      root.querySelector("#poses-btn-series")
    );
    /** @param {string} sel @param {boolean} val */
    const allHidden = (sel, val) =>
      Array.from(root.querySelectorAll(sel)).every(
        (el) => /** @type {HTMLElement} */ (el).hidden === val
      );
    /** @param {number} val */
    const allTab = (val) =>
      Array.from(root.querySelectorAll(".fav-dot")).every(
        (el) => /** @type {HTMLButtonElement} */ (el).tabIndex === val
      );

    expect(seriesTrigger.hidden).toBe(false);
    expect(allHidden(".fav-dot-anchor", false)).toBe(true);
    expect(allTab(0)).toBe(true);

    seriesTrigger.click();
    expect(getState().seriesMode).toBe(true);
    expect(seriesTrigger.hidden).toBe(true);

    const visibleCancelBtns = Array.from(root.querySelectorAll("button")).filter(
      (b) => !b.hidden && b.textContent?.trim() === "Отмена"
    );
    expect(visibleCancelBtns).toHaveLength(1);
    expect(visibleCancelBtns[0]).toBe(root.querySelector(".series-dock-top .series-cancel-btn"));
    expect(allHidden(".fav-dot-anchor", true)).toBe(true);
    expect(allTab(-1)).toBe(true);

    /** @type {HTMLButtonElement | null} */ (
      root.querySelector(".series-dock-top .series-cancel-btn")
    )?.click();
    expect(getState().seriesMode).toBe(false);
    expect(seriesTrigger.hidden).toBe(false);
    expect(allHidden(".fav-dot-anchor", false)).toBe(true);
    expect(allTab(0)).toBe(true);

    setSeriesMode(false);
    screen.cleanup();
  });

  it("FT-05: шторка userPack содержит ровно один .sheet-handle первым элементом", () => {
    addIdeaPack(IDEA_PACKS[0]);
    const packId = getState().myPacks[0].id;

    const container = document.createElement("div");
    const bottomSheet = createBottomSheetController({
      container,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    const deps = {
      getState,
      onAddIdeaPack: vi.fn(() => ({ ok: true })),
      onShootIdeaPack: vi.fn(),
      onShootUserPack: vi.fn(),
      onRemoveUserPack: vi.fn()
    };
    registerIdeasSheetViews(bottomSheet, deps);
    bottomSheet.open("userPack", { packId });

    const panel = /** @type {HTMLElement} */ (container.querySelector(".sheet"));
    expect(panel.querySelectorAll(".sheet-handle")).toHaveLength(1);
    expect(panel.children[0]?.classList.contains("sheet-handle")).toBe(true);
    bottomSheet.destroy();

    /** @type {Record<string, Function>} */
    const views = {};
    registerIdeasSheetViews({ registerView: (k, fn) => (views[k] = fn) }, deps);
    const barePanel = document.createElement("div");
    views.userPack(barePanel, { packId }, { close: vi.fn(), uiLang: "RU" });
    expect(barePanel.querySelectorAll(".sheet-handle")).toHaveLength(1);
    expect(barePanel.children[0]?.classList.contains("sheet-handle")).toBe(true);
  });

  it("FT-10: полка «Мои подборки» рендерит силуэт при загрузке (в т.ч. из fallbackPose) и скрывает его при complete=true", () => {
    const skel = createDefaultSkeleton();
    const basePack = IDEA_PACKS[0];
    /** @type {import("../src/core/ideasTypes.js").UserPack} */
    const unloadedPack = {
      id: "pack-unloaded-fallback",
      title: "Без обложки на 1-й позе",
      author: "Pozy",
      accentBg: "#111827",
      coverPhotoUrl: "",
      framingSummary: "Полный рост",
      source: "custom",
      createdAt: 1000,
      poses: [
        { ...basePack.poses[0], photoUrl: "", imageDataUrl: "", landmarks: [] },
        { ...basePack.poses[1], photoUrl: "./assets/images/unloaded-test.jpg", landmarks: skel }
      ]
    };

    const hostUnloaded = document.createElement("div");
    renderMyPacksShelf(hostUnloaded, {
      visible: true,
      myPacks: [unloadedPack],
      onOpenMyPack: vi.fn()
    });
    const unloadedImg = /** @type {HTMLImageElement | null} */ (
      hostUnloaded.querySelector("img.pose-ref-photo")
    );
    expect(unloadedImg?.classList.contains("is-loading")).toBe(true);
    const fallbackWrap = hostUnloaded.querySelector(".my-pack-stage .pose-cover-fallback");
    expect(fallbackWrap).not.toBeNull();
    expect(fallbackWrap?.querySelectorAll("line").length).toBeGreaterThan(0);

    unloadedImg?.dispatchEvent(new Event("load"));
    expect(unloadedImg?.classList.contains("is-loaded")).toBe(true);
    expect(hostUnloaded.querySelector(".my-pack-stage .pose-cover-fallback")).toBeNull();

    const origCreate = document.createElement;
    vi.spyOn(document, "createElement").mockImplementation((tag) => {
      const el = origCreate(tag);
      if (tag === "img") {
        /** @type {any} */ (el).complete = true;
        /** @type {any} */ (el).naturalWidth = 320;
      }
      return el;
    });

    const loadedPack = {
      ...unloadedPack,
      id: "pack-complete-true",
      poses: [
        { ...basePack.poses[0], photoUrl: "./assets/images/complete-test.jpg", landmarks: skel }
      ]
    };
    const hostLoaded = document.createElement("div");
    renderMyPacksShelf(hostLoaded, {
      visible: true,
      myPacks: [loadedPack],
      onOpenMyPack: vi.fn()
    });
    const loadedImg = /** @type {HTMLImageElement | null} */ (
      hostLoaded.querySelector("img.pose-ref-photo")
    );
    expect(loadedImg?.classList.contains("is-loaded")).toBe(true);
    expect(loadedImg?.classList.contains("is-loading")).toBe(false);
    expect(hostLoaded.querySelector(".my-pack-stage .pose-cover-fallback")).toBeNull();
  });
});
