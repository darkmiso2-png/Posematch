import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseMyPacksJson } from "../src/core/myPacksLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { decodePoseFromQrPayload, encodePoseToQrPayload } from "../src/core/poseQrCodec.js";
import { sanitizeCalibrationItem } from "../src/core/poseSanitizer.js";
import { parseImportedPosesJson, serializePosesCollection } from "../src/core/poseTransferLogic.js";
import { buildCapturedShotRecord } from "../src/core/shotRecordLogic.js";
import {
  ALLOWED_PHOTO_ACCEPT,
  ALLOWED_PHOTO_MIME_TYPES,
  DEFAULT_SILHOUETTE_OPACITY,
  DEFAULT_TRACKING_MODE,
  buildSilhouetteFrameDecision,
  isSilhouetteTrackingMode,
  normalizeTrackingMode,
  resolveEffectiveCameraOverlayStyle,
  resolveInitialCalibrationTrackingMode,
  resolvePoseTrackingMode,
  validateCalibrationForMode,
  validateUploadPhotoMime
} from "../src/core/trackingModeLogic.js";
import {
  cancelCalibrationDraft,
  clearActivePose,
  commitCalibrationDraft,
  deleteSavedCalibration,
  updateSettings
} from "../src/state/store.js";
import { clearGhostSilhouetteCache } from "../src/ui/ghostSilhouetteRenderer.js";
import { createCalibrationCutoutLoader } from "../src/ui/screens/calibrationCutoutLoader.js";
import { drawCalibrationSilhouetteLayer } from "../src/ui/screens/calibrationSilhouetteHelper.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {Partial<import("../src/core/types.js").PoseReference>} [o] @returns {import("../src/core/types.js").PoseReference} */
function makePose(o = {}) {
  const lms = createDefaultSkeleton();
  return {
    id: "pose-test-1",
    name: "Тестовая поза",
    source: /** @type {const} */ ("custom"),
    category: /** @type {const} */ ("saved"),
    framing: /** @type {const} */ ("full"),
    framingLabel: "Полный рост",
    favorite: false,
    isCustom: true,
    imageDataUrl: "data:image/jpeg;base64,AAA",
    photoUrl: "data:image/jpeg;base64,AAA",
    aspect: 0.75,
    landmarks: lms,
    autoLandmarks: lms,
    autoDetected: true,
    trackingMode: /** @type {const} */ ("skeleton"),
    createdAt: 1700000000000,
    ...o
  };
}

function makeCanvasCtxSpy() {
  /** @type {number[]} */
  const drawAlphas = [];
  let alpha = 1;
  const noop = vi.fn();
  const fns = Object.fromEntries(
    "clearRect fillRect save restore translate clip beginPath moveTo lineTo quadraticCurveTo closePath ellipse arc stroke fill setLineDash"
      .split(" ")
      .map((k) => [k, noop])
  );
  return {
    ...fns,
    drawAlphas,
    get globalAlpha() {
      return alpha;
    },
    set globalAlpha(v) {
      alpha = v;
    },
    fillStyle: "",
    strokeStyle: "",
    shadowColor: "",
    shadowBlur: 0,
    lineWidth: 1,
    lineCap: "round",
    lineJoin: "round",
    scale: vi.fn(),
    drawImage: vi.fn(() => drawAlphas.push(alpha)),
    createLinearGradient: () => ({ addColorStop: noop })
  };
}

