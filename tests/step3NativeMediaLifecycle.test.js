/* global Blob, document, window */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioFxV13 from "../src/services/audioFxV13.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import { Haptics, setNativeHapticsProvider } from "../src/services/hapticsService.js";
import * as hapticsBridge from "../src/services/nativeHapticsBridge.js";
import * as mediaBridge from "../src/services/nativeMediaBridge.js";
import { installAppLifecycleListeners } from "../src/ui/appLifecycleWiring.js";
import { createAppWelcomeWiring } from "../src/ui/appWelcomeWiring.js";
import { createDeepEveningMistLoader } from "../src/ui/mistLoader.js";
import { installNativeAppLifecycleAndBack } from "../src/ui/nativeBackHandler.js";
import { buildCameraScreenApi } from "../src/ui/screens/cameraScreenHudProxy.js";
import { createGalleryDownloadManager } from "../src/ui/screens/galleryDownloadManager.js";
import { bindGalleryActionButtons } from "../src/ui/screens/galleryShareAction.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
const setAndroid = (/** @type {Record<string, unknown>} */ Plugins = {}) =>
  setCapacitorGlobalForTest({
    isNativePlatform: () => true,
    getPlatform: () => "android",
    Plugins
  });
const makeNoopMap = (/** @type {string} */ csv, /** @type {() => void} */ fn) =>
  Object.fromEntries(csv.split(",").map((k) => [k, fn]));
const makeQueue = () => {
  /** @type {Array<(v: any) => void>} */
  const q = [];
  return {
    fn: vi.fn(() => new Promise((r) => q.push(r))),
    settle: async (/** @type {any} */ v) => {
      q.shift()?.(v);
      await flush();
    }
  };
};

/** @param {any} node @param {string} action @returns {HTMLButtonElement | null} */
function findByAction(node, action) {
  if (!node) return null;
  if (node.dataset?.action === action) return node;
  for (const ch of node.children || []) {
    const hit = findByAction(ch, action);
    if (hit) return hit;
  }
  return null;
}

afterEach(() => {
  setCapacitorGlobalForTest(undefined);
  setNativeHapticsProvider(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Step 3 Native Haptics & Media Bridge", () => {
  it("installs Haptics safely, catches sync/async errors, and restores web mode", async () => {
    setCapacitorGlobalForTest(null);
    expect(hapticsBridge.installNativeHapticsBridge()).toBe(false);
    setAndroid({});
    expect(hapticsBridge.installNativeHapticsBridge()).toBe(false);

    const impact = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("sync");
      })
      .mockRejectedValueOnce(new Error("async"))
      .mockResolvedValueOnce(undefined);
    const selectionChanged = vi.fn().mockRejectedValueOnce(new Error("sel"));
    setAndroid({ Haptics: { impact, selectionChanged } });

    expect(hapticsBridge.installNativeHapticsBridge()).toBe(true);
    Haptics.tick();
    Haptics.tap();
    Haptics.focusLock();
    Haptics.shutter();
    await flush();
    expect(selectionChanged).toHaveBeenCalledTimes(1);
    expect(impact.mock.calls.map((c) => c[0].style)).toEqual(["LIGHT", "MEDIUM", "HEAVY"]);

    hapticsBridge.uninstallNativeHapticsBridge();
    impact.mockClear();
    Haptics.tap();
    expect(impact).not.toHaveBeenCalled();
  });

  it("handles saveShotToGallery, shareShotNative, exportPosesJsonNative, cleanup & purge", async () => {
    const pm = {
      saveToGallery: vi
        .fn()
        .mockResolvedValueOnce({ ok: false, aborted: true })
        .mockResolvedValueOnce({ ok: true, storage: "gallery", uri: "content://m/1" }),
      shareFile: vi
        .fn()
        .mockResolvedValueOnce({ ok: true })
        .mockResolvedValueOnce({ ok: false, aborted: true })
        .mockRejectedValueOnce(new Error("boom")),
      exportJsonFile: vi.fn().mockResolvedValueOnce({ ok: true }),
      deleteCachedShot: vi.fn().mockRejectedValueOnce(new Error("del")),
      purgeShotCache: vi
        .fn()
        .mockResolvedValueOnce({ deletedCount: 4 })
        .mockRejectedValueOnce(new Error("purge"))
    };
    setAndroid({ PozyNativeMedia: pm });

    const r1 = await mediaBridge.saveShotToGallery(
      { nativeFilePath: "pozy_shots/s1.jpg" },
      "s1.jpg"
    );
    const r2 = await mediaBridge.saveShotToGallery(
      { nativeFilePath: "../evil.jpg", imageDataUrl: "data:image/jpeg;base64,AQID" },
      "s2.jpg"
    );
    expect([r1, r2.ok]).toEqual([{ ok: false, aborted: true }, true]);
    expect(pm.saveToGallery.mock.calls[1][0]).toEqual({
      base64Data: "AQID",
      filename: "s2.jpg",
      mimeType: "image/jpeg"
    });
    expect([
      await mediaBridge.shareShotNative({ nativeFilePath: "pozy_shots/s1.jpg" }, "s1.jpg", "P"),
      await mediaBridge.shareShotNative(
        { imageBlob: new Blob(["x"], { type: "image/jpeg" }) },
        "x.jpg"
      ),
      await mediaBridge.shareShotNative({ nativeFilePath: "pozy_shots/s1.jpg" }, "s1.jpg")
    ]).toEqual([
      { ok: true, method: "share" },
      { ok: false, method: "aborted" },
      { ok: false, method: "error" }
    ]);
    expect(await mediaBridge.exportPosesJsonNative("[]", "pozy.json", "Poses")).toEqual({
      ok: true,
      method: "native"
    });
    expect(pm.exportJsonFile).toHaveBeenCalledWith({
      jsonText: "[]",
      filename: "pozy.json",
      title: "Poses"
    });

    mediaBridge.cleanupNativeShotFile("../escape.jpg");
    expect(pm.deleteCachedShot).not.toHaveBeenCalled();
    mediaBridge.cleanupNativeShotFile("pozy_shots/old.jpg");
    await flush();
    expect(pm.deleteCachedShot).toHaveBeenCalledWith({ filePath: "pozy_shots/old.jpg" });
    expect([
      await mediaBridge.purgeNativeShotCache(),
      await mediaBridge.purgeNativeShotCache()
    ]).toEqual([{ deletedCount: 4 }, { deletedCount: 0 }]);

    setCapacitorGlobalForTest(null);
    expect([
      await mediaBridge.purgeNativeShotCache(),
      await mediaBridge.exportPosesJsonNative("[]", "p.json")
    ]).toEqual([{ deletedCount: 0 }, { ok: false, method: "error" }]);
  });
});

