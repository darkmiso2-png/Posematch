/* global document, Event, File */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import * as cameraService from "../src/services/cameraService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import {
  commitCalibrationDraft,
  deleteCustomPose,
  getState,
  navigateTo,
  openCalibrationDraft,
  renameCustomPose,
  setHubFavOnly,
  setHubFilter,
  setSeriesMode,
  startPoseQueue
} from "../src/state/store.js";
import { createInitialState } from "../src/state/storeHelpers.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { createFloatingTabBar } from "../src/ui/floatingTabBar.js";
import { createPoseRefMedia } from "../src/ui/poseRefMedia.js";
import { registerPosesSheetViews } from "../src/ui/posesSheetViews.js";
import { createPosesScreen } from "../src/ui/screens/posesScreen.js";
import { createToastController } from "../src/ui/toastController.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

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
    photoUrl: "data:image/png;base64,AAA",
    imageDataUrl: "data:image/png;base64,AAA",
    aspect: 0.75,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1000
  };
}

describe("0.3b: Poses screen, PoseRefMedia, sheets & tabBar", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    setHubFilter("all");
    setHubFavOnly(false);
    setSeriesMode(false);
    startPoseQueue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("PoseRefMedia: рендерит фото и делает fallback на силуэт при onerror и без photoUrl", () => {
    const skel = createDefaultSkeleton();
    const withPhoto = document.createElement("div");
    withPhoto.className = "pose-stage has-photo";
    withPhoto.appendChild(
      createPoseRefMedia({
        src: "./assets/images/pose-stand-straight.jpg",
        alt: "Стоя прямо",
        framing: "full",
        photoPosition: "center 20%",
        landmarks: skel
      })
    );
    const img = withPhoto.querySelector("img.pose-ref-photo");
    expect(img).not.toBeNull();
    expect(withPhoto.querySelector(".pose-photo-scrim")).not.toBeNull();
    expect(/** @type {HTMLImageElement} */ (img).style.objectPosition).toBe("center 20%");

    img?.dispatchEvent(new Event("error"));
    expect(withPhoto.classList.contains("has-photo")).toBe(false);
    expect(withPhoto.querySelector("svg.pose-fallback-svg")).not.toBeNull();

    const noPhoto = document.createElement("div");
    noPhoto.appendChild(createPoseRefMedia({ src: "", alt: "Без фото", landmarks: skel }));
    expect(noPhoto.querySelector("svg.pose-fallback-svg")).not.toBeNull();
    expect(noPhoto.innerHTML).not.toContain("#34D399");
  });

  it("posesScreen: пустые состояния Мои (0) / ♡, скрытие Собрать серию при <2 позах и отсутствие ⋮ на face-пресете", () => {
    const root = document.createElement("section");
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });

    const state = createInitialState();
    state.hubFilter = "mine";
    screen.render(state);
    expect(root.querySelector(".mine-empty")).not.toBeNull();
    expect(root.querySelector(".pozy-squircle")).not.toBeNull();
    expect(root.querySelector(".hub-subbar")).toBeNull();
    expect(root.querySelector(".hub-count")?.hasAttribute("hidden")).toBe(true);

    state.hubFilter = "closeup";
    screen.render(state);
    expect(root.querySelectorAll(".pose-card")).toHaveLength(1);
    expect(root.querySelector("#poses-btn-series")?.hasAttribute("hidden")).toBe(true);
    expect(root.querySelector(".pose-more-btn")).toBeNull();

    state.hubFilter = "all";
    state.hubFavOnly = true;
    state.presets = state.presets.map((p) => ({ ...p, favorite: false }));
    screen.render(state);
    expect(root.querySelector(".empty-box")).not.toBeNull();
    expect(root.querySelector(".empty-box .pozy-squircle")).not.toBeNull();
    screen.cleanup();
  });

  it("posesScreen: серия, клик по карточке сбрасывает poseQueue и floatingTabBar.is-armed", () => {
    const root = document.createElement("section");
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });

    const custom = makeCustomPose("c-1", "Моя поза 1");
    commitCalibrationDraft(custom, true);
    navigateTo("hub");
    screen.render(getState());

    const customCard = root.querySelector('.pose-card[data-pose-id="c-1"]');
    expect(customCard?.querySelector(".pose-more-btn")).not.toBeNull();

    /** @type {HTMLButtonElement | null} */ (root.querySelector("#poses-btn-series"))?.click();
    screen.render(getState());
    expect(getState().seriesMode).toBe(true);

    const cards = root.querySelectorAll(".pose-stage-btn");
    /** @type {HTMLButtonElement} */ (cards[0]).click();
    /** @type {HTMLButtonElement} */ (cards[1]).click();
    screen.render(getState());
    expect(getState().seriesIds).toHaveLength(2);

    const tabWrap = document.createElement("div");
    const tabBar = createFloatingTabBar({
      container: tabWrap,
      onNavigate: vi.fn()
    });
    const navState = createInitialState();
    navState.currentScreen = "gallery";
    navState.activeReference = custom;
    navState.seriesIds = ["c-1"];
    tabBar.render(navState);
    expect(tabWrap.querySelector(".tab-cam-btn")?.classList.contains("is-armed")).toBe(false);

    navState.currentScreen = "hub";
    navState.seriesMode = false;
    tabBar.render(navState);
    expect(tabWrap.querySelector(".tab-cam-btn")?.classList.contains("is-armed")).toBe(true);

    navState.seriesMode = true;
    tabBar.render(navState);
    expect(tabWrap.querySelector(".tab-cam-btn")?.classList.contains("is-armed")).toBe(false);

    /** @type {HTMLButtonElement | null} */ (root.querySelector(".series-cta-btn"))?.click();
    expect(getState().poseQueue).toHaveLength(2);
    expect(getState().currentScreen).toBe("camera");

    navigateTo("hub");
    screen.render(getState());
    /** @type {HTMLButtonElement | null} */ (root.querySelector(".pose-stage-btn"))?.click();
    expect(getState().poseQueue).toEqual([]);
    expect(getState().activeReference).toBeNull();
    expect(getState().currentScreen).toBe("hub");

    tabBar.destroy();
    screen.cleanup();
    deleteCustomPose("c-1");
  });

  it("posesSheetViews: uploadPhoto (отмена, не-изображение, автоимя) и poseOptions (rename, delete, is-coating)", async () => {
    const sheetEl = document.createElement("div");
    const toastEl = document.createElement("div");
    /** @type {ReturnType<typeof createBottomSheetController> | null} */
    let sheet = null;
    const toast = createToastController(toastEl, { isBlocked: () => Boolean(sheet?.isOpen()) });
    sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    registerPosesSheetViews(sheet, {
      getState,
      openCalibrationDraft,
      renameCustomPose,
      deleteCustomPose,
      onToast: (t) => toast.show(t)
    });

    sheet.open("uploadPhoto");
    const fileInput = /** @type {HTMLInputElement} */ (sheetEl.querySelector('input[type="file"]'));
    fileInput.dispatchEvent(new Event("change"));
    expect(sheet.isOpen()).toBe(true);

    const badFile = new File(["txt"], "note.txt", { type: "text/plain" });
    Object.defineProperty(fileInput, "files", { value: [badFile], configurable: true });
    fileInput.dispatchEvent(new Event("change"));
    expect(sheetEl.querySelector(".pose-sheet-error")?.hasAttribute("hidden")).toBe(false);
    expect(toast.isVisible()).toBe(false);

    vi.spyOn(cameraService, "loadImageFile").mockResolvedValue({
      img: /** @type {HTMLImageElement} */ ({}),
      dataUrl: "data:image/jpeg;base64,BBB",
      aspect: 0.75
    });
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValue(createDefaultSkeleton());

    const goodFile = new File(["img"], "pose.jpg", { type: "image/jpeg" });
    Object.defineProperty(fileInput, "files", { value: [goodFile], configurable: true });
    fileInput.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(getState().currentScreen).toBe("calibration"));
    expect(getState().draftCalibration?.name).toMatch(/^Моя поза \d+$/);
    expect(getState().draftCalibration?.photoUrl).toBe("data:image/jpeg;base64,BBB");

    const custom = makeCustomPose("c-opt", "Тестовая поза");
    commitCalibrationDraft(custom, true);

    sheet.open("poseOptions", { poseId: "c-opt" });
    const calibRow = sheetEl.querySelector(".pose-opt-row.is-coating");
    expect(calibRow).not.toBeNull();
    expect(sheetEl.innerHTML).not.toContain("#34D399");

    const rows = sheetEl.querySelectorAll(".pose-opt-row");
    /** @type {HTMLButtonElement} */ (rows[1]).click();
    const form = /** @type {HTMLFormElement} */ (sheetEl.querySelector(".pose-rename-form"));
    const renameInput = /** @type {HTMLInputElement} */ (
      sheetEl.querySelector("#pose-rename-input")
    );

    renameInput.value = "   ";
    form.dispatchEvent(new Event("submit"));
    expect(sheetEl.querySelector(".pose-sheet-error")?.hasAttribute("hidden")).toBe(false);

    renameInput.value = "А".repeat(40);
    form.dispatchEvent(new Event("submit"));
    expect(sheetEl.querySelector(".pose-sheet-error")?.hasAttribute("hidden")).toBe(false);

    renameInput.value = "Новое имя";
    form.dispatchEvent(new Event("submit"));
    expect(getState().savedCalibrations.find((p) => p.id === "c-opt")?.name).toBe("Новое имя");
    expect(sheet.isOpen()).toBe(false);

    sheet.open("poseOptions", { poseId: "c-opt" });
    const delRow = /** @type {HTMLButtonElement} */ (
      sheetEl.querySelector(".pose-opt-row.is-danger")
    );
    delRow.click();
    expect(sheet.isOpen()).toBe(true);
    const confirmYes = /** @type {HTMLButtonElement} */ (
      sheetEl.querySelector(".pose-delete-confirm-yes")
    );
    confirmYes.click();
    expect(sheet.isOpen()).toBe(false);
    expect(toast.isVisible()).toBe(true);
    expect(getState().activeReference?.id).toBe(getState().presets[0].id);

    sheet.destroy();
    toast.destroy();
  });
});
