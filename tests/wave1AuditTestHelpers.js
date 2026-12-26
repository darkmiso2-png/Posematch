/* global document, window */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = resolve(process.cwd());

/** @param {string} rel */
export const readRel = (rel) => readFileSync(resolve(ROOT, rel), "utf8");

/** @param {Element} root @param {string} sel */
export const clickEl = (root, sel) =>
  /** @type {HTMLElement | null} */ (root.querySelector(sel))?.click();

/** @template T */
export function deferred() {
  /** @type {(v: T) => void} */
  let resolveFn = () => {};
  const promise = new Promise((r) => {
    resolveFn = r;
  });
  return { promise, resolve: resolveFn };
}

export async function flushTicks() {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
}

/** @param {string} id */
export const makeShot = (id) => ({
  id,
  referenceId: "stand-straight",
  referenceName: "Стоя прямо",
  imageUrl: `blob:https://pozy.local/${id}`,
  score: 84,
  userLandmarks: createDefaultSkeleton(),
  refLandmarks: createDefaultSkeleton(),
  createdAt: 1700000000000
});

export function setupWave1Dom() {
  installPosesMinimalDom();
  const baseCreate = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((tag) => {
    const el = /** @type {any} */ (baseCreate(tag));
    el.remove ||= () => {
      const list = el.parentElement?.children;
      const idx = Array.isArray(list) ? list.indexOf(el) : -1;
      if (idx >= 0) list.splice(idx, 1);
      el.parentElement = null;
    };
    return el;
  });
  /** @type {Record<string, Set<Function>>} */
  const listeners = {};
  const addWin = vi.fn((ev, fn) => (listeners[ev] ||= new Set()).add(fn));
  const remWin = vi.fn((ev, fn) => listeners[ev]?.delete(fn));
  Object.assign(/** @type {any} */ (window), {
    setTimeout: (/** @type {() => void} */ fn, /** @type {number} */ ms) =>
      globalThis.setTimeout(fn, ms),
    clearTimeout: (/** @type {number} */ id) => globalThis.clearTimeout(id),
    requestAnimationFrame: (/** @type {(t: number) => void} */ cb) => (cb(0), 1),
    cancelAnimationFrame: vi.fn(),
    addEventListener: addWin,
    removeEventListener: remWin,
    matchMedia: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
    speechSynthesis: { speak: vi.fn(), cancel: vi.fn() }
  });
  return {
    remWin,
    dispatchWin(/** @type {string} */ ev, /** @type {any} */ payload) {
      for (const fn of [...(listeners[ev] || [])]) fn(payload);
    }
  };
}
