/* global Blob */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ANDROID_MODEL_MANIFEST,
  checkAndroidModelsDir,
  computeFileSha256
} from "../scripts/sync-android-models.mjs";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  createCameraSessionAdapter,
  registerNativeCameraBackend,
  setActiveCameraAdapter
} from "../src/services/cameraSessionAdapter.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import * as cutoutSvc from "../src/services/cutoutCacheService.js";
import { createCutoutIdbStore } from "../src/services/cutoutIdbStore.js";
import { detectFaceOnImage, disposeFaceImageLandmarker } from "../src/services/faceImageService.js";
import { runImportPoseCascade } from "../src/services/importPoseCascadeService.js";
import { detectPoseOnImage, getWorldLandmarksForPose } from "../src/services/mediapipeService.js";
import {
  NativeWasmBlockedError,
  loadMediapipeTasksVision,
  resetMediapipeTasksLoaderForTest,
  setMediapipeTasksLoaderForTest
} from "../src/services/mediapipeTasksLoader.js";
import {
  registerNativeCoreRuntime,
  unregisterNativeCoreRuntime
} from "../src/services/nativeCoreRegistration.js";
import {
  buildNativeCutoutBlob,
  probeNativeBorderCrop
} from "../src/services/nativeVisionBridge.js";
import { updateSettings } from "../src/state/store.js";
import {
  flattenLandmarks,
  installNativeCameraBridgeMock
} from "./helpers/nativeCameraBridgeMock.js";

/** Создаёт минимальный in-memory `IDBFactory` для проверки `cutoutIdbStore` и `cutoutCacheService`. */
function createMemoryIdbFactory() {
  /** @type {Map<string, any>} */
  const records = new Map();
  const clearSpy = vi.fn(() => records.clear());
  const factory = /** @type {any} */ ({
    open: () => {
      const req = /** @type {any} */ ({});
      queueMicrotask(() => {
        req.result = {
          objectStoreNames: { contains: () => true },
          close: vi.fn(),
          transaction: () => {
            const tx = /** @type {any} */ ({
              objectStore: () => ({
                get: (/** @type {string} */ key) => {
                  const g = /** @type {any} */ ({ result: records.get(key) });
                  queueMicrotask(() => g.onsuccess?.({ target: g }));
                  return g;
                },
                put: (/** @type {any} */ rec) => {
                  records.set(rec.key, rec);
                  queueMicrotask(() => tx.oncomplete?.());
                },
                getAll: () => {
                  const a = /** @type {any} */ ({ result: [...records.values()] });
                  queueMicrotask(() => a.onsuccess?.({ target: a }));
                  return a;
                },
                delete: (/** @type {string} */ key) => records.delete(key),
                clear: () => {
                  clearSpy();
                  queueMicrotask(() => tx.oncomplete?.());
                }
              })
            });
            return tx;
          }
        };
        req.onsuccess?.();
      });
      return req;
    }
  });
  return { factory, records, clearSpy };
}

let nativeRegistered = false;

