/* global document, performance, window */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stageCapacitorWww } from "../scripts/build-capacitor-www.mjs";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  createCameraSessionAdapter,
  registerNativeCameraBackend,
  setActiveCameraAdapter
} from "../src/services/cameraSessionAdapter.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import * as cutoutSvc from "../src/services/cutoutCacheService.js";
import { detectFaceOnImage, disposeFaceImageLandmarker } from "../src/services/faceImageService.js";
import { runImportPoseCascade } from "../src/services/importPoseCascadeService.js";
import { detectPoseOnImage, getWorldLandmarksForPose } from "../src/services/mediapipeService.js";
import {
  loadMediapipeTasksVision,
  resetMediapipeTasksLoaderForTest,
  setMediapipeTasksLoaderForTest
} from "../src/services/mediapipeTasksLoader.js";
import { updateSettings } from "../src/state/store.js";
import {
  flattenLandmarks,
  installNativeCameraBridgeMock
} from "./helpers/nativeCameraBridgeMock.js";
import { installPosesMinimalDom } from "./posesDomMock.js";
import { importOptional, readRel } from "./wave2AuditTestHelpers.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const flushMicro = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

/** @param {string} dir @returns {string[]} */
function findWasmFiles(dir) {
  /** @type {string[]} */
  const out = [];
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) out.push(...findWasmFiles(full));
    else if (ent.isFile() && ent.name.toLowerCase().endsWith(".wasm")) out.push(full);
  }
  return out;
}

