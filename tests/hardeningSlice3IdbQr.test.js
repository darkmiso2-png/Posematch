/* global Blob, document */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { bytesToBase64Url, packQrLandmarks, unpackQrLandmarks } from "../src/core/poseQrBinary.js";
import {
  buildPoseShareUrl,
  decodePoseFromQrPayload,
  encodePoseToQrPayload
} from "../src/core/poseQrCodec.js";
import { createCutoutCacheService } from "../src/services/cutoutCacheService.js";
import { createCutoutIdbStore } from "../src/services/cutoutIdbStore.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { handleStartupQrPoseImport, registerPoseQrSheetView } from "../src/ui/poseQrSheetView.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const flush = () => new Promise((r) => setTimeout(r, 0));

/** @param {Partial<import("../src/core/types.js").PoseReference>} [overrides] */
function makePose(overrides = {}) {
  const landmarks = createDefaultSkeleton();
  return /** @type {import("../src/core/types.js").PoseReference} */ ({
    id: "qr-test-pose",
    name: "Тест QR",
    source: "custom",
    category: "fullbody",
    framing: "full",
    framingLabel: "Полный рост",
    favorite: false,
    isCustom: true,
    imageDataUrl: "",
    aspect: 0.75,
    landmarks,
    autoLandmarks: landmarks,
    autoDetected: true,
    createdAt: 1000,
    ...overrides
  });
}

describe("Slice 3: cutoutIdbStore resilience (onblocked, onversionchange, onclose, onabort)", () => {
  afterEach(() => (vi.useRealTimers(), vi.restoreAllMocks(), vi.unstubAllGlobals()));

  it("handles req.onblocked without hanging and reopens cleanly on next call", async () => {
    let opens = 0;
    const fakeBlob = new Blob(["hit"], { type: "image/webp" });
    const idbFactory = /** @type {any} */ ({
      open() {
        opens += 1;
        const req = /** @type {any} */ ({});
        queueMicrotask(() => {
          if (opens === 1) return req.onblocked?.();
          req.result = {
            objectStoreNames: { contains: () => true },
            close: vi.fn(),
            transaction: () => ({
              objectStore: () => ({
                get: () => {
                  const g = /** @type {any} */ ({});
                  queueMicrotask(() => {
                    g.result = { key: "k1", poseId: "p1", blob: fakeBlob, updatedAt: 1 };
                    g.onsuccess?.();
                  });
                  return g;
                }
              })
            })
          };
          req.onsuccess?.();
        });
        return req;
      }
    });
    const store = createCutoutIdbStore(idbFactory, 8, { opTimeoutMs: 500 });
    expect(await store.readBlob("k1")).toBeNull();
    expect(await store.readBlob("k1")).toBe(fakeBlob);
    expect(opens).toBe(2);
  });

  it("closes db on onversionchange, guards ownership on stale onclose & settles tx.onabort", async () => {
    /** @type {any[]} */
    const dbs = [];
    let abortWrites = false;
    const idbFactory = /** @type {any} */ ({
      open() {
        const req = /** @type {any} */ ({});
        queueMicrotask(() => {
          const db = /** @type {any} */ ({
            objectStoreNames: { contains: () => true },
            close: vi.fn(),
            transaction(_n, mode) {
              const tx = /** @type {any} */ ({
                objectStore: () => ({
                  get: () => {
                    const g = /** @type {any} */ ({});
                    queueMicrotask(() => tx.onabort?.());
                    return g;
                  },
                  put: vi.fn(),
                  delete: vi.fn(),
                  getAll: () => {
                    const g = /** @type {any} */ ({});
                    queueMicrotask(() => {
                      g.result = [
                        null,
                        { updatedAt: 1 },
                        { key: "k-old", poseId: "p1", updatedAt: 1 }
                      ];
                      g.onsuccess?.({ target: g });
                      if (abortWrites) tx.onabort?.();
                      else tx.oncomplete?.();
                    });
                    return g;
                  }
                })
              });
              if (mode === "readwrite" && abortWrites) queueMicrotask(() => tx.onabort?.());
              return tx;
            }
          });
          dbs.push(db);
          req.result = db;
          req.onsuccess?.();
        });
        return req;
      }
    });

    const store = createCutoutIdbStore(idbFactory, 1, { opTimeoutMs: 500 });
    expect(await store.readBlob("k1")).toBeNull();
    abortWrites = true;
    await store.writeRecord({ key: "k2", poseId: "p1", blob: new Blob(["a"]), updatedAt: 2 });
    abortWrites = false;

    dbs[0].onversionchange();
    expect(dbs[0].close).toHaveBeenCalledTimes(1);
    await store.writeRecord({ key: "k3", poseId: "p2", blob: new Blob(["b"]), updatedAt: 3 });
    expect(dbs).toHaveLength(2);
    dbs[0].onclose();
    await store.deleteByPoseId("p2");
    expect(dbs).toHaveLength(2);
  });
});

