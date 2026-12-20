/* global document, localStorage */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { formatExportToastText } from "../src/core/poseTransferLogic.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioFxV13 from "../src/services/audioFxV13.js";
import * as audioVoiceService from "../src/services/audioVoiceService.js";
import * as clipboardService from "../src/services/clipboardService.js";
import { Haptics } from "../src/services/hapticsService.js";
import {
  addIdeaPack,
  clearPoseQueue,
  getState,
  navigateTo,
  removeUserPack
} from "../src/state/store.js";
import { createAppSheetsWiring } from "../src/ui/appSheetsWiring.js";
import { createScreenRouter } from "../src/ui/router.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {string} rel */
const readRepo = (rel) => readFileSync(resolve(process.cwd(), rel), "utf8");

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
}

describe("Basket 1 Integration: appSheetsWiring, main.js & audioVoiceService cleanup", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    clearPoseQueue();
    navigateTo("hub");
  });

  afterEach(() => {
    for (const pack of [...getState().myPacks]) {
      removeUserPack(pack.id);
    }
    clearPoseQueue();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function setupWiring() {
    const sheetEl = document.createElement("div");
    const preCropEl = document.createElement("div");
    const onToast = vi.fn();
    const wiring = createAppSheetsWiring({
      sheetEl,
      preCropEl,
      mistLoader: null,
      onBeforeOpenSheet: vi.fn(),
      onToast
    });
    return { sheetEl, wiring, onToast };
  }

  it("exportPosesToClipboard(true) при отказе буфера показывает успех файла без красного тоста", async () => {
    const { wiring, onToast } = setupWiring();
    vi.spyOn(clipboardService, "copyTextSafe").mockResolvedValue(false);
    const dropletSpy = vi.spyOn(AudioFX, "opticalDroplet").mockImplementation(() => {});
    const tickSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    const thudSpy = vi.spyOn(audioFxV13, "playErrorThud").mockImplementation(() => {});

    wiring.exportPosesToClipboard(true);
    await flushMicrotasks();

    expect(dropletSpy).toHaveBeenCalledWith(true);
    expect(tickSpy).toHaveBeenCalledTimes(1);
    expect(thudSpy).not.toHaveBeenCalled();
    expect(onToast).toHaveBeenCalledWith("Коллекция сохранена в файл", { star: true });
    expect(onToast).not.toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ tone: "error" })
    );
  });

  it("exportPosesToClipboard(false) при отказе буфера показывает error-тост и играет playErrorThud(true)", async () => {
    const { wiring, onToast } = setupWiring();
    vi.spyOn(clipboardService, "copyTextSafe").mockResolvedValue(false);
    const dropletSpy = vi.spyOn(AudioFX, "opticalDroplet").mockImplementation(() => {});
    const tickSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    const thudSpy = vi.spyOn(audioFxV13, "playErrorThud").mockImplementation(() => {});

    wiring.exportPosesToClipboard(false);
    await flushMicrotasks();

    expect(dropletSpy).not.toHaveBeenCalled();
    expect(thudSpy).toHaveBeenCalledWith(true);
    expect(tickSpy).toHaveBeenCalledTimes(1);
    expect(onToast).toHaveBeenCalledWith("Не удалось скопировать коллекцию в буфер обмена", {
      tone: "error"
    });
  });

  it("exportPosesToClipboard(true) при успехе буфера сохраняет стандартный тост экспорта", async () => {
    const { wiring, onToast } = setupWiring();
    vi.spyOn(clipboardService, "copyTextSafe").mockResolvedValue(true);
    const dropletSpy = vi.spyOn(AudioFX, "opticalDroplet").mockImplementation(() => {});
    vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    const total = getState().presets.length + getState().savedCalibrations.length;

    wiring.exportPosesToClipboard(true);
    await flushMicrotasks();

    expect(dropletSpy).toHaveBeenCalledWith(true);
    expect(onToast).toHaveBeenCalledWith(formatExportToastText(total), { star: true });
  });

  it("ideaPack и userPack в appSheetsWiring показывают ошибки inline без проглоченного тоста", () => {
    const { sheetEl, wiring, onToast } = setupWiring();
    const freePack = IDEA_PACKS.find((p) => p.priceRub === null);
    expect(freePack).toBeTruthy();
    if (!freePack) return;

    // 1. ideaPack: открываем уже добавленную подборку, затем имитируем storage error на запуске съёмки
    expect(addIdeaPack(freePack).ok).toBe(true);
    expect(wiring.bottomSheet?.open("ideaPack", { packId: freePack.id })).toBe(true);
    expect(removeUserPack(freePack.id).ok).toBe(true);

    const thudSpy = vi.spyOn(audioFxV13, "playErrorThud").mockImplementation(() => {});
    vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    const quotaSpy = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      const err = new Error("Quota");
      err.name = "QuotaExceededError";
      throw err;
    });

    const shootBtn = /** @type {HTMLButtonElement | null} */ (
      sheetEl.querySelector(".pack-sheet-shoot-btn")
    );
    expect(shootBtn).toBeTruthy();
    shootBtn?.click();

    const ideaErr = /** @type {HTMLElement | null} */ (sheetEl.querySelector(".pose-sheet-error"));
    expect(ideaErr?.hidden).toBe(false);
    expect(ideaErr?.textContent?.length).toBeGreaterThan(0);
    expect(thudSpy).toHaveBeenCalledWith(true);
    expect(onToast).not.toHaveBeenCalled();

    quotaSpy.mockRestore();
    wiring.bottomSheet?.close(false);

    // 2. userPack: ошибка удаления отображается inline поверх открытой шторки без тоста
    const added = addIdeaPack(freePack);
    expect(added.ok).toBe(true);
    const userPackId = getState().myPacks[0]?.id;
    expect(userPackId).toBeTruthy();
    if (!userPackId) return;

    expect(wiring.bottomSheet?.open("userPack", { packId: userPackId })).toBe(true);
    const removeQuotaSpy = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      const err = new Error("Quota");
      err.name = "QuotaExceededError";
      throw err;
    });
    const removeBtn = /** @type {HTMLButtonElement | null} */ (
      sheetEl.querySelector(".user-pack-sec-btn")
    );
    expect(removeBtn).toBeTruthy();
    removeBtn?.click();

    const userErr = /** @type {HTMLElement | null} */ (sheetEl.querySelector(".pose-sheet-error"));
    expect(userErr?.hidden).toBe(false);
    expect(userErr?.textContent?.length).toBeGreaterThan(0);
    expect(wiring.bottomSheet?.isOpen()).toBe(true);
    expect(onToast).not.toHaveBeenCalled();
    removeQuotaSpy.mockRestore();
  });

  it("src/main.js: onToast в createPosesScreen, onEnter/onLeave settings и route+mode guard MistLoader", () => {
    const mainSrc = readRepo("src/main.js");
    expect(mainSrc).toMatch(
      /createPosesScreen\(screens\.hub,\s*\{[\s\S]*?onToast:\s*\(text,\s*opts\)\s*=>\s*toast\?\.show\(text,\s*opts\)/
    );
    expect(mainSrc).toMatch(
      /onEnter:\s*\{[\s\S]*?settings:\s*\(\)\s*=>\s*settingsView\.setActive\?\.\(true\)/
    );
    expect(mainSrc).toMatch(
      /onLeave:\s*\{[\s\S]*?settings:\s*\(\)\s*=>\s*settingsView\.cleanup\(\)/
    );
    expect(mainSrc).toContain('prevScreen === "hub" || prevScreen === "camera"');
    expect(mainSrc).toContain('state.currentScreen === "calibration"');
    expect(mainSrc).toContain("mistLoader?.isActive?.()");
    expect(mainSrc).toContain('mistLoader?.getState?.()?.mode === "photo"');

    // Живой контракт роутера: вход в settings вызывает setActive(true), выход — cleanup()
    const screens = /** @type {Record<import("../src/core/types.js").ScreenId, HTMLElement>} */ ({
      hub: document.createElement("section"),
      ideas: document.createElement("section"),
      calibration: document.createElement("section"),
      camera: document.createElement("section"),
      gallery: document.createElement("section"),
      settings: document.createElement("section")
    });
    const setActive = vi.fn();
    const cleanup = vi.fn();
    const route = createScreenRouter(screens, {
      onEnter: { settings: () => setActive(true) },
      onLeave: { settings: () => cleanup() }
    });
    route("hub");
    route("settings");
    expect(setActive).toHaveBeenCalledTimes(1);
    expect(cleanup).not.toHaveBeenCalled();
    route("hub");
    expect(cleanup).toHaveBeenCalledTimes(1);
    route("settings");
    expect(setActive).toHaveBeenCalledTimes(2);
  });

  it("audioVoiceService.js сохраняет getActiveUtterance и не содержит мёртвых реэкспортов webAudioService", () => {
    expect(typeof audioVoiceService.getActiveUtterance).toBe("function");
    expect("ensureAudioContext" in audioVoiceService).toBe(false);
    expect("playCountdownTick" in audioVoiceService).toBe(false);
    expect("playShutterSound" in audioVoiceService).toBe(false);
  });
});
