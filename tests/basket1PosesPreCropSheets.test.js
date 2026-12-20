/* global document, window, localStorage, Event, File, Blob */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { MIST_COPY } from "../src/core/mistLoaderLogic.js";
import { createCustomUserPack } from "../src/core/myPacksLogic.js";
import { normalizeCustomPoseTitle } from "../src/core/poseCatalogLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { validateCalibrationName } from "../src/core/poseSanitizer.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioFxV13 from "../src/services/audioFxV13.js";
import * as cameraService from "../src/services/cameraService.js";
import * as clipboardService from "../src/services/clipboardService.js";
import { Haptics } from "../src/services/hapticsService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import { saveMyPacks } from "../src/services/myPacksService.js";
import { saveCalibrationsList, saveSettings } from "../src/services/storageService.js";
import * as store from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { createIdeasSheetHandlers } from "../src/ui/ideasSheetHandlers.js";
import { registerIdeasSheetViews } from "../src/ui/ideasSheetViews.js";
import { createImportFlowController } from "../src/ui/importFlowController.js";
import { registerPoseQrSheetView } from "../src/ui/poseQrSheetView.js";
import { renderPoseOptionsSheet } from "../src/ui/posesOptionsSheetView.js";
import { registerPosesSheetViews } from "../src/ui/posesSheetViews.js";
import { createPreCropOverlay } from "../src/ui/preCropOverlay.js";
import { createPosesScreen } from "../src/ui/screens/posesScreen.js";
import { bindPosesFilterFade } from "../src/ui/screens/posesShelfHelpers.js";
import { registerShareTargetSheetView } from "../src/ui/shareTargetSheetView.js";
import { createToastController } from "../src/ui/toastController.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {HTMLElement} r @param {string} s */
const q = (r, s) => /** @type {any} */ (r.querySelector(s));
/** @param {any} o @param {string} k */
const spy = (o, k) => vi.spyOn(o, k).mockImplementation(() => {});

const makeSheet = () => {
  const el = document.createElement("div");
  const sheet = createBottomSheetController({
    container: el,
    getUiLang: () => "RU",
    onSelectUiLang: vi.fn(),
    onImportPosesJson: () => true
  });
  return { el, sheet };
};

/** @param {any} sheet @param {Partial<import("../src/ui/ideasSheetViews.js").IdeasSheetDeps>} [ov] */
const wireIdeas = (sheet, ov = {}) =>
  registerIdeasSheetViews(sheet, {
    getState: store.getState,
    onAddIdeaPack: () => ({ ok: true }),
    onShootIdeaPack: vi.fn(),
    onShootUserPack: vi.fn(),
    onRemoveUserPack: vi.fn(),
    ...ov
  });

/** @param {string} id @param {Partial<import("../src/core/types.js").PoseReference>} [extra] */
const makePose = (id, extra = {}) =>
  /** @type {import("../src/core/types.js").PoseReference} */ ({
    ...store.getState().presets[0],
    id,
    name: "Своя поза",
    isCustom: true,
    photoUrl: undefined,
    imageDataUrl: "data:image/jpeg;base64,REC",
    trackingMode: "skeleton",
    ...extra
  });

const resetStore = () => (
  store.clearPoseQueue(),
  store.clearSeriesSelection(),
  store.setHubFilter("all"),
  store.setHubFavOnly(false),
  store.setSeriesMode(false)
);

