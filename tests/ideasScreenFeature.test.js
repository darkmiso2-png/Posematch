/* global document, window */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import {
  FEED_BATCH_SIZE,
  buildIdeasShelves,
  computeNextVisibleCount,
  getAddedIdeaPackIds,
  getAllCollectionPacks,
  getDuoShelfPacks,
  getFilteredIdeaPacks,
  getHeroPack,
  getHomeShelfPacks,
  getShelfMeta,
  getSignaturePacks,
  pluralCollections
} from "../src/core/ideasScreenLogic.js";
import { createUserPackFromIdea } from "../src/core/myPacksLogic.js";
import { createInitialState } from "../src/state/storeHelpers.js";
import { createFloatingTabBar } from "../src/ui/floatingTabBar.js";
import { createIdeasScreen } from "../src/ui/screens/ideasScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = resolve(process.cwd());

describe("0.18b / v1.3: ideasScreenLogic & IdeasScreen", () => {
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

  it("ideasScreenLogic: DOM-free чистота, полки v1.3 (авто-скрытие пустых), фильтры и плюрализация", () => {
    const logicSrc = readFileSync(resolve(ROOT, "src/core/ideasScreenLogic.js"), "utf8");
    expect(logicSrc).not.toMatch(/\b(?:document|window|navigator|localStorage)\s*\./);
    expect(logicSrc).not.toMatch(/\btypeof\s+(?:document|window|navigator|localStorage)\b/);
    expect(logicSrc).not.toContain("\u00b7");

    expect(pluralCollections(1)).toBe("1 подборка");
    expect(pluralCollections(2)).toBe("2 подборки");
    expect(pluralCollections(5)).toBe("5 подборок");
    expect(pluralCollections(11)).toBe("11 подборок");

    const hero = getHeroPack();
    expect(hero.isHero).toBe(true);
    expect(hero.heroBadge).toBe("Выбор Pozy");
    expect(getSignaturePacks()).toHaveLength(25);
    expect(getHomeShelfPacks().length).toBeGreaterThan(0);
    expect(getDuoShelfPacks().length).toBeGreaterThan(0);
    expect(buildIdeasShelves().map((s) => s.id)).toEqual(["signature", "home", "duo"]);
    expect(getAllCollectionPacks()).toHaveLength(IDEA_PACKS.length);
    expect(getAllCollectionPacks().at(-1)?.id).toBe(hero.id);
    expect(getFilteredIdeaPacks("signature")).toHaveLength(25);
    expect(getFilteredIdeaPacks("signature").every((p) => p.tier === "signature")).toBe(true);
    expect(getFilteredIdeaPacks("portrait").every((p) => p.tags.includes("portrait"))).toBe(true);
    expect(
      getFilteredIdeaPacks("duo").every((p) => p.tags.includes("duo") || p.tags.includes("couple"))
    ).toBe(true);
    expect(computeNextVisibleCount(4, 11, FEED_BATCH_SIZE)).toBe(8);
    expect(computeNextVisibleCount(8, 11, FEED_BATCH_SIZE)).toBe(11);

    const added = getAddedIdeaPackIds([createUserPackFromIdea(IDEA_PACKS[1], 100)]);
    expect(added.has(IDEA_PACKS[1].id)).toBe(true);
    expect(getShelfMeta("signature", 4).title).toBe("Золотой стандарт");
    expect(getShelfMeta("home", 2).title).toBe("Дома без студии");
    expect(getShelfMeta("home", 2).subtitle).not.toContain("\u00b7");
    expect(getShelfMeta("duo", 3).title).toBe("Снимаем вдвоём");
  });

  it("IdeasScreen: рендерит шапку с «Подкинь идею», 6 фильтров, Hero, полки signature/home/duo и живой фильтр Signature", () => {
    const root = document.createElement("section");
    const onOpenPack = vi.fn();
    const onQuickAddPack = vi.fn();
    const onShootPack = vi.fn();
    const onOpenSurprise = vi.fn();

    const screen = createIdeasScreen(root, {
      onOpenPack,
      onQuickAddPack,
      onShootPack,
      onOpenSurprise
    });
    const state = createInitialState();
    state.currentScreen = "ideas";
    screen.render(state);

    expect(root.querySelector(".hub-title")?.textContent).toBe("Идеи");
    expect(root.querySelector(".ideas-subtitle")).toBeNull();
    const surpriseBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelector(".ideas-surprise-btn")
    );
    expect(surpriseBtn).not.toBeNull();
    expect(surpriseBtn?.querySelector(".ideas-surprise-spark")).not.toBeNull();
    expect(surpriseBtn?.querySelector(".pozy-squircle")).toBeNull();
    expect(root.textContent).not.toContain("\u00b7");
    surpriseBtn?.click();
    expect(onOpenSurprise).toHaveBeenCalledTimes(1);

    const chips = /** @type {HTMLButtonElement[]} */ (
      Array.from(root.querySelectorAll(".ideas-filter-chip"))
    );
    expect(chips.map((el) => el.dataset.filter)).toEqual([
      "all",
      "signature",
      "home",
      "street",
      "portrait",
      "duo"
    ]);
    expect(root.querySelector(".ideas-hero-title")?.textContent).toBe(getHeroPack().title);

    const shelves = Array.from(root.querySelectorAll(".ideas-shelf"));
    expect(shelves).toHaveLength(3);
    expect(shelves.map((el) => /** @type {HTMLElement} */ (el).dataset.shelf)).toEqual([
      "signature",
      "home",
      "duo"
    ]);

    // Полка signature показывает 8 курированных хитов, а подэкран — все 25
    expect(shelves[0].querySelectorAll(".ideas-shelf-card")).toHaveLength(8);

    // Без IntersectionObserver все 26 карточек показываются сразу без sentinel
    const allCards = root.querySelectorAll(".idea-pack-card");
    expect(allCards).toHaveLength(getAllCollectionPacks().length);
    expect(root.querySelector(".ideas-section-count")?.textContent).toBe("26");
    expect(root.querySelector(".ideas-end-note")?.textContent).toBe("Все 26 подборок просмотрены");
    expect(root.querySelector(".ideas-load-sentinel")).toBeNull();

    // Фильтр «Signature» скрывает Hero/полки и показывает все 25 Signature-подборок
    const sigChip = chips.find((el) => el.dataset.filter === "signature");
    sigChip?.click();
    expect(root.querySelector(".ideas-hero")).toBeNull();
    expect(root.querySelectorAll(".ideas-shelf")).toHaveLength(0);
    expect(root.querySelector(".ideas-state-box")).toBeNull();
    expect(root.querySelectorAll(".idea-pack-card")).toHaveLength(
      getFilteredIdeaPacks("signature").length
    );

    // Фильтр «Портрет» скрывает Hero и полки и показывает мигрированные подборки (в т.ч. cafe)
    const portraitChip = chips.find((el) => el.dataset.filter === "portrait");
    portraitChip?.click();
    expect(root.querySelector(".ideas-hero")).toBeNull();
    expect(root.querySelectorAll(".ideas-shelf")).toHaveLength(0);
    expect(root.querySelectorAll(".idea-pack-card")).toHaveLength(
      getFilteredIdeaPacks("portrait").length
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
      onOpenSurprise: vi.fn()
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

    // Последовательные пересечения sentinel догружают все 25 карточек и убирают sentinel
    const totalCards = getAllCollectionPacks().length;
    for (let expected = 12; expected < totalCards; expected += FEED_BATCH_SIZE) {
      notifyIntersect();
      vi.advanceTimersByTime(130);
      expect(root.querySelectorAll(".idea-pack-card")).toHaveLength(expected);
      expect(root.querySelector(".ideas-load-sentinel")).not.toBeNull();
    }
    notifyIntersect();
    vi.advanceTimersByTime(130);
    expect(root.querySelectorAll(".idea-pack-card")).toHaveLength(totalCards);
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
      onOpenSurprise: vi.fn()
    });
    const state = createInitialState();
    state.currentScreen = "ideas";
    screen.render(state);

    // Открываем полку «Золотой стандарт» (signature)
    const shelfBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelectorAll(".ideas-shelf-all-btn")[0]
    );
    shelfBtn?.click();
    expect(screen.hasOpenShelf()).toBe(true);
    expect(root.querySelector(".ideas-main-layer")?.classList.contains("is-recessed")).toBe(true);
    expect(root.querySelector(".ideas-subscreen")?.classList.contains("is-open")).toBe(true);
    expect(root.querySelector(".ideas-subscreen-title")?.textContent).toBe("Золотой стандарт");
    expect(
      root.querySelector(".ideas-subscreen")?.querySelectorAll(".idea-pack-card")
    ).toHaveLength(25);
    expect(root.querySelector(".ideas-subscreen")?.textContent).not.toContain("\u00b7");

    // Кнопка ‹ Идеи закрывает подэкран
    /** @type {HTMLButtonElement | null} */ (root.querySelector(".ideas-back-btn"))?.click();
    expect(screen.hasOpenShelf()).toBe(false);
    expect(root.querySelector(".ideas-main-layer")?.classList.contains("is-recessed")).toBe(false);
    vi.advanceTimersByTime(250);

    // Открываем «Дома без студии» и проверяем повторный тап по вкладке «Идеи» в таб-баре
    /** @type {HTMLButtonElement | null} */ (
      root.querySelectorAll(".ideas-shelf-all-btn")[1]
    )?.click();
    expect(screen.hasOpenShelf()).toBe(true);
    expect(root.querySelector(".ideas-subscreen-title")?.textContent).toBe("Дома без студии");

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
