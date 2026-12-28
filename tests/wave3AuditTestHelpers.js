import { vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import * as store from "../src/state/store.js";

/** @param {Record<number, { x: number, y: number, active?: boolean }>} overrides */
export function makeTargetPts(overrides) {
  return Array.from({ length: 33 }, (_, i) => {
    const o = overrides[i];
    return o ? { x: o.x, y: o.y, active: o.active ?? true } : { x: 0, y: 0, active: false };
  });
}

/** @param {import("../src/core/types.js").JointPoint[]} lms @param {number} deg */
export function rotateSkeleton(lms, deg) {
  const rad = (deg * Math.PI) / 180;
  const [c, s] = [Math.cos(rad), Math.sin(rad)];
  return lms.map((p) => ({
    ...p,
    x: 0.5 + (p.x - 0.5) * c - (p.y - 0.5) * s,
    y: 0.5 + (p.x - 0.5) * s + (p.y - 0.5) * c
  }));
}

/** @param {string} id @param {Partial<import("../src/core/types.js").CapturedShot>} [extra] */
export function makeShot(id, extra = {}) {
  return /** @type {import("../src/core/types.js").CapturedShot} */ ({
    id,
    referenceId: "stand-straight",
    referenceName: "Стоя прямо",
    score: 88,
    createdAt: 1700000000000,
    imageUrl: `blob:${id}`,
    imageDataUrl: "data:image/webp;base64,AA==",
    aspect: 0.75,
    cameraMirrored: false,
    userLandmarks: createDefaultSkeleton(),
    refLandmarks: createDefaultSkeleton(),
    ...extra
  });
}

/** @param {Array<() => void>} cleanups */
export function makeSheetCtx(cleanups) {
  return {
    uiLang: /** @type {const} */ ("RU"),
    close: vi.fn(),
    onSelectUiLang: vi.fn(),
    onImportPosesJson: () => true,
    registerCleanup: (/** @type {() => void} */ fn) => cleanups.push(fn)
  };
}

export function resetWave3Store() {
  for (const p of [...store.getState().myPacks]) store.removeUserPack(p.id);
  store.clearSeriesSelection();
  store.clearPoseQueue();
  store.setSeriesMode(false);
  store.setHubFilter("all");
  store.setHubFavOnly(false);
  store.clearShots();
}