afterEach(() => {
  if (nativeRegistered) {
    nativeRegistered = false;
    unregisterNativeCoreRuntime();
  }
  registerNativeCameraBackend(null);
  setActiveCameraAdapter(null);
  setCapacitorGlobalForTest(undefined);
  setMediapipeTasksLoaderForTest(null);
  resetMediapipeTasksLoaderForTest();
  updateSettings({ ...DEFAULT_SETTINGS });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Step 4 Regression — cutoutIdbStore.clearAll() & sync-android-models.mjs", () => {
  it("clears all records via cutoutIdbStore.clearAll() and degrades safely on null/blocked IDB", async () => {
    const { factory, records, clearSpy } = createMemoryIdbFactory();
    const store = createCutoutIdbStore(factory, 8, { opTimeoutMs: 500 });
    const b1 = new Blob(["ghost-1"], { type: "image/webp" });
    const b2 = new Blob(["ghost-2"], { type: "image/webp" });

    await store.writeRecord({ key: "p1::g3_a", poseId: "p1", blob: b1, updatedAt: 100 });
    await store.writeRecord({ key: "p2::g3_b", poseId: "p2", blob: b2, updatedAt: 200 });
    expect(records.size).toBe(2);
    expect(await store.readBlob("p1::g3_a")).toBe(b1);

    await store.clearAll();
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(records.size).toBe(0);
    expect(await store.readBlob("p1::g3_a")).toBeNull();

    const nullStore = createCutoutIdbStore(null, 8);
    await expect(nullStore.clearAll()).resolves.toBeUndefined();

    const blockedFactory = /** @type {any} */ ({
      open: () => {
        const req = /** @type {any} */ ({});
        queueMicrotask(() => req.onblocked?.());
        return req;
      }
    });
    const blockedStore = createCutoutIdbStore(blockedFactory, 8, { opTimeoutMs: 100 });
    await expect(blockedStore.clearAll()).resolves.toBeUndefined();
  });

  it("enforces ANDROID_MODEL_MANIFEST invariants, SHA-256 hashing, and heavy exclusion", () => {
    const bundled = ANDROID_MODEL_MANIFEST.filter((m) => m.bundled);
    const onDemand = ANDROID_MODEL_MANIFEST.filter((m) => !m.bundled);
    expect(bundled.map((m) => m.filename)).toEqual([
      "pose_landmarker_lite.task",
      "face_landmarker.task"
    ]);
    expect(onDemand.map((m) => m.filename)).toEqual(["pose_landmarker_heavy.task"]);
    for (const item of ANDROID_MODEL_MANIFEST) {
      expect(item.url).toMatch(/^https:\/\/storage\.googleapis\.com\/mediapipe-models\//);
      expect(item.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(item.bytes).toBeGreaterThan(1_000_000);
    }

    const tmp = mkdtempSync(join(tmpdir(), "pozy-step4-models-"));
    try {
      const sample = join(tmp, "sample.bin");
      writeFileSync(sample, "pozy-sha256-test");
      expect(computeFileSha256(sample)).toBe(
        createHash("sha256").update("pozy-sha256-test").digest("hex")
      );

      const modelsDir = join(tmp, "models");
      mkdirSync(modelsDir, { recursive: true });
      const missingRes = checkAndroidModelsDir(modelsDir);
      expect(missingRes.ok).toBe(false);
      expect(missingRes.violations).toEqual(
        expect.arrayContaining([
          expect.stringContaining("pose_landmarker_lite.task"),
          expect.stringContaining("face_landmarker.task")
        ])
      );

      writeFileSync(join(modelsDir, "pose_landmarker_lite.task"), "short");
      writeFileSync(join(modelsDir, "face_landmarker.task"), "short");
      writeFileSync(join(modelsDir, "pose_landmarker_heavy.task"), "forbidden-heavy");
      writeFileSync(join(modelsDir, "unexpected_extra.task"), "extra");
      const heavyRes = checkAndroidModelsDir(modelsDir);
      expect(heavyRes.ok).toBe(false);
      expect(heavyRes.violations.some((v) => v.includes("pose_landmarker_heavy.task"))).toBe(true);
      expect(heavyRes.violations.some((v) => v.includes("unexpected_extra.task"))).toBe(true);
      expect(heavyRes.violations.some((v) => v.includes("Unexpected byte size"))).toBe(true);

      const validDir = join(tmp, "valid-models");
      mkdirSync(validDir, { recursive: true });
      const liteBytes = Buffer.from("synthetic-lite-task");
      const faceBytes = Buffer.from("synthetic-face-task");
      writeFileSync(join(validDir, "pose_landmarker_lite.task"), liteBytes);
      writeFileSync(join(validDir, "face_landmarker.task"), faceBytes);
      const syntheticManifest = [
        {
          filename: "pose_landmarker_lite.task",
          bundled: true,
          bytes: liteBytes.length,
          sha256: createHash("sha256").update(liteBytes).digest("hex"),
          url: ANDROID_MODEL_MANIFEST[0].url
        },
        {
          filename: "face_landmarker.task",
          bundled: true,
          bytes: faceBytes.length,
          sha256: createHash("sha256").update(faceBytes).digest("hex"),
          url: ANDROID_MODEL_MANIFEST[1].url
        },
        { ...ANDROID_MODEL_MANIFEST[2] }
      ];
      expect(checkAndroidModelsDir(validDir, syntheticManifest)).toEqual({
        ok: true,
        verified: ["pose_landmarker_lite.task", "face_landmarker.task"],
        violations: []
      });
      writeFileSync(join(validDir, "face_landmarker.task"), Buffer.from("SYNTHETIC-FACE-TASK"));
      const shaFail = checkAndroidModelsDir(validDir, syntheticManifest);
      expect(shaFail.ok).toBe(false);
      expect(shaFail.violations.some((v) => v.includes("SHA-256 mismatch"))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    const liveModelsDir = join(process.cwd(), "android", "app", "src", "main", "assets", "models");
    const liveCheck = checkAndroidModelsDir(liveModelsDir);
    if (existsSync(liveModelsDir)) {
      expect(liveCheck.ok).toBe(true);
      expect(liveCheck.verified).toEqual(["pose_landmarker_lite.task", "face_landmarker.task"]);
    } else {
      expect(liveCheck.ok).toBe(false);
      expect(liveCheck.violations[0]).toContain("Models directory missing");
    }
  });
});

describe("Step 4 Regression — nativeCoreRegistration, nativeVisionBridge & nativeVisionCascade", () => {
  it("registers and unregisters native core runtime cleanly and blocks WASM in native", async () => {
    installNativeCameraBridgeMock();
    registerNativeCoreRuntime();
    nativeRegistered = true;
    expect(createCameraSessionAdapter({ video: null }).kind).toBe("native");
    await expect(loadMediapipeTasksVision()).rejects.toBeInstanceOf(NativeWasmBlockedError);

    unregisterNativeCoreRuntime();
    nativeRegistered = false;
    setCapacitorGlobalForTest(null);
    expect(createCameraSessionAdapter({ video: null }).kind).toBe("web");
  });

  it("normalizes asset/dataUrl sources, closes vision session on error, and escalates lite -> heavy -> face", async () => {
    const mock = installNativeCameraBridgeMock({ heavyModelReady: true });
    registerNativeCoreRuntime();
    nativeRegistered = true;

    const relImg = /** @type {any} */ ({
      src: "./assets/images/pose-stand-straight.webp",
      naturalWidth: 720,
      naturalHeight: 1280,
      width: 720,
      height: 1280
    });
    const pose1 = await detectPoseOnImage(relImg);
    expect(pose1).toHaveLength(33);
    expect(getWorldLandmarksForPose(pose1)).toHaveLength(33);
    expect(mock.visionPlugin.openImageSession).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceType: "asset",
        source: "assets/images/pose-stand-straight.webp"
      })
    );
    expect(mock.openVisionSessions.size).toBe(0);

    const dataImg = /** @type {any} */ ({
      src: "data:image/jpeg;base64,/9j/4AAQ",
      naturalWidth: 640,
      naturalHeight: 960,
      width: 640,
      height: 960
    });
    const flat = flattenLandmarks(createDefaultSkeleton());
    mock.visionPlugin.detectPoseStep
      .mockResolvedValueOnce(/** @type {any} */ ({ ok: false, usedModel: "lite" }))
      .mockResolvedValueOnce(
        /** @type {any} */ ({
          ok: true,
          usedModel: "heavy",
          landmarksFlat: flat,
          worldLandmarksFlat: flat
        })
      );
    const poseHeavy = await detectPoseOnImage(dataImg);
    expect(poseHeavy).toHaveLength(33);
    expect(mock.visionPlugin.openImageSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceType: "dataUrl", source: "data:image/jpeg;base64,/9j/4AAQ" })
    );
    expect(mock.visionPlugin.detectPoseStep.mock.calls.some((c) => c[0]?.model === "heavy")).toBe(
      true
    );
    expect(mock.openVisionSessions.size).toBe(0);

    mock.visionPlugin.openImageSession.mockResolvedValueOnce(
      /** @type {any} */ ({ ok: false, error: "too_large" })
    );
    mock.visionPlugin.detectPoseStep.mockClear();
    expect(await detectPoseOnImage(relImg)).toBeNull();
    expect(mock.visionPlugin.detectPoseStep).not.toHaveBeenCalled();

    mock.visionPlugin.detectPoseStep.mockRejectedValueOnce(new Error("native_io"));
    await detectPoseOnImage(relImg).catch(() => null);
    expect(mock.openVisionSessions.size).toBe(0);

    mock.setState({ heavyModelReady: false });
    mock.visionPlugin.detectPoseStep.mockResolvedValue({
      ok: false,
      usedModel: "heavy",
      heavyMissing: true,
      downloadStarted: true,
      timedOut: false
    });
    const faceCascade = await runImportPoseCascade(relImg, { isMpLoading: () => true });
    expect(faceCascade.kind).toBe("face");
    expect(mock.openVisionSessions.size).toBe(0);
  });

  it("handles native detectFaceOnImage miss/hit, disposeFaceImageLandmarker & Ghost cutout cache + clearAllCutouts", async () => {
    const mock = installNativeCameraBridgeMock();
    registerNativeCoreRuntime();
    nativeRegistered = true;

    const img = /** @type {any} */ ({
      src: "https://localhost/assets/images/pose-closeup-portrait.webp",
      naturalWidth: 600,
      naturalHeight: 800,
      width: 600,
      height: 800
    });
    mock.visionPlugin.detectFaceStep
      .mockResolvedValueOnce(/** @type {any} */ ({ ok: true, found: false }))
      .mockResolvedValueOnce(/** @type {any} */ ({ ok: true, found: false }));
    const miss = await detectFaceOnImage(img);
    expect(miss.found).toBe(false);
    expect(mock.openVisionSessions.size).toBe(0);

    const hit = await detectFaceOnImage(img);
    expect([hit.found, hit.faceData?.autoDetected, mock.openVisionSessions.size]).toEqual([
      true,
      true,
      0
    ]);

    await disposeFaceImageLandmarker();
    expect(mock.visionPlugin.disposeImageModels).toHaveBeenCalledTimes(1);

    const { factory, records, clearSpy } = createMemoryIdbFactory();
    let urlSeq = 0;
    const revoke = vi.fn();
    const cache = /** @type {any} */ (
      cutoutSvc.createCutoutCacheService({
        idbFactory: factory,
        createObjectUrl: () => `blob:cutout-${++urlSeq}`,
        revokeObjectUrl: revoke
      })
    );
    const u1 = await cache.getOrCreateCutoutUrl(
      "pose-1",
      "./assets/images/pose-stand-straight.webp"
    );
    const u2 = await cache.getOrCreateCutoutUrl(
      "pose-1",
      "./assets/images/pose-stand-straight.webp"
    );
    expect(u1).toBe("blob:cutout-1");
    expect(u2).toBe("blob:cutout-1");
    expect(mock.visionPlugin.segmentCutout).toHaveBeenCalledTimes(1);

    expect(await cache.getOrCreateCutoutUrl("pose-x", "javascript:alert(1)")).toBeNull();
    expect(mock.visionPlugin.segmentCutout).toHaveBeenCalledTimes(1);

    mock.visionPlugin.segmentCutout.mockRejectedValueOnce(new Error("oom"));
    expect(await cache.getOrCreateCutoutUrl("pose-err", "data:image/png;base64,AA==")).toBeNull();

    expect(typeof cache.clearAllCutouts).toBe("function");
    await cache.clearAllCutouts();
    expect([clearSpy.mock.calls.length, records.size, revoke.mock.calls.length]).toEqual([1, 0, 1]);
  });

  it("executes Flip TTA (flipHorizontal), padRatio, orientationSweep, #9E9E9E border probe & blocks external cutout URLs", async () => {
    const mock = installNativeCameraBridgeMock({ heavyModelReady: true });
    registerNativeCoreRuntime();
    nativeRegistered = true;

    const lowVisPose = createDefaultSkeleton().map((pt, i) => ({
      ...pt,
      visibility: i % 2 === 0 ? 0.45 : 0.9
    }));
    const goodFlat = flattenLandmarks(createDefaultSkeleton());
    const lowVisFlat = flattenLandmarks(lowVisPose);
    const img = /** @type {any} */ ({
      src: "./assets/images/pose-stand-straight.webp",
      naturalWidth: 720,
      naturalHeight: 1280,
      width: 720,
      height: 1280
    });

    mock.visionPlugin.detectPoseStep.mockImplementation(async (req) => {
      if (req.model === "lite") return { ok: false, usedModel: "lite" };
      if (req.model === "heavy" && !req.flipHorizontal && !req.padRatio && !req.shadowBoost) {
        return {
          ok: true,
          usedModel: "heavy",
          landmarksFlat: lowVisFlat,
          worldLandmarksFlat: lowVisFlat
        };
      }
      if (req.model === "heavy" && req.flipHorizontal) {
        return {
          ok: true,
          usedModel: "heavy",
          landmarksFlat: goodFlat,
          worldLandmarksFlat: goodFlat
        };
      }
      return { ok: false, usedModel: req.model };
    });

    const ttaPose = await detectPoseOnImage(img, { forceHeavy: true });
    expect(ttaPose).toHaveLength(33);
    expect(getWorldLandmarksForPose(ttaPose)).toHaveLength(33);
    expect(
      mock.visionPlugin.detectPoseStep.mock.calls.some(
        (c) => c[0]?.model === "heavy" && c[0]?.flipHorizontal === true
      )
    ).toBe(true);

    mock.visionPlugin.detectPoseStep.mockClear();
    mock.visionPlugin.detectPoseStep.mockImplementation(async (req) => {
      if (req.rotationDeg === 90 && req.shadowBoost === false) {
        return {
          ok: true,
          usedModel: req.model,
          landmarksFlat: goodFlat,
          worldLandmarksFlat: goodFlat
        };
      }
      return { ok: false, usedModel: req.model };
    });
    const sweptPose = await detectPoseOnImage(img, { enableFlipTta: false });
    expect(sweptPose).toHaveLength(33);
    expect(mock.visionPlugin.detectPoseStep.mock.calls.some((c) => c[0]?.padRatio > 0)).toBe(true);
    expect(
      mock.visionPlugin.detectPoseStep.mock.calls.some(
        (c) => c[0]?.rotationDeg === 0 && c[0]?.shadowBoost === true
      )
    ).toBe(true);
    expect(mock.visionPlugin.detectPoseStep.mock.calls.some((c) => c[0]?.rotationDeg === 90)).toBe(
      true
    );

    const drawOrder = /** @type {string[]} */ ([]);
    let fillColor = "";
    const fakeCtx = {
      set fillStyle(/** @type {string} */ v) {
        fillColor = v;
      },
      get fillStyle() {
        return fillColor;
      },
      fillRect: () => drawOrder.push(`fill:${fillColor}`),
      drawImage: () => drawOrder.push("draw"),
      getImageData: () => ({ data: new Uint8ClampedArray(160 * 160 * 4).fill(158) })
    };
    vi.stubGlobal("document", {
      createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx })
    });
    expect(probeNativeBorderCrop(img)).toBeNull();
    expect(drawOrder.slice(0, 2)).toEqual(["fill:#9E9E9E", "draw"]);

    const imgCtorSpy = vi.fn();
    vi.stubGlobal("Image", imgCtorSpy);
    expect(await buildNativeCutoutBlob("https://evil.example/leak.jpg")).toBeNull();
    expect(imgCtorSpy).not.toHaveBeenCalled();
  });
});
