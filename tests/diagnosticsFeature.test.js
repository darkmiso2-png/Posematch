/* global window */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DIAGNOSTICS_MAX_ERRORS,
  SUPPORT_ISSUE_URL,
  appendDiagnosticError,
  formatDiagnosticsReport
} from "../src/core/diagnosticsLogic.js";
import * as clipboardService from "../src/services/clipboardService.js";
import {
  collectDiagnosticsSnapshot,
  installGlobalErrorCapture,
  recordDiagnosticError,
  resetServiceWorkerCache
} from "../src/services/diagnosticsService.js";
import { getState } from "../src/state/store.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";

function createMinimalDiagnosticsDom() {
  /** @param {string} tag */
  const makeEl = (tag) => {
    const classes = new Set();
    /** @type {Record<string, string>} */
    const attrs = {};
    /** @type {Record<string, Array<(e?: any) => void>>} */
    const listeners = {};
    const el = {
      tagName: tag.toUpperCase(),
      children: /** @type {any[]} */ ([]),
      dataset: /** @type {Record<string, string>} */ ({}),
      style: { setProperty: vi.fn() },
      className: "",
      textContent: "",
      disabled: false,
      href: "",
      target: "",
      rel: "",
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        toggle: (n, f) => {
          const next = f !== undefined ? f : !classes.has(n);
          if (next) classes.add(n);
          else classes.delete(n);
          return next;
        },
        contains: (n) => classes.has(n)
      },
      setAttribute: (k, v) => {
        attrs[k] = String(v);
      },
      getAttribute: (k) => attrs[k] ?? null,
      appendChild: (c) => (el.children.push(c), c),
      append: (...nodes) => el.children.push(...nodes),
      replaceChildren: (...nodes) => {
        el.children = [...nodes];
      },
      addEventListener: (ev, fn) => {
        (listeners[ev] = listeners[ev] || []).push(fn);
      },
      removeEventListener: () => {},
      click: () => {
        if (!el.disabled) (listeners.click || []).forEach((fn) => fn({ target: el }));
      }
    };
    return el;
  };
  /** @param {any} node @param {(n: any) => boolean} pred @returns {any[]} */
  const findAll = (node, pred) => [
    ...(pred(node) ? [node] : []),
    ...(node.children || []).flatMap((c) => findAll(c, pred))
  ];
  vi.stubGlobal("window", {
    setTimeout: vi.fn((fn, ms) => globalThis.setTimeout(fn, ms)),
    clearTimeout: vi.fn((id) => globalThis.clearTimeout(id)),
    matchMedia: vi.fn(() => ({ matches: false })),
    location: { reload: vi.fn() }
  });
  vi.stubGlobal("document", {
    createElement: (tag) => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag)
  });
  return { makeEl, findAll };
}

/** @type {Array<() => void>} */
const cleanups = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("diagnosticsLogic (0.17b)", () => {
  it("keeps at most 5 errors in ring buffer and normalizes Error, string & null", () => {
    /** @type {import("../src/core/diagnosticsLogic.js").DiagnosticErrorEntry[]} */
    let buf = [];
    buf = appendDiagnosticError(buf, "s1", new Error("Boom 1"), 1000);
    buf = appendDiagnosticError(buf, "s2", "String err 2", 2000);
    buf = appendDiagnosticError(buf, "s3", null, 3000);
    buf = appendDiagnosticError(buf, "s4", "Err 4", 4000);
    buf = appendDiagnosticError(buf, "s5", "Err 5", 5000);
    buf = appendDiagnosticError(buf, "s6", "Err 6", 6000);

    expect(buf).toHaveLength(DIAGNOSTICS_MAX_ERRORS);
    expect(buf[0].source).toBe("s2");
    expect(buf[0].message).toBe("String err 2");
    expect(buf[1].message).toBe("Неизвестная ошибка");
    expect(buf[4].source).toBe("s6");
  });

  it("formats diagnostics report with runtime metadata and empty or populated errors", () => {
    const baseSnap = {
      appVersion: "Pozy v1.3",
      cacheName: "posematch-shell-v2",
      userAgent: "TestUA/1.0",
      platform: "Linux",
      webgl: /** @type {const} */ ("webgl2"),
      camera: "available (permission: granted)",
      serviceWorker: "active"
    };
    const emptyReport = formatDiagnosticsReport({ ...baseSnap, errors: [] });
    expect(emptyReport).toContain("Pozy v1.3 (posematch-shell-v2)");
    expect(emptyReport).toContain("TestUA/1.0");
    expect(emptyReport).toContain("WebGL: webgl2");
    expect(emptyReport).toContain("Камера: available (permission: granted)");
    expect(emptyReport).toContain("Service Worker: active");
    expect(emptyReport).toContain("Ошибок не зафиксировано");

    const withErrors = formatDiagnosticsReport({
      ...baseSnap,
      webgl: "unavailable",
      errors: [{ timestamp: 1700000000000, source: "mediapipe", message: "WASM failed" }]
    });
    expect(withErrors).toContain("(mediapipe) WASM failed");
  });
});