describe("trackingMode [0.13] — core contracts, migrations & cutout Mist Loader", () => {
  /** @type {string[]} */
  const createdIds = [];
  const origURL = globalThis.URL;

  beforeEach(() => {
    installPosesMinimalDom();
    clearGhostSilhouetteCache();
    updateSettings({
      overlayStyle: "skeleton",
      overlayOpacity: DEFAULT_SILHOUETTE_OPACITY,
      captureMode: "auto"
    });
  });

  afterEach(() => {
    cancelCalibrationDraft();
    clearActivePose();
    while (createdIds.length > 0) {
      const id = createdIds.pop();
      if (id) deleteSavedCalibration(id);
    }
    vi.useRealTimers();
    globalThis.URL = origURL;
    vi.restoreAllMocks();
  });

  it("enforces trackingMode normalization, MIME/SVG whitelist and silhouette validation", () => {
    expect(normalizeTrackingMode(undefined)).toBe(DEFAULT_TRACKING_MODE);
    expect(ALLOWED_PHOTO_MIME_TYPES).toEqual(["image/jpeg", "image/png", "image/webp"]);
    expect(normalizeTrackingMode("invalid")).toBe("skeleton");
    expect(normalizeTrackingMode("silhouette")).toBe("silhouette");
    expect(resolvePoseTrackingMode(null)).toBe("skeleton");
    expect(isSilhouetteTrackingMode({ trackingMode: "silhouette" })).toBe(true);
    expect(isSilhouetteTrackingMode({ trackingMode: "skeleton" })).toBe(false);

    const legacyPose = makePose({ trackingMode: undefined });
    const uploadFail = makePose({ source: "upload", autoDetected: false, trackingMode: undefined });
    const customOld = makePose({ source: "custom", autoDetected: false, trackingMode: undefined });
    expect(resolveInitialCalibrationTrackingMode(legacyPose)).toBe("skeleton");
    expect(resolveInitialCalibrationTrackingMode(uploadFail)).toBe("silhouette");
    expect(resolveInitialCalibrationTrackingMode(customOld)).toBe("skeleton");

    const hiddenLms = createDefaultSkeleton().map((p) => ({ ...p, visibility: 0 }));
    expect(validateCalibrationForMode(hiddenLms, "skeleton").ok).toBe(false);
    expect(validateCalibrationForMode(hiddenLms, "silhouette").ok).toBe(true);

    expect(ALLOWED_PHOTO_ACCEPT).toBe("image/jpeg,image/png,image/webp");
    const okFiles = [
      { type: "image/jpeg", name: "a.jpg" },
      { type: "IMAGE/PNG; charset=utf-8", name: "a.png" },
      { type: "image/webp", name: "a.webp" },
      { type: "", name: "photo.JPG" }
    ];
    expect(okFiles.every((f) => validateUploadPhotoMime(f).ok)).toBe(true);
    const badFiles = [
      { type: "image/svg+xml", name: "x.svg" },
      { type: "image/jpeg", name: "spoof.svg" },
      { type: "", name: "spoof.svgz" },
      { type: "image/gif", name: "anim.gif" },
      { type: "", name: "" }
    ];
    expect(badFiles.every((f) => !validateUploadPhotoMime(f).ok)).toBe(true);

    const sil = { trackingMode: "silhouette" };
    expect(resolveEffectiveCameraOverlayStyle(sil, "skeleton")).toBe("ghost");
    expect(resolveEffectiveCameraOverlayStyle(sil, "outline")).toBe("ghost");
    expect(resolveEffectiveCameraOverlayStyle(sil, "photo")).toBe("photo");

    const dec = buildSilhouetteFrameDecision(150, 50, createDefaultSkeleton());
    expect(dec).toMatchObject({
      mode: "silhouette",
      trackingState: "free",
      score: 0,
      hint: "",
      cooldownMs: 100,
      shouldShoot: false,
      shouldSpeak: false,
      shouldPingProximity: false
    });
  });

  it("preserves trackingMode losslessly across sanitizer, packs, JSON, QR and store commit", () => {
    const legacyRaw = makePose({ id: "legacy-1", trackingMode: undefined });
    const silPose = makePose({ id: "sil-1", trackingMode: "silhouette" });

    expect(sanitizeCalibrationItem(legacyRaw)?.trackingMode).toBe("skeleton");
    expect(sanitizeCalibrationItem(silPose)?.trackingMode).toBe("silhouette");

    const packsJson = JSON.stringify([
      { id: "pack-1", source: "custom", title: "Pack", poses: [legacyRaw, silPose], createdAt: 100 }
    ]);
    const parsedPacks = parseMyPacksJson(packsJson, [], []);
    expect(parsedPacks[0]?.poses.map((p) => p.trackingMode)).toEqual(["skeleton", "silhouette"]);

    const serialized = serializePosesCollection([silPose], { includeDataUrls: true });
    expect(parseImportedPosesJson(serialized, [silPose])?.poses[0]?.trackingMode).toBe(
      "silhouette"
    );

    const legacyPatch = JSON.stringify({
      app: "Pozy",
      poses: [{ id: "sil-1", name: "Updated", landmarks: silPose.landmarks, trackingMode: "" }]
    });
    expect(parseImportedPosesJson(legacyPatch, [silPose])?.poses[0]?.trackingMode).toBe(
      "silhouette"
    );

    expect(() => encodePoseToQrPayload(silPose)).toThrow(/Скелет/i);
    const decoded = decodePoseFromQrPayload(encodePoseToQrPayload(makePose({ id: "sk-qr" })));
    expect(decoded.ok && decoded.pose.trackingMode).toBe("skeleton");

    const hiddenLms = createDefaultSkeleton().map((p) => ({ ...p, visibility: 0 }));
    const res = commitCalibrationDraft(
      makePose({ id: "sil-commit-0", trackingMode: "silhouette", landmarks: hiddenLms }),
      true
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      createdIds.push(res.ref.id);
      expect(res.ref.trackingMode).toBe("silhouette");
    }

    const shot = buildCapturedShotRecord({
      activeRef: silPose,
      mirrorRefSetting: false,
      overlayFlipX: false,
      userLandmarks: createDefaultSkeleton(),
      mirrorCamera: false,
      score: 92,
      frame: { imageBlob: null, imageUrl: "blob:x" }
    });
    expect(shot).toMatchObject({ trackingMode: "silhouette", score: 0, userLandmarks: null });
  });

  it("draws raster cutout with peak=1 alpha and drives Deep Mist Loader safely across races", async () => {
    const ctx = makeCanvasCtxSpy();
    const fakeCutout = /** @type {any} */ ({ naturalWidth: 200, naturalHeight: 300 });
    const base = {
      width: 300,
      height: 400,
      landmarks: createDefaultSkeleton(),
      palette: { c1: "#c7d2fe", c2: "#f9a8d4" },
      framing: /** @type {const} */ ("full"),
      filledGhost: true,
      cutoutImg: fakeCutout
    };
    drawCalibrationSilhouetteLayer(/** @type {any} */ (ctx), {
      ...base,
      isMirrored: true,
      ghostOpacity: 62
    });
    expect(ctx.drawImage).toHaveBeenCalledTimes(1);
    expect(ctx.drawAlphas[0]).toBeCloseTo(0.62, 5);
    expect(ctx.scale).toHaveBeenCalledWith(-1, 1);

    ctx.drawImage.mockClear();
    drawCalibrationSilhouetteLayer(/** @type {any} */ (ctx), { ...base, ghostOpacity: 0 });
    expect(ctx.drawImage).not.toHaveBeenCalled();

    /** @type {Array<(url: string | null) => void>} */
    const resolvers = [];
    const revokeSpy = vi.fn();
    globalThis.URL = /** @type {any} */ ({ revokeObjectURL: revokeSpy, createObjectURL: vi.fn() });
    /** @type {any[]} */
    const imgs = [];
    let mistSeq = 0;
    const mist = {
      start: vi.fn(() => ++mistSeq),
      complete: vi.fn(),
      hideImmediate: vi.fn(),
      isActive: vi.fn(() => false)
    };
    const loader = createCalibrationCutoutLoader({
      getCutoutUrl: () => new Promise((r) => resolvers.push(r)),
      mistLoader: /** @type {any} */ (mist),
      mistDeferMs: 0,
      createImage: () => {
        const img = /** @type {any} */ ({ naturalWidth: 100, naturalHeight: 100 });
        imgs.push(img);
        return img;
      }
    });

    loader.load("p1", "src-1");
    loader.load("p1", "src-1");
    expect(resolvers).toHaveLength(1);
    expect(mist.start).toHaveBeenCalledWith({
      mode: "photo",
      text: "Готовлю мягкий силуэт...",
      playAppearSound: false
    });
    loader.load("p2", "src-2");
    expect(mist.hideImmediate).toHaveBeenCalledWith(1);
    resolvers[0]("blob:stale-1");
    await Promise.resolve();
    expect(imgs).toHaveLength(0);

    resolvers[1]("blob:fresh-2");
    await Promise.resolve();
    imgs[0].onload();
    expect(loader.getStatus()).toBe("ready");
    expect(loader.getImage()).toBe(imgs[0]);
    expect(mist.complete).toHaveBeenCalledWith(2, {
      readyText: "Силуэт готов",
      playReadySound: false
    });

    loader.load("p3", "src-3");
    resolvers[2]("blob:cancelled-3");
    await Promise.resolve();
    loader.cancel();
    expect(mist.hideImmediate).toHaveBeenCalledWith(3);
    expect(imgs[1].onload).toBeNull();
    expect(imgs[1].onerror).toBeNull();
    expect(revokeSpy).not.toHaveBeenCalled();

    // Deferred Mist Loader: warm cache resolves before 120ms and never flashes Mist;
    // already-active Mist Loader is not clobbered.
    vi.useFakeTimers();
    const mist2 = {
      start: vi.fn(() => 9),
      complete: vi.fn(),
      hideImmediate: vi.fn(),
      isActive: vi.fn(() => false)
    };
    /** @type {any[]} */
    const imgs2 = [];
    const fastLoader = createCalibrationCutoutLoader({
      getCutoutUrl: () => Promise.resolve("blob:warm"),
      mistLoader: /** @type {any} */ (mist2),
      mistDeferMs: 120,
      createImage: () => {
        const img = /** @type {any} */ ({ naturalWidth: 100, naturalHeight: 100 });
        imgs2.push(img);
        return img;
      }
    });
    fastLoader.load("warm-1", "src-w");
    await Promise.resolve();
    imgs2[0].onload();
    vi.advanceTimersByTime(200);
    expect(mist2.start).not.toHaveBeenCalled();

    mist2.isActive.mockReturnValue(true);
    const busyLoader = createCalibrationCutoutLoader({
      getCutoutUrl: () => new Promise(() => {}),
      mistLoader: /** @type {any} */ (mist2),
      mistDeferMs: 120
    });
    busyLoader.load("busy-1", "src-b");
    vi.advanceTimersByTime(200);
    expect(mist2.start).not.toHaveBeenCalled();
    busyLoader.dispose();

    // Fallback caching (Blocker #1): repeated load for the same failed key must not re-run segmentation/Mist
    const failFetch = vi.fn().mockResolvedValue(null);
    const mistFail = {
      start: vi.fn(() => 1),
      complete: vi.fn(),
      hideImmediate: vi.fn(),
      isActive: vi.fn(() => false)
    };
    const failLoader = createCalibrationCutoutLoader({
      getCutoutUrl: failFetch,
      mistLoader: /** @type {any} */ (mistFail),
      mistDeferMs: 0
    });
    failLoader.load("f1", "src-fail");
    await Promise.resolve();
    expect(failLoader.getStatus()).toBe("fallback");
    expect(failFetch).toHaveBeenCalledTimes(1);
    expect(mistFail.start).toHaveBeenCalledTimes(1);

    failLoader.load("f1", "src-fail");
    expect(failFetch).toHaveBeenCalledTimes(1);
    expect(mistFail.start).toHaveBeenCalledTimes(1);

    failLoader.cancel();
    failLoader.load("f1", "src-fail");
    expect(failFetch).toHaveBeenCalledTimes(2);
    failLoader.dispose();
  });
});
