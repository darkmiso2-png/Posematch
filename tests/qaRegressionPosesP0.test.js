/* global document, Event, localStorage */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MY_PACKS_STORAGE_KEY } from "../src/core/myPacksLogic.js";
import {
  clearActivePose,
  clearSeriesSelection,
  getState,
  navigateTo,
  setActiveReference,
  setHubFavOnly,
  setHubFilter,
  setSeriesMode,
  startPoseQueue,
  subscribe,
  togglePoseFavorite
} from "../src/state/store.js";
import { createInitialState } from "../src/state/storeHelpers.js";
import { createFloatingTabBar } from "../src/ui/floatingTabBar.js";
import { createPosesScreen } from "../src/ui/screens/posesScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();

/** @param {string} relPath */
function readRepoFile(relPath) {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

/**
 * @param {string} css
 * @param {string} selector
 * @returns {string}
 */
function extractRuleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, "m"));
  return match ? match[1] : "";
}

describe("E3 QA Regressions: Poses P0 (BUG-09, BUG-23, BUG-24, BUG-29, BUG-62)", () => {
  /** @type {() => void} */
  let unsub = () => {};

  beforeEach(() => {
    vi.useFakeTimers();
    installPosesMinimalDom();
    clearActivePose();
    clearSeriesSelection();
    setHubFilter("all");
    setHubFavOnly(false);
    navigateTo("hub");
  });

  afterEach(() => {
    unsub();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("BUG-09: шапка Поз без overflow с правым отступом 16px, одна кнопка ♡ и без скрытой зоны в фильтрах", () => {
    const posesCss = readRepoFile("styles/poses.css");
    const cardsCss = readRepoFile("styles/posesCards.css");

    const hubRule = extractRuleBody(posesCss, "#screen-hub");
    expect(hubRule).toContain("padding-right: max(16px, var(--safe-right))");
    expect(hubRule).toContain("overflow-x: hidden");

    const uploadRule = extractRuleBody(posesCss, ".upload-pill-btn");
    expect(uploadRule).toContain("width: auto");
    expect(uploadRule).toContain("padding: 0 10px");

    const actionsRule = extractRuleBody(posesCss, ".hub-head-actions");
    expect(actionsRule).toContain("gap: 6px");

    const favRule = extractRuleBody(posesCss, ".fav-filter-btn");
    expect(favRule).toContain("flex-shrink: 0");

    const filterRowRule = extractRuleBody(posesCss, ".filter-row");
    expect(filterRowRule).toContain("flex-wrap: nowrap");

    const gridRule = extractRuleBody(cardsCss, ".pose-grid");
    expect(gridRule).toContain("minmax(0, 1fr)");

    const root = document.createElement("section");
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });
    screen.render(getState());

    const favButtons = root.querySelectorAll(".fav-filter-btn");
    expect(favButtons).toHaveLength(1);
    expect(favButtons[0].parentElement?.classList.contains("hub-head-actions")).toBe(true);

    const filterRow = root.querySelector(".filter-row");
    expect(filterRow).not.toBeNull();
    expect(filterRow?.querySelectorAll(".fav-filter-btn")).toHaveLength(0);
    expect(
      Array.from(filterRow?.children || []).every((c) => c.classList.contains("pill-chip"))
    ).toBe(true);

    screen.cleanup();
  });

  it("BUG-23: в seriesMode скрывает нижний таб-бар и размещает .series-dock-wrap на его месте", () => {
    const tabWrap = document.createElement("div");
    const scrim = document.createElement("div");
    const tabBar = createFloatingTabBar({
      container: /** @type {any} */ (tabWrap),
      scrimEl: /** @type {any} */ (scrim),
      onNavigate: vi.fn()
    });

    const posesRoot = document.createElement("section");
    const screen = createPosesScreen(posesRoot, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });

    unsub = subscribe((s) => {
      screen.render(s);
      tabBar.render(s);
    });

    screen.render(getState());
    tabBar.render(getState());
    expect(tabWrap.classList.contains("is-hidden")).toBe(false);
    expect(scrim.classList.contains("is-visible")).toBe(true);
    expect(posesRoot.querySelector(".series-dock-wrap")?.classList.contains("is-hidden")).toBe(
      true
    );

    /** @type {HTMLButtonElement | null} */ (posesRoot.querySelector("#poses-btn-series"))?.click();
    expect(getState().seriesMode).toBe(true);
    expect(tabWrap.classList.contains("is-hidden")).toBe(true);
    expect(tabWrap.getAttribute("aria-hidden")).toBe("true");
    expect(scrim.classList.contains("is-visible")).toBe(false);
    expect(posesRoot.querySelector(".series-dock-wrap")?.classList.contains("is-hidden")).toBe(
      false
    );

    const sheetsCss = readRepoFile("styles/posesSheets.css");
    const dockWrapRule = extractRuleBody(sheetsCss, ".series-dock-wrap");
    expect(dockWrapRule).toContain(
      "bottom: calc(16px + var(--safe-bottom) + var(--vv-bottom-offset, 0px))"
    );
    expect(dockWrapRule).not.toContain("98px");

    const tabBarCss = readRepoFile("styles/tabBar.css");
    const tabHiddenRule = extractRuleBody(tabBarCss, ".tab-wrap.is-hidden");
    expect(tabHiddenRule).toContain("visibility: hidden");
    expect(tabHiddenRule).toContain("pointer-events: none");

    screen.cleanup();
    tabBar.destroy();
  });

  it("BUG-24: «Сбросить фильтры» в пустом Избранном и при активном фильтре + избранном сбрасывает оба фильтра", () => {
    const root = document.createElement("section");
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });
    unsub = subscribe((s) => screen.render(s));

    for (const p of getState().presets) {
      if (p.favorite) togglePoseFavorite(p.id);
    }

    setHubFilter("all");
    setHubFavOnly(true);
    expect(root.querySelector(".empty-box")).not.toBeNull();
    /** @type {HTMLButtonElement | null} */ (root.querySelector(".empty-reset-btn"))?.click();
    expect(getState().hubFilter).toBe("all");
    expect(getState().hubFavOnly).toBe(false);
    expect(root.querySelectorAll(".pose-card").length).toBeGreaterThan(0);

    setHubFilter("closeup");
    setHubFavOnly(true);
    expect(root.querySelector(".empty-box")).not.toBeNull();
    /** @type {HTMLButtonElement | null} */ (root.querySelector(".empty-reset-btn"))?.click();
    expect(getState().hubFilter).toBe("all");
    expect(getState().hubFavOnly).toBe(false);

    setHubFilter("mine");
    setHubFavOnly(true);
    expect(root.querySelector(".empty-box")).not.toBeNull();
    /** @type {HTMLButtonElement | null} */ (root.querySelector(".empty-reset-btn"))?.click();
    expect(getState().hubFilter).toBe("all");
    expect(getState().hubFavOnly).toBe(false);

    screen.cleanup();
  });

  it("BUG-29: .series-dock показывает Отмена, В подборки (сохраняет в myPacks) и Снимать (N) →", () => {
    const sheetsCss = readRepoFile("styles/posesSheets.css");
    const seriesSaveCss = readRepoFile("styles/posesSeriesSave.css");
    expect(extractRuleBody(sheetsCss, ".series-cta-btn")).toContain("width: auto");
    expect(extractRuleBody(seriesSaveCss, ".series-save-submit")).toContain("width: auto");

    const root = document.createElement("section");
    const onToast = vi.fn();
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn(),
      onToast
    });
    unsub = subscribe((s) => screen.render(s));

    setSeriesMode(true);
    const cancelTop = root.querySelector("#poses-series-header .series-cancel-btn");
    const saveBtn0 = /** @type {HTMLButtonElement | null} */ (
      root.querySelector(".series-save-btn")
    );
    const ctaBtn0 = /** @type {HTMLButtonElement | null} */ (root.querySelector(".series-cta-btn"));
    expect(cancelTop?.textContent).toContain("Отмена");
    expect(root.querySelectorAll(".series-cancel-btn")).toHaveLength(1);
    expect(saveBtn0?.disabled).toBe(true);
    expect(ctaBtn0?.disabled).toBe(true);
    expect(ctaBtn0?.textContent).toBe("Снимать (0) →");

    const stageBtns = root.querySelectorAll(".pose-stage-btn");
    /** @type {HTMLButtonElement} */ (stageBtns[0]).click();
    /** @type {HTMLButtonElement} */ (stageBtns[1]).click();

    const saveBtn2 = /** @type {HTMLButtonElement | null} */ (
      root.querySelector(".series-save-btn")
    );
    const ctaBtn2 = /** @type {HTMLButtonElement | null} */ (root.querySelector(".series-cta-btn"));
    expect(saveBtn2?.disabled).toBe(false);
    expect(ctaBtn2?.disabled).toBe(false);
    expect(ctaBtn2?.textContent).toBe("Снимать (2) →");

    saveBtn2?.click();
    const saveForm = root.querySelector(".series-save-form");
    const saveInput = /** @type {HTMLInputElement | null} */ (
      root.querySelector(".series-save-input")
    );
    expect(saveForm).not.toBeNull();
    expect(saveInput).not.toBeNull();

    /** @type {HTMLButtonElement | null} */ (root.querySelector(".series-save-back-btn"))?.click();
    expect(root.querySelector(".series-save-form")).toBeNull();

    /** @type {HTMLButtonElement | null} */ (root.querySelector(".series-save-btn"))?.click();
    const input2 = /** @type {HTMLInputElement} */ (root.querySelector(".series-save-input"));
    input2.value = "Вечерний сет";
    root.querySelector(".series-save-form")?.dispatchEvent(new Event("submit"));

    expect(getState().seriesMode).toBe(false);
    expect(getState().myPacks).toHaveLength(1);
    expect(getState().myPacks[0].title).toBe("Вечерний сет");
    expect(getState().myPacks[0].poses).toHaveLength(2);
    expect(localStorage.getItem(MY_PACKS_STORAGE_KEY)).toContain("Вечерний сет");
    expect(root.querySelector(".my-packs-section")).not.toBeNull();
    expect(onToast).toHaveBeenCalled();

    setSeriesMode(true);
    const stageBtns2 = root.querySelectorAll(".pose-stage-btn");
    /** @type {HTMLButtonElement} */ (stageBtns2[0]).click();
    /** @type {HTMLButtonElement} */ (stageBtns2[1]).click();
    /** @type {HTMLButtonElement | null} */ (root.querySelector(".series-cta-btn"))?.click();
    expect(getState().poseQueue).toHaveLength(2);
    expect(getState().currentScreen).toBe("camera");

    navigateTo("hub");
    setSeriesMode(true);
    /** @type {HTMLButtonElement | null} */ (root.querySelector(".series-cancel-btn"))?.click();
    expect(getState().seriesMode).toBe(false);
    expect(getState().seriesIds).toEqual([]);

    screen.cleanup();
  });

  it("BUG-62: 1-й тап выделяет позу Активна и включаeт is-armed, 2-й снимает, Pozy открывает Камеру", () => {
    const initial = createInitialState();
    expect(initial.activeReference).toBeNull();
    expect(initial.poseQueue).toEqual([]);

    const tabWrap = document.createElement("div");
    const scrim = document.createElement("div");
    const tabBar = createFloatingTabBar({
      container: /** @type {any} */ (tabWrap),
      scrimEl: /** @type {any} */ (scrim),
      onNavigate: (target) => navigateTo(target)
    });

    const root = document.createElement("section");
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });

    unsub = subscribe((s) => {
      screen.render(s);
      tabBar.render(s);
    });

    startPoseQueue([getState().presets[1].id]);
    clearActivePose();
    navigateTo("hub");

    const camBtn = /** @type {HTMLButtonElement} */ (tabWrap.querySelector(".tab-cam-btn"));
    expect(camBtn.classList.contains("is-armed")).toBe(false);

    const firstPresetId = getState().presets[0].id;
    startPoseQueue([getState().presets[1].id]);
    setActiveReference(getState().presets[1]);
    clearActivePose();

    const firstCardBtn = /** @type {HTMLButtonElement} */ (
      root.querySelector(`.pose-card[data-pose-id="${firstPresetId}"] .pose-stage-btn`)
    );
    firstCardBtn.click();

    expect(getState().currentScreen).toBe("hub");
    expect(getState().activeReference?.id).toBe(firstPresetId);
    expect(getState().poseQueue).toEqual([]);
    const activeCard = root.querySelector(`.pose-card[data-pose-id="${firstPresetId}"]`);
    expect(activeCard?.classList.contains("is-active-pose")).toBe(true);
    expect(activeCard?.querySelector(".pose-active-badge")?.textContent).toBe("Активна");
    expect(camBtn.classList.contains("is-armed")).toBe(true);

    /** @type {HTMLButtonElement} */ (
      root.querySelector(`.pose-card[data-pose-id="${firstPresetId}"] .pose-stage-btn`)
    ).click();

    expect(getState().currentScreen).toBe("hub");
    expect(getState().activeReference).toBeNull();
    expect(camBtn.classList.contains("is-armed")).toBe(false);
    expect(root.querySelector(".pose-active-badge")).toBeNull();

    /** @type {HTMLButtonElement} */ (
      root.querySelector(`.pose-card[data-pose-id="${firstPresetId}"] .pose-stage-btn`)
    ).click();
    expect(camBtn.classList.contains("is-armed")).toBe(true);

    camBtn.click();
    vi.advanceTimersByTime(200);
    expect(getState().currentScreen).toBe("camera");
    expect(getState().activeReference?.id).toBe(firstPresetId);

    screen.cleanup();
    tabBar.destroy();
  });
});
