import { afterEach, describe, expect, it, vi } from "vitest";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import { createAppNativeWiring } from "../src/ui/appNativeWiring.js";

afterEach(() => {
  setCapacitorGlobalForTest(undefined);
  vi.restoreAllMocks();
});

/** @param {Partial<Parameters<typeof createAppNativeWiring>[0]>} [overrides] */
function makeDeps(overrides = {}) {
  return {
    getState: () =>
      /** @type {any} */ ({
        currentScreen: "camera",
        seriesMode: false,
        settings: { lang: "RU" }
      }),
    navigateTo: vi.fn(),
    clearSeriesSelection: vi.fn(),
    cancelCalibrationDraft: vi.fn(),
    clearShots: vi.fn(),
    welcomeWiring: {
      isOpen: vi.fn(() => false),
      hasPrevStep: vi.fn(() => false),
      goBackStep: vi.fn(() => false),
      exitFromBack: vi.fn(() => true),
      pauseTransient: vi.fn(),
      close: vi.fn()
    },
    mistLoader: /** @type {any} */ ({
      isActive: vi.fn(() => false),
      isCancellable: vi.fn(() => false),
      cancelActive: vi.fn(),
      hideImmediate: vi.fn()
    }),
    bottomSheet: {
      isOpen: vi.fn(() => false),
      close: vi.fn()
    },
    importFlow: {
      isPreCropOpen: vi.fn(() => false),
      closePreCrop: vi.fn()
    },
    cameraView: {
      isMoreMenuOpen: vi.fn(() => false),
      closeMoreMenu: vi.fn(),
      isDockOpen: vi.fn(() => false),
      closeDock: vi.fn(),
      isFocusMode: vi.fn(() => false),
      setFocusMode: vi.fn()
    },
    ideasView: {
      hasOpenShelf: vi.fn(() => false),
      closeShelf: vi.fn()
    },
    settingsView: {
      isDialogOpen: vi.fn(() => false),
      closeDialog: vi.fn()
    },
    activateCamera: vi.fn(),
    deactivateCamera: vi.fn(),
    handleIncomingDeepLinkUrl: vi.fn(),
    handleNativeSharedPhotos: vi.fn(),
    onToast: vi.fn(),
    ...overrides
  };
}

