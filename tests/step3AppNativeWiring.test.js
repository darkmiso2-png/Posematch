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
});