describe("Slice 3: cutoutCacheService post-await epoch guard & image load timeout", () => {
  afterEach(() => (vi.useRealTimers(), vi.restoreAllMocks(), vi.unstubAllGlobals()));

  it("drops stale post-await result, revokes late ObjectURL & lets fresh caller succeed", async () => {
    /** @type {Array<(b: Blob | null) => void>} */
    const resolvers = [];
    const buildBlob = vi.fn(() => new Promise((r) => resolvers.push(r)));
    let seq = 0;
    const createObjectUrl = vi.fn(() => `blob:cutout-${++seq}`);
    const revokeObjectUrl = vi.fn();
    const cache = createCutoutCacheService({
      buildBlob,
      createObjectUrl,
      revokeObjectUrl,
      idbFactory: null
    });

    const staleJob = cache.getOrCreateCutoutUrl(
      "pose-1",
      "./assets/images/pose-stand-straight.webp"
    );
    await flush();
    cache.invalidateCutout("pose-1");
    const freshJob = cache.getOrCreateCutoutUrl(
      "pose-1",
      "./assets/images/pose-stand-straight.webp"
    );
    await flush();
    expect(buildBlob).toHaveBeenCalledTimes(2);
    resolvers[0](new Blob(["stale"], { type: "image/webp" }));
    resolvers[1](new Blob(["fresh"], { type: "image/webp" }));
    expect([await staleJob, await freshJob]).toEqual([null, "blob:cutout-1"]);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);

    const cache2 = createCutoutCacheService({
      buildBlob: async () => new Blob(["late"], { type: "image/webp" }),
      createObjectUrl: () => (cache2.clearCutoutMemoryCache(), "blob:revoked-immediately"),
      revokeObjectUrl,
      idbFactory: null
    });
    expect(
      await cache2.getOrCreateCutoutUrl("pose-2", "./assets/images/pose-half-turn.webp")
    ).toBeNull();
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:revoked-immediately");
  });

  it("times out stalled loadImageForCutout, clears handlers/src and rejects unsafe schemes", async () => {
    vi.useFakeTimers();
    /** @type {any[]} */
    const imgs = [];
    vi.stubGlobal(
      "Image",
      class {
        constructor() {
          this.onload = null;
          this.onerror = null;
          this.src = "";
          imgs.push(this);
        }
      }
    );
    vi.stubGlobal("document", { createElement: vi.fn() });

    const cache = createCutoutCacheService({
      imageLoadTimeoutMs: 50,
      segmentMask: async () => null,
      idbFactory: null
    });
    expect(await cache.getOrCreateCutoutUrl("p-xss", "javascript:alert(1)")).toBeNull();
    expect(await cache.getOrCreateCutoutUrl("p-svg", "data:image/svg+xml,<svg/>")).toBeNull();
    expect(imgs).toHaveLength(0);

    const pending = cache.getOrCreateCutoutUrl(
      "p-hang",
      "./assets/images/pose-stand-straight.webp"
    );
    await vi.advanceTimersByTimeAsync(60);
    expect(await pending).toBeNull();
    expect(imgs[0]).toMatchObject({ onload: null, onerror: null, src: "" });
  });
});

