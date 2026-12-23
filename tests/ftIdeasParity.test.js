/* global document, Event */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_REFERENCE_POSES, IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { getHeroPack } from "../src/core/ideasScreenLogic.js";
import { PRESET_DEFINITIONS } from "../src/core/presetData.js";
import {
  addIdeaPack,
  clearPoseQueue,
  getState,
  navigateTo,
  removeUserPack
} from "../src/state/store.js";
import { createIdeasSheetHandlers } from "../src/ui/ideasSheetHandlers.js";
import { buildHeroCard } from "../src/ui/screens/ideasHeroBuilder.js";
import { createIdeaCoverMedia, markIdeaImageLoaded } from "../src/ui/screens/ideasMediaHelper.js";
import { createIdeasScreen } from "../src/ui/screens/ideasScreen.js";
import { buildIdeaPosterCard } from "../src/ui/screens/ideasShelfBuilder.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = resolve(process.cwd());

/** @param {string} relPath */
function readRepoFile(relPath) {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

describe("Ideas Screen Parity (FT-08, FT-09, FT-10, FT-11)", () => {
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

  it("FT-08: без scrollIntoView, ручной scrollTo на filterRow и overflow-x: clip на #screen-ideas", () => {
    const screenSrc = readRepoFile("src/ui/screens/ideasScreen.js");
    expect(screenSrc).not.toContain("scrollIntoView");

    const parityCss = readRepoFile("styles/ideasParity.css");
    expect(parityCss).toMatch(
      /#screen-ideas,\s*#screen-ideas \.ideas-scroll-body,\s*#screen-ideas \.ideas-main-layer,\s*#screen-ideas \.ideas-subscreen\s*\{[^}]*overflow-x:\s*clip;/s
    );

    const root = document.createElement("section");
    /** @type {any} */ (root).scrollLeft = 0;
    const screen = createIdeasScreen(root, {
      onOpenPack: vi.fn(),
      onQuickAddPack: vi.fn(),
      onShootPack: vi.fn(),
      onOpenSurprise: vi.fn()
    });
    screen.render(getState());

    const filterRow = /** @type {any} */ (root.querySelector(".ideas-filter-row"));
    const filterTrack = /** @type {any} */ (root.querySelector(".ideas-filter-track"));
    filterRow.clientWidth = 360;
    filterRow.scrollWidth = 560;
    filterTrack.offsetLeft = 0;
    const scrollToSpy = vi.fn();
    filterRow.scrollTo = scrollToSpy;

    const chips = /** @type {any[]} */ (Array.from(root.querySelectorAll(".ideas-filter-chip")));
    chips.forEach((chip, i) => {
      chip.offsetLeft = i * 95;
      chip.offsetWidth = 88;
      chip.click();
      expect(/** @type {any} */ (root).scrollLeft).toBe(0);
    });

    expect(scrollToSpy).toHaveBeenCalledTimes(chips.length);
    const lastCall = scrollToSpy.mock.calls.at(-1)?.[0];
    expect(lastCall).toEqual({ left: 200, behavior: "smooth" });

    delete filterRow.scrollTo;
    chips[chips.length - 1].click();
    expect(filterRow.scrollLeft).toBe(200);
    screen.cleanup();
  });

  it("FT-09: Hero CTA кликается напрямую, не дублирует myPacks, клик вне CTA открывает шторку, стили без #34D399", () => {
    const parityCss = readRepoFile("styles/ideasParity.css");
    expect(parityCss.toUpperCase()).not.toContain("#34D399");
    expect(parityCss).not.toMatch(/backdrop-filter\s*:\s*blur/i);
    expect(parityCss).not.toMatch(/transition\s*:\s*all\b/i);
    expect(parityCss).toMatch(/\.ideas-hero-cta\s*\{[^}]*z-index:\s*4;/s);
    expect(parityCss).toMatch(
      /\.ideas-hero-cta\.is-added\s*\{[^}]*var\(--coat-ambient-1\)[^}]*color:\s*#ffffff/s
    );

    const hero = getHeroPack();
    const onOpenPack = vi.fn();
    const handlers = createIdeasSheetHandlers({
      getState,
      addIdeaPack,
      removeUserPack,
      startPoseQueue: vi.fn(),
      navigateTo,
      closeSheet: vi.fn(),
      onToast: vi.fn()
    });

    const article = buildHeroCard(hero, false, {
      onOpenPack,
      onQuickAddPack: (pack) => handlers.handleAddIdeaPack(pack, true),
      onShootPack: handlers.handleShootIdeaPack
    });

    const cta = /** @type {HTMLButtonElement | null} */ (article.querySelector(".ideas-hero-cta"));
    const ctaSpan = /** @type {any} */ (cta?.children?.[0]);
    expect(cta?.classList.contains("is-added")).toBe(false);

    // Имитируем клик с target внутри CTA (где e.target.closest('.ideas-hero-cta') вернёт cta)
    ctaSpan.closest = (/** @type {string} */ sel) => (sel === ".ideas-hero-cta" ? cta : null);
    article.dispatchEvent(Object.assign(new Event("click"), { target: ctaSpan }));
    expect(onOpenPack).not.toHaveBeenCalled();

    // Реальный клик по CTA -> добавляет в myPacks и переключает в ✓ В Позах
    cta?.click();
    expect(onOpenPack).not.toHaveBeenCalled();
    expect(getState().myPacks).toHaveLength(1);
    expect(cta?.classList.contains("is-added")).toBe(true);
    expect(cta?.textContent || cta?.innerHTML).toContain("✓ В Позах");

    // Повторный клик по CTA не дублирует myPacks
    cta?.click();
    expect(onOpenPack).not.toHaveBeenCalled();
    expect(getState().myPacks).toHaveLength(1);

    // Клик по Hero вне CTA открывает шторку подборки
    article.click();
    expect(onOpenPack).toHaveBeenCalledTimes(1);
    expect(onOpenPack).toHaveBeenCalledWith(hero.id);
  });

  it("FT-10: Hero и полки показывают SVG-фолбэк до загрузки, убирают на load, сохраняют на error, все 121 .webp валидны", () => {
    const hero = getHeroPack();
    const uncachedHero = { ...hero, coverPhotoUrl: "./assets/images/uncached-hero-test.webp" };

    // 1) Незагруженный Hero -> .ideas-hero-fallback присутствует, снимается по load
    const heroNode = buildHeroCard(uncachedHero, false, {
      onOpenPack: vi.fn(),
      onQuickAddPack: vi.fn(),
      onShootPack: vi.fn()
    });
    expect(heroNode.querySelector(".ideas-hero-fallback .pose-fallback-svg")).not.toBeNull();
    const heroImg = /** @type {HTMLImageElement | null} */ (
      heroNode.querySelector(".ideas-hero-photo")
    );
    expect(heroImg?.classList.contains("is-loading")).toBe(true);
    heroImg?.dispatchEvent(new Event("load"));
    expect(heroImg?.classList.contains("is-loaded")).toBe(true);
    expect(heroNode.querySelector(".ideas-hero-fallback")).toBeNull();

    // 2) Ошибка загрузки Hero сохраняет фолбэк-силуэт
    const errHero = { ...hero, coverPhotoUrl: "./assets/images/broken-hero-test.webp" };
    const errHeroNode = buildHeroCard(errHero, false, {
      onOpenPack: vi.fn(),
      onQuickAddPack: vi.fn(),
      onShootPack: vi.fn()
    });
    const errImg = /** @type {HTMLImageElement | null} */ (
      errHeroNode.querySelector(".ideas-hero-photo")
    );
    errImg?.dispatchEvent(new Event("error"));
    expect(errHeroNode.querySelector(".ideas-hero-photo")).toBeNull();
    expect(errHeroNode.querySelector(".ideas-hero-fallback .pose-fallback-svg")).not.toBeNull();

    // 3) Предзагруженное фото полки не создаёт .idea-cover-fallback
    const cachedUrl = "./assets/images/cached-shelf-test.webp";
    markIdeaImageLoaded(cachedUrl);
    const cachedFrag = createIdeaCoverMedia({
      src: cachedUrl,
      alt: "Cached",
      landmarks: hero.poses[0]?.landmarks
    });
    const cachedHost = document.createElement("div");
    cachedHost.appendChild(cachedFrag);
    expect(cachedHost.querySelector(".idea-cover-fallback")).toBeNull();
    expect(cachedHost.querySelector(".pose-ref-photo")?.classList.contains("is-loaded")).toBe(true);

    // 4) Незагруженное фото полки показывает .idea-cover-fallback и корректно обрабатывает error
    const freshFrag = createIdeaCoverMedia({
      src: "./assets/images/fresh-shelf-test.webp",
      alt: "Fresh",
      landmarks: hero.poses[0]?.landmarks
    });
    const freshHost = document.createElement("div");
    freshHost.className = "ideas-shelf-stage has-photo";
    freshHost.appendChild(freshFrag);
    expect(freshHost.querySelector(".idea-cover-fallback .pose-fallback-svg")).not.toBeNull();
    const freshImg = freshHost.querySelector("img.pose-ref-photo");
    freshImg?.dispatchEvent(new Event("error"));
    expect(freshHost.classList.contains("has-photo")).toBe(false);
    expect(freshHost.querySelector(".pose-fallback-svg")).not.toBeNull();

    // 5) Все 32 .webp в assets/images (6 пресетов + 26 обложек) и 89 в assets/packs валидны (RIFF + WEBP), .jpg отсутствуют
    const imagesDir = resolve(ROOT, "assets/images");
    const files = readdirSync(imagesDir);
    const jpgs = files.filter((f) => f.toLowerCase().endsWith(".jpg"));
    const webps = files.filter((f) => f.toLowerCase().endsWith(".webp"));
    expect(jpgs).toEqual([]);
    expect(webps).toHaveLength(32);
    for (const file of webps) {
      const buf = readFileSync(resolve(imagesDir, file));
      expect(buf.subarray(0, 4).toString("ascii")).toBe("RIFF");
      expect(buf.subarray(8, 12).toString("ascii")).toBe("WEBP");
    }

    for (const pack of IDEA_PACKS) {
      expect(pack.coverPhotoUrl?.endsWith(".webp")).toBe(true);
      expect(existsSync(resolve(ROOT, String(pack.coverPhotoUrl).replace(/^\.\//, "")))).toBe(true);
      for (const pose of pack.poses) {
        expect(pose.photoUrl?.endsWith(".webp")).toBe(true);
        const absPose = resolve(ROOT, String(pose.photoUrl).replace(/^\.\//, ""));
        expect(existsSync(absPose)).toBe(true);
        const buf = readFileSync(absPose);
        expect(buf.subarray(0, 4).toString("ascii")).toBe("RIFF");
        expect(buf.subarray(8, 12).toString("ascii")).toBe("WEBP");
      }
    }
    for (const pose of [...DEMO_REFERENCE_POSES, ...PRESET_DEFINITIONS]) {
      expect(pose.photoUrl?.endsWith(".webp")).toBe(true);
      expect(existsSync(resolve(ROOT, String(pose.photoUrl).replace(/^\.\//, "")))).toBe(true);
    }
  });

  it("FT-11: CSS ellipsis + min-width: 0, отсутствие authorHandle/priceRub/· и миграция cafe в карточках Идей", () => {
    const parityCss = readRepoFile("styles/ideasParity.css");
    expect(parityCss).toMatch(
      /\.ideas-grid\s*\{\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/s
    );
    expect(parityCss).toMatch(/\.idea-pack-card[\s\S]*\.ideas-shelf-sub\s*\{[^}]*min-width:\s*0;/s);
    expect(parityCss).toMatch(
      /\.idea-pack-sub\s*\{[^}]*white-space:\s*nowrap;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/s
    );
    expect(parityCss).toMatch(
      /\.idea-pack-sub\.has-creator-pill\s*\{[^}]*display:\s*flex;[^}]*min-width:\s*0;/s
    );
    expect(parityCss).toMatch(
      /\.idea-creator-pill\s*\{[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;/s
    );
    expect(parityCss).toMatch(
      /\.ideas-shelf-sub\s*\{[^}]*white-space:\s*nowrap;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/s
    );

    const hero = getHeroPack();
    expect(hero.id).toBe("pack-edit-silhouette");
    expect(hero.title).toBe("Архитектура силуэта");
    expect(hero.heroBadge).toBe("Выбор Pozy");
    expect(hero.priceRub).toBeNull();

    for (const pack of IDEA_PACKS) {
      expect(pack.authorHandle, pack.id).toBeFalsy();
      expect(pack.priceRub, pack.id).toBeNull();
      expect(pack.tags, pack.id).not.toContain("cafe");
      expect(pack.title, pack.id).not.toContain("\u00b7");
    }

    const hands = IDEA_PACKS.find((p) => p.id === "pack-sig-hands");
    const sculpture = IDEA_PACKS.find((p) => p.id === "pack-sig-sculpture");
    expect(hands?.tags).toHaveLength(4);
    expect(hands?.tags).toEqual(expect.arrayContaining(["all", "signature", "home", "portrait"]));
    expect(sculpture?.tags).toHaveLength(3);
    expect(sculpture?.tags).toEqual(expect.arrayContaining(["all", "signature", "portrait"]));

    const editorialPack = IDEA_PACKS[1];
    const card = buildIdeaPosterCard(editorialPack, new Set(), {
      variantClass: "idea-pack-card",
      insideHomeShelf: false,
      onOpenPack: vi.fn()
    });
    expect(card.classList.contains("ideas-poster-card")).toBe(true);
    expect(card.querySelector(".idea-pack-stage")).not.toBeNull();
    expect(card.querySelector(".idea-creator-pill")).toBeNull();
    expect(card.textContent).not.toContain("\u00b7");
    expect(card.textContent).not.toContain("₽");
  });
});