afterEach(async () => {
  const reg = await importOptional("../src/services/nativeCoreRegistration.js");
  reg?.unregisterNativeCoreRuntime?.();
  registerNativeCameraBackend(null);
  setActiveCameraAdapter(null);
  setCapacitorGlobalForTest(undefined);
  setMediapipeTasksLoaderForTest(null);
  resetMediapipeTasksLoaderForTest();
  updateSettings({ ...DEFAULT_SETTINGS });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Step 4 Native Camera Core — Frozen Acceptance Cases (AC-809..AC-816)", () => {
  it("AC-809: NativeCameraSessionAdapter.captureShot handles hardware/screen flash, burst skipFlash, convertFileSrc and cleanup", async () => {
    const mod = await importOptional("../src/services/nativeCameraSessionAdapter.js");
    expect(mod?.createNativeCameraSessionAdapter).toBeTypeOf("function");
    const mock = installNativeCameraBridgeMock({ torchSupported: true });
    const adapter = mod.createNativeCameraSessionAdapter();
    await adapter.start({ connectGen: 1, preferredFacingMode: "user" });
    const setScreenFlash = vi.fn();

    const frontShot = await adapter.captureShot({
      connectGen: 1,
      mirrorCamera: true,
      aspectRatio: "full",
      flashMode: "on",
      facingMode: "user",
      setScreenFlash,
      delayMs: 0,
      isStreamReady: () => true
    });
    expect(setScreenFlash.mock.calls).toEqual([[true], [false]]);
    expect(mock.cameraPlugin.captureShot.mock.calls[0][0].skipFlash).toBe(true);
    expect(frontShot?.imageUrl).toContain("_capacitor_file_");
    expect(frontShot?.imageDataUrl).toBeUndefined();
    expect(frontShot?.nativeFilePath).toContain("pozy_shots/");

    await adapter.start({ connectGen: 2, preferredFacingMode: "environment" });
    await adapter.captureShot({
      connectGen: 2,
      mirrorCamera: false,
      aspectRatio: "full",
      flashMode: "on",
      facingMode: "environment",
      setScreenFlash,
      delayMs: 0,
      isStreamReady: () => true
    });
    expect(adapter.getFlashDiagnostics().lastFlashMethod).toBe("hardware");
    await adapter.captureShot({
      connectGen: 2,
      mirrorCamera: false,
      aspectRatio: "full",
      flashMode: "on",
      facingMode: "environment",
      skipFlash: true,
      delayMs: 0,
      isStreamReady: () => true
    });
    expect(adapter.getFlashDiagnostics().lastFlashMethod).toBe("hardware");

    mock.setState({ torchSupported: false });
    await adapter.start({ connectGen: 3, preferredFacingMode: "environment" });
    setScreenFlash.mockClear();
    await adapter.captureShot({
      connectGen: 3,
      mirrorCamera: false,
      aspectRatio: "full",
      flashMode: "on",
      facingMode: "environment",
      setScreenFlash,
      delayMs: 0,
      isStreamReady: () => true
    });
    expect(setScreenFlash.mock.calls).toEqual([[true], [false]]);

    mock.convertFileSrc.mockReturnValueOnce("");
    const badSrcShot = await adapter.captureShot({
      connectGen: 3,
      mirrorCamera: false,
      aspectRatio: "full",
      flashMode: "off",
      facingMode: "environment",
      isStreamReady: () => true
    });
    expect(badSrcShot).toBeNull();
    expect(mock.mediaPlugin.deleteCachedShot).toHaveBeenCalled();
    adapter.dispose();
  });

  it("AC-810: NativeCameraSessionAdapter routes wantAuxFace, candidate #1 light/sharpness, blur yield, and basic burst sharpness", async () => {
    const mod = await importOptional("../src/services/nativeCameraSessionAdapter.js");
    expect(mod?.createNativeCameraSessionAdapter).toBeTypeOf("function");
    let curNow = 2000;
    vi.spyOn(performance, "now").mockImplementation(() => curNow);
    const mock = installNativeCameraBridgeMock();
    const adapter = mod.createNativeCameraSessionAdapter();
    await adapter.start({ connectGen: 1, preferredFacingMode: "environment" });
    await flushMicro();

    const p = flattenLandmarks(createDefaultSkeleton());
    const bright = {
      globalLuma: 140,
      faceLuma: 145,
      torsoLuma: 130,
      backgroundLuma: 90,
      faceClipRatio: 0,
      figureBgContrast: 40,
      hasFace: true,
      hasTorso: true
    };
    const dark = {
      globalLuma: 26,
      faceLuma: 28,
      torsoLuma: 24,
      backgroundLuma: 30,
      faceClipRatio: 0,
      figureBgContrast: 6,
      hasFace: true,
      hasTorso: true
    };
    const payload = {
      candidatesFlat: [p, p, p],
      worldCandidatesFlat: [p, p, p],
      face: {
        mode: "aux",
        blendshapes: [{ categoryName: "eyeBlinkLeft", score: 0.04 }],
        timestampMs: 1
      },
      lightByCandidate: [bright, dark, bright],
      sharpnessByCandidate: [
        { valid: true, variance: 220, sampleCount: 300, usedRoi: true },
        { valid: true, variance: 24, sampleCount: 300, usedRoi: true },
        { valid: true, variance: 210, sampleCount: 300, usedRoi: true }
      ]
    };
    mock.emitTelemetry({ frameId: 10, ...payload });
    adapter.readTelemetryFrame({
      ref: null,
      now: curNow,
      activeModel: "pose",
      engineProfile: "advanced",
      facingMode: "environment",
      videoAspect: 9 / 16,
      wantAuxFace: true,
      wantSharpness: true
    });
    expect(mock.cameraPlugin.setActiveVideoModel).toHaveBeenCalledWith(
      expect.objectContaining({ activeModel: "pose", wantAuxFace: true, wantSharpness: true })
    );
    expect(adapter.detectFaceForVideo(curNow).blendshapes?.[0]?.categoryName).toBe("eyeBlinkLeft");

    adapter.setSelectedCandidateIndex?.(1);
    adapter.sampleLight(null, curNow);
    curNow += 120;
    mock.emitTelemetry({ frameId: 11, ...payload });
    expect(adapter.sampleLight(null, curNow).analysis.status).toBe("too_dark");

    const q1 = adapter.evaluateQualityGate({
      userLandmarks: null,
      score: 92,
      threshold: 85,
      autoEnabled: true,
      isBlockedByState: false,
      dtMs: 100,
      now: curNow
    });
    expect([q1.blocked, q1.isBlurry]).toEqual([true, true]);
    const q2 = adapter.evaluateQualityGate({
      userLandmarks: null,
      score: 92,
      threshold: 85,
      autoEnabled: true,
      isBlockedByState: false,
      dtMs: 1850,
      now: curNow + 1850
    });
    expect([q2.blocked, q2.yielded]).toEqual([false, true]);
    expect(adapter.sampleBurstSharpness(null).valid).toBe(true);
    adapter.dispose();
  });

  it("AC-811: Native runtime blocks MediaPipe WASM with NativeWasmBlockedError and forbids web camera fallback", async () => {
    installNativeCameraBridgeMock({ includeCameraPlugin: false });
    await expect(loadMediapipeTasksVision()).rejects.toMatchObject({
      name: "NativeWasmBlockedError"
    });
    registerNativeCameraBackend(() => null);
    expect(createCameraSessionAdapter({ video: null }).kind).toBe("native");

    setCapacitorGlobalForTest(null);
    const fakeMod = { FilesetResolver: {}, PoseLandmarker: {} };
    setMediapipeTasksLoaderForTest(() => Promise.resolve(fakeMod));
    expect(await loadMediapipeTasksVision()).toBe(fakeMod);
    expect(createCameraSessionAdapter({ video: null }).kind).toBe("web");
  });

  it("AC-812: Native IMAGE cascade uses PozyNativeVision without WASM, attaches 3D worldLandmarks, distinguishes heavyMissing vs timedOut, and ignores mp_loading", async () => {
    const reg = await importOptional("../src/services/nativeCoreRegistration.js");
    expect(reg?.registerNativeCoreRuntime).toBeTypeOf("function");
    const mock = installNativeCameraBridgeMock({ heavyModelReady: true });
    reg.registerNativeCoreRuntime();

    const img = /** @type {any} */ ({
      src: "https://localhost/assets/images/pose-stand-straight.webp",
      naturalWidth: 720,
      naturalHeight: 1280,
      width: 720,
      height: 1280
    });
    const pose = await detectPoseOnImage(img);
    expect(pose).toHaveLength(33);
    expect(getWorldLandmarksForPose(pose)).toHaveLength(33);
    expect(mock.visionPlugin.openImageSession).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceType: "asset",
        source: "assets/images/pose-stand-straight.webp"
      })
    );
    expect(mock.openVisionSessions.size).toBe(0);

    const cascadeRes = await runImportPoseCascade(img, { isMpLoading: () => true });
    expect(cascadeRes.kind).toBe("pose");

    mock.setState({ heavyModelReady: false });
    mock.visionPlugin.detectPoseStep
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({
        ok: false,
        usedModel: "heavy",
        heavyMissing: true,
        downloadStarted: true,
        timedOut: false
      })
      .mockResolvedValue({ ok: false });
    const onTimeoutMissing = vi.fn();
    await detectPoseOnImage(img, { onTimeout: onTimeoutMissing });
    expect(onTimeoutMissing).not.toHaveBeenCalled();

    mock.visionPlugin.detectPoseStep
      .mockReset()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: false, usedModel: "heavy", timedOut: true })
      .mockResolvedValue({ ok: false });
    const onTimeoutReal = vi.fn();
    await detectPoseOnImage(img, { onTimeout: onTimeoutReal });
    expect(onTimeoutReal).toHaveBeenCalledTimes(1);
    expect(mock.openVisionSessions.size).toBe(0);
  });

  it("AC-813: Native Face IMAGE uses PozyNativeVision.detectFaceStep and disposeFaceImageLandmarker calls disposeImageModels", async () => {
    const reg = await importOptional("../src/services/nativeCoreRegistration.js");
    expect(reg?.registerNativeCoreRuntime).toBeTypeOf("function");
    const mock = installNativeCameraBridgeMock();
    reg.registerNativeCoreRuntime();

    const img = /** @type {any} */ ({
      src: "./assets/images/pose-closeup-portrait.webp",
      naturalWidth: 640,
      naturalHeight: 800,
      width: 640,
      height: 800
    });
    const res = await detectFaceOnImage(img);
    expect([res.found, res.faceData?.autoDetected, mock.openVisionSessions.size]).toEqual([
      true,
      true,
      0
    ]);
    expect(mock.visionPlugin.detectFaceStep).toHaveBeenCalledTimes(1);

    await disposeFaceImageLandmarker();
    expect(mock.visionPlugin.disposeImageModels).toHaveBeenCalledTimes(1);
  });

  it("AC-814: Native Ghost cutout calls PozyNativeVision.segmentCutout, caches g3 Blob in IDB, and clearAllCutouts wipes RAM + IDB", async () => {
    const reg = await importOptional("../src/services/nativeCoreRegistration.js");
    expect(reg?.registerNativeCoreRuntime).toBeTypeOf("function");
    const mock = installNativeCameraBridgeMock();
    reg.registerNativeCoreRuntime();

    /** @type {Map<string, any>} */
    const storeMap = new Map();
    const clearSpy = vi.fn(() => storeMap.clear());
    const fakeIdb = /** @type {any} */ ({
      open: () => {
        const req = /** @type {any} */ ({});
        queueMicrotask(() => {
          req.result = {
            objectStoreNames: { contains: () => true },
            close: vi.fn(),
            transaction: () => {
              const tx = /** @type {any} */ ({
                objectStore: () => ({
                  get: (/** @type {string} */ k) => {
                    const g = /** @type {any} */ ({ result: storeMap.get(k) });
                    queueMicrotask(() => g.onsuccess?.({ target: g }));
                    return g;
                  },
                  put: (/** @type {any} */ rec) => {
                    storeMap.set(rec.key, rec);
                    queueMicrotask(() => tx.oncomplete?.());
                  },
                  getAll: () => {
                    const a = /** @type {any} */ ({ result: [...storeMap.values()] });
                    queueMicrotask(() => a.onsuccess?.({ target: a }));
                    return a;
                  },
                  delete: (/** @type {string} */ k) => storeMap.delete(k),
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

    const revoke = vi.fn();
    const cache = /** @type {any} */ (
      cutoutSvc.createCutoutCacheService({
        idbFactory: fakeIdb,
        createObjectUrl: () => "blob:native-cutout-1",
        revokeObjectUrl: revoke
      })
    );
    const u1 = await cache.getOrCreateCutoutUrl("p1", "./assets/images/pose-stand-straight.webp");
    expect(u1).toBe("blob:native-cutout-1");
    expect(mock.visionPlugin.segmentCutout).toHaveBeenCalledWith(
      expect.objectContaining({ sourceType: "asset" })
    );
    expect([...storeMap.keys()][0]).toContain("::g3_");

    mock.visionPlugin.segmentCutout.mockResolvedValueOnce({ ok: false });
    const uFail = await cache.getOrCreateCutoutUrl("p2", "data:image/png;base64,AA==");
    expect(uFail).toBeNull();
    expect(mock.visionPlugin.segmentCutout).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceType: "dataUrl" })
    );

    expect(typeof cache.clearAllCutouts).toBe("function");
    await cache.clearAllCutouts();
    expect([clearSpy.mock.calls.length, storeMap.size, revoke.mock.calls.length]).toEqual([
      1, 0, 1
    ]);
  });

  it("AC-815: stageCapacitorWww strips MediaPipe importmap in www/index.html, keeps root intact, and rejects .wasm", () => {
    const tmp = mkdtempSync(join(tmpdir(), "pozy-step4-www-"));
    try {
      const staged = stageCapacitorWww({ rootDir: ROOT, outDir: tmp });
      expect(staged.ok).toBe(true);
      const wwwHtml = readFileSync(join(tmp, "index.html"), "utf8");
      const rootHtml = readRel("index.html");
      expect(wwwHtml).not.toMatch(/<script[^>]+type=["']importmap["']/i);
      expect(wwwHtml).not.toContain("cdn.jsdelivr.net/npm/@mediapipe");
      expect(rootHtml).toMatch(/<script[^>]+type=["']importmap["']/i);
      expect(findWasmFiles(tmp)).toEqual([]);
      expect(stageCapacitorWww({ rootDir: ROOT, outDir: tmp, checkOnly: true }).ok).toBe(true);

      writeFileSync(join(tmp, "src", "leak.wasm"), "wasm");
      expect(stageCapacitorWww({ rootDir: ROOT, outDir: tmp, checkOnly: true }).ok).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("AC-816: nativeCameraViewportSync toggles html.is-native-camera-active strictly after start.ok and tracks resize without duplicate listeners", async () => {
    const mod = await importOptional("../src/ui/nativeCameraViewportSync.js");
    expect(mod?.createNativeCameraViewportSync).toBeTypeOf("function");
    installPosesMinimalDom();
    /** @type {Record<string, Set<() => void>>} */
    const winEv = {};
    /** @type {Record<string, Set<() => void>>} */
    const vvEv = {};
    vi.stubGlobal("window", {
      ...window,
      devicePixelRatio: 2,
      addEventListener: (/** @type {string} */ t, /** @type {() => void} */ cb) =>
        (winEv[t] ||= new Set()).add(cb),
      removeEventListener: (/** @type {string} */ t, /** @type {() => void} */ cb) =>
        winEv[t]?.delete(cb),
      visualViewport: {
        addEventListener: (/** @type {string} */ t, /** @type {() => void} */ cb) =>
          (vvEv[t] ||= new Set()).add(cb),
        removeEventListener: (/** @type {string} */ t, /** @type {() => void} */ cb) =>
          vvEv[t]?.delete(cb)
      }
    });

    let rect = { left: 144, top: 0, width: 480, height: 1024 };
    const box = document.createElement("div");
    box.getBoundingClientRect = () => /** @type {any} */ ({ ...rect, x: rect.left, y: rect.top });
    const onBoundsChange = vi.fn();

    const sync = mod.createNativeCameraViewportSync({ viewportBox: box, onBoundsChange });
    sync.attach();
    expect(document.documentElement.classList.contains("is-native-camera-active")).toBe(false);

    sync.setCameraActive(true);
    expect(document.documentElement.classList.contains("is-native-camera-active")).toBe(true);
    expect(onBoundsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ x: 144, width: 480 })
    );

    rect = { left: 210, top: 0, width: 480, height: 1024 };
    winEv.resize?.forEach((cb) => cb());
    expect(onBoundsChange).toHaveBeenLastCalledWith(expect.objectContaining({ x: 210 }));

    sync.setCameraActive(false);
    expect(document.documentElement.classList.contains("is-native-camera-active")).toBe(false);
    sync.detach();
    sync.attach();
    sync.setCameraActive(true);
    onBoundsChange.mockClear();
    rect = { left: 220, top: 0, width: 480, height: 1024 };
    vvEv.resize?.forEach((cb) => cb());
    expect(onBoundsChange).toHaveBeenCalledTimes(1);
    sync.detach();
    expect(document.documentElement.classList.contains("is-native-camera-active")).toBe(false);
  });
});