describe("Basket 1 (@poses-sheets): series form, inline errors, Pre-Crop, filter fade & copy", () => {
  beforeEach(() => (installPosesMinimalDom(), resetStore(), store.navigateTo("hub")));
  afterEach(() => {
    for (const p of [...store.getState().myPacks]) store.removeUserPack(p.id);
    resetStore();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("P0 series save form: one-shot select(), in-place updates preserve text & error thud", () => {
    const [thud, hap, selectSpy] = [
      spy(audioFxV13, "playErrorThud"),
      spy(Haptics, "tick"),
      vi.fn()
    ];
    const origCreate = document.createElement;
    vi.spyOn(document, "createElement").mockImplementation((tag) => {
      const el = origCreate(tag);
      if (tag === "input") /** @type {any} */ (el).select = selectSpy;
      return el;
    });
    const root = document.createElement("section");
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn(),
      onToast: vi.fn()
    });
    store.setSeriesMode(true);
    store.toggleSeriesPose(store.getState().presets[0].id);
    screen.render(store.getState());
    q(root, ".series-save-btn").click();
    const inp = q(root, ".series-save-input");
    expect(inp.value).toBe("Подборка (1 поза)");
    expect(q(root, ".series-save-label").textContent).toBe("Сохранить в «Мои подборки» (1 поза)");
    expect(selectSpy).toHaveBeenCalledTimes(1);
    inp.value = "Мой сет";
    inp.dispatchEvent(new Event("input"));
    screen.render(store.getState());
    expect(q(root, ".series-save-input")).toBe(inp);
    expect(inp.value).toBe("Мой сет");
    expect(selectSpy).toHaveBeenCalledTimes(1);
    vi.spyOn(localStorage, "setItem").mockImplementationOnce(() => {
      throw Object.assign(new Error("Quota"), { name: "QuotaExceededError" });
    });
    q(root, ".series-save-form").dispatchEvent(new Event("submit"));
    const errEl = q(root, ".pose-sheet-error");
    expect(errEl.hidden).toBe(false);
    expect(errEl.textContent).not.toContain("localStorage");
    expect(q(root, ".series-save-input")).toBe(inp);
    expect(thud).toHaveBeenCalledWith(true);
    expect(hap).toHaveBeenCalled();
    inp.value = "Мой сет 2";
    inp.dispatchEvent(new Event("input"));
    expect(errEl.hidden).toBe(true);
    expect(q(root, ".series-save-input")).toBe(inp);
    expect(selectSpy).toHaveBeenCalledTimes(1);
    screen.cleanup();
  });

  it("4 inline sheet errors (0 toasts over open sheets): poseQr, ideaPack, userPack, options", async () => {
    const [thud, hap] = [spy(audioFxV13, "playErrorThud"), spy(Haptics, "tick")];
    vi.spyOn(clipboardService, "copyTextSafe")
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const { el, sheet } = makeSheet();
    const onToast = vi.fn();
    registerPoseQrSheetView(sheet, { getState: store.getState, onToast });
    sheet.open("poseQr", { poseId: "stand-straight" });
    expect(q(el, ".pose-opt-info").children[1].textContent).toContain(", QR-поза");
    q(el, ".pose-qr-copy-btn").click();
    await vi.waitFor(() => expect(q(el, ".pose-sheet-error").hidden).toBe(false));
    expect(onToast).not.toHaveBeenCalled();
    expect(thud).toHaveBeenCalledWith(true);
    expect(hap).toHaveBeenCalled();
    q(el, ".pose-qr-copy-btn").click();
    await vi.waitFor(() => expect(sheet.isOpen()).toBe(false));
    expect(onToast).toHaveBeenCalledWith("Ссылка скопирована", { star: true });
    const handlers = createIdeasSheetHandlers({
      getState: store.getState,
      addIdeaPack: () => ({ ok: false, added: false, error: "Мало памяти" }),
      removeUserPack: () => ({ ok: false, error: "Ошибка удаления" }),
      startPoseQueue: vi.fn(),
      navigateTo: vi.fn(),
      closeSheet: () => sheet.close(false),
      onToast
    });
    onToast.mockClear();
    expect(handlers.handleShootIdeaPack(IDEA_PACKS[0], false)).toMatchObject({
      ok: false,
      reason: "storage"
    });
    store.addIdeaPack(IDEA_PACKS[0]);
    const userPackId = store.getState().myPacks[0].id;
    wireIdeas(sheet, {
      onShootIdeaPack: (pack) => handlers.handleShootIdeaPack(pack, false),
      onRemoveUserPack: handlers.handleRemoveUserPack
    });
    sheet.open("ideaPack", { packId: IDEA_PACKS[0].id });
    q(el, ".pack-sheet-shoot-btn").click();
    expect(q(el, ".pose-sheet-error").hidden).toBe(false);
    sheet.open("userPack", { packId: userPackId });
    expect(q(el, ".pack-sheet-desc").textContent).not.toContain("·");
    q(el, ".act-btn--danger").click();
    expect(q(el, ".pose-sheet-error").hidden).toBe(false);
    expect(onToast).not.toHaveBeenCalled();
    const optPanel = document.createElement("div");
    const customPose = makePose("c-del-fail");
    const optClose = vi.fn();
    renderPoseOptionsSheet(
      optPanel,
      customPose.id,
      { close: optClose, uiLang: "RU", onSelectUiLang: vi.fn(), onImportPosesJson: () => true },
      {
        getState: () => ({ ...store.getState(), savedCalibrations: [customPose] }),
        openCalibrationDraft: vi.fn(),
        renameCustomPose: () => ({ ok: false, error: "Ошибка" }),
        deleteCustomPose: () => ({ ok: false, error: "Не удалось удалить." }),
        onToast
      }
    );
    q(optPanel, ".pose-opt-row.is-danger").click();
    expect(optClose).not.toHaveBeenCalled();
    expect(q(optPanel, ".pose-sheet-error").textContent).toBe("Не удалось удалить.");
    /** @type {any} */ (optPanel.querySelectorAll(".pose-opt-row")[1]).click();
    q(optPanel, "#pose-rename-input").value = "   ";
    thud.mockClear();
    q(optPanel, ".pose-rename-form").dispatchEvent(new Event("submit"));
    expect(q(optPanel, ".pose-sheet-error").textContent).toBe("Введи название позы.");
    expect(thud).toHaveBeenCalledWith(true);
    sheet.destroy();
  });

  it("Pre-Crop: render-before-sync order, seamY resetDisabled, Select All & idempotent Escape", () => {
    const winMap = /** @type {Record<string, Array<(e?: any) => void>>} */ ({});
    Object.assign(window, {
      addEventListener: (/** @type {string} */ ev, /** @type {any} */ fn) =>
        (winMap[ev] = [...(winMap[ev] || []), fn]),
      removeEventListener: (/** @type {string} */ ev, /** @type {any} */ fn) =>
        (winMap[ev] = (winMap[ev] || []).filter((f) => f !== fn)),
      dispatchEvent: (/** @type {any} */ ev) => [...(winMap[ev.type] || [])].forEach((f) => f(ev))
    });
    const root = document.createElement("div");
    const onBack = vi.fn();
    const overlay = createPreCropOverlay(root, { onConfirm: vi.fn(), onBack });
    const splitWrap = q(root, "#precrop-splitter-wrap");
    Object.defineProperties(splitWrap, {
      clientWidth: { get: () => (splitWrap.hidden ? 0 : 420), configurable: true },
      clientHeight: { get: () => (splitWrap.hidden ? 0 : 600), configurable: true }
    });
    const img = /** @type {any} */ ({ naturalWidth: 400, naturalHeight: 400 });
    overlay.open({
      loaded: { img, dataUrl: "data:image/jpeg;base64,AAA", aspect: 1, width: 400, height: 400 },
      detection: { isCollage: true, layout: "2x2", confidence: 0.9, seamX: 0.5, seamY: 0.35 }
    });
    expect(q(root, "#precrop-splitter-frame").style.width).toBe("396px");
    const chips = Array.from(root.querySelectorAll(".precrop-chip"));
    const gridBtn = (/** @type {string} */ g) =>
      /** @type {any} */ (chips.find((b) => /** @type {any} */ (b).dataset.grid === g));
    const resetBtn = q(root, "#precrop-reset-btn");
    expect(resetBtn.disabled).toBe(true);
    gridBtn("1x2").click();
    gridBtn("2x2").click();
    expect(resetBtn.disabled).toBe(false);
    gridBtn("1x2").click();
    root.querySelectorAll(".precrop-cell").forEach((c) => /** @type {any} */ (c).click());
    expect(q(root, "#precrop-reset-label").textContent).toBe("Выбрать все");
    resetBtn.click();
    expect(overlay.getStateSnapshot()).toMatchObject({ gridLayout: "1x2", excludedCells: [] });
    expect(q(root, "#precrop-reset-label").textContent).toBe("Сброс");
    resetBtn.click();
    expect(overlay.getStateSnapshot().gridLayout).toBe("2x2");
    const [tick, drop] = [spy(AudioFX, "playTick"), spy(AudioFX, "opticalDroplet")];
    q(root, "#precrop-cta").click();
    expect(tick).toHaveBeenCalledWith(1.06);
    expect(drop).not.toHaveBeenCalled();
    const esc = /** @type {any} */ ({ type: "keydown", key: "Escape", preventDefault: vi.fn() });
    overlay.setBusy(true);
    window.dispatchEvent(esc);
    expect(overlay.isOpen()).toBe(true);
    overlay.setBusy(false);
    window.dispatchEvent(esc);
    expect(overlay.isOpen()).toBe(false);
    expect(onBack).not.toHaveBeenCalled();
    expect(winMap.keydown || []).toHaveLength(0);
    overlay.cleanup();
  });

  it("userPack resolvePosePhotoSrc, ShareTarget sibling buttons & filterFade re-enter", () => {
    const created = store.addCustomUserPack("Записанные", [makePose("rec-only")]);
    const { el, sheet } = makeSheet();
    wireIdeas(sheet);
    sheet.open("userPack", { packId: created.ok ? created.pack.id : "" });
    expect(q(el, ".pack-preview-stage img")?.src).toBe("data:image/jpeg;base64,REC");
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:s"), revokeObjectURL: vi.fn() });
    const [tick, drop] = [spy(AudioFX, "playTick"), spy(AudioFX, "opticalDroplet")];
    registerShareTargetSheetView(sheet, { onConfirmFiles: vi.fn(), onOpenUploadSheet: vi.fn() });
    sheet.open("shareTarget", {
      files: [new Blob(["a"], { type: "image/jpeg" }), new Blob(["b"], { type: "image/png" })]
    });
    const thumb = q(el, ".share-thumb-item");
    expect(thumb.getAttribute("role")).toBeNull();
    expect(thumb.getAttribute("tabindex")).toBeNull();
    expect(q(thumb, ".share-thumb-select").tagName).toBe("BUTTON");
    expect(q(thumb, ".share-thumb-del").tagName).toBe("BUTTON");
    expect(q(el, ".share-pill").classList.contains("clear-glass")).toBe(false);
    /** @type {any} */ (el.querySelectorAll(".share-thumb-select")[1]).click();
    expect(q(el, ".share-pill").textContent).toBe("2 из 2");
    q(el, "#share-btn-go").click();
    expect(tick).toHaveBeenCalledWith(1.04);
    expect(drop).not.toHaveBeenCalled();
    const css = readFileSync(resolve(process.cwd(), "styles/importSheets.css"), "utf8");
    expect(css).toMatch(/\.share-thumb-item\s*\{[^}]*overflow:\s*visible/s);
    expect(css).toMatch(/\.share-pill\s*\{[^}]*backdrop-filter:\s*none/s);
    expect(css).toMatch(/\.share-thumb-del\s*\{[^}]*width:\s*24px;[^}]*height:\s*24px/s);
    const roOff = vi.fn();
    let roNew = 0;
    vi.stubGlobal(
      "ResizeObserver",
      vi.fn(() => ({ observe: vi.fn(), disconnect: roOff, n: ++roNew }))
    );
    const row = document.createElement("div");
    let [sw, cw, sl] = [300, 320, 0];
    Object.defineProperties(row, {
      scrollWidth: { get: () => sw, configurable: true },
      clientWidth: { get: () => cw, configurable: true },
      scrollLeft: { get: () => sl, configurable: true }
    });
    const fade = bindPosesFilterFade(row);
    fade.sync();
    expect(row.classList.contains("is-fade-none")).toBe(true);
    [sw, cw, sl] = [500, 320, 90];
    row.dispatchEvent(new Event("scroll"));
    expect(row.classList.contains("is-fade-both")).toBe(true);
    sl = 180;
    row.dispatchEvent(new Event("scroll"));
    expect(row.classList.contains("is-fade-left")).toBe(true);
    fade.destroy();
    sl = 0;
    fade.sync();
    expect(roOff).toHaveBeenCalledTimes(1);
    expect(roNew).toBe(2);
    expect(row.classList.contains("is-fade-left")).toBe(false);
    fade.destroy();
    const pRoot = document.createElement("section");
    const pScreen = createPosesScreen(pRoot, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });
    store.setHubFavOnly(true);
    const st = store.getState();
    pScreen.render({ ...st, presets: st.presets.map((p) => ({ ...p, favorite: false })) });
    expect(q(pRoot, ".fav-filter-btn").classList.contains("glass")).toBe(false);
    expect(q(pRoot, ".empty-reset-btn").classList.contains("clear-glass")).toBe(false);
    pScreen.cleanup();
    sheet.destroy();
  });

  it("copy hygiene (0 ·/localStorage/Вы) & AUD-08 audio hooks (upload/import/importFlow)", async () => {
    expect(Object.values(MIST_COPY).join(" ")).not.toContain("·");
    expect(createCustomUserPack("", [makePose("p1")]).title).toBe("Подборка (1 поза)");
    expect(normalizeCustomPoseTitle("  ").ok).toBe(false);
    const badName = validateCalibrationName("   ");
    const badPack = store.addCustomUserPack("X", []);
    expect(!badName.ok && badName.error).not.toMatch(/Введите|Выберите|Удалите/);
    expect(!badPack.ok && badPack.error).not.toMatch(/Введите|Выберите|Удалите/);
    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw Object.assign(new Error("Quota"), { name: "QuotaExceededError" });
    });
    const errs = [
      saveCalibrationsList([]),
      saveSettings(store.getState().settings),
      saveMyPacks([])
    ];
    for (const r of errs)
      expect(!r.ok && r.error).not.toMatch(/localStorage|Удалите|Введите|Выберите/i);
    const toastEl = document.createElement("div");
    const toast = createToastController(toastEl);
    toast.showCaptureToast({ mode: "auto", score: 91 });
    expect(q(toastEl, ".tabnum").textContent).toContain(", 91%");
    expect(q(toastEl, ".tabnum").textContent).not.toContain("·");
    toast.destroy();
    const [tick, thud, hap] = [
      spy(AudioFX, "playTick"),
      spy(audioFxV13, "playErrorThud"),
      spy(Haptics, "tick")
    ];
    const { el, sheet } = makeSheet();
    registerPosesSheetViews(sheet, {
      getState: store.getState,
      openCalibrationDraft: vi.fn(),
      renameCustomPose: () => ({ ok: true }),
      deleteCustomPose: () => ({ ok: true })
    });
    sheet.open("uploadPhoto");
    q(el, ".upload-dropzone").click();
    sheet.open("uiLang");
    expect(el.innerHTML).toContain("Russian");
    expect(el.innerHTML).not.toContain("·");
    sheet.open("importPoses");
    const pick = Array.from(el.querySelectorAll("button")).find((b) =>
      b.innerHTML.includes("Выбрать файл")
    );
    /** @type {any} */ (pick)?.click();
    expect(tick).toHaveBeenCalledTimes(2);
    expect(hap).toHaveBeenCalledTimes(2);
    sheet.destroy();
    const startSpy = vi.fn(() => 1);
    const failRes = { ok: false, error: "Quota", quotaExceeded: true };
    vi.spyOn(cameraService, "loadImageFile").mockRejectedValueOnce(new Error("bad"));
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValue(createDefaultSkeleton());
    const flow = createImportFlowController(
      /** @type {any} */ ({
        ...store,
        preCropContainer: document.createElement("div"),
        importPosesCollection: () => failRes,
        openCalibrationDraft: vi.fn(),
        saveImportedPoseBatch: () => failRes,
        closeSheet: vi.fn(),
        openSheet: vi.fn(() => true),
        isSheetOpen: () => false,
        onToast: vi.fn(),
        mistLoader: {
          start: startSpy,
          complete: vi.fn(),
          hideImmediate: vi.fn(),
          isCurrentToken: () => true
        }
      })
    );
    await flow.handleShareTargetConfirm([new File(["x"], "a.jpg", { type: "image/jpeg" })]);
    expect(startSpy).toHaveBeenCalledWith(expect.objectContaining({ playAppearSound: false }));
    expect(thud).toHaveBeenCalledWith(false);
    flow.handleImportPosesJson("{}");
    expect(thud).toHaveBeenCalledWith(true);
    flow.cleanup();
  });
});