describe("diagnosticsService (0.17b)", () => {
  it("installs global error listeners once and collects snapshot without leaking WebGL", async () => {
    const listeners = /** @type {Record<string, Function[]>} */ ({});
    vi.stubGlobal("window", {
      addEventListener: vi.fn((ev, fn) => {
        listeners[ev] = listeners[ev] || [];
        listeners[ev].push(fn);
      }),
      removeEventListener: vi.fn()
    });
    const loseContext = vi.fn();
    vi.stubGlobal("document", {
      createElement: vi.fn(() => ({
        getContext: vi.fn((kind) =>
          kind === "webgl2" ? { getExtension: vi.fn(() => ({ loseContext })) } : null
        )
      }))
    });
    vi.stubGlobal("navigator", {
      userAgent: "MockBrowser/2.0",
      platform: "Android",
      mediaDevices: { getUserMedia: vi.fn() },
      permissions: { query: vi.fn(async () => ({ state: "granted" })) },
      serviceWorker: { controller: {} }
    });

    const uninstall1 = installGlobalErrorCapture();
    const uninstall2 = installGlobalErrorCapture();
    cleanups.push(uninstall1);
    expect(uninstall1).toBe(uninstall2);
    expect(window.addEventListener).toHaveBeenCalledTimes(2);

    recordDiagnosticError("test", "Manual error");
    listeners.error[0]({ message: "Global crash" });

    const snap = await collectDiagnosticsSnapshot();
    expect(snap.userAgent).toBe("MockBrowser/2.0");
    expect(snap.webgl).toBe("webgl2");
    expect(loseContext).toHaveBeenCalledTimes(1);
    expect(snap.camera).toBe("available (permission: granted)");
    expect(snap.serviceWorker).toBe("active");
    expect(snap.errors.some((e) => e.message === "Global crash")).toBe(true);
  });

  it("resets service worker registrations & caches and handles missing APIs", async () => {
    const unregisterA = vi.fn(async () => true);
    const unregisterB = vi.fn(async () => true);
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistrations: vi.fn(async () => [
          { unregister: unregisterA },
          { unregister: unregisterB }
        ])
      }
    });
    const deleteCache = vi.fn(async () => true);
    vi.stubGlobal("caches", {
      keys: vi.fn(async () => ["posematch-shell-v2", "posematch-cdn-v1"]),
      delete: deleteCache
    });

    const res = await resetServiceWorkerCache();
    expect(res).toEqual({ ok: true, clearedCaches: 2, unregisteredWorkers: 2 });
    expect(unregisterA).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledWith("posematch-shell-v2");

    vi.stubGlobal("navigator", {});
    vi.stubGlobal("caches", undefined);
    const fallback = await resetServiceWorkerCache();
    expect(fallback).toEqual({ ok: true, clearedCaches: 0, unregisteredWorkers: 0 });
  });
});

describe("Settings Diagnostics section UI (0.17b)", () => {
  it("copies report with toast, resets cache with onReload & renders safe issue link", async () => {
    const { makeEl, findAll } = createMinimalDiagnosticsDom();
    vi.stubGlobal("navigator", { userAgent: "UI-Test-Agent", platform: "MacIntel" });
    vi.spyOn(clipboardService, "copyTextSafe").mockResolvedValue(true);

    const root = makeEl("section");
    const onToast = vi.fn();
    const onReload = vi.fn();
    const screen = createSettingsScreen(/** @type {any} */ (root), {
      onOpenPrivacySheet: vi.fn(),
      onOpenLangSheet: vi.fn(),
      onExportPoses: vi.fn(),
      onImportPoses: vi.fn(),
      onToast,
      onReload
    });
    screen.render(getState());

    const copyBtn = findAll(root, (n) => n.dataset?.action === "copy-diagnostics")[0];
    copyBtn.click();
    await vi.waitFor(() => {
      expect(clipboardService.copyTextSafe).toHaveBeenCalledTimes(1);
      expect(onToast).toHaveBeenCalledWith("Отчёт скопирован", { star: true });
    });
    expect(vi.mocked(clipboardService.copyTextSafe).mock.calls[0][0]).toContain("UI-Test-Agent");

    vi.useFakeTimers();
    const resetBtn = findAll(root, (n) => n.dataset?.action === "reset-sw-cache")[0];
    resetBtn.click();
    const confirmResetBtn = findAll(root, (n) => n.dataset?.action === "cache-reset-confirm")[0];
    confirmResetBtn.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(onToast).toHaveBeenCalledWith("Кэш сброшен — обновляю...");
    expect(onReload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(400);
    expect(onReload).toHaveBeenCalledTimes(1);
    vi.useRealTimers();

    const issueLink = findAll(root, (n) => n.dataset?.action === "report-issue")[0];
    expect(issueLink.tagName).toBe("A");
    expect(issueLink.href).toBe(SUPPORT_ISSUE_URL);
    expect(issueLink.target).toBe("_blank");
    expect(issueLink.rel).toBe("noopener noreferrer");
    screen.destroy();
  });
});
