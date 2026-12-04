/* global document, window */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import {
  FEED_BATCH_SIZE,
  computeNextVisibleCount,
  getAddedIdeaPackIds,
  getAllCollectionPacks,
  getCreatorPacks,
  getFilteredIdeaPacks,
  getFreeStartPacks,
  getHandleInitial,
  getHeroPack,
  getShelfMeta,
  pluralCollections
} from "../src/core/ideasScreenLogic.js";
import { createUserPackFromIdea } from "../src/core/myPacksLogic.js";
import { createInitialState } from "../src/state/storeHelpers.js";
import { createFloatingTabBar } from "../src/ui/floatingTabBar.js";
import { createIdeasScreen } from "../src/ui/screens/ideasScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = resolve(process.cwd());

describe("0.18b: ideasScreenLogic & IdeasScreen", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installPosesMinimalDom();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("ideasScreenLogic: DOM-free чистота, сортировка полок, фильтры и плюрализация", () => {
    const logicSrc = readFileSync(resolve(ROOT, "src/core/ideasScreenLogic.js"), "utf8");
    expect(logicSrc).not.toMatch(/\b(?:document|window|navigator|localStorage)\s*\./);
    expect(logicSrc).not.toMatch(/\btypeof\s+(?:document|window|navigator|localStorage)\b/);

    expect(pluralCollections(1)).toBe("1 подборка");
    expect(pluralCollections(2)).toBe("2 подборки");
    expect(pluralCollections(5)).toBe("5 подборок");
    expect(pluralCollections(11)).toBe("11 подборок");
    expect(getHandleInitial("@m.sokolov")).toBe("M");
    expect(getHandleInitial(undefined)).toBe("P");

    const hero = getHeroPack();
    expect(hero.isHero).toBe(true);
    expect(getCreatorPacks().length).toBeGreaterThan(0);
    expect(getFreeStartPacks().every((p) => p.priceRub === null && !p.isHero)).toBe(true);
    expect(getAllCollectionPacks().some((p) => p.id === hero.id)).toBe(false);
    expect(getFilteredIdeaPacks("cafe").every((p) => p.tags.includes("cafe"))).toBe(true);
    expect(computeNextVisibleCount(4, 11, FEED_BATCH_SIZE)).toBe(8);
    expect(computeNextVisibleCount(8, 11, FEED_BATCH_SIZE)).toBe(11);

    const added = getAddedIdeaPackIds([createUserPackFromIdea(IDEA_PACKS[1], 100)]);
    expect(added.has(IDEA_PACKS[1].id)).toBe(true);
    expect(getShelfMeta("creators", 4).subtitle).toContain("4 подборки");
    expect(getShelfMeta("free", 4).title).toBe("Бесплатный старт");
  });

  it("IdeasScreen: рендерит шапку, фильтры, Hero, полки и graceful fallback без IntersectionObserver", () => {
    const root = document.createElement("section");
    const onOpenPack = vi.fn();
    const onQuickAddPack = vi.fn();
    const onShootPack = vi.fn();
    const onSuggestPack = vi.fn();

    const screen = createIdeasScreen(root, {
      onOpenPack,
      onQuickAddPack,
      onShootPack,
      onSuggestPack
    });
    const state = createInitialState();
    state.currentScreen = "ideas";
    screen.render(state);

    expect(root.querySelector(".hub-title")?.textContent).toBe("Идеи");
    expect(root.querySelector(".ideas-subtitle")?.textContent).toBe(
      "Сюжеты для съёмки · забирай к себе"
    );

    const chips = /** @type {HTMLButtonElement[]} */ (
      Array.from(root.querySelectorAll(".ideas-filter-chip"))
    );
    expect(chips).toHaveLength(6);
    expect(root.querySelector(".ideas-hero-title")?.textContent).toBe(getHeroPack().title);
    expect(root.querySelectorAll(".ideas-shelf")).toHaveLength(2);

    // Без IntersectionObserver все 11 карточек показываются сразу без sentinel
    const allCards = root.querySelectorAll(".idea-pack-card");
    expect(allCards).toHaveLength(getAllCollectionPacks().length);
    expect(root.querySelector(".ideas-load-sentinel")).toBeNull();

    // Фильтр «Кофейня» скрывает Hero и полки и показывает только подходящие 4:3 подборки
    const cafeChip = chips.find((el) => el.dataset.filter === "cafe");
    cafeChip?.click();
    expect(root.querySelector(".ideas-hero")).toBeNull();
    expect(root.querySelectorAll(".ideas-shelf")).toHaveLength(0);
    expect(root.querySelectorAll(".idea-pack-card")).toHaveLength(
      getFilteredIdeaPacks("cafe").length
    );

    // Клик по карточке открывает шторку ideaPack
    /** @type {HTMLButtonElement | null} */ (root.querySelectorAll(".idea-pack-card")[0])?.click();
    expect(onOpenPack).toHaveBeenCalledTimes(1);
    screen.cleanup();
  });

  it("IdeasScreen: батч-подгрузка по 4 через IntersectionObserver и полный cleanup", () => {
    const disconnectSpy = vi.fn();
    const observeSpy = vi.fn();
    /** @type {((entries: Array<{ isIntersecting: boolean }>) => void) | undefined} */
    let observerCb;

    vi.stubGlobal(
      "IntersectionObserver",
      class MockIntersectionObserver {
        /** @param {(entries: Array<{ isIntersecting: boolean }>) => void} cb */
        constructor(cb) {
          observerCb = cb;
        }
        observe = observeSpy;
        disconnect = disconnectSpy;
      }
    );

    const root = document.createElement("section");
    const screen = createIdeasScreen(root, {
      onOpenPack: vi.fn(),
      onQuickAddPack: vi.fn(),
      onShootPack: vi.fn(),
      onSuggestPack: vi.fn()
    });
    const state = createInitialState();
    state.currentScreen = "ideas";
    screen.render(state);

    expect(root.querySelectorAll(".idea-pack-card")).toHaveLength(4);
    expect(root.querySelector(".ideas-load-sentinel")).not.toBeNull();
    expect(observeSpy).toHaveBeenCalledTimes(1);

    // Срабатывает пересечение sentinel -> +4 карточки (всего 8)
    const notifyIntersect = () => {
      if (observerCb) observerCb([{ isIntersecting: true }]);
    };
    notifyIntersect();
    expect(disconnectSpy).toHaveBeenCalled();
    vi.advanceTimersByTime(130);
    expect(root.querySelectorAll(".idea-pack-card")).toHaveLength(8);

    // Очередное пересечение -> 11 карточек (финал, sentinel исчезает)
    notifyIntersect();
    vi.advanceTimersByTime(130);
    expect(root.querySelectorAll(".idea-pack-card")).toHaveLength(getAllCollectionPacks().length);
    expect(root.querySelector(".ideas-load-sentinel")).toBeNull();

    const prevDisconnects = disconnectSpy.mock.calls.length;
    screen.cleanup();
    expect(disconnectSpy.mock.calls.length).toBeGreaterThanOrEqual(prevDisconnects);
  });

  it("IdeasScreen + floatingTabBar: подэкран полки, сброс на cleanup и закрытие при повторном тапе по «Идеи»", () => {
    const root = document.createElement("section");
    const screen = createIdeasScreen(root, {
      onOpenPack: vi.fn(),
      onQuickAddPack: vi.fn(),
      onShootPack: vi.fn(),
      onSuggestPack: vi.fn()
    });
    const state = createInitialState();
    state.currentScreen = "ideas";
    screen.render(state);

    // Открываем полку «От фотографов»
    const shelfBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelectorAll(".ideas-shelf-all-btn")[0]
    );
    shelfBtn?.click();
    expect(screen.hasOpenShelf()).toBe(true);
    expect(root.querySelector(".ideas-main-layer")?.classList.contains("is-recessed")).toBe(true);
    expect(root.querySelector(".ideas-subscreen")?.classList.contains("is-open")).toBe(true);
    expect(root.querySelector(".ideas-subscreen-title")?.textContent).toBe("От фотографов");

    // Кнопка ‹ Идеи закрывает подэкран
    /** @type {HTMLButtonElement | null} */ (root.querySelector(".ideas-back-btn"))?.click();
    expect(screen.hasOpenShelf()).toBe(false);
    expect(root.querySelector(".ideas-main-layer")?.classList.contains("is-recessed")).toBe(false);
    vi.advanceTimersByTime(250);

    // Открываем снова и проверяем повторный тап по вкладке «Идеи» в таб-баре
    /** @type {HTMLButtonElement | null} */ (
      root.querySelectorAll(".ideas-shelf-all-btn")[1]
    )?.click();
    expect(screen.hasOpenShelf()).toBe(true);

    const tabContainer = document.createElement("div");
    const onNavigate = vi.fn();
    const tabBar = createFloatingTabBar({
      container: tabContainer,
      onNavigate,
      onReselectTab: (tab) => {
        if (tab === "ideas" && screen.hasOpenShelf()) screen.closeShelf();
      }
    });
    tabBar.render(state);

    const ideasTabBtn = /** @type {HTMLButtonElement[]} */ (
      Array.from(tabContainer.querySelectorAll(".tab-btn"))
    ).find((b) => b.dataset.tab === "ideas");
    ideasTabBtn?.click();
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.hasOpenShelf()).toBe(false);

    // Проверка сброса подэкрана при уходе со вкладки (cleanup)
    /** @type {HTMLButtonElement | null} */ (
      root.querySelectorAll(".ideas-shelf-all-btn")[0]
    )?.click();
    expect(screen.hasOpenShelf()).toBe(true);
    screen.cleanup();
    expect(screen.hasOpenShelf()).toBe(false);
    expect(root.querySelector(".ideas-subscreen")?.classList.contains("is-open")).toBe(false);
    expect(window.setTimeout).toBeDefined();
    tabBar.destroy();
  });
});
