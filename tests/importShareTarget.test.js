/* global document, window, File, Blob, Response */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  parseImportedPosesJson,
  parseImportedPosesJsonWithReason
} from "../src/core/poseTransferLogic.js";
import {
  ACTIVE_CACHE_NAMES,
  SHARE_TARGET_CACHE_NAME,
  SHELL_CACHE_NAME,
  isShareTargetPostRequest
} from "../src/core/pwaLogic.js";
import {
  IMPORT_JSON_MAX_BYTES,
  IMPORT_JSON_MAX_POSES,
  SHARE_FILE_CACHE_PREFIX,
  SHARE_META_CACHE_PATH,
  extractImageFilesFromClipboard,
  getUtf8ByteLength,
  parseShareTargetUrl,
  stripShareTargetParamsFromUrl,
  validateImportJsonFile,
  validateImportJsonText
} from "../src/core/shareTargetLogic.js";
import * as cameraService from "../src/services/cameraService.js";
import { consumePendingSharedPhotos } from "../src/services/shareTargetService.js";
import {
  deleteCustomPose,
  getState,
  importPosesCollection,
  navigateTo,
  openCalibrationDraft,
  renameCustomPose,
  saveImportedPoseBatch,
  setHubFavOnly,
  setHubFilter
} from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { createImportFlowController } from "../src/ui/importFlowController.js";
import { registerPosesSheetViews } from "../src/ui/posesSheetViews.js";
import { registerShareTargetSheetView } from "../src/ui/shareTargetSheetView.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

function createMockCacheStorage() {
  /** @type {Map<string, Map<string, Response>>} */
  const stores = new Map();
  let failPut = false;
  return {
    stores,
    setFailPut: (/** @type {boolean} */ v) => (failPut = v),
    has: async (/** @type {string} */ name) => stores.has(name),
    keys: async () => [...stores.keys()],
    delete: async (/** @type {string} */ name) => stores.delete(name),
    open: async (/** @type {string} */ name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const bucket = /** @type {Map<string, Response>} */ (stores.get(name));
      return {
        put: async (/** @type {string | Request} */ req, /** @type {Response} */ res) => {
          if (failPut) throw Object.assign(new Error("Quota"), { name: "QuotaExceededError" });
          bucket.set(typeof req === "string" ? req : req.url, res);
        },
        match: async (/** @type {string | Request} */ req) =>
          bucket.get(typeof req === "string" ? req : req.url) ?? undefined,
        keys: async () => [...bucket.keys()].map((url) => ({ url }))
      };
    }
  };
}

describe("[0.15] JSON limits (5MB UTF-8 / 200 poses), PWA Share Target logic & manifest", () => {
  it("enforces UTF-8 5MB & 200-pose limits while keeping parseImportedPosesJson compatible", () => {
    // 2.6M Cyrillic chars = 5.2M UTF-8 bytes (> 5MB even though .length < 5_242_880!)
    const cyrillicBig = "А".repeat(2_700_000);
    expect(cyrillicBig.length).toBeLessThan(IMPORT_JSON_MAX_BYTES);
    expect(getUtf8ByteLength(cyrillicBig)).toBeGreaterThan(IMPORT_JSON_MAX_BYTES);
    expect(validateImportJsonText(cyrillicBig)).toMatchObject({ ok: false, reason: "size" });

    expect(validateImportJsonFile({ size: undefined }).ok).toBe(true);
    expect(validateImportJsonFile({ size: IMPORT_JSON_MAX_BYTES + 1 })).toMatchObject({
      ok: false,
      reason: "size"
    });

    const tooMany = JSON.stringify({
      app: "Pozy",
      poses: Array.from({ length: IMPORT_JSON_MAX_POSES + 1 }, (_, i) => ({
        id: `p-${i}`,
        title: `Поза ${i + 1}`
      }))
    });
    expect(parseImportedPosesJsonWithReason(tooMany, [])).toMatchObject({
      ok: false,
      reason: "limit"
    });
    expect(parseImportedPosesJson(tooMany, [])).toBeNull();
  });

  it("parses/strips share-target URL, validates PWA cache list & manifest share_target", () => {
    expect(parseShareTargetUrl("https://pozy.app/?share-target=1")).toEqual({
      isShareTarget: true,
      errorCode: null
    });
    expect(parseShareTargetUrl("https://pozy.app/?share-target=1&share-error=size")).toEqual({
      isShareTarget: true,
      errorCode: "size"
    });
    expect(
      stripShareTargetParamsFromUrl("https://pozy.app/app/?foo=1&share-target=1&share-error=mime#x")
    ).toBe("/app/?foo=1#x");

    expect(SHELL_CACHE_NAME).toBe("posematch-shell-v7");
    expect(ACTIVE_CACHE_NAMES).toContain(SHARE_TARGET_CACHE_NAME);
    expect(
      isShareTargetPostRequest({
        method: "POST",
        url: "https://pozy.app/?share-target=1",
        appOrigin: "https://pozy.app"
      })
    ).toBe(true);
    expect(
      isShareTargetPostRequest({
        method: "POST",
        url: "https://evil.app/?share-target=1",
        appOrigin: "https://pozy.app"
      })
    ).toBe(false);

    const manifest = JSON.parse(
      readFileSync(resolve(process.cwd(), "manifest.webmanifest"), "utf8")
    );
    expect(manifest.share_target).toEqual({
      action: "./?share-target=1",
      method: "POST",
      enctype: "multipart/form-data",
      params: { files: [{ name: "photos", accept: ["image/jpeg", "image/png", "image/webp"] }] }
    });
  });

  it("extracts clipboard image files cleanly and ignores text-only clipboard", () => {
    const imgFile = new File(["img"], "clip.png", { type: "image/png" });
    expect(
      extractImageFilesFromClipboard({
        items: [
          { kind: "string", type: "text/plain" },
          { kind: "file", type: "image/png", getAsFile: () => imgFile }
        ]
      })
    ).toEqual([imgFile]);
    expect(
      extractImageFilesFromClipboard({ items: [{ kind: "string", type: "text/plain" }] })
    ).toEqual([]);
  });
});

