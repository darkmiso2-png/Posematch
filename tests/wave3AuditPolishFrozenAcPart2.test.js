/* global document, window, Blob, File */
import { afterEach, describe, expect, it, vi } from "vitest";
import { getIdeaPoseMeta, IDEA_FILTERS, IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { buildSurprisePool } from "../src/core/ideaSurpriseLogic.js";
import * as poseQrCodec from "../src/core/poseQrCodec.js";
import { validatePhotoUploadEntry } from "../src/core/preCropLogic.js";
import * as trackLogic from "../src/core/trackingModeLogic.js";
import { WELCOME_STEP_IDS } from "../src/core/welcomeLogic.js";
import { hasStartupDeepLink } from "../src/services/welcomeStorageService.js";
import * as store from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { renderIdeaPackSheet } from "../src/ui/ideasPackSheetView.js";
import { renderIdeaPoseDetailSheet } from "../src/ui/ideasPoseDetailView.js";
import { createIdeasSheetHandlers } from "../src/ui/ideasSheetHandlers.js";
import { registerIdeasSheetViews } from "../src/ui/ideasSheetViews.js";
import * as poseQrView from "../src/ui/poseQrSheetView.js";
import { renderPoseOptionsSheet } from "../src/ui/posesOptionsSheetView.js";
import { renderUploadPhotoSheet } from "../src/ui/posesUploadSheetView.js";
import { buildInitialPresets } from "../src/ui/presetRenderer.js";
import { createIdeasScreen } from "../src/ui/screens/ideasScreen.js";
import * as myPacksShelf from "../src/ui/screens/posesMyPacksShelf.js";
import { createPosesScreen } from "../src/ui/screens/posesScreen.js";
import { registerShareTargetSheetView } from "../src/ui/shareTargetSheetView.js";
import {
  clickEl,
  fireEv,
  makeWave2Pose,
  qAll,
  qEl,
  readRel,
  setupWave2Dom
} from "./wave2AuditTestHelpers.js";
import { makeSheetCtx, resetWave3Store } from "./wave3AuditTestHelpers.js";

afterEach(() => {
  resetWave3Store();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Wave 3 Audit Polish — Frozen Acceptance Cases (AC-310..AC-318)", () => {
  it("AC-310: Pose detail supports swipe/next/prev, Share->poseQr (#idea=) for all tracking modes, and #idea startup deep-link", () => {
    setupWave2Dom();
    const pack = IDEA_PACKS.find((p) => p.poses.length >= 2) || IDEA_PACKS[0];
    const cleanups = /** @type {Array<() => void>} */ ([]);
    const navSpy = vi.fn(() => true);
    const panel = document.createElement("div");
    renderIdeaPoseDetailSheet(
      panel,
      { packId: pack.id, poseId: pack.poses[0].id },
      makeSheetCtx(cleanups),
      /** @type {any} */ ({ getState: store.getState }),
      navSpy
    );
    expect(qEl(panel, ".pose-detail-counter")?.textContent).toBe(`1 / ${pack.poses.length}`);
    expect(qEl(panel, ".pose-detail-dots")).toBeTruthy();
    clickEl(panel, ".pose-detail-next-btn");
    expect(qEl(panel, ".pose-detail-counter")?.textContent).toBe(`2 / ${pack.poses.length}`);
    clickEl(panel, ".pose-detail-prev-btn");
    expect(qEl(panel, ".pose-detail-counter")?.textContent).toBe(`1 / ${pack.poses.length}`);
    for (const fn of cleanups) fn();

    for (const mode of /** @type {const} */ (["skeleton", "silhouette", "face"])) {
      const targetPack = IDEA_PACKS.find((p) =>
        p.poses.some((x) => (x.trackingMode || "skeleton") === mode)
      );
      const targetPose = targetPack?.poses.find((x) => (x.trackingMode || "skeleton") === mode);
      expect(targetPose, mode).toBeTruthy();
      const c2 = /** @type {Array<() => void>} */ ([]);
      const spy = vi.fn(() => true);
      const p2 = document.createElement("div");
      renderIdeaPoseDetailSheet(
        p2,
        { packId: targetPack?.id, poseId: targetPose?.id },
        makeSheetCtx(c2),
        /** @type {any} */ ({ getState: store.getState }),
        spy
      );
      clickEl(p2, ".pose-detail-share-btn");
      expect(spy).toHaveBeenCalledWith(
        "poseQr",
        expect.objectContaining({ poseId: targetPose?.id, source: "ideas" })
      );
      for (const fn of c2) fn();
    }

    const codec = /** @type {any} */ (poseQrCodec);
    const ideaUrl = codec.buildIdeaPoseShareUrl("sig-zg-sheet-08", "https://pozy.app/app/?x=1");
    expect(ideaUrl).toBe("https://pozy.app/app/#idea=sig-zg-sheet-08");
    expect(codec.extractIdeaPoseIdFromUrl(ideaUrl)).toBe("sig-zg-sheet-08");
    expect(codec.stripIdeaParamFromUrl(ideaUrl)).toBe("https://pozy.app/app/");
    expect(hasStartupDeepLink({ href: ideaUrl, search: "", hash: "#idea=sig-zg-sheet-08" })).toBe(
      true
    );

    const openFn = /** @type {any} */ (poseQrView).handleStartupIdeaPoseOpen;
    expect(typeof openFn).toBe("function");
    const replaceUrl = vi.fn();
    const navigateToIdeas = vi.fn();
    const openIdeaPoseDetail = vi.fn();
    expect(
      openFn({
        locationHref: ideaUrl,
        replaceUrl,
        navigateToIdeas,
        openIdeaPoseDetail,
        onToast: vi.fn()
      })
    ).toMatchObject({ handled: true, ok: true, poseId: "sig-zg-sheet-08" });
    expect(replaceUrl).toHaveBeenCalledWith("https://pozy.app/app/");
    expect(navigateToIdeas).toHaveBeenCalledTimes(1);
    expect(openIdeaPoseDetail).toHaveBeenCalledTimes(1);

    const onBadToast = vi.fn();
    expect(
      openFn({
        locationHref: "https://pozy.app/#idea=missing-pose-404",
        replaceUrl: vi.fn(),
        navigateToIdeas: vi.fn(),
        openIdeaPoseDetail: vi.fn(),
        onToast: onBadToast
      })
    ).toMatchObject({ handled: true, ok: false });
    expect(onBadToast).toHaveBeenCalled();
  });

  it("AC-311: audits 26 packs/115 poses (0 degrees, non-breaking hyphens, <=4 tags) and Ideas storefront polish", () => {
    setupWave2Dom();
    expect(IDEA_PACKS).toHaveLength(26);
    expect(IDEA_FILTERS[1]).toEqual(["signature", "Выбор Pozy"]);
    expect(buildSurprisePool(IDEA_PACKS, "home", "no_props").length).toBeGreaterThanOrEqual(1);

    let totalPoses = 0;
    for (const pack of IDEA_PACKS) {
      for (const txt of [pack.title, pack.description, pack.coachTip || "", pack.teaser || ""]) {
        expect(txt, pack.id).not.toMatch(/\(\s*[+-]\d+°\s*\)/);
        expect(txt, pack.id).not.toMatch(/\b(?:70|80|90)-х\b/i);
      }
      for (const pose of pack.poses) {
        totalPoses += 1;
        const meta = getIdeaPoseMeta(pose.id);
        const effConds = meta?.conditions?.length ? meta.conditions : pack.conditions || [];
        expect(effConds.length, pose.id).toBeLessThanOrEqual(4);
        for (const txt of [pose.name, meta?.coachTip || ""]) {
          expect(txt, pose.id).not.toMatch(/\(\s*[+-]\d+°\s*\)/);
          expect(txt, pose.id).not.toMatch(/\b(?:70|80|90)-х\b/i);
        }
      }
    }
    expect(totalPoses).toBe(115);

    const root = document.createElement("section");
    const screen = createIdeasScreen(root, {
      onOpenPack: vi.fn(),
      onQuickAddPack: vi.fn(),
      onShootPack: vi.fn(),
      onOpenSurprise: vi.fn()
    });
    screen.render(store.getState());
    expect(root.textContent || "").not.toContain("★ Signature");
    expect(qEl(root, ".ideas-surprise-spark")).toBeNull();
    expect(qEl(root, ".ideas-surprise-btn .pozy-squircle")).toBeTruthy();
    screen.cleanup();
  });

  it("AC-312: shows both CTAs in ideaPack, shoots without saving to myPacks, and uses .sheet--v13 + 3:4 in userPack", () => {
    setupWave2Dom();
    const pack = IDEA_PACKS[0];
    const cleanups = /** @type {Array<() => void>} */ ([]);
    const panel = document.createElement("div");
    renderIdeaPackSheet(
      panel,
      { packId: pack.id },
      makeSheetCtx(cleanups),
      /** @type {any} */ ({
        getState: store.getState,
        onAddIdeaPack: () => ({ ok: true, added: true }),
        onShootIdeaPack: vi.fn(),
        onShootUserPack: vi.fn(),
        onRemoveUserPack: vi.fn()
      }),
      vi.fn(() => true)
    );
    expect(qEl(panel, ".pack-sheet-save-btn")).toBeTruthy();
    expect(qEl(panel, ".pack-sheet-shoot-btn")).toBeTruthy();
    for (const fn of cleanups) fn();

    const addIdeaPack = vi.fn(() => ({ ok: /** @type {const} */ (true), added: true }));
    const startPoseQueue = vi.fn();
    const navigateTo = vi.fn();
    const handlers = createIdeasSheetHandlers({
      getState: store.getState,
      addIdeaPack,
      removeUserPack: vi.fn(),
      startPoseQueue,
      navigateTo,
      closeSheet: vi.fn()
    });
    handlers.handleShootIdeaPack(pack);
    expect(addIdeaPack).not.toHaveBeenCalled();
    expect(startPoseQueue).toHaveBeenCalledWith(
      pack.poses.map((p) => p.id),
      0
    );
    expect(navigateTo).toHaveBeenCalledWith("camera");

    store.addIdeaPack(pack);
    const userPack = store.getState().myPacks[0];
    const box = document.createElement("div");
    const sheet = createBottomSheetController({
      container: box,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    registerIdeasSheetViews(sheet, {
      getState: store.getState,
      onAddIdeaPack: () => ({ ok: true }),
      onShootIdeaPack: vi.fn(),
      onShootUserPack: vi.fn(),
      onRemoveUserPack: vi.fn()
    });
    sheet.open("userPack", { packId: userPack.id });
    expect(qEl(box, ".sheet")?.classList.contains("sheet--v13")).toBe(true);
    expect(readRel("styles/userPackSheet.css")).toMatch(
      /\.pack-preview-stage\s*\{[^}]*aspect-ratio:\s*3\s*\/\s*4/s
    );
    sheet.destroy();
  });

  it("AC-313: enforces 44px close hit target, live /32 rename counter, and 2-step delete confirm in poseOptions", () => {
    setupWave2Dom();
    expect(readRel("styles/posesSheets.css")).toMatch(/\.pose-opt-close::after\s*\{/s);
    const custom = makeWave2Pose({ id: "opt-c1", name: "Тест" });
    const deleteCustomPose = vi.fn(() => ({ ok: true }));
    const panel = document.createElement("div");
    renderPoseOptionsSheet(
      panel,
      custom.id,
      makeSheetCtx([]),
      /** @type {any} */ ({
        getState: () => ({ ...store.getState(), savedCalibrations: [custom] }),
        openCalibrationDraft: vi.fn(),
        renameCustomPose: vi.fn(() => ({ ok: true })),
        deleteCustomPose,
        onToast: vi.fn()
      })
    );
    qAll(panel, ".pose-opt-row")
      .find((r) => r.textContent?.includes("Переименовать"))
      ?.click();
    const input = /** @type {HTMLInputElement | null} */ (qEl(panel, ".pose-rename-input"));
    expect(qEl(panel, ".pose-rename-counter")?.textContent).toBe("4 / 32");
    if (input) {
      input.value = "Новая поза";
      fireEv(input, "input");
    }
    expect(qEl(panel, ".pose-rename-counter")?.textContent).toBe("10 / 32");
    qAll(panel, ".act-btn")
      .find((b) => b.textContent === "Отмена")
      ?.click();

    clickEl(panel, ".pose-opt-row.is-danger");
    expect(deleteCustomPose).not.toHaveBeenCalled();
    expect(qEl(panel, ".pose-delete-confirm")).toBeTruthy();
    clickEl(panel, ".pose-delete-confirm-yes");
    expect(deleteCustomPose).toHaveBeenCalledWith(custom.id);
  });

  it("AC-314: renders sticky series header with single Отмена, /32 save counter, and cleans up visualViewport", () => {
    setupWave2Dom();
    const vv = {
      height: 520,
      offsetTop: 0,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    };
    Object.defineProperty(window, "visualViewport", { value: vv, configurable: true });
    const root = document.createElement("section");
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });
    const unsub = store.subscribe((s) => screen.render(s));
    try {
      store.setSeriesMode(true);
      expect(qEl(root, "#poses-series-header")).toBeTruthy();
      expect(qAll(root, ".series-cancel-btn")).toHaveLength(1);
      expect(qEl(root, "#poses-series-header .series-cancel-btn")).toBeTruthy();

      store.toggleSeriesPose(store.getState().presets[0].id);
      clickEl(root, ".series-save-btn");
      expect(qEl(root, ".series-save-counter")?.textContent).toMatch(/\/\s*32/);
      expect(vv.addEventListener).toHaveBeenCalled();
    } finally {
      screen.cleanup();
      unsub();
    }
    expect(vv.removeEventListener).toHaveBeenCalled();
  });

  it("AC-315: cleans my-pack-stack artifacts, re-attaches bindMyPacksRowFade, and preserves 6 preset photoPositions", () => {
    setupWave2Dom();
    const css = readRel("styles/posesMyPacks.css");
    expect(css).not.toMatch(/\.my-pack-stack::(?:before|after)/);
    expect(css).toContain("overflow: clip");
    expect(typeof (/** @type {any} */ (myPacksShelf).bindMyPacksRowFade)).toBe("function");

    const host = document.createElement("div");
    const row = document.createElement("div");
    row.className = "my-packs-row";
    host.appendChild(row);
    const fade = /** @type {any} */ (myPacksShelf).bindMyPacksRowFade(host);
    fade.sync();
    fade.destroy();
    fade.sync();
    fade.destroy();

    const presets = buildInitialPresets();
    expect(presets).toHaveLength(6);
    for (const p of presets) {
      expect(typeof p.photoPosition === "string" && p.photoPosition.trim().length > 0, p.id).toBe(
        true
      );
    }
    expect(presets.find((p) => p.id === "closeup-portrait")?.framingLabel).toBe("Портрет");
  });

  it("AC-316: switches Share Target CTA to Перейти к обрезке for 1 photo, expands touch targets, and uses accept=image/*", () => {
    setupWave2Dom();
    const box = document.createElement("div");
    const sheet = createBottomSheetController({
      container: box,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    registerShareTargetSheetView(sheet, { onConfirmFiles: vi.fn(), onOpenUploadSheet: vi.fn() });
    const f1 = new Blob(["a"], { type: "image/jpeg" });
    const f2 = new Blob(["b"], { type: "image/png" });
    sheet.open("shareTarget", { files: [f1] });
    expect(qEl(box, "#share-btn-go")?.textContent).toBe("Перейти к обрезке");
    sheet.open("shareTarget", { files: [f1, f2] });
    clickEl(box, ".share-thumb-del");
    expect(qEl(box, "#share-btn-go")?.textContent).toBe("Перейти к обрезке");
    sheet.destroy();

    const impCss = readRel("styles/importSheets.css");
    expect(impCss).toMatch(/\.share-thumb-strip\s*\{[^}]*gap:\s*20px/s);
    expect(impCss).toMatch(/\.share-thumb-del::after\s*\{[^}]*inset:\s*-10px/s);

    expect(/** @type {any} */ (trackLogic).PHOTO_FILE_INPUT_ACCEPT).toBe("image/*");
    const upPanel = document.createElement("div");
    const upCleanups = /** @type {Array<() => void>} */ ([]);
    renderUploadPhotoSheet(
      upPanel,
      makeSheetCtx(upCleanups),
      /** @type {any} */ ({ getState: store.getState })
    );
    expect(/** @type {HTMLInputElement | null} */ (qEl(upPanel, "input"))?.accept).toBe("image/*");
    for (const fn of upCleanups) fn();
    expect(
      validatePhotoUploadEntry(new File(["<svg/>"], "a.svg", { type: "image/svg+xml" })).ok
    ).toBe(false);
  });

  it("AC-317: renders Share+Copy in poseQr, supports source=ideas (#idea=) for silhouette/face, and guards disposed state", async () => {
    setupWave2Dom();
    const silPack = IDEA_PACKS.find((p) => p.poses.some((x) => x.trackingMode === "silhouette"));
    const silPose = silPack?.poses.find((x) => x.trackingMode === "silhouette");
    expect(silPose).toBeTruthy();

    const box = document.createElement("div");
    const sheet = createBottomSheetController({
      container: box,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    const onToast = vi.fn();
    poseQrView.registerPoseQrSheetView(sheet, {
      getState: () => ({
        ...store.getState(),
        savedCalibrations: [makeWave2Pose({ id: silPose?.id || "x", name: "ЛОКАЛЬНАЯ КОЛЛИЗИЯ" })]
      }),
      getShareBaseUrl: () => "https://pozy.app/",
      onToast
    });
    sheet.open("poseQr", { poseId: silPose?.id, packId: silPack?.id, source: "ideas" });
    expect(qEl(box, ".pose-opt-info b")?.textContent).toBe(silPose?.name);
    expect(qEl(box, ".pose-qr-svg")).toBeTruthy();
    expect(qEl(box, ".pose-qr-share-btn")).toBeTruthy();
    expect(qEl(box, ".pose-qr-copy-btn")).toBeTruthy();

    /** @type {() => void} */
    let resolveClip = () => {};
    vi.stubGlobal("navigator", {
      clipboard: {
        writeText: vi.fn(
          () =>
            new Promise((r) => {
              resolveClip = () => r(undefined);
            })
        )
      }
    });
    clickEl(box, ".pose-qr-copy-btn");
    sheet.close(false);
    resolveClip();
    await Promise.resolve();
    await Promise.resolve();
    expect(onToast).not.toHaveBeenCalled();
    sheet.destroy();
  });

  it("AC-318: isolates compact 4-step Welcome and keeps sacred #34D399 out of all non-lock Wave 3 CSS", () => {
    expect(WELCOME_STEP_IDS).toHaveLength(4);
    const forbidden = [
      "styles/ideas.css",
      "styles/ideasSubscreen.css",
      "styles/ideasHeroShelves.css",
      "styles/ideasShelves.css",
      "styles/ideasSheets.css",
      "styles/userPackSheet.css",
      "styles/ideasPoseDetail.css",
      "styles/ideasPackGrid.css",
      "styles/ideasSurprise.css",
      "styles/ideasSurpriseFilters.css",
      "styles/ideasSurpriseDeck.css",
      "styles/ideasSurpriseCards.css",
      "styles/posesMyPacks.css",
      "styles/posesSeriesSave.css",
      "styles/posesSheets.css",
      "styles/importSheets.css",
      "styles/poseQrSheet.css",
      "styles/galleryCompare.css",
      "styles/galleryStage.css"
    ];
    for (const rel of forbidden) {
      const css = readRel(rel).replace(/\/\*[\s\S]*?\*\//g, "");
      expect(css, rel).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    }
  });
});
