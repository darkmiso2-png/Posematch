import { describe, expect, it } from "vitest";
import { TOTAL_LANDMARKS } from "../src/core/constants.js";
import { createCutoutCacheService } from "../src/services/cutoutCacheService.js";
import { loadSavedCalibrations, saveCalibrationsList } from "../src/services/storageService.js";

/** @param {string} id @param {string} name @param {string} imageDataUrl */
function makePose(id, name, imageDataUrl) {
  const landmarks = Array.from({ length: TOTAL_LANDMARKS }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 1
  }));
  return /** @type {import("../src/core/types.js").PoseReference} */ ({
    id,
    name,
    imageDataUrl,
    landmarks,
    autoLandmarks: landmarks,
    source: "custom",
    category: "saved",
    aspect: 0.75,
    framing: "full",
    createdAt: 1700000000000
  });
}

describe("Slice 3 blockers: storageService & cutoutCacheService", () => {
  it("keeps QR poses with empty imageDataUrl and legacy data URLs, drops invalid URLs", () => {
    const store = new Map();
    const prevStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k)
      }
    });
    try {
      const qrPose = makePose("qr-1", "QR поза", "");
      const legacyPose = makePose("leg-1", "Фото поза", "data:image/png;base64,AA==");
      const badPose = makePose("bad-1", "Плохая поза", "https://evil.example/x.png");
      expect(saveCalibrationsList([qrPose, legacyPose, badPose]).ok).toBe(true);
      expect(loadSavedCalibrations().map((p) => [p.id, p.imageDataUrl])).toEqual([
        ["qr-1", ""],
        ["leg-1", "data:image/png;base64,AA=="]
      ]);
    } finally {
      if (prevStorage) Object.defineProperty(globalThis, "localStorage", prevStorage);
      else delete (/** @type {Record<string, unknown>} */ (globalThis).localStorage);
    }
  });

  it("handles SecurityError on globalThis.indexedDB getter safely without IDB", async () => {
    const prevIdb = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      get() {
        throw new DOMException("Access denied", "SecurityError");
      }
    });
    try {
      const cache = createCutoutCacheService({
        segmentMask: async () => null,
        buildBlob: async () => new Blob(["ok"], { type: "image/png" }),
        createObjectUrl: () => "blob:cutout-fallback",
        revokeObjectUrl: () => {}
      });
      const url = await cache.getOrCreateCutoutUrl("pose-1", "data:image/png;base64,AA==");
      expect(url).toBe("blob:cutout-fallback");
      cache.clearCutoutMemoryCache();
    } finally {
      if (prevIdb) Object.defineProperty(globalThis, "indexedDB", prevIdb);
      else delete (/** @type {Record<string, unknown>} */ (globalThis).indexedDB);
    }
  });
});
