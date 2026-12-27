/* global document, window */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = resolve(process.cwd());

/** @param {string} rel */
export const readRel = (rel) => readFileSync(resolve(ROOT, rel), "utf8");

/** @param {string} relPath */
export async function importOptional(relPath) {
  try {
    return await import(relPath);
  } catch {
    return null;
  }
}

/** @param {any} node @param {string} part */
function matchSimple(node, part) {
  if (!node || typeof node !== "object") return false;
  for (const tok of part.split(/(?=[.#\[])/)) {
    if (!tok) continue;
    if (tok.startsWith("#")) {
      if (node.id !== tok.slice(1)) return false;
    } else if (tok.startsWith(".")) {
      if (!node.classList?.contains(tok.slice(1))) return false;
    } else if (tok.startsWith("[")) {
      const mVal = tok.match(/^\[([^=\]]+)="([^"]*)"\]$/);
      if (mVal) {
        if (node.getAttribute?.(mVal[1]) !== mVal[2]) return false;
      } else {
        const mHas = tok.match(/^\[([^=\]]+)\]$/);
        if (!mHas || !node.hasAttribute?.(mHas[1])) return false;
      }
    } else if (node.tagName !== tok.toUpperCase()) {
      return false;
    }
  }
  return true;
}

/** @param {any} root @param {string} sel @returns {HTMLElement[]} */
export function qAll(root, sel) {
  if (!root) return [];
  const parts = sel.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return [];
  /** @type {any[]} */
  let scopes = [root];
  for (const part of parts) {
    /** @type {Set<any>} */
    const next = new Set();
    for (const sc of scopes) {
      /** @param {any} cur */
      const walk = (cur) => {
        for (const ch of cur.children || []) {
          if (matchSimple(ch, part)) next.add(ch);
          walk(ch);
        }
      };
      walk(sc);
    }
    scopes = [...next];
  }
  return /** @type {HTMLElement[]} */ (scopes);
}

/** @param {ParentNode | null | undefined} root @param {string} sel @returns {HTMLElement | null} */
export const qEl = (root, sel) => qAll(root, sel)[0] ?? null;

/** @param {ParentNode | null | undefined} root @param {string} sel */
export const clickEl = (root, sel) => qEl(root, sel)?.click();

/** @param {any} node @param {string} type @param {Record<string, any>} [extra] */
export function fireEv(node, type, extra = {}) {
  const ev = { type, target: node, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...extra };
  node?.dispatchEvent?.(ev);
  return ev;
}

/** @param {Partial<import("../src/core/types.js").PoseReference>} [overrides] */
export function makeWave2Pose(overrides = {}) {
  const lms = createDefaultSkeleton();
  return /** @type {import("../src/core/types.js").PoseReference} */ ({
    id: "custom-w2-1",
    name: "Исходная поза",
    source: "custom",
    category: "saved",
    framing: "full",
    framingLabel: "Полный рост",
    isCustom: true,
    imageDataUrl: "data:image/webp;base64,AA==",
    photoUrl: "./assets/images/pose-stand-straight.webp",
    aspect: 0.75,
    landmarks: lms,
    autoLandmarks: lms.map((p) => ({ ...p })),
    autoDetected: true,
    trackingMode: "skeleton",
    createdAt: 1700000000000,
    ...overrides
  });
}

export const SAMPLE_FACE_DATA = Object.freeze({
  yawDeg: 0,
  pitchDeg: 0,
  rollDeg: 0,
  centerX: 0.5,
  centerY: 0.45,
  radiusX: 0.16,
  radiusY: 0.22,
  eyeLineY: 0.4,
  noseOffsetX: 0,
  isProfile: false,
  autoDetected: true
});

export function makeSettingsActions(extra = {}) {
  return {
    onOpenPrivacySheet: vi.fn(),
    onOpenLangSheet: vi.fn(),
    onExportPoses: vi.fn(),
    onImportPoses: vi.fn(),
    ...extra
  };
}

export function makeCamActions(extra = {}) {
  return {
    onSwitchCamera: vi.fn(),
    onRetryCamera: vi.fn(),
    onManualShutter: vi.fn(),
    ...extra
  };
}

export function setupWave2Dom() {
  installPosesMinimalDom();
  /** @type {Record<string, Set<Function>>} */
  const docListeners = {};
  /** @type {Record<string, Set<Function>>} */
  const winListeners = {};
  /** @type {Array<{ observe: ReturnType<typeof vi.fn>, disconnect: ReturnType<typeof vi.fn>, trigger: () => void }>} */
  const resizeObservers = [];

  const baseCreate = document.createElement.bind(document);
  /** @param {any} el */
  const enhanceEl = (el) => {
    /** @type {Record<string, Set<Function>>} */
    const map = {};
    el.addEventListener = (/** @type {string} */ ev, /** @type {Function} */ fn) => {
      (map[ev] ||= new Set()).add(fn);
    };
    el.removeEventListener = (/** @type {string} */ ev, /** @type {Function} */ fn) => {
      map[ev]?.delete(fn);
    };
    el.dispatchEvent = (/** @type {any} */ ev) => {
      const evt = Object.assign(
        { target: el, preventDefault: vi.fn(), stopPropagation: vi.fn() },
        ev
      );
      for (const fn of [...(map[ev.type] || [])]) fn(evt);
      return true;
    };
    el.dataset = new Proxy(/** @type {Record<string, string>} */ ({}), {
      set(target, prop, val) {
        const s = String(val);
        target[String(prop)] = s;
        const attr = `data-${String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
        el.setAttribute(attr, s);
        return true;
      },
      deleteProperty(target, prop) {
        delete target[String(prop)];
        const attr = `data-${String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
        el.removeAttribute(attr);
        return true;
      }
    });
    el.querySelector = (/** @type {string} */ s) => qEl(el, s);
    el.querySelectorAll = (/** @type {string} */ s) => qAll(el, s);
    el.click = () => el.dispatchEvent({ type: "click" });
    el.blur = vi.fn(() => el.dispatchEvent({ type: "blur", relatedTarget: null }));
    el.select = vi.fn();
    el.contains = (/** @type {any} */ child) => {
      let cur = child;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentElement;
      }
      return false;
    };
    el.closest = (/** @type {string} */ sel) => {
      let cur = el;
      const cls = sel.startsWith(".") ? sel.slice(1) : "";
      while (cur) {
        if (cls && cur.classList?.contains?.(cls)) return cur;
        cur = cur.parentElement;
      }
      return null;
    };
    el.remove = () => {
      const list = el.parentElement?.children;
      const idx = Array.isArray(list) ? list.indexOf(el) : -1;
      if (idx >= 0) list.splice(idx, 1);
      el.parentElement = null;
    };
    el.scrollTop = 0;
    el.offsetLeft = 0;
    el.offsetWidth = 360;
    el.clientWidth = 360;
    el.clientHeight = 640;
    el.getBoundingClientRect = () => ({
      left: el.offsetLeft || 0,
      top: 0,
      width: el.offsetWidth || 360,
      height: el.clientHeight || 640,
      right: (el.offsetLeft || 0) + (el.offsetWidth || 360),
      bottom: el.clientHeight || 640
    });
    return el;
  };

  vi.spyOn(document, "createElement").mockImplementation((tag) => enhanceEl(baseCreate(tag)));
  const origNs = document.createElementNS.bind(document);
  vi.spyOn(document, "createElementNS").mockImplementation((ns, tag) => enhanceEl(origNs(ns, tag)));

  const htmlEl = enhanceEl(baseCreate("html"));
  const bodyEl = enhanceEl(baseCreate("body"));
  Object.assign(/** @type {any} */ (document), {
    documentElement: htmlEl,
    body: bodyEl,
    addEventListener: vi.fn((ev, fn) => (docListeners[ev] ||= new Set()).add(fn)),
    removeEventListener: vi.fn((ev, fn) => docListeners[ev]?.delete(fn)),
    dispatchEvent: (/** @type {any} */ ev) => {
      for (const fn of [...(docListeners[ev.type] || [])]) fn(ev);
      return true;
    },
    querySelector: (/** @type {string} */ sel) => bodyEl.querySelector(sel)
  });

  Object.assign(/** @type {any} */ (window), {
    setTimeout: (/** @type {() => void} */ fn, /** @type {number} */ ms) =>
      globalThis.setTimeout(fn, ms),
    clearTimeout: (/** @type {number} */ id) => globalThis.clearTimeout(id),
    requestAnimationFrame: (/** @type {(t: number) => void} */ cb) => (cb(0), 1),
    cancelAnimationFrame: vi.fn(),
    addEventListener: vi.fn((ev, fn) => (winListeners[ev] ||= new Set()).add(fn)),
    removeEventListener: vi.fn((ev, fn) => winListeners[ev]?.delete(fn)),
    matchMedia: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
    speechSynthesis: { speak: vi.fn(), cancel: vi.fn() }
  });

  vi.stubGlobal(
    "Image",
    class MockImage {
      constructor() {
        this.src = "";
        this.complete = false;
        this.naturalWidth = 600;
        this.naturalHeight = 800;
        this.addEventListener = vi.fn();
        this.removeEventListener = vi.fn();
      }
    }
  );
  vi.stubGlobal(
    "ResizeObserver",
    class MockResizeObserver {
      /** @param {() => void} cb */
      constructor(cb) {
        this.observe = vi.fn();
        this.disconnect = vi.fn();
        this.trigger = () => cb();
        resizeObservers.push(this);
      }
    }
  );

  return {
    htmlEl,
    bodyEl,
    resizeObservers,
    dispatchDoc(/** @type {string} */ ev, /** @type {any} */ payload = {}) {
      const evt = Object.assign(
        { type: ev, preventDefault: vi.fn(), stopPropagation: vi.fn() },
        payload
      );
      for (const fn of [...(docListeners[ev] || [])]) fn(evt);
      return evt;
    },
    dispatchWin(/** @type {string} */ ev, /** @type {any} */ payload = {}) {
      const evt = Object.assign(
        { type: ev, preventDefault: vi.fn(), stopPropagation: vi.fn() },
        payload
      );
      for (const fn of [...(winListeners[ev] || [])]) fn(evt);
      return evt;
    }
  };
}
