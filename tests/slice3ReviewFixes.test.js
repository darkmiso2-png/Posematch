/* global Blob */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCustomUserPack, parseMyPacksJson } from "../src/core/myPacksLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { sanitizePoseLandmarks } from "../src/core/poseSanitizer.js";
import { parseImportedPosesJson } from "../src/core/poseTransferLogic.js";
import { createCutoutIdbStore } from "../src/services/cutoutIdbStore.js";
import { loadSavedCalibrations, saveCalibrationsList } from "../src/services/storageService.js";

function createMemoryStorage() {
  /** @type {Map<string, string>} */
  const map = new Map();
  return {
    /** @param {string} k */
    getItem: (k) => (map.has(k) ? /** @type {string} */ (map.get(k)) : null),
    /** @param {string} k @param {string} v */
    setItem: (k, v) => map.set(k, String(v)),
    /** @param {string} k */
    removeItem: (k) => map.delete(k)
  };
}

function buildCloseupExtrapolatedLandmarks() {
  const lm = createDefaultSkeleton();
  lm[0] = { x: 0.5, y: 0.22, z: -0.08, visibility: 1 };
  lm[11] = { x: 0.28, y: 0.72, z: 0, visibility: 1 };
  lm[12] = { x: 0.72, y: 0.72, z: 0, visibility: 1 };
  lm[27] = { x: -6.5, y: 3.6, z: 0.1, visibility: 0.05 };
  lm[28] = { x: 7.1, y: 3.6, z: 0.1, visibility: 0.05 };
  lm[29] = { x: -6.4, y: 7.2, z: 0.1, visibility: 0.02 };
  lm[30] = { x: 7.0, y: 7.2, z: 0.1, visibility: 0.02 };
  lm[31] = { x: -6.2, y: 7.2, z: 0.1, visibility: 0.02 };
  lm[32] = { x: 6.9, y: 7.2, z: 0.1, visibility: 0.02 };
  return lm;
}

