/* global document, localStorage */
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import { formatDiagnosticsReport } from "../src/core/diagnosticsLogic.js";
import { t } from "../src/core/i18n.js";
import * as audioFxV13 from "../src/services/audioFxV13.js";
import { setActiveCameraAdapter } from "../src/services/cameraSessionAdapter.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import * as clipboardService from "../src/services/clipboardService.js";
import * as cutoutSvc from "../src/services/cutoutCacheService.js";
import * as diagSvc from "../src/services/diagnosticsService.js";
import { clearShots, getState, updateSettings } from "../src/state/store.js";
import { createSettingsCacheResetDialog } from "../src/ui/screens/settingsCacheResetDialog.js";
import { createDiagnosticsSection } from "../src/ui/screens/settingsDiagnosticsSection.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import { installNativeCameraBridgeMock } from "./helpers/nativeCameraBridgeMock.js";
import { clickEl, makeSettingsActions, qEl, setupWave2Dom } from "./wave2AuditTestHelpers.js";

const CYRILLIC_RE = /[А-Яа-яЁё]/;
const FORBIDDEN_CAM_RU_RE = /(?:^|[^А-Яа-яЁё])(?:фронт\w*|тыл\w*)(?=$|[^А-Яа-яЁё])/iu;
const flushMicro = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

afterEach(() => {
  setActiveCameraAdapter(null);
  setCapacitorGlobalForTest(undefined);
  updateSettings({ ...DEFAULT_SETTINGS });
  clearShots();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Step 4 Regression — diagnosticsLogic & i18n RU/EN native markers", () => {
  it("formats RU/EN native diagnostics report with CameraX, mlDelegate, gpuFallbackReason, heavyModelReady & hardware flash", () => {
    const base = {
      appVersion: "Pozy v1.3",
      cacheName: "posematch-shell-v6",
      userAgent: "AndroidWebView/124",
      platform: "capacitor-android",
      webgl: /** @type {const} */ ("webgl2"),
      camera: "camerax (permission: granted)",
      backend: /** @type {const} */ ("native"),
      flash: {
        torchSupported: true,
        facingMode: /** @type {const} */ ("environment"),
        lastFlashMode: /** @type {const} */ ("on"),
        lastFlashMethod: /** @type {const} */ ("hardware")
      },
      serviceWorker: "disabled (native)",
      errors: []
    };

    const cpuRu = formatDiagnosticsReport(
      {
        ...base,
        nativeEngine: {
          cameraStack: "camerax",
          mlDelegate: "cpu",
          gpuFallbackReason: "crash_guard",
          heavyModelReady: true
        }
      },
      "RU"
    );
    const cpuEn = formatDiagnosticsReport(
      {
        ...base,
        nativeEngine: {
          cameraStack: "camerax",
          mlDelegate: "cpu",
          gpuFallbackReason: "crash_guard",
          heavyModelReady: true
        }
      },
      "EN"
    );

    for (const rep of [cpuRu, cpuEn]) {
      expect(rep.toLowerCase()).toContain("native");
      expect(rep).toContain("CameraX");
      expect(rep).toContain("mlDelegate=cpu");
      expect(rep).toContain("gpuFallbackReason=crash_guard");
      expect(rep).toContain("heavyModelReady=ready");
      expect(rep).toContain("hardware");
    }
    expect(cpuEn).not.toMatch(CYRILLIC_RE);

    const gpuDownloading = formatDiagnosticsReport(
      {
        ...base,
        nativeEngine: {
          cameraStack: "camerax",
          mlDelegate: "gpu",
          gpuFallbackReason: null,
          heavyModelReady: false,
          heavyDownloading: true
        }
      },
      "EN"
    );
    expect(gpuDownloading).toContain("mlDelegate=gpu");
    expect(gpuDownloading).toContain("heavyModelReady=downloading");
    expect(gpuDownloading).not.toContain("gpuFallbackReason=");

    const gpuOnDemand = formatDiagnosticsReport(
      {
        ...base,
        nativeEngine: {
          cameraStack: "camerax",
          mlDelegate: "gpu",
          gpuFallbackReason: null,
          heavyModelReady: false,
          heavyDownloading: false
        }
      },
      "RU"
    );
    expect(gpuOnDemand).toContain("heavyModelReady=on-demand");

    const webOnly = formatDiagnosticsReport({ ...base, backend: "web", nativeEngine: null }, "RU");
    expect(webOnly).not.toContain("CameraX");
    expect(webOnly).not.toContain("mlDelegate=");
  });

  it("maintains strict RU/EN parity with 0 middots, 0 Cyrillic in EN & 0 forbidden camera words on new keys", () => {
    const keys = [
      "set.diagResetSubNative",
      "set.diagClearedNative",
      "set.cacheDlgTitleNative",
      "set.cacheDlgDescNative",
      "set.cacheDlgConfirmNative",
      "diag.nativeEngine"
    ];
    for (const key of keys) {
      const ru = t(key, "RU");
      const en = t(key, "EN");
      expect(ru, key).toBeTruthy();
      expect(en, key).toBeTruthy();
      expect(ru, key).not.toBe(key);
      expect(en, key).not.toBe(key);
      expect(en, key).not.toMatch(CYRILLIC_RE);
      expect(ru, key).not.toMatch(FORBIDDEN_CAM_RU_RE);
      expect(ru, key).not.toContain("\u00B7");
      expect(en, key).not.toContain("\u00B7");
    }
  });
});

