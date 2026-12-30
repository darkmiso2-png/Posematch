/* global Blob */
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveNativeBackAction } from "../src/core/nativePlatformLogic.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import { shareQrPose } from "../src/ui/poseQrShareHelper.js";
import { shareGalleryShot } from "../src/ui/screens/galleryShareAction.js";
import * as settingsDataHelpers from "../src/ui/screens/settingsDataHelpers.js";
import { importOptional } from "./wave2AuditTestHelpers.js";

afterEach(() => {
  setCapacitorGlobalForTest(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Step 3 Android Capacitor Shell — Frozen Acceptance Cases (AC-610..AC-614)", () => {
  it("AC-610: saveShotToGallery uses nativeFilePath directly, chunks Blobs > 16384B, and handles plugin failure", async () => {
    const mod = await importOptional("../src/services/nativeMediaBridge.js");
    expect(mod?.saveShotToGallery).toBeTypeOf("function");

    const saveToGallery = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, storage: "gallery", uri: "content://media/1" })
      .mockResolvedValueOnce({ ok: true, storage: "gallery", uri: "content://media/2" })
      .mockRejectedValueOnce(new Error("disk full"));

    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: { PozyNativeMedia: { saveToGallery } }
    });

    const resPath = await mod.saveShotToGallery(
      { id: "s1", nativeFilePath: "pozy_shots/s1.jpg", imageBlob: null, imageUrl: "" },
      "pozy.jpg"
    );
    expect(resPath.ok).toBe(true);
    expect(saveToGallery).toHaveBeenNthCalledWith(1, {
      filePath: "pozy_shots/s1.jpg",
      filename: "pozy.jpg",
      mimeType: "image/jpeg"
    });

    const big = new Uint8Array(20_000);
    big.fill(65);
    const resBlob = await mod.saveShotToGallery(
      { id: "s2", imageBlob: new Blob([big], { type: "image/jpeg" }), imageUrl: "" },
      "pozy-big.jpg"
    );
    expect(resBlob.ok).toBe(true);
    const call2 = saveToGallery.mock.calls[1][0];
    expect(call2.filename).toBe("pozy-big.jpg");
    expect(typeof call2.base64Data).toBe("string");
    expect(call2.base64Data.length).toBeGreaterThan(20_000);

    const resErr = await mod.saveShotToGallery(
      { id: "s3", nativeFilePath: "pozy_shots/s3.jpg", imageBlob: null, imageUrl: "" },
      "pozy-err.jpg"
    );
    expect(resErr.ok).toBe(false);
  });

  it("AC-611: shareGalleryShot and shareQrPose use PozyNativeMedia.shareFile with honest abort and async fallback", async () => {
    const shareFile = vi
      .fn()
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, aborted: true })
      .mockResolvedValueOnce({ ok: false, error: "chooser failed" })
      .mockResolvedValueOnce({ ok: false, error: "chooser failed" })
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: "qr share failed" });

    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: { PozyNativeMedia: { shareFile } }
    });

    const shot = /** @type {any} */ ({
      id: "sh1",
      referenceName: "Pose",
      nativeFilePath: "pozy_shots/sh1.jpg",
      imageBlob: new Blob(["abc"], { type: "image/jpeg" })
    });
    const onToast = vi.fn();

    const rOk = await shareGalleryShot(shot, {
      resolveBlob: async () => shot.imageBlob,
      onDownloadFallback: () => true,
      onToast,
      isActive: () => true
    });
    expect(rOk).toEqual({ ok: true, method: "share" });

    const rAbort = await shareGalleryShot(shot, {
      resolveBlob: async () => shot.imageBlob,
      onDownloadFallback: vi.fn(() => true),
      onToast,
      isActive: () => true
    });
    expect(rAbort).toEqual({ ok: false, method: "aborted" });
    expect(onToast).not.toHaveBeenCalled();

    const rAsyncFalse = await shareGalleryShot(shot, {
      resolveBlob: async () => shot.imageBlob,
      onDownloadFallback: /** @type {any} */ (async () => false),
      onToast,
      isActive: () => true
    });
    expect(rAsyncFalse).toEqual({ ok: false, method: "error" });

    onToast.mockClear();
    const rSafAbort = await shareGalleryShot(shot, {
      resolveBlob: async () => shot.imageBlob,
      onDownloadFallback: /** @type {any} */ (async () => ({ ok: false, aborted: true })),
      onToast,
      isActive: () => true
    });
    expect(rSafAbort).toEqual({ ok: false, method: "aborted" });
    expect(onToast).not.toHaveBeenCalled();

    const qrOk = await shareQrPose({
      shareUrl: "https://darkmiso2-png.github.io/Posematch/#idea=p1",
      title: "Pose 1",
      text: "Try this pose",
      renderPngBlob: async () => new Blob(["png"], { type: "image/png" })
    });
    expect(qrOk).toEqual({ ok: true, method: "share-file" });
    expect(shareFile).toHaveBeenNthCalledWith(
      5,
      expect.objectContaining({
        title: "Pose 1",
        text: "Try this pose",
        url: "https://darkmiso2-png.github.io/Posematch/#idea=p1"
      })
    );

    const copyText = vi.fn(async () => true);
    const qrFallback = await shareQrPose({
      shareUrl: "https://darkmiso2-png.github.io/Posematch/#idea=p1",
      title: "Pose 1",
      text: "Try this pose",
      renderPngBlob: async () => new Blob(["png"], { type: "image/png" }),
      copyText
    });
    expect(qrFallback).toEqual({ ok: true, method: "copy" });
    expect(copyText).toHaveBeenCalledTimes(1);
  });

  it("AC-612: exportPosesJsonWithNativeBridge routes native exports through SAF exportJsonFile and preserves web export", async () => {
    const fn = /** @type {any} */ (settingsDataHelpers).exportPosesJsonWithNativeBridge;
    expect(fn).toBeTypeOf("function");

    const exportJsonFile = vi
      .fn()
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, aborted: true })
      .mockResolvedValueOnce({ ok: false, error: "io error" });

    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: { PozyNativeMedia: { exportJsonFile } }
    });

    expect(await fn([])).toEqual({ ok: true, method: "native" });
    expect(exportJsonFile.mock.calls[0][0].filename).toMatch(/\.json$/);
    expect(await fn([])).toEqual({ ok: false, method: "aborted" });
    expect(await fn([])).toEqual({ ok: false, method: "error" });

    setCapacitorGlobalForTest(null);
    const click = vi.fn();
    vi.stubGlobal("document", {
      createElement: () => ({ click, remove: vi.fn(), href: "", download: "", rel: "" }),
      body: { appendChild: vi.fn() }
    });
    vi.spyOn(globalThis.URL, "createObjectURL").mockReturnValue("blob:json");
    vi.spyOn(globalThis.URL, "revokeObjectURL").mockImplementation(() => {});
    const webRes = await fn([]);
    expect(webRes).toEqual({ ok: true, method: "web" });
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("AC-613: resolveNativeBackAction enforces full 11-level unwind order and 2000ms double-back on camera", () => {
    expect(
      resolveNativeBackAction({ currentScreen: "settings", settingsDialogOpen: true }).action
    ).toBe("close_settings_dialog");
    expect(
      resolveNativeBackAction({ currentScreen: "camera", mistActive: true, mistCancellable: true })
        .action
    ).toBe("cancel_mist");
    expect(
      resolveNativeBackAction({ currentScreen: "camera", mistActive: true, mistCancellable: false })
        .action
    ).toBe("swallow_mist");
    expect(
      resolveNativeBackAction({
        currentScreen: "camera",
        welcomeOpen: true,
        welcomeHasPrevStep: true
      }).action
    ).toBe("welcome_prev");
    expect(
      resolveNativeBackAction({
        currentScreen: "camera",
        welcomeOpen: true,
        welcomeHasPrevStep: false
      }).action
    ).toBe("welcome_close");
    expect(resolveNativeBackAction({ currentScreen: "hub", preCropOpen: true }).action).toBe(
      "close_precrop"
    );
    expect(resolveNativeBackAction({ currentScreen: "ideas", sheetOpen: true }).action).toBe(
      "close_sheet"
    );
    expect(resolveNativeBackAction({ currentScreen: "camera", cameraMoreOpen: true }).action).toBe(
      "close_camera_more"
    );
    expect(resolveNativeBackAction({ currentScreen: "camera", cameraDockOpen: true }).action).toBe(
      "close_camera_dock"
    );
    expect(resolveNativeBackAction({ currentScreen: "camera", cameraFocusMode: true }).action).toBe(
      "exit_focus_mode"
    );
    expect(resolveNativeBackAction({ currentScreen: "ideas", ideasShelfOpen: true }).action).toBe(
      "close_ideas_shelf"
    );
    expect(resolveNativeBackAction({ currentScreen: "hub", posesSeriesMode: true }).action).toBe(
      "exit_series_mode"
    );
    expect(resolveNativeBackAction({ currentScreen: "calibration" }).action).toBe(
      "exit_calibration"
    );
    expect(resolveNativeBackAction({ currentScreen: "gallery" }).action).toBe("go_camera");

    const first = resolveNativeBackAction({
      currentScreen: "camera",
      nowMs: 1000,
      lastRootBackMs: 0
    });
    expect(first).toEqual({ action: "toast_exit_confirm", nextRootBackMs: 1000 });
    expect(
      resolveNativeBackAction({ currentScreen: "camera", nowMs: 2500, lastRootBackMs: 1000 }).action
    ).toBe("exit_app");
    expect(
      resolveNativeBackAction({ currentScreen: "camera", nowMs: 3500, lastRootBackMs: 1000 }).action
    ).toBe("toast_exit_confirm");
  });

  it("AC-614: installNativeAppLifecycleAndBack handles appStateChange and removes async listener handles if cleaned up early", async () => {
    const mod = await importOptional("../src/ui/nativeBackHandler.js");
    expect(mod?.installNativeAppLifecycleAndBack).toBeTypeOf("function");

    /** @type {Record<string, (ev: any) => void>} */
    const listeners = {};
    /** @type {Array<(h: { remove: () => void }) => void>} */
    const deferredResolvers = [];
    const removed = vi.fn();

    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {
        App: {
          addListener: vi.fn((event, cb) => {
            listeners[event] = cb;
            return new Promise((res) => deferredResolvers.push(res));
          }),
          exitApp: vi.fn()
        }
      }
    });

    const pauseWelcome = vi.fn();
    const hideMistImmediate = vi.fn();
    const deactivateCamera = vi.fn();
    const activateCamera = vi.fn();
    let welcomeOpen = false;

    const cleanup = mod.installNativeAppLifecycleAndBack({
      getState: () => ({ currentScreen: "camera", seriesMode: false, settings: { lang: "RU" } }),
      isWelcomeOpen: () => welcomeOpen,
      isDocumentHidden: () => false,
      pauseWelcome,
      hideMistImmediate,
      deactivateCamera,
      activateCamera
    });

    listeners.appStateChange?.({ isActive: false });
    expect(pauseWelcome).toHaveBeenCalledTimes(1);
    expect(hideMistImmediate).toHaveBeenCalledTimes(1);
    expect(deactivateCamera).toHaveBeenCalledTimes(1);

    listeners.appStateChange?.({ isActive: true });
    expect(activateCamera).toHaveBeenCalledTimes(1);

    welcomeOpen = true;
    listeners.appStateChange?.({ isActive: true });
    expect(activateCamera).toHaveBeenCalledTimes(1);

    cleanup();
    for (const res of deferredResolvers) res({ remove: removed });
    await Promise.resolve();
    await Promise.resolve();
    expect(removed).toHaveBeenCalledTimes(deferredResolvers.length);
  });
});
