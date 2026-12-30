/* global URL */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NATIVE_SHOTS_CACHE_DIR,
  PUBLIC_SHARE_BASE_URL,
  detectNativeCapacitorRuntime,
  isSafeNativeCacheRelativePath,
  resolveCanonicalShareBaseUrl
} from "../src/core/nativePlatformLogic.js";
import { canRegisterServiceWorker } from "../src/core/pwaLogic.js";
import { buildCapturedShotRecord } from "../src/core/shotRecordLogic.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import {
  Haptics,
  isHapticsVibrationSupported,
  setNativeHapticsProvider
} from "../src/services/hapticsService.js";
import { registerPwaServiceWorker } from "../src/services/pwaService.js";
import { revokeShotObjectUrl, revokeShotsObjectUrls } from "../src/services/shotMediaService.js";
import { createShotActions } from "../src/state/shotActions.js";
import { importOptional } from "./wave2AuditTestHelpers.js";

afterEach(() => {
  setCapacitorGlobalForTest(undefined);
  setNativeHapticsProvider(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Step 3 Android Capacitor Shell — Frozen Acceptance Cases (AC-601..AC-609)", () => {
  it("AC-601: detectNativeCapacitorRuntime distinguishes Android native, web, null, empty, and throwing getters", () => {
    expect(
      detectNativeCapacitorRuntime({
        isNativePlatform: () => true,
        getPlatform: () => "android"
      })
    ).toEqual({ isNative: true, platform: "android" });

    expect(
      detectNativeCapacitorRuntime({
        isNativePlatform: () => false,
        getPlatform: () => "web"
      })
    ).toEqual({ isNative: false, platform: "web" });

    expect(detectNativeCapacitorRuntime(null)).toEqual({ isNative: false, platform: "web" });
    expect(detectNativeCapacitorRuntime({})).toEqual({ isNative: false, platform: "web" });
    expect(
      detectNativeCapacitorRuntime({
        isNativePlatform() {
          throw new Error("getter crash");
        }
      })
    ).toEqual({ isNative: false, platform: "web" });
  });

  it("AC-602: canRegisterServiceWorker blocks native Capacitor while preserving HTTPS PWA compatibility", () => {
    expect(
      canRegisterServiceWorker({
        hasServiceWorker: true,
        isSecureContext: true,
        protocol: "https:",
        hostname: "localhost",
        isNativeCapacitor: true
      })
    ).toBe(false);

    expect(
      canRegisterServiceWorker({
        hasServiceWorker: true,
        isSecureContext: true,
        protocol: "https:",
        hostname: "localhost",
        isNativeCapacitor: false
      })
    ).toBe(true);

    expect(
      canRegisterServiceWorker({
        hasServiceWorker: true,
        isSecureContext: true,
        protocol: "https:",
        hostname: "darkmiso2-png.github.io"
      })
    ).toBe(true);
  });

  it("AC-603: registerPwaServiceWorker skips registration and unregisters stale SWs in native Capacitor", async () => {
    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {}
    });
    const register = vi.fn(async () => ({}));
    const unreg1 = vi.fn(async () => true);
    const unreg2 = vi.fn(async () => true);
    const getRegistrations = vi.fn(async () => [{ unregister: unreg1 }, { unregister: unreg2 }]);

    vi.stubGlobal("window", {
      isSecureContext: true,
      location: { protocol: "https:", hostname: "localhost" },
      addEventListener: vi.fn()
    });
    vi.stubGlobal("navigator", {
      serviceWorker: { register, getRegistrations }
    });
    vi.stubGlobal("document", { readyState: "complete" });

    const registered = await registerPwaServiceWorker();
    expect(registered).toBe(false);
    expect(register).not.toHaveBeenCalled();
    expect(getRegistrations).toHaveBeenCalledTimes(1);
    expect(unreg1).toHaveBeenCalledTimes(1);
    expect(unreg2).toHaveBeenCalledTimes(1);
  });

  it("AC-604: resolveCanonicalShareBaseUrl maps native local origins to public URL and preserves web URLs", () => {
    expect(
      resolveCanonicalShareBaseUrl({ locationHref: "https://localhost/", isNative: true })
    ).toBe(PUBLIC_SHARE_BASE_URL);
    expect(
      resolveCanonicalShareBaseUrl({
        locationHref: "capacitor://localhost/index.html",
        isNative: true
      })
    ).toBe(PUBLIC_SHARE_BASE_URL);
    expect(
      resolveCanonicalShareBaseUrl({
        locationHref: "https://darkmiso2-png.github.io/Posematch/#tab=ideas",
        isNative: false
      })
    ).toBe("https://darkmiso2-png.github.io/Posematch/#tab=ideas");
    expect(resolveCanonicalShareBaseUrl({ locationHref: "", isNative: false })).toBe(
      PUBLIC_SHARE_BASE_URL
    );
    expect(resolveCanonicalShareBaseUrl({ locationHref: "not-a-url", isNative: false })).toBe(
      PUBLIC_SHARE_BASE_URL
    );
  });

  it("AC-605: isSafeNativeCacheRelativePath accepts valid cacheDir paths and rejects traversal attacks", () => {
    expect(isSafeNativeCacheRelativePath("pozy_shots/shot-123.jpg", NATIVE_SHOTS_CACHE_DIR)).toBe(
      true
    );
    for (const bad of [
      "../secrets.txt",
      "pozy_shots/../a.jpg",
      "/etc/passwd",
      "pozy_shots/%2e%2e/a.jpg",
      "pozy_shots\\a.jpg",
      "",
      null
    ]) {
      expect(isSafeNativeCacheRelativePath(bad, NATIVE_SHOTS_CACHE_DIR)).toBe(false);
    }
  });

  it("AC-606: buildCapturedShotRecord propagates nativeFilePath when present and omits it for legacy frames", () => {
    const nativeShot = buildCapturedShotRecord({
      activeRef: null,
      mirrorRefSetting: false,
      overlayFlipX: false,
      userLandmarks: null,
      mirrorCamera: false,
      score: 0,
      frame: {
        imageBlob: null,
        imageUrl: "https://localhost/_capacitor_file_/x.jpg",
        nativeFilePath: "pozy_shots/s1.jpg"
      }
    });
    expect(nativeShot.nativeFilePath).toBe("pozy_shots/s1.jpg");

    const webShot = buildCapturedShotRecord({
      activeRef: null,
      mirrorRefSetting: false,
      overlayFlipX: false,
      userLandmarks: null,
      mirrorCamera: false,
      score: 0,
      frame: { imageBlob: null, imageUrl: "blob:https://pozy.local/1" }
    });
    expect("nativeFilePath" in webShot).toBe(false);
  });

  it("AC-607: revokeShotObjectUrl cleans nativeFilePath before blob guard and blocks traversal paths", () => {
    const deleteCachedShot = vi.fn(async () => ({ deleted: true }));
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: { PozyNativeMedia: { deleteCachedShot } }
    });
    revokeShotObjectUrl({
      imageUrl: "https://localhost/_capacitor_file_/s1.jpg",
      nativeFilePath: "pozy_shots/s1.jpg"
    });
    expect(deleteCachedShot).toHaveBeenCalledWith({ filePath: "pozy_shots/s1.jpg" });
    expect(revokeSpy).not.toHaveBeenCalled();

    deleteCachedShot.mockClear();
    revokeShotsObjectUrls([/** @type {any} */ ({ imageUrl: "", nativeFilePath: "../evil.jpg" })]);
    expect(deleteCachedShot).not.toHaveBeenCalled();

    setCapacitorGlobalForTest(null);
    revokeShotObjectUrl({ imageUrl: "blob:https://app/1" });
    expect(revokeSpy).toHaveBeenCalledWith("blob:https://app/1");
    expect(deleteCachedShot).not.toHaveBeenCalled();
  });

  it("AC-608: createShotActions cleans nativeFilePath on LRU eviction, deleteShot, clearShots, and keeps it during Undo", () => {
    const deleteCachedShot = vi.fn(async () => ({ deleted: true }));
    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: { PozyNativeMedia: { deleteCachedShot } }
    });
    /** @type {any} */
    const state = { shots: [], selectedShotId: null, showSkeletonOverlay: false };
    const actions = createShotActions(state, () => {});
    /** @param {number} n */
    const makeShot = (n) =>
      /** @type {any} */ ({
        id: `sh-${n}`,
        referenceId: "",
        imageUrl: `https://localhost/_capacitor_file_/shot-${n}.jpg`,
        nativeFilePath: `pozy_shots/shot-${n}.jpg`,
        score: 0,
        userLandmarks: null,
        refLandmarks: null,
        createdAt: n
      });

    for (let i = 1; i <= 31; i += 1) actions.addCapturedShot(makeShot(i));
    expect(deleteCachedShot).toHaveBeenCalledWith({ filePath: "pozy_shots/shot-1.jpg" });

    deleteCachedShot.mockClear();
    const detached = actions.detachShotForUndo("sh-31");
    expect(detached.removed).toBe(true);
    expect(deleteCachedShot).not.toHaveBeenCalled();
    if (detached.removed) {
      expect(actions.restoreDetachedShot(detached.shot, detached.index)).toBe(true);
    }
    expect(deleteCachedShot).not.toHaveBeenCalled();

    expect(actions.deleteShot("sh-31")).toBe(true);
    expect(deleteCachedShot).toHaveBeenCalledWith({ filePath: "pozy_shots/shot-31.jpg" });

    deleteCachedShot.mockClear();
    const remaining = state.shots.length;
    expect(actions.clearShots()).toBe(remaining);
    expect(deleteCachedShot).toHaveBeenCalledTimes(remaining);
  });

  it("AC-609: installNativeHapticsBridge binds Capacitor Haptics safely and restores web mode on uninstall", async () => {
    const mod = await importOptional("../src/services/nativeHapticsBridge.js");
    expect(mod?.installNativeHapticsBridge).toBeTypeOf("function");
    expect(mod?.uninstallNativeHapticsBridge).toBeTypeOf("function");

    const selectionChanged = vi.fn(async () => {});
    const impact = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("haptics unavailable"))
      .mockResolvedValueOnce(undefined);

    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: { Haptics: { selectionChanged, impact } }
    });

    expect(mod.installNativeHapticsBridge()).toBe(true);
    expect(isHapticsVibrationSupported()).toBe(true);
    Haptics.tick();
    Haptics.tap();
    Haptics.focusLock();
    Haptics.shutter();
    await Promise.resolve();

    expect(selectionChanged).toHaveBeenCalledTimes(1);
    expect(impact).toHaveBeenNthCalledWith(1, { style: "LIGHT" });
    expect(impact).toHaveBeenNthCalledWith(2, { style: "MEDIUM" });
    expect(impact).toHaveBeenNthCalledWith(3, { style: "HEAVY" });

    mod.uninstallNativeHapticsBridge();
    selectionChanged.mockClear();
    Haptics.tick();
    expect(selectionChanged).not.toHaveBeenCalled();
  });
});