describe("[0.15] Service Worker POST share_target & shareTargetService Cache API", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("intercepts POST ?share-target=1 in sw.js, writes 1..4 photos, redirects 303 & handles errors", async () => {
    const mockCaches = createMockCacheStorage();
    /** @type {Record<string, (ev: any) => void>} */
    const swListeners = {};
    vi.stubGlobal("caches", mockCaches);
    vi.stubGlobal("self", {
      location: { origin: "https://user.github.io", href: "https://user.github.io/pozy/sw.js" },
      registration: { scope: "https://user.github.io/pozy/" },
      addEventListener: (/** @type {string} */ type, /** @type {any} */ fn) => {
        swListeners[type] = fn;
      },
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn() }
    });
    vi.resetModules();
    const swSpec = "../sw.js";
    await import(swSpec);

    /** @param {Blob[]} files @returns {Promise<Response>} */
    const postShare = async (files) => {
      /** @type {{ p: Promise<Response> | null }} */
      const box = { p: null };
      swListeners.fetch({
        request: {
          method: "POST",
          url: "https://user.github.io/pozy/?share-target=1",
          formData: async () => ({
            getAll: () => files,
            values: () => files.values()
          })
        },
        respondWith: (/** @type {Promise<Response>} */ p) => {
          box.p = p;
        }
      });
      if (!box.p) throw new Error("SW did not respond");
      return await box.p;
    };

    const okRes = await postShare([
      new Blob(["a"], { type: "image/jpeg" }),
      new Blob(["b"], { type: "image/webp" })
    ]);
    expect(okRes.status).toBe(303);
    expect(okRes.headers.get("location")).toBe("https://user.github.io/pozy/?share-target=1");
    expect(mockCaches.stores.has(SHARE_TARGET_CACHE_NAME)).toBe(true);

    // Consuming clears posematch-share-target-v1 immediately
    const consumed = await consumePendingSharedPhotos({
      cacheStorage: /** @type {any} */ (mockCaches),
      baseUrl: "https://user.github.io/pozy/?share-target=1"
    });
    expect(consumed.files).toHaveLength(2);
    expect(mockCaches.stores.has(SHARE_TARGET_CACHE_NAME)).toBe(false);

    // SVG rejected with share-error=mime; empty with share-error=empty; quota with share-error=quota
    const svgRes = await postShare([new Blob(["<svg/>"], { type: "image/svg+xml" })]);
    expect(svgRes.headers.get("location")).toBe(
      "https://user.github.io/pozy/?share-target=1&share-error=mime"
    );
    const emptyRes = await postShare([]);
    expect(emptyRes.headers.get("location")).toBe(
      "https://user.github.io/pozy/?share-target=1&share-error=empty"
    );
    mockCaches.setFailPut(true);
    const quotaRes = await postShare([new Blob(["a"], { type: "image/png" })]);
    expect(quotaRes.headers.get("location")).toBe(
      "https://user.github.io/pozy/?share-target=1&share-error=quota"
    );
    mockCaches.setFailPut(false);

    // Seed compatibility (direct Cache API without meta.json)
    const directCache = await mockCaches.open(SHARE_TARGET_CACHE_NAME);
    await directCache.put(
      `https://user.github.io/pozy${SHARE_FILE_CACHE_PREFIX}0`,
      new Response(new Blob(["jpegdata"], { type: "image/jpeg" }), {
        headers: { "Content-Type": "image/jpeg" }
      })
    );
    const seeded = await consumePendingSharedPhotos({
      cacheStorage: /** @type {any} */ (mockCaches),
      baseUrl: "https://user.github.io/pozy/?share-target=1"
    });
    expect(seeded.files).toHaveLength(1);
    expect(mockCaches.stores.has(SHARE_TARGET_CACHE_NAME)).toBe(false);
    expect(SHARE_META_CACHE_PATH).toContain("meta.json");
  });
});