describe("Step 3 Gallery Download/Share & Settings Native Export", () => {
  it("keeps strictly 5 onToast?.( in galleryShareAction.js and guards async native save", async () => {
    const src = fs.readFileSync(path.join(ROOT, "src/ui/screens/galleryShareAction.js"), "utf8");
    expect((src.match(/onToast\?\.\(/g) || []).length).toBe(5);

    installPosesMinimalDom();
    setAndroid({ PozyNativeMedia: { saveToGallery: vi.fn().mockResolvedValue({ ok: true }) } });
    /** @type {any} */
    const shot = { id: "sh1", score: 90, createdAt: 1, nativeFilePath: "pozy_shots/s.jpg" };
    const pending = createGalleryDownloadManager().saveShot(shot, "Pose");
    expect(pending).toBeInstanceOf(Promise);
    expect(await pending).toEqual({ ok: true });

    const [btnDownload, btnShare, btnDelete] = [0, 1, 2].map(
      () => /** @type {HTMLButtonElement} */ (document.createElement("button"))
    );
    const onToast = vi.fn();
    const errSpy = vi.spyOn(audioFxV13, "playErrorThud").mockImplementation(() => {});
    const dropletSpy = vi.spyOn(AudioFX, "opticalDroplet").mockImplementation(() => {});
    const q = makeQueue();
    let active = true;
    const bindings = bindGalleryActionButtons(
      { btnDownload, btnShare, btnDelete },
      {
        getCurrentShot: () => shot,
        getCurrentTitle: () => "Pose",
        isScreenActive: () => active,
        saveShot: q.fn,
        requestDelete: vi.fn(),
        onToast
      }
    );
    btnDownload.click();
    btnDownload.click();
    expect(q.fn).toHaveBeenCalledTimes(1);
    await q.settle({ ok: false, aborted: true });
    expect([onToast.mock.calls.length, errSpy.mock.calls.length]).toEqual([0, 0]);
    btnDownload.click();
    await q.settle({ ok: true });
    expect([dropletSpy.mock.calls[0]?.[0], onToast.mock.calls.length]).toEqual([true, 1]);
    onToast.mockClear();
    btnDownload.click();
    active = false;
    bindings.reset();
    await q.settle({ ok: true });
    expect(onToast).not.toHaveBeenCalled();
  });

  it("handles settingsScreen native SAF export ok/abort/error, cleanup vs destroy & dialog API", async () => {
    installPosesMinimalDom();
    const dropletSpy = vi.spyOn(AudioFX, "opticalDroplet").mockImplementation(() => {});
    const tickSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    const q = makeQueue();
    setAndroid({ PozyNativeMedia: { exportJsonFile: q.fn } });
    const root = document.createElement("section");
    const [onExportPoses, onToast, noop] = [vi.fn(), vi.fn(), vi.fn()];
    const screen = createSettingsScreen(
      root,
      /** @type {any} */ ({
        ...makeNoopMap("onOpenPrivacySheet,onOpenLangSheet,onImportPoses", noop),
        onExportPoses,
        onToast
      })
    );
    const dlgStates = [screen.isDialogOpen()];
    findByAction(root, "reset-sw-cache")?.click();
    dlgStates.push(screen.isDialogOpen());
    screen.closeDialog();
    dlgStates.push(screen.isDialogOpen());
    expect(dlgStates).toEqual([false, true, false]);

    const exportBtn = findByAction(root, "export-poses");
    exportBtn?.click();
    exportBtn?.click();
    expect(q.fn).toHaveBeenCalledTimes(1);
    screen.cleanup();
    await q.settle({ ok: true });
    expect([dropletSpy.mock.calls[0]?.[0], tickSpy.mock.calls.length > 0]).toEqual([true, true]);
    expect(onToast).toHaveBeenCalledWith("Коллекция сохранена в файл", { star: true });
    expect(onExportPoses).not.toHaveBeenCalled();
    onToast.mockClear();
    exportBtn?.click();
    await q.settle({ ok: false, aborted: true });
    expect([onToast.mock.calls.length, onExportPoses.mock.calls.length]).toEqual([0, 0]);
    exportBtn?.click();
    await q.settle({ ok: false, error: "io" });
    expect(onExportPoses).toHaveBeenCalledWith(false);
    onExportPoses.mockClear();
    onToast.mockClear();
    exportBtn?.click();
    screen.destroy();
    await q.settle({ ok: true });
    expect([onToast.mock.calls.length, onExportPoses.mock.calls.length]).toEqual([0, 0]);
  });
});

describe("Step 3 Back Handler, Helpers, Lifecycle & PozyNativeMediaPlugin.kt", () => {
  it("exposes back helpers and dispatches all 11 back levels + appLifecycle onTeardown", async () => {
    installPosesMinimalDom();
    const [closeMore, closeDock, noop] = [vi.fn(), vi.fn(), vi.fn()];
    const stub = { cleanup: noop, destroy: noop, hide: noop, reset: noop };
    const hudApi = buildCameraScreenApi(
      /** @type {any} */ ({
        viewport: { video: {}, overlayCanvas: {}, flashEl: {}, viewportBox: { dataset: {} } },
        bottom: { btnShutter: { setAttribute: noop } },
        denied: { mascot: { update: noop } },
        dock: { isOpen: () => true, close: closeDock, cleanup: noop },
        topControls: {},
        moreMenu: { isOpen: () => true, close: closeMore, destroy: noop },
        refPip: stub,
        soloTipsHint: stub,
        photoOverlay: { ...stub, hasActivePhoto: () => false, hasGhostCutout: () => false },
        waveB: { ...stub, guides: {}, seriesBar: {}, captureFx: { isFocusMode: () => false } },
        screenActions: stub
      })
    );
    expect(hudApi.isMoreMenuOpen()).toBe(true);
    hudApi.closeMoreMenu();
    hudApi.closeDock();
    expect([closeMore.mock.calls.length, closeDock.mock.calls.length]).toEqual([1, 1]);

    const mist = createDeepEveningMistLoader(document.createElement("div"), {
      playAppearSound: () => true,
      playReadySound: () => true
    });
    const onCancel = vi.fn();
    mist.start({ mode: "photo", onCancel });
    expect([mist.isCancellable?.(), mist.cancelActive?.()]).toEqual([true, true]);
    expect(onCancel).toHaveBeenCalledTimes(1);
    mist.destroy();

    const wiring = createAppWelcomeWiring(
      /** @type {any} */ ({
        welcomeRoot: document.createElement("div"),
        screens: {},
        getState: () => ({ currentScreen: "camera", settings: { lang: "RU" } }),
        ...makeNoopMap("navigateTo,updateSettings,onActivateCamera,onResumeSettings", noop)
      })
    );
    wiring.openReplay();
    expect([wiring.hasPrevStep(), wiring.exitFromBack()]).toEqual([false, true]);
    wiring.destroy();

    /** @type {Record<string, (ev?: any) => void>} */
    const listeners = {};
    const [exitApp, remove] = [vi.fn(), vi.fn()];
    setAndroid({
      App: {
        addListener: vi.fn((ev, cb) => ((listeners[ev] = cb), Promise.resolve({ remove }))),
        exitApp
      }
    });

    let now = 1000;
    /** @type {Record<string, any>} */
    const st = { screen: "camera", series: false };
    const calls = Object.fromEntries(
      "closeSettingsDialog,cancelMist,welcomeGoBack,welcomeExit,closePreCrop,closeSheet,closeCameraMore,closeCameraDock,exitCameraFocusMode,closeIdeasShelf,exitSeriesMode,exitCalibration,navigateTo,onToast,onBeforeExit"
        .split(",")
        .map((k) => [k, vi.fn()])
    );
    const flagGetters = Object.fromEntries(
      "isSettingsDialogOpen:dlg,isMistActive:mist,isMistCancellable:mistCancel,isWelcomeOpen:welcome,welcomeHasPrevStep:wPrev,isPreCropOpen:preCrop,isSheetOpen:sheet,isCameraMoreOpen:more,isCameraDockOpen:dock,isCameraFocusMode:focus,isIdeasShelfOpen:shelf"
        .split(",")
        .map((p) => {
          const [fn, key] = p.split(":");
          return [fn, () => Boolean(st[key])];
        })
    );
    const cleanup = installNativeAppLifecycleAndBack({
      getState: () =>
        /** @type {any} */ ({
          currentScreen: st.screen,
          seriesMode: st.series,
          settings: { lang: "RU" }
        }),
      ...flagGetters,
      now: () => now,
      ...calls
    });
    await flush();

    /** @type {Record<string, Record<string, any>>} */
    const levels = {
      closeSettingsDialog: { dlg: true },
      cancelMist: { mist: true, mistCancel: true },
      welcomeGoBack: { welcome: true, wPrev: true },
      welcomeExit: { welcome: true },
      closePreCrop: { preCrop: true },
      closeSheet: { sheet: true },
      closeCameraMore: { more: true },
      closeCameraDock: { dock: true },
      exitCameraFocusMode: { focus: true },
      closeIdeasShelf: { screen: "ideas", shelf: true },
      exitSeriesMode: { screen: "hub", series: true },
      exitCalibration: { screen: "calibration" },
      navigateTo: { screen: "gallery" }
    };
    for (const [key, patch] of Object.entries(levels)) {
      for (const k of Object.keys(st)) delete st[k];
      Object.assign(st, { screen: "camera", series: false }, patch);
      listeners.backButton?.();
      expect(calls[key]).toHaveBeenCalled();
    }

    Object.assign(st, { screen: "camera", series: false });
    listeners.backButton?.();
    expect(calls.onToast).toHaveBeenCalledWith("Нажми «Назад» ещё раз, чтобы выйти");
    now = 2500;
    listeners.backButton?.();
    expect([calls.onBeforeExit.mock.calls.length, exitApp.mock.calls.length]).toEqual([1, 1]);

    /** @type {Record<string, Array<() => void>>} */
    const winHandlers = {};
    vi.stubGlobal("window", {
      ...window,
      addEventListener: (/** @type {string} */ ev, /** @type {() => void} */ fn) =>
        (winHandlers[ev] ||= []).push(fn)
    });
    installAppLifecycleListeners(
      /** @type {any} */ ({
        getState: () => ({ currentScreen: "camera" }),
        isWelcomeOpen: () => false,
        ...makeNoopMap(
          "pauseWelcome,destroyWelcome,hideMistImmediate,activateCamera,deactivateCamera,cleanupImportFlow,disposeFaceImageLandmarker,clearShots,clearCutoutMemoryCache,clearGhostSilhouetteCache",
          noop
        ),
        onTeardown: cleanup
      })
    );
    winHandlers.beforeunload?.[0]?.();
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it("enforces static security & API invariants on PozyNativeMediaPlugin.kt", () => {
    const kt = fs.readFileSync(
      path.join(ROOT, "android/app/src/main/java/app/pozy/posematch/PozyNativeMediaPlugin.kt"),
      "utf8"
    );
    const tokens =
      'package app.pozy.posematch|@CapacitorPlugin(name = "PozyNativeMedia")|canonicalPath|Intent.ACTION_CREATE_DOCUMENT|Intent.CATEGORY_OPENABLE|Activity.RESULT_CANCELED|@ActivityCallback|AtomicBoolean|MediaStore.Images.Media.EXTERNAL_CONTENT_URI|Environment.DIRECTORY_DCIM|IS_PENDING|FileProvider.getUriForFile|ClipData.newRawUri|FLAG_GRANT_READ_URI_PERMISSION|Intent.createChooser|PozyShareIntentPlugin.getActiveBatchId()|PozyShareIntentPlugin.isActiveBatchId|sessionStartMs|ALLOWED_IMAGE_MIMES|RejectedExecutionException|DocumentsContract.deleteDocument|SAF_STALE_TIMEOUT_MS'.split(
        "|"
      );
    for (const token of tokens) expect(kt).toContain(token);
    expect(kt).not.toMatch(/WRITE_EXTERNAL_STORAGE|READ_EXTERNAL_STORAGE|READ_MEDIA_IMAGES/);
  });
});
