/* global document, localStorage */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { getHeroPack } from "../src/core/ideasScreenLogic.js";
import { MY_PACKS_STORAGE_KEY } from "../src/core/myPacksLogic.js";
import {
  addIdeaPack,
  clearPoseQueue,
  getState,
  navigateTo,
  removeUserPack,
  startPoseQueue
} from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { createIdeasSheetHandlers } from "../src/ui/ideasSheetHandlers.js";
import { registerIdeasSheetViews } from "../src/ui/ideasSheetViews.js";
import { createIdeasScreen } from "../src/ui/screens/ideasScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = resolve(process.cwd());

describe("QA Wave 2 — Экран «Идеи» (BUG-59, BUG-12, BUG-60, BUG-61, BUG-42)", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    clearPoseQueue();
  });

  afterEach(() => {
    for (const pack of [...getState().myPacks]) {
      removeUserPack(pack.id);
    }
    clearPoseQueue();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function setupIdeasSheet() {
    const container = document.createElement("div");
    const onToast = vi.fn();
    const bottomSheet = createBottomSheetController({
      container,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    const handlers = createIdeasSheetHandlers({
      getState,
      addIdeaPack,
      removeUserPack,
      startPoseQueue,
      navigateTo,
      closeSheet: () => bottomSheet.close(false),
      onToast
    });
    registerIdeasSheetViews(bottomSheet, {
      getState,
      onAddIdeaPack: (pack) => handlers.handleAddIdeaPack(pack, false),
      onShootIdeaPack: handlers.handleShootIdeaPack,
      onShootUserPack: handlers.handleShootUserPack,
      onRemoveUserPack: handlers.handleRemoveUserPack
    });
    return { container, bottomSheet, handlers, onToast };
  }

  it("BUG-59: Hero «Добавить в Позы» сохраняет в pozy_my_packs_v1 и мгновенно переключается в «✓ В Позах» без отката", () => {
    const root = document.createElement("section");
    const onOpenPack = vi.fn();
    const handlers = createIdeasSheetHandlers({
      getState,
      addIdeaPack,
      removeUserPack,
      startPoseQueue,
      navigateTo,
      closeSheet: vi.fn(),
      onToast: vi.fn()
    });
    const screen = createIdeasScreen(root, {
      onOpenPack,
      onQuickAddPack: (pack) => handlers.handleAddIdeaPack(pack, true),
      onShootPack: handlers.handleShootIdeaPack,
      onOpenSurprise: vi.fn()
    });

    navigateTo("ideas");
    screen.render(getState());

    const heroCta = /** @type {HTMLButtonElement | null} */ (root.querySelector(".ideas-hero-cta"));
    expect(heroCta).not.toBeNull();
    expect(heroCta?.innerHTML).toContain("Добавить в Позы");
    expect(heroCta?.classList.contains("is-added")).toBe(false);

    // Клик по кнопке не открывает шторку, сохраняет в localStorage и сразу переключает в «✓ В Позах»
    heroCta?.click();
    expect(onOpenPack).not.toHaveBeenCalled();
    expect(heroCta?.classList.contains("is-added")).toBe(true);
    expect(heroCta?.innerHTML).toContain("✓ В Позах");

    const rawStored = localStorage.getItem(MY_PACKS_STORAGE_KEY);
    expect(rawStored).toBeTruthy();
    const storedPacks = JSON.parse(String(rawStored));
    expect(storedPacks.some((/** @type {{ id: string }} */ p) => p.id === getHeroPack().id)).toBe(
      true
    );

    // Повторный render подтверждает отсутствие отката состояния
    screen.render(getState());
    const heroCtaAfterRender = /** @type {HTMLButtonElement | null} */ (
      root.querySelector(".ideas-hero-cta")
    );
    expect(heroCtaAfterRender?.classList.contains("is-added")).toBe(true);
    expect(heroCtaAfterRender?.innerHTML).toContain("✓ В Позах");
    screen.cleanup();
  });

  it("BUG-12: активный чип категории стилизован напрямую (без смещаемой пилюли), сетка без opacity-0 мерцания", () => {
    const ideasCss = readFileSync(resolve(ROOT, "styles/ideas.css"), "utf8");
    const cardsCss = readFileSync(resolve(ROOT, "styles/ideasCards.css"), "utf8");

    // Активный чип имеет собственный фон-пилюлю, а не transparent
    expect(ideasCss).toMatch(
      /\.ideas-filter-chip\.is-active\s*\{[^}]*background:\s*linear-gradient/s
    );
    // У сетки при смене фильтра нет анимации скрытия в opacity: 0
    expect(ideasCss).not.toMatch(/\.ideas-filtered-view\s*\{[^}]*animation:\s*ideaCardReveal/s);
    expect(cardsCss).not.toMatch(/\.idea-card-reveal\s*\{[^}]*animation:\s*ideaCardReveal/s);

    const root = document.createElement("section");
    const screen = createIdeasScreen(root, {
      onOpenPack: vi.fn(),
      onQuickAddPack: vi.fn(),
      onShootPack: vi.fn(),
      onOpenSurprise: vi.fn()
    });
    screen.render(getState());

    expect(root.querySelector(".ideas-filter-thumb")).toBeNull();
    const portraitChip = /** @type {HTMLButtonElement | null} */ (
      Array.from(root.querySelectorAll(".ideas-filter-chip")).find(
        (el) => /** @type {HTMLElement} */ (el).dataset.filter === "portrait"
      ) || null
    );
    portraitChip?.click();
    expect(portraitChip?.classList.contains("is-active")).toBe(true);
    const firstCard = /** @type {HTMLElement | null} */ (root.querySelector(".idea-pack-card"));
    expect(firstCard?.style.animationDelay || "").toBe("");
    screen.cleanup();
  });

  it("BUG-60 / v1.3: шторка ideaPack — одна кнопка до добавления, горизонтальная пара после, без pay-gate", () => {
    const { container, bottomSheet } = setupIdeasSheet();
    expect(IDEA_PACKS.every((p) => p.priceRub === null && !p.authorHandle)).toBe(true);
    const freePack = IDEA_PACKS.find((p) => p.priceRub === null && !p.isHero);
    expect(freePack).toBeTruthy();

    // 1) Недобавленная: только одна кнопка «Добавить подборку (4)», без «Снимать подборку» и pay-gate
    bottomSheet.open("ideaPack", { packId: freePack?.id });
    expect(container.querySelector(".pack-sheet-cta-split")).toBeNull();
    expect(container.querySelector(".pack-sheet-shoot-btn")).toBeNull();
    expect(container.querySelector(".pack-sheet-pay-btn")).toBeNull();
    expect(container.querySelector(".pack-sheet-gate-note")).toBeNull();
    const addBtn = /** @type {HTMLButtonElement | null} */ (
      container.querySelector(".pack-sheet-save-btn")
    );
    expect(addBtn?.textContent).toContain(`Добавить подборку (${freePack?.poses.length})`);

    // После добавления: горизонтальная пара [ В Позах ] [ Снимать подборку ]
    addBtn?.click();
    expect(getState().myPacks).toHaveLength(1);
    const split = container.querySelector(".pack-sheet-cta-split");
    expect(split).not.toBeNull();
    const addedBtn = /** @type {HTMLButtonElement | null} */ (
      split?.querySelector(".pack-sheet-added-btn")
    );
    const shootBtn = /** @type {HTMLButtonElement | null} */ (
      split?.querySelector(".pack-sheet-shoot-btn")
    );
    expect(addedBtn?.textContent).toContain("В Позах");
    expect(shootBtn?.textContent).toContain("Снимать подборку");

    // Клик «Снимать подборку» запускает камеру с очередью поз
    shootBtn?.click();
    expect(bottomSheet.isOpen()).toBe(false);
    expect(getState().currentScreen).toBe("camera");
    expect(getState().poseQueue).toEqual(freePack?.poses.map((p) => p.id));
    bottomSheet.destroy();
  });

  it("BUG-61: склонение «4 позы» (без «4 поз»), уникальные обложки в каталоге и мгновенный силуэт без голого alt", () => {
    // 1) Уникальные обложки у всех 26 подборок и без дублей фото внутри каждой подборки
    const covers = IDEA_PACKS.map((p) => p.coverPhotoUrl);
    expect(new Set(covers).size).toBe(IDEA_PACKS.length);
    const hands = IDEA_PACKS.find((p) => p.id === "pack-sig-hands");
    const avantHands = IDEA_PACKS.find((p) => p.id === "pack-sig-avant-hands");
    expect(hands?.coverPhotoUrl).toBeTruthy();
    expect(avantHands?.coverPhotoUrl).toBeTruthy();
    expect(hands?.coverPhotoUrl).not.toBe(avantHands?.coverPhotoUrl);

    for (const pack of IDEA_PACKS) {
      expect(existsSync(resolve(ROOT, String(pack.coverPhotoUrl).replace(/^\.\//, "")))).toBe(true);
      const poseUrls = pack.poses.map((pose) => pose.photoUrl);
      expect(new Set(poseUrls).size).toBe(pack.poses.length);
    }

    // 2) Склонение «4 позы» в Hero, полках и сетке (нет «4 поз»)
    const root = document.createElement("section");
    const screen = createIdeasScreen(root, {
      onOpenPack: vi.fn(),
      onQuickAddPack: vi.fn(),
      onShootPack: vi.fn(),
      onOpenSurprise: vi.fn()
    });
    screen.render(getState());

    expect(root.querySelector(".ideas-hero-meta")?.textContent).toContain("4 позы");
    expect(root.textContent).not.toContain("\u00b7");
    expect(root.innerHTML).not.toMatch(/\b4 поз(?:\s|$|·|<|\{)/);

    // 3) Незагруженные изображения скрыты классом is-loading поверх мгновенного силуэта-фолбэка
    const stage = root.querySelector(".idea-pack-stage");
    expect(stage?.querySelector(".pose-fallback-svg")).not.toBeNull();
    const img = stage?.querySelector("img.pose-ref-photo");
    expect(img?.classList.contains("is-loading") || img?.classList.contains("is-loaded")).toBe(
      true
    );
    screen.cleanup();
  });

  it("BUG-42: Hero «Архитектура силуэта» использует чёткое фото высокого разрешения без размытия", () => {
    const hero = getHeroPack();
    expect(hero.id).toBe("pack-edit-silhouette");
    expect(hero.title).toBe("Архитектура силуэта");
    expect(hero.heroBadge).toBe("Выбор Pozy");
    expect(hero.coverPhotoUrl).toBe("./assets/images/pack-b01-silhouette.webp");
    expect(hero.coverPhotoUrl).toBe(hero.poses[0]?.photoUrl);
    expect(existsSync(resolve(ROOT, String(hero.coverPhotoUrl).replace(/^\.\//, "")))).toBe(true);

    const heroCss = readFileSync(resolve(ROOT, "styles/ideasHeroShelves.css"), "utf8");
    expect(heroCss).not.toMatch(/\.ideas-hero-photo\s*\{[^}]*filter:\s*blur/s);

    const root = document.createElement("section");
    const screen = createIdeasScreen(root, {
      onOpenPack: vi.fn(),
      onQuickAddPack: vi.fn(),
      onShootPack: vi.fn(),
      onOpenSurprise: vi.fn()
    });
    screen.render(getState());
    const heroImg = /** @type {HTMLImageElement | null} */ (
      root.querySelector(".ideas-hero-photo")
    );
    expect(heroImg?.src).toContain("pack-b01-silhouette.webp");
    expect(heroImg?.loading).toBe("eager");
    screen.cleanup();
  });
});