describe("Slice 3: QR codec bounds, degenerate skeletons, URL hygiene & save-before-strip", () => {
  afterEach(() => (vi.restoreAllMocks(), vi.unstubAllGlobals()));

  it("rejects oversized v1 in O(1), <2 segments, control/bidi & clamps only in binary pack", () => {
    expect(decodePoseFromQrPayload(`v1.${"A".repeat(100_000)}`).ok).toBe(false);
    const hidden = createDefaultSkeleton().map((pt) => ({ ...pt, visibility: 0 }));
    expect(() => encodePoseToQrPayload(makePose({ landmarks: hidden }))).toThrow();
    const sparseName = new TextEncoder().encode("Sparse");
    const sparseBuf = new Uint8Array(3 + sparseName.length + 165);
    sparseBuf.set([1, 0, sparseName.length], 0);
    sparseBuf.set(sparseName, 3);
    packQrLandmarks(hidden, sparseBuf, 3 + sparseName.length);
    expect(decodePoseFromQrPayload(`v1.${bytesToBase64Url(sparseBuf)}`).ok).toBe(false);

    const ctrl = decodePoseFromQrPayload(
      encodePoseToQrPayload(makePose({ name: "\u0000\u0001\u202e" }))
    );
    expect(ctrl.ok && ctrl.pose.name).toBe("Поза");

    const rawName = new TextEncoder().encode("\u0000\u0001\u202e");
    const rawBuf = new Uint8Array(3 + rawName.length + 165);
    rawBuf.set([1, 0, rawName.length], 0);
    rawBuf.set(rawName, 3);
    packQrLandmarks(createDefaultSkeleton(), rawBuf, 3 + rawName.length);
    const rawRes = decodePoseFromQrPayload(`v1.${bytesToBase64Url(rawBuf)}`);
    expect(rawRes.ok && rawRes.pose.name).toBe("Поза из QR");

    const off = createDefaultSkeleton().map((pt, i) =>
      i === 0 ? { ...pt, x: -0.25, y: 1.4 } : pt
    );
    const buf = new Uint8Array(165);
    packQrLandmarks(off, buf, 0);
    const unpacked = unpackQrLandmarks(buf, 0);
    expect([unpacked[0].x, unpacked[0].y]).toEqual([0, 1]);

    const shareUrl = buildPoseShareUrl(makePose(), "https://pozy.app/app/?token=secret&debug=1");
    expect(shareUrl).not.toContain("token=secret");
    expect(shareUrl.startsWith("https://pozy.app/app/#pose=v1.")).toBe(true);
  });

  it("keeps #pose=... on QuotaExceededError, strips strictly AFTER save & catches QR render errors", () => {
    const shareUrl = buildPoseShareUrl(makePose({ name: "Из QR" }), "https://pozy.app/");
    const replaceUrl = vi.fn();
    const onToast = vi.fn();

    const failed = handleStartupQrPoseImport({
      locationHref: shareUrl,
      replaceUrl,
      importSharedPose: () => ({ ok: false, error: "Память localStorage переполнена." }),
      onToast
    });
    expect(failed).toMatchObject({ handled: true, ok: false });
    expect(replaceUrl).not.toHaveBeenCalled();

    /** @type {string[]} */
    const order = [];
    const okRes = handleStartupQrPoseImport({
      locationHref: shareUrl,
      replaceUrl: () => order.push("replaceUrl"),
      importSharedPose: () => (order.push("importSharedPose"), { ok: true }),
      onToast
    });
    expect(okRes).toMatchObject({ handled: true, ok: true });
    expect(order).toEqual(["importSharedPose", "replaceUrl"]);

    installPosesMinimalDom();
    const errToast = vi.fn();
    const sheet = createBottomSheetController({
      container: document.createElement("div"),
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    registerPoseQrSheetView(sheet, {
      getState: () =>
        /** @type {any} */ ({
          currentScreen: "hub",
          presets: [],
          savedCalibrations: [makePose({ id: "broken-qr", landmarks: [] })],
          myPacks: [],
          settings: { mirrorRef: false }
        }),
      onToast: errToast
    });
    expect(() => sheet.open("poseQr", { poseId: "broken-qr" })).not.toThrow();
    expect(errToast).toHaveBeenCalledWith("Не удалось создать QR-код позы", { tone: "error" });
    sheet.destroy();
  });
});
