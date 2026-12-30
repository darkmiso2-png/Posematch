/* global document, window, Blob, File */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { PUBLIC_SHARE_BASE_URL } from "../src/core/nativePlatformLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { buildPoseShareUrl } from "../src/core/poseQrCodec.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import * as clipboardService from "../src/services/clipboardService.js";
import {
  getShareBaseUrl,
  installNativeEntryListeners,
  resolveNativeColdStartEntry
} from "../src/services/nativeEntryService.js";
import { deleteCustomPose, getState, navigateTo, updateSettings } from "../src/state/store.js";
import { createAppSheetsWiring } from "../src/ui/appSheetsWiring.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { shareQrPose } from "../src/ui/poseQrShareHelper.js";
import { registerPoseQrSheetView } from "../src/ui/poseQrSheetView.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const nativeCap = (/** @type {Record<string, any>} */ Plugins) => ({
  isNativePlatform: () => true,
  getPlatform: () => "android",
  Plugins
});

afterEach(() => {
  setCapacitorGlobalForTest(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Step 3 nativeEntryService: share base URL, cold start & warm-start listeners", () => {
  it("getShareBaseUrl returns PUBLIC_SHARE_BASE_URL in native mode and preserves HTTP(S) in web", () => {
    setCapacitorGlobalForTest(nativeCap({}));
    expect(getShareBaseUrl("https://localhost/")).toBe(PUBLIC_SHARE_BASE_URL);
    expect(getShareBaseUrl("capacitor://localhost/index.html")).toBe(PUBLIC_SHARE_BASE_URL);

    setCapacitorGlobalForTest(null);
    expect(getShareBaseUrl("https://darkmiso2-png.github.io/Posematch/?lang=en")).toBe(
      "https://darkmiso2-png.github.io/Posematch/?lang=en"
    );
    expect(getShareBaseUrl("")).toBe(PUBLIC_SHARE_BASE_URL);
  });

  it("resolveNativeColdStartEntry handles web sync, noise/errors, deep link, timeout+late delivery & seq suppression", async () => {
    setCapacitorGlobalForTest(null);
    expect(await resolveNativeColdStartEntry({ timeoutMs: 50 })).toEqual({
      hasEntry: false,
      launchUrl: null,
      sharedPhotos: null,
      timedOut: false
    });

    setCapacitorGlobalForTest(
      nativeCap({
        App: { getLaunchUrl: vi.fn(async () => ({ url: "https://localhost/" })) },
        PozyShareIntent: {
          consumePendingSharedPhotos: vi.fn(async () => {
            throw new Error("plugin unavailable");
          })
        }
      })
    );
    expect(await resolveNativeColdStartEntry({ timeoutMs: 100 })).toEqual({
      hasEntry: false,
      launchUrl: null,
      sharedPhotos: null,
      timedOut: false
    });

    setCapacitorGlobalForTest(
      nativeCap({
        App: { getLaunchUrl: vi.fn(async () => ({ url: "pozy://open?pose=v1.abc123" })) },
        PozyShareIntent: {
          consumePendingSharedPhotos: vi.fn(async () => ({
            batchId: "",
            items: [],
            rejectedReason: null
          }))
        }
      })
    );
    expect(await resolveNativeColdStartEntry({ timeoutMs: 100 })).toEqual({
      hasEntry: true,
      launchUrl: "pozy://open?pose=v1.abc123",
      sharedPhotos: null,
      timedOut: false
    });

    // Timeout + late delivery suppressed if a newer warm-start deep link bumps sharedEntrySeq (still clears batch)
    const clearBatch = vi.fn(async () => ({ cleared: true }));
    const b64 = Buffer.from("photo-bytes").toString("base64");
    /** @type {(v: any) => void} */
    let resolveLate = () => {};
    const latePromise = new Promise((res) => (resolveLate = res));
    const onLateEntry = vi.fn();
    /** @type {Record<string, (ev: any) => void>} */
    const appListeners = {};

    setCapacitorGlobalForTest(
      nativeCap({
        App: {
          getLaunchUrl: vi.fn(async () => undefined),
          addListener: vi.fn(async (ev, cb) => {
            appListeners[ev] = cb;
            return { remove: vi.fn() };
          })
        },
        PozyShareIntent: {
          consumePendingSharedPhotos: vi.fn(() => latePromise),
          readSharedPhotoBase64: vi.fn(async () => ({ base64: b64, mime: "image/jpeg", size: 11 })),
          clearBatch
        }
      })
    );

    const cleanup = installNativeEntryListeners({
      onDeepLinkUrl: vi.fn(),
      onSharedPhotos: vi.fn()
    });
    const timed = await resolveNativeColdStartEntry({ timeoutMs: 20, onLateEntry });
    expect(timed).toEqual({ hasEntry: false, launchUrl: null, sharedPhotos: null, timedOut: true });

    appListeners.appUrlOpen?.({ url: "pozy://open#idea=sig-01" });
    resolveLate({
      batchId: "late-stale",
      items: [
        {
          path: "pozy_share_inbox/late-stale/1.jpg",
          mime: "image/jpeg",
          size: 11,
          name: "late.jpg"
        }
      ],
      rejectedReason: null
    });
    await new Promise((r) => setTimeout(r, 25));
    expect(onLateEntry).not.toHaveBeenCalled();
    expect(clearBatch).toHaveBeenCalledWith({ batchId: "late-stale" });
    cleanup();
  });

  it("installNativeEntryListeners filters noise URLs, delivers rejectedReason batches & removes async handles on early cleanup", async () => {
    setCapacitorGlobalForTest(null);
    expect(
      installNativeEntryListeners({ onDeepLinkUrl: vi.fn(), onSharedPhotos: vi.fn() })
    ).toBeTypeOf("function");

    /** @type {Record<string, (ev: any) => void>} */
    const appListeners = {};
    /** @type {Record<string, (ev: any) => void>} */
    const shareListeners = {};
    /** @type {Array<(h: { remove: () => void }) => void>} */
    const handleResolvers = [];
    const removed = vi.fn();
    const clearBatch = vi.fn(async () => ({ cleared: true }));

    setCapacitorGlobalForTest(
      nativeCap({
        App: {
          addListener: vi.fn((ev, cb) => {
            appListeners[ev] = cb;
            return new Promise((res) => handleResolvers.push(res));
          })
        },
        PozyShareIntent: {
          addListener: vi.fn((ev, cb) => {
            shareListeners[ev] = cb;
            return new Promise((res) => handleResolvers.push(res));
          }),
          consumePendingSharedPhotos: vi.fn(async () => ({
            batchId: "b-err",
            items: [],
            rejectedReason: "mime"
          })),
          clearBatch
        }
      })
    );

    const onBeforeDeliver = vi.fn();
    const onDeepLinkUrl = vi.fn();
    const onSharedPhotos = vi.fn();
    const cleanup = installNativeEntryListeners({ onBeforeDeliver, onDeepLinkUrl, onSharedPhotos });

    appListeners.appUrlOpen?.({ url: "https://darkmiso2-png.github.io/Posematch/" });
    expect(onBeforeDeliver).not.toHaveBeenCalled();
    expect(onDeepLinkUrl).not.toHaveBeenCalled();

    appListeners.appUrlOpen?.({ url: "pozy://open?idea=sig-01" });
    expect(onBeforeDeliver).toHaveBeenCalledTimes(1);
    expect(onDeepLinkUrl).toHaveBeenCalledWith("pozy://open?idea=sig-01");

    shareListeners.shareIntentReceived?.({});
    await new Promise((r) => setTimeout(r, 15));
    expect(onBeforeDeliver).toHaveBeenCalledTimes(2);
    expect(onSharedPhotos).toHaveBeenCalledWith({ files: [], rejectedReason: "mime" });
    expect(clearBatch).toHaveBeenCalledWith({ batchId: "b-err" });

    cleanup();
    for (const res of handleResolvers) res({ remove: removed });
    await Promise.resolve();
    await Promise.resolve();
    expect(removed).toHaveBeenCalledTimes(handleResolvers.length);

    appListeners.appUrlOpen?.({ url: "pozy://open#idea=sig-01" });
    expect(onDeepLinkUrl).toHaveBeenCalledTimes(1);
  });
});

describe("Step 3 poseQrSheetView, poseQrShareHelper & appSheetsWiring integration", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    navigateTo("camera");
    updateSettings({ mirrorRef: false });
  });

  afterEach(() => {
    for (const p of [...getState().savedCalibrations]) deleteCustomPose(p.id);
  });

  it("poseQrSheetView uses canonical PUBLIC_SHARE_BASE_URL in native mode", async () => {
    setCapacitorGlobalForTest(nativeCap({}));
    const copySpy = vi.spyOn(clipboardService, "copyTextSafe").mockResolvedValue(true);
    const sheetEl = document.createElement("div");
    const sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    registerPoseQrSheetView(sheet, { getState, onToast: vi.fn() });

    const ideaPoseId = IDEA_PACKS[0].poses[0].id;
    expect(sheet.open("poseQr", { poseId: ideaPoseId, source: "ideas" })).toBe(true);
    /** @type {HTMLButtonElement} */ (sheetEl.querySelector(".pose-qr-copy-btn")).click();
    await vi.waitFor(() => expect(copySpy).toHaveBeenCalledTimes(1));
    expect(copySpy.mock.calls[0][0]).toBe(`${PUBLIC_SHARE_BASE_URL}#idea=${ideaPoseId}`);
    sheet.destroy();
  });

  it("shareQrPose routes native PNG -> Share.share URL fallback -> copyText fallback and honors abort", async () => {
    const shareFile = vi
      .fn()
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, aborted: true })
      .mockResolvedValueOnce({ ok: false, error: "file share failed" });
    const shareUrlPlugin = vi
      .fn()
      .mockResolvedValueOnce({ activityType: "telegram" })
      .mockRejectedValueOnce(new Error("no share targets"));

    setCapacitorGlobalForTest(
      nativeCap({ PozyNativeMedia: { shareFile }, Share: { share: shareUrlPlugin } })
    );
    const blobFn = async () => new Blob(["png"], { type: "image/png" });
    const copyText = vi.fn(async () => true);
    const base = {
      shareUrl: `${PUBLIC_SHARE_BASE_URL}#idea=p1`,
      title: "Pose",
      text: "Check pose",
      copyText
    };

    expect(await shareQrPose({ ...base, renderPngBlob: blobFn })).toEqual({
      ok: true,
      method: "share-file"
    });
    expect(shareFile).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        filename: "pozy-pose-qr.png",
        mimeType: "image/png",
        url: base.shareUrl
      })
    );

    expect(await shareQrPose({ ...base, renderPngBlob: blobFn })).toEqual({
      ok: false,
      method: "aborted"
    });
    expect(shareUrlPlugin).not.toHaveBeenCalled();

    expect(await shareQrPose({ ...base, renderPngBlob: blobFn })).toEqual({
      ok: true,
      method: "share-url"
    });
    expect(shareUrlPlugin).toHaveBeenCalledWith({
      title: "Pose",
      text: "Check pose",
      url: base.shareUrl
    });

    expect(await shareQrPose(base)).toEqual({ ok: true, method: "copy" });
    expect(copyText).toHaveBeenCalledTimes(1);
  });

  it("appSheetsWiring handles incoming deep links without replaceState, routes shared photos & closes Pre-Crop", () => {
    const replaceState = vi.fn();
    Object.assign(window, { history: { replaceState } });

    const wiring = createAppSheetsWiring({
      sheetEl: document.createElement("div"),
      preCropEl: document.createElement("div"),
      mistLoader: null,
      onBeforeOpenSheet: vi.fn(),
      onToast: vi.fn()
    });

    const ideaPoseId = IDEA_PACKS[0].poses[0].id;
    expect(
      wiring.handleIncomingDeepLinkUrl(`${PUBLIC_SHARE_BASE_URL}#idea=${ideaPoseId}`)
    ).toMatchObject({ handled: true, ok: true, poseId: ideaPoseId });
    expect(getState().currentScreen).toBe("ideas");
    expect(wiring.bottomSheet?.getKind()).toBe("ideaPoseDetail");
    expect(replaceState).not.toHaveBeenCalled();

    const skel = createDefaultSkeleton();
    const qrUrl = buildPoseShareUrl(
      {
        id: "src-qr",
        name: "Из ссылки",
        source: "custom",
        category: "fullbody",
        framing: "full",
        framingLabel: "В полный рост",
        favorite: false,
        isCustom: true,
        imageDataUrl: "",
        aspect: 0.75,
        landmarks: skel,
        autoLandmarks: skel,
        autoDetected: true,
        createdAt: 100
      },
      PUBLIC_SHARE_BASE_URL
    );
    expect(wiring.handleIncomingDeepLinkUrl(qrUrl)).toMatchObject({ handled: true, ok: true });
    expect(replaceState).not.toHaveBeenCalled();

    const sharedFile = new File(["img"], "shared.jpg", { type: "image/jpeg" });
    expect(wiring.handleNativeSharedPhotos({ files: [sharedFile], rejectedReason: null })).toBe(
      true
    );
    expect(getState().currentScreen).toBe("hub");
    expect(wiring.bottomSheet?.getKind()).toBe("shareTarget");

    expect(wiring.handleNativeSharedPhotos({ files: [], rejectedReason: "size" })).toBe(true);
    expect(wiring.bottomSheet?.getKind()).toBe("shareTarget");

    wiring.bottomSheet?.close(false);
    void wiring.importFlow?.openPreCrop({
      img: /** @type {any} */ ({ naturalWidth: 300, naturalHeight: 400 }),
      dataUrl: "data:image/jpeg;base64,AA==",
      aspect: 0.75
    });
    expect(wiring.importFlow?.isPreCropOpen()).toBe(true);
    wiring.importFlow?.closePreCrop(false);
    expect(wiring.importFlow?.isPreCropOpen()).toBe(false);
    expect(wiring.bottomSheet?.isOpen()).toBe(false);

    wiring.importFlow?.cleanup();
    wiring.bottomSheet?.destroy();
  });
});