describe("[0.15] BottomSheet registerCleanup, paste UX, JSON quota card & ShareTarget sheet", () => {
  /** @type {Record<string, Array<(e?: any) => void>>} */
  let winListeners;

  beforeEach(() => {
    installPosesMinimalDom();
    winListeners = {};
    Object.assign(window, {
      addEventListener: (/** @type {string} */ ev, /** @type {any} */ fn) => {
        winListeners[ev] = winListeners[ev] || [];
        winListeners[ev].push(fn);
      },
      removeEventListener: (/** @type {string} */ ev, /** @type {any} */ fn) => {
        winListeners[ev] = (winListeners[ev] || []).filter((f) => f !== fn);
      },
      dispatchEvent: (/** @type {any} */ ev) => {
        for (const fn of [...(winListeners[ev.type] || [])]) fn(ev);
      }
    });
    navigateTo("hub");
  });

  afterEach(() => {
    for (const p of [...getState().savedCalibrations]) deleteCustomPose(p.id);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("runs registerCleanup safely on close(), re-open() before replaceChildren, and destroy()", () => {
    const sheetEl = document.createElement("div");
    const sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    const order = /** @type {string[]} */ ([]);
    sheet.registerView("v1", (_panel, _p, ctx) => {
      ctx.registerCleanup?.(() => {
        order.push("clean-v1");
        sheet.close(false); // re-entrant call must not loop
      });
    });
    sheet.registerView("v2", (_panel, _p, ctx) => {
      order.push("render-v2");
      ctx.registerCleanup?.(() => order.push("clean-v2"));
    });

    sheet.open("v1");
    sheet.open("v2");
    expect(order).toEqual(["clean-v1", "render-v2"]);
    sheet.close(false);
    expect(order).toEqual(["clean-v1", "render-v2", "clean-v2"]);

    sheet.open("v2");
    sheet.destroy();
    expect(order).toEqual(["clean-v1", "render-v2", "clean-v2", "render-v2", "clean-v2"]);
  });

  it("uploadPhoto sheet: silent desktop paste + cleanup, copy parity, no clipboard button", async () => {
    const sheetEl = document.createElement("div");
    const openPreCrop = vi.fn();
    const sheet = createBottomSheetController({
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
      openPreCrop
    });
    vi.spyOn(cameraService, "loadImageFile").mockResolvedValue({
      img: /** @type {any} */ ({ naturalWidth: 300, naturalHeight: 400 }),
      dataUrl: "data:image/jpeg;base64,PASTE",
      aspect: 0.75
    });

    sheet.open("uploadPhoto");
    expect(sheetEl.innerHTML).toContain("Выбрать фото из галереи");
    expect(sheetEl.innerHTML).toContain("В полный рост или крупный портрет");
    expect(sheetEl.innerHTML).toContain("Фото остаётся только у тебя на телефоне");
    expect(sheetEl.innerHTML).not.toContain("Вставить из буфера");
    expect(sheetEl.querySelector(".upload-share-tip")).toBeNull();
    expect(winListeners.paste).toHaveLength(1);

    const pasted = new File(["img"], "clip.png", { type: "image/png" });
    window.dispatchEvent(
      /** @type {any} */ ({
        type: "paste",
        preventDefault: vi.fn(),
        clipboardData: { items: [{ kind: "file", type: "image/png", getAsFile: () => pasted }] }
      })
    );
    await vi.waitFor(() => expect(openPreCrop).toHaveBeenCalledTimes(1));
    expect(winListeners.paste).toHaveLength(0);
    sheet.destroy();
  });

  it("importPoses sheet: blocks >5MB file before FileReader & shows quota card with Открыть «Мои»", () => {
    const readSpy = vi.fn();
    vi.stubGlobal(
      "FileReader",
      class {
        readAsText() {
          readSpy();
        }
      }
    );
    const onOpenMyPoses = vi.fn();
    const sheetEl = document.createElement("div");
    const sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onOpenMyPoses,
      onImportPosesJson: () => ({ ok: false, error: "Quota", quotaExceeded: true })
    });

    sheet.open("importPoses");
    const fileInput = /** @type {any} */ (sheetEl.querySelector('input[type="file"]'));
    fileInput.files = [{ name: "huge.json", size: IMPORT_JSON_MAX_BYTES + 100 }];
    fileInput.dispatchEvent({ type: "change" });
    expect(readSpy).not.toHaveBeenCalled();
    expect(
      sheetEl.querySelector(".upload-alert-card--danger")?.textContent || sheetEl.innerHTML
    ).toContain("Коллекция слишком большая");

    const ta = /** @type {any} */ (sheetEl.querySelector(".import-textarea"));
    ta.value = JSON.stringify({
      app: "Pozy",
      poses: [{ id: "q1", title: "Поза 1", landmarks: createDefaultSkeleton() }]
    });
    sheetEl.querySelector(".import-form")?.dispatchEvent(/** @type {any} */ ({ type: "submit" }));
    expect(sheetEl.innerHTML).toContain("Мало места для новых поз");
    /** @type {HTMLButtonElement} */ (sheetEl.querySelector(".upload-alert-pill")).click();
    expect(onOpenMyPoses).toHaveBeenCalledTimes(1);
    expect(sheet.isOpen()).toBe(false);
    sheet.destroy();
  });

  it("shareTarget sheet & startup flow: strips query, revokes ObjectURLs on delete/close, no raw filenames", async () => {
    let urlIdx = 0;
    const revoked = /** @type {string[]} */ ([]);
    vi.spyOn(globalThis.URL, "createObjectURL").mockImplementation(() => `blob:share-${++urlIdx}`);
    vi.spyOn(globalThis.URL, "revokeObjectURL").mockImplementation((u) => {
      revoked.push(u);
    });

    const mockCaches = createMockCacheStorage();
    const cache = await mockCaches.open(SHARE_TARGET_CACHE_NAME);
    const base = "https://pozy.app/";
    await cache.put(
      `${base}__pozy_share_target__/file-0`,
      new Response(new Blob(["a"], { type: "image/jpeg" }), {
        headers: { "Content-Type": "image/jpeg" }
      })
    );
    await cache.put(
      `${base}__pozy_share_target__/file-1`,
      new Response(new Blob(["b"], { type: "image/png" }), {
        headers: { "Content-Type": "image/png" }
      })
    );

    const sheetEl = document.createElement("div");
    const sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    const onConfirmFiles = vi.fn();
    registerShareTargetSheetView(sheet, {
      onConfirmFiles,
      onOpenUploadSheet: () => sheet.open("uploadPhoto")
    });
    const flow = createImportFlowController({
      preCropContainer: document.createElement("div"),
      getState,
      importPosesCollection,
      openCalibrationDraft,
      saveImportedPoseBatch,
      setHubFilter,
      setHubFavOnly,
      navigateTo,
      closeSheet: (exp) => sheet.close(exp),
      openSheet: (k, p) => sheet.open(k, p)
    });

    const replaceUrl = vi.fn();
    const res = await flow.handleStartupShareTarget({
      locationHref: "https://pozy.app/?share-target=1",
      replaceUrl,
      cacheStorage: /** @type {any} */ (mockCaches)
    });
    expect(res).toEqual({ handled: true, count: 2, errorCode: null });
    expect(replaceUrl).toHaveBeenCalledWith("/");
    expect(sheet.getKind()).toBe("shareTarget");
    expect(sheetEl.innerHTML).toContain("1 из 2");
    expect(sheetEl.innerHTML).toContain("Открыть 2 фото");
    expect(sheetEl.innerHTML).not.toContain("IMG_");
    expect(sheetEl.innerHTML).not.toContain("shared-photo-");

    // Delete first thumbnail -> revokes blob:share-1 immediately, CTA switches to "Перейти к обрезке"
    /** @type {HTMLButtonElement} */ (sheetEl.querySelector(".share-thumb-del")).click();
    expect(revoked).toEqual(["blob:share-1"]);
    expect(sheetEl.querySelector("#share-btn-go")?.textContent).toBe("Перейти к обрезке");

    // Confirm closes sheet and revokes remaining blob:share-2
    /** @type {HTMLButtonElement} */ (sheetEl.querySelector("#share-btn-go")).click();
    expect(onConfirmFiles).toHaveBeenCalledTimes(1);
    expect(revoked).toEqual(["blob:share-1", "blob:share-2"]);

    flow.cleanup();
    sheet.destroy();
  });
});
