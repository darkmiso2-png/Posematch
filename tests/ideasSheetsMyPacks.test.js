/* global document, localStorage */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { MY_PACKS_STORAGE_KEY } from "../src/core/myPacksLogic.js";
import {
  addIdeaPack,
  clearPoseQueue,
  getState,
  navigateTo,
  removeUserPack,
  setHubFavOnly,
  setHubFilter,
  setSeriesMode,
  startPoseQueue
} from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { createIdeasSheetHandlers } from "../src/ui/ideasSheetHandlers.js";
import { registerIdeasSheetViews } from "../src/ui/ideasSheetViews.js";
import { createPosesScreen } from "../src/ui/screens/posesScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

describe("0.18b: ideaPack / userPack BottomSheets & полка «Мои подборки»", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    setHubFilter("all");
    setHubFavOnly(false);
    setSeriesMode(false);
    clearPoseQueue();
  });

  afterEach(() => {
    for (const p of [...getState().myPacks]) {
      removeUserPack(p.id);
    }
    clearPoseQueue();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function setupSheet() {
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

  it("ideaPack шторка: превью 4:3, «+ К себе в Позы» без дублей -> «Уже в Позах» и ошибка квоты", () => {
    const { container, bottomSheet } = setupSheet();
    const pack = IDEA_PACKS[0];

    expect(bottomSheet.open("ideaPack", { packId: "missing-id" })).toBe(false);
    expect(bottomSheet.isOpen()).toBe(false);

    bottomSheet.open("ideaPack", { packId: pack.id });
    expect(bottomSheet.isOpen()).toBe(true);
    expect(container.querySelector(".pack-sheet-title")?.textContent).toBe(pack.title);
    expect(container.querySelectorAll(".pack-preview-card")).toHaveLength(pack.poses.length);

    const saveBtn = /** @type {HTMLButtonElement | null} */ (
      container.querySelector(".pack-sheet-save-btn")
    );
    expect(saveBtn).toBeTruthy();
    expect(
      Array.from(saveBtn?.children ?? [])
        .map((c) => c.textContent)
        .join("")
    ).toContain("Добавить в Позы");

    // Проверяем ошибку QuotaExceededError при сохранении
    const setItemSpy = vi.spyOn(localStorage, "setItem").mockImplementationOnce(() => {
      const err = new Error("Quota");
      err.name = "QuotaExceededError";
      throw err;
    });
    saveBtn?.click();
    const errEl = /** @type {HTMLElement | null} */ (container.querySelector(".pose-sheet-error"));
    expect(errEl?.hidden).toBe(false);
    expect(getState().myPacks).toHaveLength(0);
    setItemSpy.mockRestore();

    // Успешное добавление переводит футер в пару [ В Позах ] [ Снимать подборку ] без дублей
    saveBtn?.click();
    expect(getState().myPacks).toHaveLength(1);
    const addedBtn = /** @type {HTMLButtonElement | null} */ (
      container.querySelector(".pack-sheet-added-btn")
    );
    expect(addedBtn).toBeTruthy();
    expect(
      Array.from(addedBtn?.children ?? [])
        .map((c) => c.textContent)
        .join("")
    ).toContain("В Позах");
    expect(container.querySelector(".pack-sheet-shoot-btn")).toBeTruthy();
    expect(
      Array.from(container.querySelector(".pack-sheet-price--added")?.children ?? [])
        .map((c) => c.textContent)
        .join("")
    ).toContain("В Позах");

    // Повторное открытие шторки сразу показывает пару с «В Позах», дубль не создаётся
    bottomSheet.open("ideaPack", { packId: pack.id });
    const addedBtn2 = /** @type {HTMLButtonElement | null} */ (
      container.querySelector(".pack-sheet-added-btn")
    );
    expect(addedBtn2).toBeTruthy();
    expect(container.querySelector(".pack-sheet-save-btn")).toBeNull();
    expect(JSON.parse(String(localStorage.getItem(MY_PACKS_STORAGE_KEY)))).toHaveLength(1);
    bottomSheet.destroy();
  });

  it("ideaPack -> «Снимать подборку» запускает очередь в Камере через startPoseQueue", () => {
    const { container, bottomSheet } = setupSheet();
    const pack = IDEA_PACKS[1];

    bottomSheet.open("ideaPack", { packId: pack.id });
    const saveBtn = /** @type {HTMLButtonElement | null} */ (
      container.querySelector(".pack-sheet-save-btn")
    );
    saveBtn?.click();

    const shootBtn = /** @type {HTMLButtonElement | null} */ (
      container.querySelector(".pack-sheet-shoot-btn")
    );
    shootBtn?.click();

    expect(bottomSheet.isOpen()).toBe(false);
    expect(getState().currentScreen).toBe("camera");
    expect(getState().poseQueue).toEqual(pack.poses.map((p) => p.id));
    expect(getState().poseQueueIndex).toBe(0);
    expect(getState().activeReference?.id).toBe(pack.poses[0].id);
    expect(getState().myPacks).toHaveLength(1);
    bottomSheet.destroy();
  });

  it("Полка «Мои подборки» на экране «Позы» и шторка userPack (съёмка с позы и удаление)", () => {
    const { container, bottomSheet } = setupSheet();
    const pack = IDEA_PACKS[2];

    const posesRoot = document.createElement("section");
    const onOpenMyPack = vi.fn((packId) => bottomSheet.open("userPack", { packId }));
    const posesScreen = createPosesScreen(posesRoot, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn(),
      onOpenMyPack
    });

    // Когда myPacks пуст — полка скрыта
    posesScreen.render(getState());
    expect(posesRoot.querySelector(".my-packs-section")).toBeNull();

    // Добавляем подборку -> полка появляется вверху экрана «Позы»
    addIdeaPack(pack);
    posesScreen.render(getState());
    expect(posesRoot.querySelector(".my-packs-section")).not.toBeNull();
    expect(posesRoot.querySelector(".my-packs-count")?.textContent).toBe("1");

    // Тап по карточке открывает шторку userPack
    const myCard = /** @type {HTMLButtonElement | null} */ (
      posesRoot.querySelector(".my-pack-card")
    );
    myCard?.click();
    expect(onOpenMyPack).toHaveBeenCalledWith(pack.id);
    expect(bottomSheet.getKind()).toBe("userPack");

    // Тап по 2-й позе в userPack запускает серию именно с индекса 1
    const previewBtns = /** @type {HTMLButtonElement[]} */ (
      Array.from(container.querySelectorAll(".pack-preview-card.is-tappable"))
    );
    expect(previewBtns).toHaveLength(pack.poses.length);
    previewBtns[1]?.click();
    expect(getState().currentScreen).toBe("camera");
    expect(getState().poseQueueIndex).toBe(1);
    expect(getState().activeReference?.id).toBe(pack.poses[1].id);

    // Повторное открытие и удаление через «Удалить из моих подборок»
    bottomSheet.open("userPack", { packId: pack.id });
    const removeBtn = /** @type {HTMLButtonElement | null} */ (
      container.querySelector(".act-btn--danger")
    );
    expect(removeBtn?.innerHTML).toContain("Удалить из моих подборок");
    removeBtn?.click();

    expect(bottomSheet.isOpen()).toBe(false);
    expect(getState().myPacks).toHaveLength(0);
    posesScreen.render(getState());
    expect(posesRoot.querySelector(".my-packs-section")).toBeNull();

    posesScreen.cleanup();
    bottomSheet.destroy();
  });
});
