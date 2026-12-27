/* global document */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import {
  addIdeaPack,
  clearPoseQueue,
  clearSeriesSelection,
  getState,
  removeUserPack,
  setHubFavOnly,
  setHubFilter,
  setSeriesMode,
  toggleSeriesPose
} from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { registerIdeasSheetViews } from "../src/ui/ideasSheetViews.js";
import { renderPoseOptionsSheet } from "../src/ui/posesOptionsSheetView.js";
import { createPosesScreen } from "../src/ui/screens/posesScreen.js";
import { buildPoseCard } from "../src/ui/screens/posesViewHelpers.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const IDEAS_SHEETS_CSS = `${readFileSync(resolve(process.cwd(), "styles/ideasSheets.css"), "utf8")}\n${readFileSync(resolve(process.cwd(), "styles/userPackSheet.css"), "utf8")}`;

describe("Visual QA parity: Poses & UserPack sheet", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    setHubFilter("all");
    setHubFavOnly(false);
    setSeriesMode(false);
    clearSeriesSelection();
    clearPoseQueue();
  });

  afterEach(() => {
    for (const p of [...getState().myPacks]) {
      removeUserPack(p.id);
    }
    setSeriesMode(false);
    clearSeriesSelection();
    clearPoseQueue();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("userPack CTA: full-width pearl button without .pack-sheet-shoot-btn and exact label", () => {
    const pack = IDEA_PACKS[0];
    addIdeaPack(pack);
    const userPack = getState().myPacks[0];
    const onShootUserPack = vi.fn();

    const container = document.createElement("div");
    const bottomSheet = createBottomSheetController({
      container,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    registerIdeasSheetViews(bottomSheet, {
      getState,
      onAddIdeaPack: () => ({ ok: true }),
      onShootIdeaPack: vi.fn(),
      onShootUserPack,
      onRemoveUserPack: vi.fn()
    });

    bottomSheet.open("userPack", { packId: userPack.id });

    const shootBtn = /** @type {HTMLButtonElement | null} */ (
      container.querySelector(".user-pack-shoot-cta")
    );
    expect(shootBtn).toBeTruthy();
    expect(shootBtn?.classList.contains("btn-pearl")).toBe(true);
    expect(shootBtn?.classList.contains("pack-sheet-cta")).toBe(true);
    expect(shootBtn?.classList.contains("user-pack-shoot-cta")).toBe(true);
    expect(shootBtn?.classList.contains("pack-sheet-shoot-btn")).toBe(false);
    expect(container.querySelector(".pack-sheet-shoot-btn")).toBeNull();
    expect(shootBtn?.textContent).toBe(`Снимать всю подборку (${userPack.poses.length}) →`);

    expect(IDEAS_SHEETS_CSS).toMatch(/\.pack-sheet-cta\s*\{[^}]*white-space:\s*nowrap/s);
    expect(IDEAS_SHEETS_CSS).toMatch(/\.user-pack-shoot-cta\s*\{[^}]*width:\s*100%/s);

    shootBtn?.click();
    expect(onShootUserPack).toHaveBeenCalledTimes(1);
    expect(onShootUserPack).toHaveBeenCalledWith(userPack);

    bottomSheet.destroy();
  });

  it("userPack danger button: high-specificity CSS rule, exact label, and zero #34D399", () => {
    const pack = IDEA_PACKS[0];
    addIdeaPack(pack);
    const userPack = getState().myPacks[0];

    const container = document.createElement("div");
    const bottomSheet = createBottomSheetController({
      container,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    registerIdeasSheetViews(bottomSheet, {
      getState,
      onAddIdeaPack: () => ({ ok: true }),
      onShootIdeaPack: vi.fn(),
      onShootUserPack: vi.fn(),
      onRemoveUserPack: vi.fn()
    });

    bottomSheet.open("userPack", { packId: userPack.id });

    const removeBtn = /** @type {HTMLButtonElement | null} */ (
      container.querySelector(".act-btn--danger")
    );
    expect(removeBtn).toBeTruthy();
    expect(removeBtn?.classList.contains("act-btn")).toBe(true);
    expect(removeBtn?.innerHTML).toContain("Удалить из моих подборок");

    expect(IDEAS_SHEETS_CSS).toMatch(
      /\.act-btn\.act-btn--danger\s*\{[^}]*color:\s*var\(--danger\)/s
    );
    expect(IDEAS_SHEETS_CSS).toMatch(/\.act-btn\.act-btn--danger:hover:not\(:disabled\)/);
    expect(IDEAS_SHEETS_CSS).not.toMatch(/#34d399/i);

    bottomSheet.destroy();
  });

  it("unified custom pose source copy: card subtitle and options sheet header both say 'Полный рост, Своя'", () => {
    /** @type {import("../src/core/types.js").PoseReference} */
    const customPose = {
      id: "custom-parity-1",
      name: "Моя поза",
      source: "custom",
      category: "saved",
      imageDataUrl: "",
      aspect: 0.75,
      autoLandmarks: [],
      autoDetected: true,
      isCustom: true,
      framing: "full",
      framingLabel: "Полный рост",
      landmarks: [],
      createdAt: Date.now()
    };

    const card = buildPoseCard(customPose, {
      seriesMode: false,
      seriesIds: [],
      selectedPoseId: null,
      hubFilter: "all",
      onToggleFavorite: vi.fn(),
      onPrimaryClick: vi.fn(),
      onOpenOptions: vi.fn()
    });
    const subEl = card.querySelector(".pose-sub");
    expect(subEl?.textContent).toBe("Полный рост, Своя");
    expect(subEl?.textContent).not.toContain("Локально");

    const panel = document.createElement("div");
    const baseState = getState();
    renderPoseOptionsSheet(
      panel,
      customPose.id,
      { close: vi.fn(), uiLang: "RU", onSelectUiLang: vi.fn(), onImportPosesJson: () => true },
      {
        getState: () => ({
          ...baseState,
          savedCalibrations: [customPose]
        }),
        renameCustomPose: vi.fn(() => ({ ok: true, name: customPose.name })),
        deleteCustomPose: vi.fn(() => ({ ok: true })),
        openCalibrationDraft: vi.fn(),
        onOpenShareQr: vi.fn(),
        onToast: vi.fn()
      }
    );

    const headInfo = panel.querySelector(".pose-opt-info");
    const headSub = headInfo?.children?.[1]?.textContent ?? "";
    expect(headSub).toBe("Полный рост, Своя");
    expect(headSub).not.toContain("Локально");
  });

  it("seriesMode cycle resets scrollTop on every entry, swaps header for #poses-series-header, and preserves scroll when toggling cards", () => {
    const root = document.createElement("section");
    /** @type {any} */ (root).scrollTop = 0;

    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });

    // Initial render: false
    screen.render(getState());
    const header = /** @type {HTMLElement | null} */ (root.querySelector(".hub-header-block"));
    const seriesHeader = /** @type {HTMLElement | null} */ (
      root.querySelector("#poses-series-header")
    );
    const filterRow = /** @type {HTMLElement | null} */ (root.querySelector(".filter-row"));
    expect(header?.hidden).toBeFalsy();
    expect(seriesHeader?.hidden).toBe(true);
    expect(filterRow?.hidden).toBeFalsy();

    // First entry: false -> true resets scrollTop 180 -> 0 and shows #poses-series-header
    /** @type {any} */ (root).scrollTop = 180;
    setSeriesMode(true);
    screen.render(getState());
    expect(/** @type {any} */ (root).scrollTop).toBe(0);
    expect(header?.hidden).toBe(true);
    expect(seriesHeader?.hidden).toBe(false);
    expect(filterRow?.hidden).toBeFalsy();

    // Toggling a pose card while already in seriesMode does NOT reset scrollTop
    /** @type {any} */ (root).scrollTop = 90;
    const firstPoseId = getState().presets[0]?.id;
    expect(firstPoseId).toBeTruthy();
    if (firstPoseId) toggleSeriesPose(firstPoseId);
    screen.render(getState());
    expect(/** @type {any} */ (root).scrollTop).toBe(90);

    // Exit: true -> false restores normal header
    setSeriesMode(false);
    screen.render(getState());
    expect(header?.hidden).toBeFalsy();
    expect(seriesHeader?.hidden).toBe(true);
    expect(filterRow?.hidden).toBeFalsy();

    // Second entry: false -> true resets scrollTop 180 -> 0 again
    /** @type {any} */ (root).scrollTop = 180;
    setSeriesMode(true);
    screen.render(getState());
    expect(/** @type {any} */ (root).scrollTop).toBe(0);
    expect(header?.hidden).toBe(true);
    expect(seriesHeader?.hidden).toBe(false);
    expect(filterRow?.hidden).toBeFalsy();

    screen.cleanup();
  });
});