describe("Step 4 Regression — diagnosticsService (idle native snapshot & resetNativeAppCache)", () => {
  it("queries PozyNativeCamera + PozyNativeVision via Promise.allSettled when activeAdapter is null", async () => {
    const mock = installNativeCameraBridgeMock({
      mlDelegate: "cpu",
      gpuFallbackReason: "gpu_blocklist",
      torchSupported: true,
      heavyModelReady: false,
      heavyDownloading: true
    });
    const getUserMedia = vi.fn();
    vi.stubGlobal("navigator", {
      userAgent: "PozyAndroid/1.5",
      mediaDevices: { getUserMedia }
    });
    setActiveCameraAdapter(null);

    const snap = await diagSvc.collectDiagnosticsSnapshot();
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(mock.cameraPlugin.getDiagnostics).toHaveBeenCalledTimes(1);
    expect(mock.visionPlugin.getVisionStatus).toHaveBeenCalledTimes(1);
    expect(snap.backend).toBe("native");
    expect(snap.platform).toBe("capacitor-android");
    expect(snap.serviceWorker).toBe("disabled (native)");
    expect(snap.camera).toBe("camerax (permission: granted)");
    expect(snap.flash?.torchSupported).toBe(true);
    expect(snap.nativeEngine).toEqual({
      cameraStack: "camerax",
      mlDelegate: "cpu",
      gpuFallbackReason: "gpu_blocklist",
      heavyModelReady: false,
      heavyModelBytes: 0,
      heavyDownloading: true
    });

    mock.cameraPlugin.getDiagnostics.mockRejectedValueOnce(new Error("cam_err"));
    mock.setState({ heavyModelReady: true, heavyModelBytes: 30_664_242, heavyDownloading: false });
    const partialSnap = await diagSvc.collectDiagnosticsSnapshot();
    expect(partialSnap.backend).toBe("native");
    expect(partialSnap.camera).toBe("camerax (permission: unavailable)");
    expect(partialSnap.nativeEngine?.heavyModelReady).toBe(true);
    expect(partialSnap.nativeEngine?.heavyModelBytes).toBe(30_664_242);
  });

  it("merges PozyNativeVision status into active native adapter diagnostics", async () => {
    installNativeCameraBridgeMock({ heavyModelReady: true, heavyModelBytes: 30_664_242 });
    setActiveCameraAdapter(
      /** @type {any} */ ({
        kind: "native",
        getDiagnosticsStatus: vi.fn(async () => ({
          backend: "native",
          camera: "camerax (permission: granted)",
          flash: {
            torchSupported: true,
            facingMode: "environment",
            lastFlashMode: "on",
            lastFlashMethod: "hardware"
          },
          nativeEngine: { cameraStack: "camerax", mlDelegate: "gpu", gpuFallbackReason: null }
        }))
      })
    );

    const snap = await diagSvc.collectDiagnosticsSnapshot();
    expect(snap.flash?.lastFlashMethod).toBe("hardware");
    expect(snap.nativeEngine).toMatchObject({
      cameraStack: "camerax",
      mlDelegate: "gpu",
      heavyModelReady: true,
      heavyModelBytes: 30_664_242,
      heavyDownloading: false
    });
  });

  it("runs all resetNativeAppCache steps via Promise.allSettled, isolates plugin errors & preserves localStorage", async () => {
    const mock = installNativeCameraBridgeMock();
    const storeMap = new Map([
      ["pozy_settings_v1", '{"lang":"RU"}'],
      ["pozy_custom_poses", "[]"]
    ]);
    vi.stubGlobal("localStorage", {
      getItem: (/** @type {string} */ k) => storeMap.get(k) ?? null,
      setItem: (/** @type {string} */ k, /** @type {string} */ v) => storeMap.set(k, v),
      removeItem: (/** @type {string} */ k) => storeMap.delete(k),
      clear: () => storeMap.clear()
    });

    const onClearShots = vi.fn();
    const clearCutoutsSpy = vi.spyOn(cutoutSvc, "clearAllCutouts").mockResolvedValue(undefined);
    const okRes = await diagSvc.resetNativeAppCache({ onClearShots });
    expect(okRes).toEqual({ ok: true, deletedFiles: 2 });
    expect(mock.mediaPlugin.purgeShotCache).toHaveBeenCalledWith({ includeCurrentSession: true });
    expect(clearCutoutsSpy).toHaveBeenCalledTimes(1);
    expect(mock.visionPlugin.disposeImageModels).toHaveBeenCalledTimes(1);
    expect(onClearShots).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("pozy_settings_v1")).toBe('{"lang":"RU"}');
    expect(localStorage.getItem("pozy_custom_poses")).toBe("[]");

    mock.visionPlugin.disposeImageModels.mockRejectedValueOnce(new Error("busy"));
    const onClearShots2 = vi.fn();
    const partialRes = await diagSvc.resetNativeAppCache({ onClearShots: onClearShots2 });
    expect(partialRes).toEqual({ ok: false, deletedFiles: 2 });
    expect(onClearShots2).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("pozy_settings_v1")).toBe('{"lang":"RU"}');
  });
});

