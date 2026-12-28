/* global document, localStorage */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { buildSurprisePool, computeRecentFlickVelocity } from "../src/core/ideaSurpriseLogic.js";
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
import { createSurpriseDeckController } from "../src/ui/ideasSurpriseDeck.js";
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

  it("ideaPack шторка: плитки поз, «Добавить подборку (4)» без дублей -> «В Позах» и ошибка квоты", () => {
    const { container, bottomSheet } = setupSheet();
    const pack = IDEA_PACKS[0];

    expect(bottomSheet.open("ideaPack", { packId: "missing-id" })).toBe(false);
    expect(bottomSheet.isOpen()).toBe(false);

    bottomSheet.open("ideaPack", { packId: pack.id });
    expect(bottomSheet.isOpen()).toBe(true);
    expect(container.querySelector(".pack-sheet-title")?.textContent).toBe(pack.title);
    expect(container.querySelectorAll(".pack-pose-tile")).toHaveLength(pack.poses.length);

    const saveBtn = /** @type {HTMLButtonElement | null} */ (
      container.querySelector(".pack-sheet-save-btn")
    );
    expect(saveBtn).toBeTruthy();
    expect(saveBtn?.textContent).toContain("В Позы");
    expect(container.querySelector(".pack-sheet-shoot-btn")?.textContent).toContain(
      "Снимать подборку"
    );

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
    expect(addedBtn?.textContent).toContain("В Позах");
    expect(container.querySelector(".pack-sheet-shoot-btn")).toBeTruthy();
    expect(container.querySelector(".pack-sheet-price--added")?.textContent).toContain("В Позах");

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

  it("Surprise deck UX: round-robin по пакам, мгновенная скорость флика, диагональный свайп по всей сцене и touch-action: none", () => {
    vi.useFakeTimers();
    try {
      // 1) Round-robin: первые 25 поз в «Где угодно» идут из 25 разных Signature-паков, base в конце
      const pool = buildSurprisePool(IDEA_PACKS, "anywhere", null);
      expect(pool).toHaveLength(115);
      const first25Packs = new Set(pool.slice(0, 25).map((item) => item.pack.id));
      expect(first25Packs.size).toBe(25);

      const sigA = /** @type {import("../src/core/ideasTypes.js").IdeaPack} */ ({
        ...IDEA_PACKS[0],
        id: "sig-a",
        tier: "signature"
      });
      const sigB = /** @type {import("../src/core/ideasTypes.js").IdeaPack} */ ({
        ...IDEA_PACKS[1],
        id: "sig-b",
        tier: "signature"
      });
      const basePack = IDEA_PACKS[25];
      expect(basePack.tier).toBe("base");
      const mixed = buildSurprisePool([basePack, sigA, sigB], "anywhere", null);
      const sigTotal = sigA.poses.length + sigB.poses.length;
      expect(mixed[0].pack.id).toBe("sig-a");
      expect(mixed[1].pack.id).toBe("sig-b");
      expect(mixed.slice(0, sigTotal).every((it) => it.pack.tier === "signature")).toBe(true);
      expect(mixed.slice(sigTotal).every((it) => it.pack.tier === "base")).toBe(true);

      // 2) Мгновенная скорость за последние 85ms: долгая пауза + резкий короткий флик
      const flickVx = computeRecentFlickVelocity(
        [
          { x: 200, t: 0 },
          { x: 198, t: 560 },
          { x: 162, t: 620 }
        ],
        630
      );
      expect(flickVx).toBeLessThan(-0.45);
      // Если палец замер >120ms перед отпусканием -> скорость 0
      expect(
        computeRecentFlickVelocity(
          [
            { x: 200, t: 0 },
            { x: 160, t: 40 }
          ],
          220
        )
      ).toBe(0);

      // 3) Диагональный свайп большим пальцем (сначала |dy| > |dx|, потом уходит влево) + захват по всей сцене
      const stageEl = document.createElement("div");
      const cardEl = document.createElement("div");
      const nextCardEl = document.createElement("div");
      const skipStampEl = document.createElement("div");
      const saveStampEl = document.createElement("div");
      stageEl.appendChild(cardEl);

      const onSwipeLeft = vi.fn();
      const onSwipeRight = vi.fn();
      const onTap = vi.fn();
      const ctrl = createSurpriseDeckController({
        stageEl,
        cardEl,
        nextCardEl,
        skipStampEl,
        saveStampEl,
        onSwipeLeft,
        onSwipeRight,
        onTap
      });

      // Короткий тап мимо карты (по пустой зоне сцены) НЕ вызывает onTap
      stageEl.dispatchEvent(
        /** @type {any} */ ({
          type: "pointerdown",
          pointerId: 1,
          clientX: 20,
          clientY: 120,
          target: stageEl
        })
      );
      stageEl.dispatchEvent(
        /** @type {any} */ ({
          type: "pointerup",
          pointerId: 1,
          clientX: 22,
          clientY: 121,
          target: stageEl
        })
      );
      expect(onTap).not.toHaveBeenCalled();

      // Диагональный свайп со стартом на сцене: сначала dy=12 > dx=-4, затем тянем влево до dx=-62
      stageEl.dispatchEvent(
        /** @type {any} */ ({
          type: "pointerdown",
          pointerId: 2,
          clientX: 240,
          clientY: 150,
          target: stageEl
        })
      );
      stageEl.dispatchEvent(
        /** @type {any} */ ({
          type: "pointermove",
          pointerId: 2,
          clientX: 236,
          clientY: 162,
          target: stageEl
        })
      );
      stageEl.dispatchEvent(
        /** @type {any} */ ({
          type: "pointermove",
          pointerId: 2,
          clientX: 178,
          clientY: 184,
          target: stageEl
        })
      );
      stageEl.dispatchEvent(
        /** @type {any} */ ({
          type: "pointerup",
          pointerId: 2,
          clientX: 178,
          clientY: 184,
          target: stageEl
        })
      );
      // Быстрый повторный вызов во время анимации вылета мгновенно дожимает предыдущий свайп
      expect(ctrl.isCommitting()).toBe(true);
      ctrl.triggerSwipeLeft();
      expect(onSwipeLeft).toHaveBeenCalledTimes(1);
      ctrl.dispose();

      // 4) CSS: touch-action: none на сцене и карте, 0 touch-action: pan-y
      const deckCss = readFileSync(resolve(process.cwd(), "styles/ideasSurpriseDeck.css"), "utf8");
      expect(deckCss).not.toMatch(/touch-action:\s*pan-y/i);
      expect(deckCss).toMatch(/\.surprise-deck-stage\s*\{[^}]*touch-action:\s*none;/s);
      expect(deckCss).toMatch(/\.surprise-single-card\s*\{[^}]*touch-action:\s*none;/s);
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides per-tile silhouette pill in all-silhouette packs and renders compact inline 5с row in mixed packs", () => {
    const registered = new Map();
    const bottomSheet = {
      registerView: (kind, renderer) => registered.set(kind, renderer),
      open: vi.fn(() => true)
    };
    const deps = {
      getState: /** @type {any} */ (
        () => ({
          myPacks: [],
          ideaSetIds: ["edit-sil-coat", "sig-alt-arch"]
        })
      ),
      onAddIdeaPack: vi.fn(() => ({ ok: true, added: true })),
      onShootIdeaPack: vi.fn(() => ({ ok: true })),
      onShootUserPack: vi.fn(),
      onRemoveUserPack: vi.fn()
    };
    registerIdeasSheetViews(bottomSheet, deps);
    const renderIdeaPack = registered.get("ideaPack");

    // 1) Полностью силуэтная подборка («Альтер-эго и тень»): 0 плашек на фото, но aria-label хранит «Силуэт, 5с»
    const pureSilPanel = document.createElement("div");
    renderIdeaPack(
      pureSilPanel,
      { packId: "pack-sig-alterego" },
      { close: vi.fn(), uiLang: "RU", registerCleanup: vi.fn() }
    );
    expect(pureSilPanel.querySelectorAll(".pose-track-badge--tile")).toHaveLength(0);
    const pureTile = Array.from(pureSilPanel.querySelectorAll(".pack-pose-tile")).find(
      (el) => /** @type {HTMLElement} */ (el).dataset.poseId === "sig-alt-arch"
    );
    expect(pureTile?.getAttribute("aria-label")).toContain("Силуэт, 5с");
    expect(
      pureTile?.querySelector(".pack-pose-top")?.querySelector(".pack-pose-in-set")
    ).toBeTruthy();

    // 2) Смешанная подборка («Архитектура силуэта», 3 авто + 1 силуэт): ровно 1 компактная плашка «5с» справа в .pack-pose-top-right
    const mixedPanel = document.createElement("div");
    renderIdeaPack(
      mixedPanel,
      { packId: "pack-edit-silhouette" },
      { close: vi.fn(), uiLang: "RU", registerCleanup: vi.fn() }
    );
    const silBadges = mixedPanel.querySelectorAll(".pose-track-badge--tile");
    expect(silBadges).toHaveLength(1);
    expect(silBadges[0].textContent).toBe("5с");
    const mixedSilTile = Array.from(mixedPanel.querySelectorAll(".pack-pose-tile")).find(
      (el) => /** @type {HTMLElement} */ (el).dataset.poseId === "edit-sil-coat"
    );
    expect(
      mixedSilTile?.querySelector(".pack-pose-top-right")?.querySelector(".pose-track-badge--tile")
    ).toBeTruthy();
    expect(
      mixedSilTile?.querySelector(".pack-pose-top-right")?.querySelector(".pack-pose-in-set")
    ).toBeTruthy();

    // 3) CSS: плашка внутри верхней flex-строки (position: static), мягкий нижний градиент <= 38%
    const gridCss = readFileSync(resolve(process.cwd(), "styles/ideasPackGrid.css"), "utf8");
    expect(gridCss).toMatch(/\.pack-pose-top\s*\{[^}]*display:\s*flex;/s);
    expect(gridCss).toMatch(
      /\.pack-pose-tile\s+\.pose-track-badge--tile\s*\{[^}]*position:\s*static;/s
    );
    expect(gridCss).toMatch(/\.pack-pose-scrim\s*\{[^}]*height:\s*36%;/s);
  });
});
