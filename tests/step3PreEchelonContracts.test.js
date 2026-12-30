/* global Blob */
import { afterEach, describe, expect, it } from "vitest";
import {
  NATIVE_ROOT_BACK_CONFIRM_MS,
  NATIVE_SHARE_INBOX_DIR,
  NATIVE_SHARE_OUT_DIR,
  NATIVE_SHOTS_CACHE_DIR,
  PUBLIC_SHARE_BASE_URL,
  detectNativeCapacitorRuntime,
  isSafeNativeCacheRelativePath,
  normalizeNativeShareIntentBatch,
  resolveCanonicalShareBaseUrl,
  resolveNativeBackAction
} from "../src/core/nativePlatformLogic.js";
import { canRegisterServiceWorker } from "../src/core/pwaLogic.js";
import { buildCapturedShotRecord } from "../src/core/shotRecordLogic.js";
import {
  base64ToFileOrBlob,
  blobToBase64,
  convertNativeFileSrc,
  getCapacitorGlobal,
  getCapacitorPlugin,
  getNativePlatform,
  isNativeCapacitorRuntime,
  setCapacitorGlobalForTest,
  uint8ArrayToBase64
} from "../src/services/capacitorRuntime.js";

afterEach(() => {
  setCapacitorGlobalForTest(undefined);
});

describe("Step 3 Pre-Echelon contracts (nativePlatformLogic + capacitorRuntime)", () => {
  it("exposes DOM-free native detection, canonical share URL, cache path guard, and back state machine", () => {
    expect(detectNativeCapacitorRuntime(null)).toEqual({ isNative: false, platform: "web" });
    expect(
      detectNativeCapacitorRuntime({
        isNativePlatform: () => true,
        getPlatform: () => "android"
      })
    ).toEqual({ isNative: true, platform: "android" });

    expect(
      resolveCanonicalShareBaseUrl({ locationHref: "https://localhost/", isNative: true })
    ).toBe(PUBLIC_SHARE_BASE_URL);
    expect(
      isSafeNativeCacheRelativePath(`${NATIVE_SHOTS_CACHE_DIR}/s1.jpg`, NATIVE_SHOTS_CACHE_DIR)
    ).toBe(true);
    expect(
      isSafeNativeCacheRelativePath(`${NATIVE_SHARE_OUT_DIR}/q1.png`, NATIVE_SHARE_OUT_DIR)
    ).toBe(true);
    expect(isSafeNativeCacheRelativePath("../etc/passwd", NATIVE_SHOTS_CACHE_DIR)).toBe(false);
    expect(NATIVE_ROOT_BACK_CONFIRM_MS).toBe(2000);
    expect(resolveNativeBackAction({ currentScreen: "camera", nowMs: 1000 })).toEqual({
      action: "toast_exit_confirm",
      nextRootBackMs: 1000
    });
    expect(
      normalizeNativeShareIntentBatch({
        batchId: "b1",
        items: [
          {
            path: `${NATIVE_SHARE_INBOX_DIR}/b1/f1.jpg`,
            mime: "image/jpeg",
            size: 1024,
            name: "a.jpg"
          }
        ]
      }).items
    ).toHaveLength(1);
  });

  it("exposes Capacitor global facade, chunked base64 roundtrip, SW native gate, and shot nativeFilePath", async () => {
    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      convertFileSrc: (p) => `https://localhost/_capacitor_file_${p}`,
      Plugins: { App: {} }
    });
    expect(getCapacitorGlobal()?.getPlatform?.()).toBe("android");
    expect(isNativeCapacitorRuntime()).toBe(true);
    expect(getNativePlatform()).toBe("android");
    expect(getCapacitorPlugin("App")).toEqual({});
    expect(convertNativeFileSrc("/tmp/a.jpg")).toBe("https://localhost/_capacitor_file_/tmp/a.jpg");

    const raw = new Uint8Array(20_000);
    for (let i = 0; i < raw.length; i += 1) raw[i] = i % 251;
    const b64 = uint8ArrayToBase64(raw);
    const fromBlob = await blobToBase64(new Blob([raw], { type: "image/jpeg" }));
    expect(fromBlob).toBe(b64);
    const restored = base64ToFileOrBlob(b64, "image/jpeg", "test.jpg");
    expect(restored?.size).toBe(raw.length);

    expect(
      canRegisterServiceWorker({
        hasServiceWorker: true,
        isSecureContext: true,
        protocol: "https:",
        hostname: "localhost",
        isNativeCapacitor: true
      })
    ).toBe(false);

    const shot = buildCapturedShotRecord({
      activeRef: null,
      mirrorRefSetting: false,
      overlayFlipX: false,
      userLandmarks: null,
      mirrorCamera: false,
      score: 0,
      frame: { imageBlob: null, imageUrl: "", nativeFilePath: "pozy_shots/s1.jpg" }
    });
    expect(shot.nativeFilePath).toBe("pozy_shots/s1.jpg");
  });
});