describe("Step 4 Regression — Settings Diagnostics & Cache Reset Dialog (Native vs Web AC-215)", () => {
  it("uses native copy, invokes resetNativeAppCache + onClearShots without reload, and handles partial error in native", async () => {
    setupWave2Dom();
    const mock = installNativeCameraBridgeMock({ mlDelegate: "gpu", heavyModelReady: true });
    const swSpy = vi.spyOn(diagSvc, "resetServiceWorkerCache");
    const errThudSpy = vi.spyOn(audioFxV13, "playErrorThud").mockImplementation(() => {});
    const copySpy = vi.spyOn(clipboardService, "copyTextSafe").mockResolvedValue(true);

    const [onToast, onReload, onClearShots] = [vi.fn(), vi.fn(), vi.fn()];
    const root = document.createElement("section");
    const screen = createSettingsScreen(
      root,
      makeSettingsActions({ onToast, onReload, onClearShots })
    );
    screen.render(getState());

    const resetBtn = qEl(root, '[data-action="reset-sw-cache"]');
    expect(resetBtn?.textContent || "").not.toMatch(/Service Worker/i);

    resetBtn?.click();
    const dialog = qEl(root, '[role="alertdialog"]');
    expect(dialog?.hidden).toBe(false);
    expect(dialog?.textContent || "").toContain("Очистить кэш приложения?");
    expect(dialog?.textContent || "").toMatch(/снимк.*сесси/i);
    expect(dialog?.textContent || "").toContain("Призрака");

    clickEl(root, '[data-action="cache-reset-confirm"]');
    await flushMicro();
    expect(swSpy).not.toHaveBeenCalled();
    expect(onReload).not.toHaveBeenCalled();
    expect(mock.mediaPlugin.purgeShotCache).toHaveBeenCalledWith({ includeCurrentSession: true });
    expect(onClearShots).toHaveBeenCalledTimes(1);
    expect(onToast).toHaveBeenCalledWith("Кэш приложения очищен", { star: true });

    updateSettings({ lang: "EN" });
    screen.render(getState());
    expect(dialog?.textContent || "").toContain("Clear app cache?");
    expect(dialog?.textContent || "").not.toMatch(CYRILLIC_RE);

    onToast.mockClear();
    mock.visionPlugin.disposeImageModels.mockRejectedValueOnce(new Error("fail"));
    resetBtn?.click();
    clickEl(root, '[data-action="cache-reset-confirm"]');
    await flushMicro();
    expect(errThudSpy).toHaveBeenCalledWith(false);
    expect(onToast).toHaveBeenCalledWith("Could not fully clear cache", { tone: "error" });
    expect(onReload).not.toHaveBeenCalled();

    clickEl(root, '[data-action="copy-diagnostics"]');
    await flushMicro();
    expect(copySpy).toHaveBeenCalledTimes(1);
    expect(copySpy.mock.calls[0]?.[0]).toContain("CameraX");
    screen.destroy();
  });

  it("preserves exact web AC-215 behavior (direct resetServiceWorkerCache + 400ms reload + web dialog copy)", async () => {
    vi.useFakeTimers();
    setupWave2Dom();
    setCapacitorGlobalForTest(null);
    const swSpy = vi
      .spyOn(diagSvc, "resetServiceWorkerCache")
      .mockResolvedValue({ ok: true, clearedCaches: 2, unregisteredWorkers: 1 });
    const nativeSpy = vi.spyOn(diagSvc, "resetNativeAppCache");
    const [onToast, onReload] = [vi.fn(), vi.fn()];

    const sec = createDiagnosticsSection({ onToast, onReload });
    const dlg = createSettingsCacheResetDialog({ onConfirm: vi.fn() });
    expect(dlg.dialog.textContent || "").toContain("Сбросить кэш приложения?");
    expect(dlg.dialog.textContent || "").toContain("Service Worker");
    dlg.destroy();

    qEl(sec.el, '[data-action="reset-sw-cache"]')?.click();
    expect(sec.isDialogOpen()).toBe(true);
    clickEl(sec.dialogEl, '[data-action="cache-reset-confirm"]');
    await vi.advanceTimersByTimeAsync(0);
    expect(swSpy).toHaveBeenCalledTimes(1);
    expect(nativeSpy).not.toHaveBeenCalled();
    expect(onToast).toHaveBeenCalledWith("Кэш сброшен — обновляю...");
    await vi.advanceTimersByTimeAsync(400);
    expect(onReload).toHaveBeenCalledTimes(1);
    sec.destroy();
  });
});