describe("Step 3 PozyShareIntentPlugin.kt static contract & security invariants", () => {
  it("enforces activeBatchId, history flag guard, clipData, warm newIntent, canonicalPath, EXIF & bitmap recycle", () => {
    const src = readFileSync(
      resolve(ROOT, "android/app/src/main/java/app/pozy/posematch/PozyShareIntentPlugin.kt"),
      "utf8"
    );
    for (const token of [
      '@CapacitorPlugin(name = "PozyShareIntent")',
      "fun getActiveBatchId(): String?",
      "FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY",
      "intent.clipData",
      "override fun load()",
      "override fun handleOnNewIntent(intent: Intent)",
      "canonicalPath",
      "inJustDecodeBounds = true",
      "ExifInterface",
      ".recycle()",
      "fun consumePendingSharedPhotos(call: PluginCall)",
      "fun readSharedPhotoBase64(call: PluginCall)",
      "fun clearBatch(call: PluginCall)",
      "fun isActiveBatchId(batchId: String?): Boolean",
      "ConcurrentHashMap.newKeySet()",
      "MAX_INSPECTED_URIS",
      "isSelfProviderUri",
      "substringAfterLast('@')",
      "RejectedExecutionException",
      "(srcW / sampleSize) > MAX_DIMENSION_PX"
    ]) {
      expect(src, token).toContain(token);
    }
    expect(src).not.toMatch(/READ_MEDIA_IMAGES|WRITE_EXTERNAL_STORAGE|READ_EXTERNAL_STORAGE/);
  });
});
