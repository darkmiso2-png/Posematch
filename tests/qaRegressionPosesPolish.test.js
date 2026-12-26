/* global document, Event, File */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { createCustomUserPack } from "../src/core/myPacksLogic.js";
import { resolveImportedPoseTitle } from "../src/core/poseCatalogLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import * as cameraService from "../src/services/cameraService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import {
  addIdeaPack,
  clearPoseQueue,
  clearSeriesSelection,
  commitCalibrationDraft,
  deleteCustomPose,
  getState,
  navigateTo,
  openCalibrationDraft,
  removeUserPack,
  renameCustomPose,
  setHubFavOnly,
  setHubFilter,
  setSeriesMode,
  subscribe
} from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { registerPosesSheetViews } from "../src/ui/posesSheetViews.js";
import { createPosesScreen } from "../src/ui/screens/posesScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();

/** @param {string} relPath */
function readRepoFile(relPath) {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

/** @param {string} id @param {string} name */
function makeCustomPose(id, name) {
  const skel = createDefaultSkeleton();
  return {
    id,
    name,
    source: /** @type {const} */ ("custom"),
    category: /** @type {const} */ ("saved"),
    framing: /** @type {const} */ ("full"),
    framingLabel: "Полный рост",
    favorite: false,
    isCustom: true,
    imageDataUrl: "data:image/png;base64,AAA",
    aspect: 0.75,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1000
  };
}

describe("E3 QA Regressions: Poses P1/P2 (BUG-10, 19, 21, 22, 26, 27, 28, 30)", () => {
  /** @type {() => void} */
  let unsub = () => {};

  beforeEach(() => {
    installPosesMinimalDom();
    clearPoseQueue();
    clearSeriesSelection();
    setHubFilter("all");
    setHubFavOnly(false);
    navigateTo("hub");
  });

  afterEach(() => {
    unsub();
    for (const p of [...getState().savedCalibrations]) deleteCustomPose(p.id);
    for (const pack of [...getState().myPacks]) removeUserPack(pack.id);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("BUG-10: chair-sit и обложки «Мои подборки» с мгновенным фолбэком, предзагрузкой и обработкой ошибок", () => {
    const preloadedSrcs = /** @type {string[]} */ ([]);
    vi.stubGlobal(
      "Image",
      class MockImage {
        constructor() {
          this._src = "";
          this.complete = false;
          this.naturalWidth = 0;
        }
        addEventListener() {}
        get src() {
          return this._src;
        }
        set src(v) {
          this._src = v;
          preloadedSrcs.push(v);
        }
      }
    );

    const chair = getState().presets.find((p) => p.id === "chair-sit");
    expect(chair?.photoUrl).toBe("./assets/images/pose-chair-sit.webp");
    expect(PRECACHE_URLS).toContain("./assets/images/pose-chair-sit.webp");
    expect(existsSync(resolve(ROOT, "assets/images/pose-chair-sit.webp"))).toBe(true);

    addIdeaPack(IDEA_PACKS[0]);
    const customPack = createCustomUserPack("Из своей", [makeCustomPose("cp-1", "Моя поза 1")]);
    expect(customPack.coverPhotoUrl).toBe("data:image/png;base64,AAA");

    const root = document.createElement("section");
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });
    screen.render(getState());

    expect(preloadedSrcs.length).toBeGreaterThan(0);
    expect(preloadedSrcs).toContain("./assets/images/pose-chair-sit.webp");
    expect(preloadedSrcs).toContain(IDEA_PACKS[0].coverPhotoUrl);

    const chairCard = root.querySelector('.pose-card[data-pose-id="chair-sit"]');
    const chairStage = chairCard?.querySelector(".pose-stage");
    const chairImg = /** @type {HTMLImageElement | null} */ (
      chairCard?.querySelector("img.pose-ref-photo")
    );
    expect(chairImg?.loading).toBe("eager");
    expect(chairImg?.classList.contains("is-loading")).toBe(true);
    expect(chairStage?.querySelector(".pose-cover-fallback .pose-fallback-svg")).not.toBeNull();

    chairImg?.dispatchEvent(new Event("load"));
    expect(chairImg?.classList.contains("is-loaded")).toBe(true);
    expect(chairStage?.querySelector(".pose-cover-fallback")).toBeNull();

    const packStage = root.querySelector(".my-pack-stage");
    const packImg = /** @type {HTMLImageElement | null} */ (
      packStage?.querySelector("img.pose-ref-photo")
    );
    expect(packImg?.loading).toBe("eager");
    expect(packStage?.querySelector(".pose-cover-fallback .pose-fallback-svg")).not.toBeNull();

    chairImg?.dispatchEvent(new Event("error"));
    expect(chairStage?.classList.contains("has-photo")).toBe(false);
    expect(chairStage?.querySelector("svg.pose-fallback-svg")).not.toBeNull();

    screen.cleanup();
  });

  it("BUG-19 & BUG-22: точечный лайк ♡ без пересборки DOM-сетки и эталонная анимация сердечка/кольца/искр", () => {
    const cardsCss = readRepoFile("styles/posesCards.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const heartFxCss = readRepoFile("styles/posesHeartFx.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const posesCss = readRepoFile("styles/poses.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(cardsCss).not.toContain("#34D399");
    expect(heartFxCss).not.toContain("#34D399");
    expect(posesCss).not.toContain("#34D399");
    expect(heartFxCss).toContain("@keyframes favHeartPop");
    expect(heartFxCss).toContain("@keyframes favRingBurst");
    expect(heartFxCss).toContain("@keyframes favSpark1");
    expect(heartFxCss).toContain("prefers-reduced-motion: reduce");

    const root = document.createElement("section");
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });
    unsub = subscribe((s) => screen.render(s));
    screen.render(getState());

    const contentHost = /** @type {HTMLElement} */ (root.querySelector(".poses-content-host"));
    const replaceSpy = vi.spyOn(contentHost, "replaceChildren");
    const gridBefore = root.querySelector(".pose-grid");
    const chairCardBefore = root.querySelector('.pose-card[data-pose-id="chair-sit"]');
    const chairImgBefore = chairCardBefore?.querySelector("img.pose-ref-photo");
    const standCardBefore = root.querySelector('.pose-card[data-pose-id="stand-straight"]');

    const favBtn = /** @type {HTMLButtonElement} */ (chairCardBefore?.querySelector(".fav-dot"));
    favBtn.click();

    expect(replaceSpy).not.toHaveBeenCalled();
    expect(root.querySelector(".pose-grid")).toBe(gridBefore);
    expect(root.querySelector('.pose-card[data-pose-id="chair-sit"]')).toBe(chairCardBefore);
    expect(chairCardBefore?.querySelector("img.pose-ref-photo")).toBe(chairImgBefore);
    expect(favBtn.classList.contains("is-fav")).toBe(true);
    expect(favBtn.classList.contains("is-bursting")).toBe(true);
    expect(favBtn.querySelector(".fav-heart-icon svg")?.getAttribute("fill")).toBe("currentColor");
    expect(favBtn.querySelector(".fav-ring")).not.toBeNull();
    expect(favBtn.querySelectorAll(".fav-spark")).toHaveLength(3);

    /** @type {HTMLButtonElement | null} */ (standCardBefore?.querySelector(".fav-dot"))?.click();
    setHubFavOnly(true);
    replaceSpy.mockClear();
    const gridFavBefore = root.querySelector(".pose-grid");
    const remainingStand = root.querySelector('.pose-card[data-pose-id="stand-straight"]');
    const remainingStandImg = remainingStand?.querySelector("img.pose-ref-photo");

    const chairCardFav = root.querySelector('.pose-card[data-pose-id="chair-sit"]');
    /** @type {HTMLButtonElement | null} */ (chairCardFav?.querySelector(".fav-dot"))?.click();

    expect(replaceSpy).not.toHaveBeenCalled();
    expect(root.querySelector(".pose-grid")).toBe(gridFavBefore);
    expect(root.querySelector('.pose-card[data-pose-id="chair-sit"]')).toBeNull();
    expect(root.querySelector('.pose-card[data-pose-id="stand-straight"]')).toBe(remainingStand);
    expect(remainingStand?.querySelector("img.pose-ref-photo")).toBe(remainingStandImg);
    expect(standCardBefore).not.toBeNull();

    screen.cleanup();
  });

  it("BUG-26: автоименование «Моя поза N» при пустом имени или имени из цифр (MediaStore ID)", async () => {
    const existing = [makeCustomPose("c1", "Моя поза 1")];
    expect(resolveImportedPoseTitle("", existing)).toBe("Моя поза 2");
    expect(resolveImportedPoseTitle("   ", existing)).toBe("Моя поза 2");
    expect(resolveImportedPoseTitle("1000022405", existing)).toBe("Моя поза 2");
    expect(resolveImportedPoseTitle("1000022405.jpg", existing)).toBe("Моя поза 2");
    expect(resolveImportedPoseTitle("  Утренний свет.png ", existing)).toBe("Утренний свет");

    const sheetEl = document.createElement("div");
    const sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    registerPosesSheetViews(sheet, {
      getState,
      openCalibrationDraft,
      renameCustomPose,
      deleteCustomPose
    });

    vi.spyOn(cameraService, "loadImageFile").mockResolvedValue({
      img: /** @type {HTMLImageElement} */ ({}),
      dataUrl: "data:image/jpeg;base64,BBB",
      aspect: 0.75
    });
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValue(createDefaultSkeleton());

    sheet.open("uploadPhoto");
    const fileInput = /** @type {HTMLInputElement} */ (sheetEl.querySelector('input[type="file"]'));
    const mediaStoreFile = new File(["img"], "1000022405.jpg", { type: "image/jpeg" });
    Object.defineProperty(fileInput, "files", { value: [mediaStoreFile], configurable: true });
    fileInput.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(getState().currentScreen).toBe("calibration"));
    expect(getState().draftCalibration?.name).toBe("Моя поза 1");

    commitCalibrationDraft(/** @type {any} */ (getState().draftCalibration), true);
    navigateTo("hub");
    sheet.open("uploadPhoto");
    const fileInput2 = /** @type {HTMLInputElement} */ (
      sheetEl.querySelector('input[type="file"]')
    );
    const emptyNameFile = new File(["img"], "", { type: "image/jpeg" });
    Object.defineProperty(fileInput2, "files", { value: [emptyNameFile], configurable: true });
    fileInput2.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(getState().currentScreen).toBe("calibration"));
    expect(getState().draftCalibration?.name).toBe("Моя поза 2");

    sheet.destroy();
  });

  it("BUG-27, BUG-21, BUG-28, BUG-30: фильтры в 1 строку, автоскролл серии, ⋮ на QR-пресетах и своих, стопка и clamp", () => {
    const posesCss = readRepoFile("styles/poses.css");
    const myPacksCss = readRepoFile("styles/posesMyPacks.css");
    const cardsCss = readRepoFile("styles/posesCards.css");

    expect(posesCss).toMatch(/\.filter-row\s*\{[^}]*flex-wrap:\s*nowrap/s);
    expect(posesCss).toMatch(/\.filter-row\s*\{[^}]*overflow-x:\s*auto/s);
    expect(myPacksCss).toMatch(
      /\.my-pack-sub\s*\{[^}]*white-space:\s*nowrap;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis/s
    );
    expect(cardsCss).toMatch(
      /\.pose-sub\s*\{[^}]*white-space:\s*nowrap;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis/s
    );

    addIdeaPack(IDEA_PACKS[0]);
    commitCalibrationDraft(makeCustomPose("c-own", "Моя поза 1"), true);
    navigateTo("hub");

    const root = document.createElement("section");
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });
    unsub = subscribe((s) => screen.render(s));
    screen.render(getState());

    const filterRow = root.querySelector(".filter-row");
    expect(
      Array.from(filterRow?.children || []).every((c) => c.classList.contains("pill-chip"))
    ).toBe(true);

    expect(root.querySelector(".my-pack-stack > .my-pack-card")).not.toBeNull();

    // ⋮ доступен на своих позах и на QR-способных скелетных пресетах, но скрыт на face-пресете
    const presetCard = root.querySelector('.pose-card[data-pose-id="stand-straight"]');
    const closeupCard = root.querySelector('.pose-card[data-pose-id="closeup-portrait"]');
    const customCard = root.querySelector('.pose-card[data-pose-id="c-own"]');
    expect(presetCard?.querySelector(".pose-more-btn")).not.toBeNull();
    expect(closeupCard?.querySelector(".pose-more-btn")).toBeNull();
    expect(customCard?.querySelector(".pose-more-btn")).not.toBeNull();

    // BUG-21: в режиме серии ⋮ скрыт у всех и .series-chips скроллится в конец при добавлении позы
    const origCreate = document.createElement;
    vi.spyOn(document, "createElement").mockImplementation((tag) => {
      const el = origCreate(tag);
      if (tag === "div") {
        Object.defineProperty(el, "scrollWidth", {
          get: () => (el.className === "series-chips" ? 360 : 0),
          configurable: true
        });
      }
      return el;
    });

    setSeriesMode(true);
    expect(root.querySelectorAll(".pose-more-btn")).toHaveLength(0);

    const standStageBtn = /** @type {HTMLButtonElement | null} */ (
      root
        .querySelector('.pose-card[data-pose-id="stand-straight"]')
        ?.querySelector(".pose-stage-btn")
    );
    standStageBtn?.click();
    const chipsAfterFirst = /** @type {HTMLElement} */ (root.querySelector(".series-chips"));
    expect(chipsAfterFirst.scrollLeft).toBe(360);

    const halfStageBtn = /** @type {HTMLButtonElement | null} */ (
      root.querySelector('.pose-card[data-pose-id="half-turn"]')?.querySelector(".pose-stage-btn")
    );
    halfStageBtn?.click();
    const chipsAfterSecond = /** @type {HTMLElement} */ (root.querySelector(".series-chips"));
    expect(chipsAfterSecond.scrollLeft).toBe(360);

    screen.cleanup();
  });
});