describe("Step 3 appNativeWiring coordinator", () => {
  it("runs finishBoot synchronously on web without calling native plugins", () => {
    setCapacitorGlobalForTest(null);
    const deps = makeDeps();
    const wiring = createAppNativeWiring(deps);

    /** @type {string[]} */
    const order = [];
    wiring.bootAppWithNativeEntry(({ skipWelcome }) => {
      order.push(`boot:${skipWelcome}`);
    });
    expect(order).toEqual(["boot:false"]);
    expect(deps.handleIncomingDeepLinkUrl).not.toHaveBeenCalled();
    expect(deps.handleNativeSharedPhotos).not.toHaveBeenCalled();
    wiring.teardown();
  });

  it("delivers cold-start deep link BEFORE finishBoot({ skipWelcome: true }) so Camera does not start", async () => {
    const purgeShotCache = vi.fn(async () => ({ deletedCount: 0 }));
    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {
        App: {
          getLaunchUrl: vi.fn(async () => ({
            url: "https://darkmiso2-png.github.io/Posematch/#idea=pack-edit-silhouette-1"
          })),
          addListener: vi.fn(async () => ({ remove: vi.fn() })),
          exitApp: vi.fn()
        },
        PozyNativeMedia: { purgeShotCache },
        PozyShareIntent: {
          consumePendingSharedPhotos: vi.fn(async () => ({
            batchId: "",
            items: [],
            rejectedReason: null
          })),
          addListener: vi.fn(async () => ({ remove: vi.fn() }))
        }
      }
    });

    /** @type {string[]} */
    const order = [];
    const deps = makeDeps({
      handleIncomingDeepLinkUrl: vi.fn((url) => {
        order.push(`deeplink:${url}`);
      })
    });
    const wiring = createAppNativeWiring(deps);
    expect(purgeShotCache).toHaveBeenCalledTimes(1);

    await new Promise((resolve) => {
      wiring.bootAppWithNativeEntry(({ skipWelcome }) => {
        order.push(`boot:${skipWelcome}`);
        resolve(undefined);
      });
    });

    expect(order).toEqual([
      "deeplink:https://darkmiso2-png.github.io/Posematch/#idea=pack-edit-silhouette-1",
      "boot:true"
    ]);
    wiring.teardown();
  });

  it("wires double-back exit to deactivateCamera + clearShots + App.exitApp and cleans listeners on teardown", async () => {
    /** @type {Record<string, (ev?: any) => void>} */
    const appListeners = {};
    const removeFns = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    let removeIdx = 0;
    const exitApp = vi.fn();

    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {
        App: {
          getLaunchUrl: vi.fn(async () => ({ url: "" })),
          addListener: vi.fn(async (event, cb) => {
            appListeners[event] = cb;
            return { remove: removeFns[removeIdx++] };
          }),
          exitApp
        },
        PozyNativeMedia: { purgeShotCache: vi.fn(async () => ({ deletedCount: 0 })) },
        PozyShareIntent: {
          consumePendingSharedPhotos: vi.fn(async () => ({
            batchId: "",
            items: [],
            rejectedReason: null
          })),
          addListener: vi.fn(async () => ({ remove: removeFns[removeIdx++] }))
        }
      }
    });

    const deps = makeDeps();
    const wiring = createAppNativeWiring(deps);
    await Promise.resolve();

    appListeners.backButton?.();
    expect(deps.onToast).toHaveBeenCalledTimes(1);
    expect(exitApp).not.toHaveBeenCalled();

    appListeners.backButton?.();
    expect(deps.deactivateCamera).toHaveBeenCalledTimes(1);
    expect(deps.clearShots).toHaveBeenCalledTimes(1);
    expect(exitApp).toHaveBeenCalledTimes(1);

    wiring.teardown();
    for (let i = 0; i < removeIdx; i += 1) {
      expect(removeFns[i]).toHaveBeenCalledTimes(1);
    }
  });

  it("closes all overlays on late cold-start #pose= and reactivates camera if Welcome was open", async () => {
    vi.useFakeTimers();
    try {
      /** @type {(v: any) => void} */
      let resolveLaunch = () => {};
      let welcomeOpen = true;
      setCapacitorGlobalForTest({
        isNativePlatform: () => true,
        getPlatform: () => "android",
        Plugins: {
          App: {
            getLaunchUrl: vi.fn(() => new Promise((res) => (resolveLaunch = res))),
            addListener: vi.fn(async () => ({ remove: vi.fn() }))
          },
          PozyNativeMedia: { purgeShotCache: vi.fn(async () => ({ deletedCount: 0 })) },
          PozyShareIntent: {
            consumePendingSharedPhotos: vi.fn(async () => ({
              batchId: "",
              items: [],
              rejectedReason: null
            })),
            addListener: vi.fn(async () => ({ remove: vi.fn() }))
          }
        }
      });

      const deps = makeDeps({
        welcomeWiring: {
          isOpen: vi.fn(() => welcomeOpen),
          hasPrevStep: vi.fn(() => false),
          goBackStep: vi.fn(() => false),
          exitFromBack: vi.fn(() => true),
          pauseTransient: vi.fn(),
          close: vi.fn(() => {
            welcomeOpen = false;
          })
        },
        importFlow: {
          isPreCropOpen: vi.fn(() => true),
          closePreCrop: vi.fn()
        }
      });

      const wiring = createAppNativeWiring(deps);
      const finishBoot = vi.fn();
      wiring.bootAppWithNativeEntry(finishBoot);

      await vi.advanceTimersByTimeAsync(850);
      expect(finishBoot).toHaveBeenCalledWith({ skipWelcome: false });
      expect(deps.activateCamera).not.toHaveBeenCalled();

      resolveLaunch({ url: "https://darkmiso2-png.github.io/Posematch/#pose=v1.abc123" });
      await vi.advanceTimersByTimeAsync(0);

      expect(deps.welcomeWiring?.close).toHaveBeenCalledTimes(1);
      expect(deps.mistLoader?.hideImmediate).toHaveBeenCalledTimes(1);
      expect(deps.settingsView.closeDialog).toHaveBeenCalledTimes(1);
      expect(deps.importFlow?.closePreCrop).toHaveBeenCalledWith(false);
      expect(deps.bottomSheet?.close).toHaveBeenCalledWith(false);
      expect(deps.cameraView.closeMoreMenu).toHaveBeenCalledTimes(1);
      expect(deps.cameraView.closeDock).toHaveBeenCalledTimes(1);
      expect(deps.handleIncomingDeepLinkUrl).toHaveBeenCalledWith(
        "https://darkmiso2-png.github.io/Posematch/#pose=v1.abc123"
      );
      expect(deps.activateCamera).toHaveBeenCalledTimes(1);

      wiring.teardown();
    } finally {
      vi.useRealTimers();
    }
  });

  it("guards pre-timeout cold start vs warm start, ignores empty shareIntentReceived, and enforces raster MIME whitelist", async () => {
    const { installNativeEntryListeners, resolveNativeColdStartEntry } =
      await import("../src/services/nativeEntryService.js");
    /** @type {Record<string, (ev?: any) => void>} */
    const appListeners = {};
    /** @type {Record<string, (ev?: any) => void>} */
    const shareListeners = {};
    /** @type {(v: any) => void} */
    let resolveColdUrl = () => {};
    let consumeStep = 0;
    const clearBatch = vi.fn(async () => ({ cleared: true }));
    const b64 = Buffer.from("imgdata").toString("base64");

    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {
        App: {
          getLaunchUrl: vi.fn(() => new Promise((res) => (resolveColdUrl = res))),
          addListener: vi.fn(async (ev, cb) => {
            appListeners[ev] = cb;
            return { remove: vi.fn() };
          })
        },
        PozyShareIntent: {
          consumePendingSharedPhotos: vi.fn(async () => {
            consumeStep += 1;
            if (consumeStep === 1) {
              return { batchId: "", items: [], rejectedReason: null };
            }
            if (consumeStep === 2) {
              await new Promise((r) => setTimeout(r, 40));
              return {
                batchId: "b-cold-late",
                items: [
                  {
                    path: "pozy_share_inbox/b-cold-late/1.jpg",
                    mime: "image/jpeg",
                    size: 7,
                    name: "1.jpg"
                  }
                ],
                rejectedReason: null
              };
            }
            return { batchId: "", items: [], rejectedReason: null };
          }),
          readSharedPhotoBase64: vi.fn(async () => ({
            base64: b64,
            mime: "image/svg+xml",
            size: 7
          })),
          clearBatch,
          addListener: vi.fn(async (ev, cb) => {
            shareListeners[ev] = cb;
            return { remove: vi.fn() };
          })
        }
      }
    });

    const onDeepLinkUrl = vi.fn();
    const onSharedPhotos = vi.fn();
    const cleanup = installNativeEntryListeners({
      onDeepLinkUrl,
      onSharedPhotos
    });
    await Promise.resolve();

    // 1. Pre-timeout warm-start appUrlOpen must suppress slower cold-start launchUrl
    const coldPromise = resolveNativeColdStartEntry({ timeoutMs: 200 });
    appListeners.appUrlOpen?.({ url: "https://darkmiso2-png.github.io/Posematch/#idea=warm-1" });
    resolveColdUrl({ url: "https://darkmiso2-png.github.io/Posematch/#idea=stale-cold" });
    const coldRes = await coldPromise;
    expect(onDeepLinkUrl).toHaveBeenCalledWith(
      "https://darkmiso2-png.github.io/Posematch/#idea=warm-1"
    );
    expect(coldRes.hasEntry).toBe(false);

    // 2. Empty duplicate shareIntentReceived must NOT drop late cold-start photos & invalid SVG mime falls back to item.mime
    const onLateEntry = vi.fn();
    const latePromise = resolveNativeColdStartEntry({ timeoutMs: 15, onLateEntry });
    resolveColdUrl({ url: "" });
    const timedOutRes = await latePromise;
    expect(timedOutRes.timedOut).toBe(true);
    shareListeners.shareIntentReceived?.({});
    await new Promise((r) => setTimeout(r, 70));

    expect(onLateEntry).toHaveBeenCalledTimes(1);
    const deliveredFiles = onLateEntry.mock.calls[0][0].sharedPhotos.files;
    expect(deliveredFiles).toHaveLength(1);
    expect(deliveredFiles[0].type).toBe("image/jpeg");
    expect(clearBatch).toHaveBeenCalledWith({ batchId: "b-cold-late" });
    cleanup();
  });

  it("passes skipWelcome: true when warm-start entry supersedes cold-start before timeout", async () => {
    /** @type {Record<string, (ev?: any) => void>} */
    const appListeners = {};
    /** @type {(v: any) => void} */
    let resolveColdUrl = () => {};
    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {
        App: {
          getLaunchUrl: vi.fn(() => new Promise((res) => (resolveColdUrl = res))),
          addListener: vi.fn(async (ev, cb) => {
            appListeners[ev] = cb;
            return { remove: vi.fn() };
          })
        },
        PozyNativeMedia: { purgeShotCache: vi.fn(async () => ({ deletedCount: 0 })) },
        PozyShareIntent: {
          consumePendingSharedPhotos: vi.fn(async () => ({
            batchId: "",
            items: [],
            rejectedReason: null
          })),
          addListener: vi.fn(async () => ({ remove: vi.fn() }))
        }
      }
    });

    const deps = makeDeps();
    const wiring = createAppNativeWiring(deps);
    await Promise.resolve();

    const bootPromise = new Promise((resolve) => {
      wiring.bootAppWithNativeEntry(({ skipWelcome }) => resolve(skipWelcome));
    });
    appListeners.appUrlOpen?.({
      url: "https://darkmiso2-png.github.io/Posematch/#idea=warm-first-run"
    });
    resolveColdUrl({ url: "https://darkmiso2-png.github.io/Posematch/#idea=stale-cold" });

    expect(await bootPromise).toBe(true);
    expect(deps.handleIncomingDeepLinkUrl).toHaveBeenCalledTimes(1);
    expect(deps.handleIncomingDeepLinkUrl).toHaveBeenCalledWith(
      "https://darkmiso2-png.github.io/Posematch/#idea=warm-first-run"
    );
    wiring.teardown();
  });
});