describe("Slice 3 Code Review Fixes (M1, M2, M3)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("M1: preserves closeup off-frame landmarks in [-20, 20] without [0, 1] clamp & rejects extremes", () => {
    vi.stubGlobal("localStorage", createMemoryStorage());
    const lm = buildCloseupExtrapolatedLandmarks();
    /** @type {import("../src/core/types.js").PoseReference} */
    const closeupPose = {
      id: "closeup-extrap-1",
      name: "Крупный портрет",
      source: "custom",
      category: "portrait",
      framing: "closeup",
      framingLabel: "Крупный план",
      favorite: false,
      isCustom: true,
      imageDataUrl: "data:image/jpeg;base64,AAA",
      aspect: 0.75,
      landmarks: lm,
      autoLandmarks: lm,
      autoDetected: true,
      createdAt: 1700000000000
    };

    expect(saveCalibrationsList([closeupPose]).ok).toBe(true);
    const loadedCals = loadSavedCalibrations();
    expect(loadedCals).toHaveLength(1);
    expect(loadedCals[0].landmarks[27]).toMatchObject({ x: -6.5, y: 3.6 });
    expect(loadedCals[0].landmarks[28]).toMatchObject({ x: 7.1, y: 3.6 });
    expect(loadedCals[0].landmarks[30]).toMatchObject({ x: 7.0, y: 7.2 });

    const packs = parseMyPacksJson(
      JSON.stringify([
        {
          id: "pack-closeup",
          source: "custom",
          title: "Портреты",
          poses: [closeupPose],
          createdAt: 1700000000000
        }
      ])
    );
    expect(packs).toHaveLength(1);
    expect(packs[0].poses[0].landmarks[27]).toMatchObject({ x: -6.5, y: 3.6 });
    expect(packs[0].poses[0].landmarks[29]).toMatchObject({ x: -6.4, y: 7.2 });

    const imported = parseImportedPosesJson(
      JSON.stringify({ app: "Pozy", poses: [closeupPose] }),
      []
    );
    expect(imported?.importedCount).toBe(1);
    expect(imported?.poses[0].landmarks[28]).toMatchObject({ x: 7.1, y: 3.6 });
    expect(imported?.poses[0].landmarks[32]).toMatchObject({ x: 6.9, y: 7.2 });

    for (const badVal of [25, -25, 100, 1e308, Number.NaN, Number.POSITIVE_INFINITY, "0.5"]) {
      const badLm = lm.map((pt, i) => (i === 27 ? { ...pt, y: badVal } : pt));
      expect(sanitizePoseLandmarks(badLm)).toBeNull();
    }
  });

  it("M2: ignores late req.onerror/onblocked from timed-out openDb() so healthy db2 stays enabled", async () => {
    vi.useFakeTimers();
    /** @type {any[]} */
    const openReqs = [];
    /** @type {Map<string, any>} */
    const records = new Map();
    const idbFactory = /** @type {any} */ ({
      open() {
        const req = /** @type {any} */ ({});
        openReqs.push(req);
        if (openReqs.length === 2) {
          queueMicrotask(() => {
            req.result = {
              objectStoreNames: { contains: () => true },
              close: vi.fn(),
              transaction(_store, mode) {
                const tx = /** @type {any} */ ({
                  objectStore: () => ({
                    get: (/** @type {string} */ k) => {
                      const g = /** @type {any} */ ({});
                      queueMicrotask(() => {
                        g.result = records.get(k);
                        g.onsuccess?.();
                      });
                      return g;
                    },
                    put: (/** @type {any} */ rec) => {
                      records.set(rec.key, rec);
                    },
                    delete: (/** @type {string} */ k) => {
                      records.delete(k);
                    },
                    getAll: () => {
                      const g = /** @type {any} */ ({});
                      queueMicrotask(() => {
                        g.result = Array.from(records.values());
                        g.onsuccess?.({ target: g });
                        if (mode === "readwrite") tx.oncomplete?.();
                      });
                      return g;
                    }
                  })
                });
                return tx;
              }
            };
            req.onsuccess?.();
          });
        }
        return req;
      }
    });

    const store = createCutoutIdbStore(idbFactory, 8, { opTimeoutMs: 50 });

    // Call #1 hangs until opTimeoutMs expires (settled = true)
    const firstRead = store.readBlob("k1");
    await vi.advanceTimersByTimeAsync(60);
    expect(await firstRead).toBeNull();
    expect(openReqs).toHaveLength(1);

    // Call #2 succeeds and opens healthy db2
    const blobA = new Blob(["cutout-a"], { type: "image/webp" });
    await store.writeRecord({ key: "k1", poseId: "p1", blob: blobA, updatedAt: 1 });
    expect(openReqs).toHaveLength(2);
    expect(await store.readBlob("k1")).toBe(blobA);

    // Stale req1 from timed-out Call #1 fires late onerror & onblocked -> must NOT disable IDB
    openReqs[0].onerror?.();
    openReqs[0].onblocked?.();

    const blobB = new Blob(["cutout-b"], { type: "image/webp" });
    await store.writeRecord({ key: "k2", poseId: "p2", blob: blobB, updatedAt: 2 });
    expect(await store.readBlob("k2")).toBe(blobB);
    expect(openReqs).toHaveLength(2);
  });

  it("M3: falls back to valid imageDataUrl in createCustomUserPack when photoUrl is rejected", () => {
    const lm = createDefaultSkeleton();
    const basePose = {
      id: "p-fallback",
      name: "Поза",
      source: /** @type {const} */ ("custom"),
      category: /** @type {const} */ ("saved"),
      framing: /** @type {const} */ ("full"),
      framingLabel: "Полный рост",
      imageDataUrl: "data:image/jpeg;base64,BBB",
      aspect: 0.75,
      landmarks: lm,
      autoLandmarks: lm,
      autoDetected: true,
      createdAt: 1000
    };

    const fromBlob = createCustomUserPack("Из blob", [
      { ...basePose, photoUrl: "blob:https://example.com/1" }
    ]);
    expect(fromBlob.coverPhotoUrl).toBe("data:image/jpeg;base64,BBB");

    const fromExternal = createCustomUserPack("Из CDN", [
      { ...basePose, photoUrl: "https://cdn.example.com/pose.jpg" }
    ]);
    expect(fromExternal.coverPhotoUrl).toBe("data:image/jpeg;base64,BBB");

    const bothBad = createCustomUserPack("Без обложки", [
      {
        ...basePose,
        photoUrl: "javascript:alert(1)",
        imageDataUrl: "data:image/svg+xml,<svg/>"
      }
    ]);
    expect(bothBad.coverPhotoUrl).toBeUndefined();
  });
});
