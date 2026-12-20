/* global document, window, Event, File */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MIST_COPY, resolvePhotoReadyText } from "../src/core/mistLoaderLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioFxBasket2 from "../src/services/audioFxBasket2.js";
import * as audioFxV13 from "../src/services/audioFxV13.js";
import * as cameraService from "../src/services/cameraService.js";
import * as faceImageService from "../src/services/faceImageService.js";
import { runOrientationSweepFallback } from "../src/services/imagePreprocessService.js";
import { runImportPoseCascade } from "../src/services/importPoseCascadeService.js";
import { createMediapipeImageService } from "../src/services/mediapipeImageService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import * as store from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { createImportFlowController } from "../src/ui/importFlowController.js";
import { createDeepEveningMistLoader } from "../src/ui/mistLoader.js";
import { registerPosesSheetViews } from "../src/ui/posesSheetViews.js";
import { createPreCropOverlay } from "../src/ui/preCropOverlay.js";
import { createPosesScreen } from "../src/ui/screens/posesScreen.js";
import { bindPosesFilterFade } from "../src/ui/screens/posesShelfHelpers.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @type {import("../src/core/faceTypes.js").FaceReferencePose} */
const SAMPLE_FACE = {
  yawDeg: -4,
  pitchDeg: 2,
  rollDeg: -6,
  centerX: 0.5,
  centerY: 0.42,
  radiusX: 0.2,
  radiusY: 0.18,
  eyeLineY: -0.1,
  noseOffsetX: -0.05,
  isProfile: false,
  autoDetected: true
};

/** @param {number} s */
const makeClump = (s = 0.28) =>
  createDefaultSkeleton().map((p) => ({
    ...p,
    x: 0.5 + (p.x - 0.5) * s,
    y: 0.5 + (p.y - 0.5) * s,
    visibility: 0.99
  }));

function installWindowEvents() {
  /** @type {Record<string, Array<(e?: any) => void>>} */
  const map = {};
  Object.assign(window, {
    addEventListener: (/** @type {string} */ ev, /** @type {any} */ fn) =>
      (map[ev] = [...(map[ev] || []), fn]),
    removeEventListener: (/** @type {string} */ ev, /** @type {any} */ fn) =>
      (map[ev] = (map[ev] || []).filter((f) => f !== fn)),
    dispatchEvent: (/** @type {any} */ ev) => [...(map[ev.type] || [])].forEach((fn) => fn(ev)),
    matchMedia: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
  });
  return map;
}

const resetHubState = () => (
  store.clearActivePose(),
  store.clearPoseQueue(),
  store.clearSeriesSelection(),
  store.setHubFilter("all"),
  store.setHubFavOnly(false),
  store.setSeriesMode(false),
  store.updateRuntime({ mpStatus: "gpu" })
);

describe("Basket 2 (@poses-import-precrop): Poses fade + audio, Upload C, Pre-Crop & honest cascade", () => {
  /** @type {() => void} */
  let unsub = () => {};

  beforeEach(
    () => (
      installPosesMinimalDom(),
      installWindowEvents(),
      resetHubState(),
      store.navigateTo("hub")
    )
  );
  afterEach(() => {
    unsub();
    for (const p of [...store.getState().savedCalibrations]) store.deleteCustomPose(p.id);
    resetHubState();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("Poses: dynamic filter fade with fonts.ready guard, 2nd tap deselect & AudioFX wiring", async () => {
    let resolveFonts = () => {};
    const fontsReady = new Promise((r) => {
      resolveFonts = () => r(undefined);
    });
    Object.defineProperty(document, "fonts", { value: { ready: fontsReady }, configurable: true });
    const roDisconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      vi.fn(() => ({ observe: vi.fn(), disconnect: roDisconnect }))
    );

    const row = document.createElement("div");
    let sw = 440;
    const [cw, sl] = [440, 0];
    Object.defineProperties(row, {
      scrollWidth: { get: () => sw, configurable: true },
      clientWidth: { get: () => cw, configurable: true },
      scrollLeft: { get: () => sl, configurable: true }
    });
    const fade = bindPosesFilterFade(row);
    fade.sync();
    expect(row.classList.contains("is-fade-none")).toBe(true);
    // Destroy before fonts.ready resolves: guard must prevent mutation
    fade.destroy();
    sw = 520;
    resolveFonts();
    await fontsReady;
    expect(row.classList.contains("is-fade-none")).toBe(true);
    expect(roDisconnect).toHaveBeenCalledTimes(1);

    const poseSpy = vi.spyOn(AudioFX, "poseSelect").mockImplementation(() => {});
    const heartSpy = vi.spyOn(AudioFX, "heartPluck").mockImplementation(() => {});
    const seriesSpy = vi.spyOn(AudioFX, "seriesStep").mockImplementation(() => {});

    const root = document.createElement("section");
    const screen = createPosesScreen(root, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });
    unsub = store.subscribe((s) => screen.render(s));
    screen.render(store.getState());

    const firstId = store.getState().presets[0].id;
    const stageBtn = /** @type {HTMLButtonElement} */ (
      root.querySelector(`.pose-card[data-pose-id="${firstId}"] .pose-stage-btn`)
    );
    stageBtn.click();
    expect(store.getState().activeReference?.id).toBe(firstId);
    expect(poseSpy).toHaveBeenLastCalledWith(true);

    // 2nd tap still deselects and plays poseSelect(false)
    stageBtn.click();
    expect(store.getState().activeReference).toBeNull();
    expect(poseSpy).toHaveBeenLastCalledWith(false);

    const favBtn = /** @type {HTMLButtonElement} */ (
      root.querySelector(`.pose-card[data-pose-id="${firstId}"] .fav-dot`)
    );
    const wasFav = Boolean(store.getState().presets[0].favorite);
    favBtn.click();
    expect(heartSpy).toHaveBeenLastCalledWith(!wasFav, true);
    favBtn.click();
    expect(heartSpy).toHaveBeenLastCalledWith(wasFav, true);

    /** @type {HTMLButtonElement} */ (root.querySelector("#poses-btn-series")).click();
    stageBtn.click();
    expect(seriesSpy).toHaveBeenLastCalledWith(1, true, true);
    /** @type {HTMLButtonElement} */ (root.querySelector(".series-chip")).click();
    expect(seriesSpy).toHaveBeenLastCalledWith(0, false, true);

    screen.cleanup();
  });

  it("Upload Sheet Compromise C: Opal card + clickable Pozy whisper + fallback cascade & stale guard", async () => {
    const mentorSpy = vi.spyOn(audioFxBasket2, "playMentorTip").mockImplementation(() => {});
    const softSpy = vi.spyOn(AudioFX, "softDismiss").mockImplementation(() => {});
    const sheetEl = document.createElement("div");
    const loader = createDeepEveningMistLoader(document.createElement("div"), {
      playAppearSound: () => false,
      playReadySound: () => false
    });
    const sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    const openCalib = vi.fn(store.openCalibrationDraft);
    registerPosesSheetViews(sheet, {
      getState: store.getState,
      openCalibrationDraft: openCalib,
      renameCustomPose: store.renameCustomPose,
      deleteCustomPose: store.deleteCustomPose,
      mistLoader: loader
    });

    sheet.open("uploadPhoto");
    const whisper = /** @type {HTMLButtonElement} */ (
      sheetEl.querySelector(".upload-pozy-whisper")
    );
    const dropzone = /** @type {HTMLElement} */ (sheetEl.querySelector(".upload-dropzone"));
    expect(whisper).not.toBeNull();
    expect(sheetEl.querySelector(".upload-share-tip")).toBeNull();
    expect(dropzone.querySelector("b")?.textContent).toBe("Выбрать фото из галереи");
    expect(dropzone.children[2]?.textContent).toBe("В полный рост или крупный портрет");
    const mascotEl = /** @type {HTMLElement} */ (whisper.querySelector(".pozy-squircle"));
    expect(mascotEl.dataset.emotion).toBe("happy");
    whisper.click();
    expect(mascotEl.dataset.emotion).toBe("wink");
    expect(whisper.querySelector(".upload-pozy-text")?.textContent).toContain("Никуда не загружаю");
    expect(mentorSpy).toHaveBeenCalledWith(true);

    // Fallback branch: 0 humans -> hideImmediate + softDismiss + noHumanDetected draft
    vi.spyOn(cameraService, "loadImageFile").mockResolvedValue({
      img: /** @type {any} */ ({ naturalWidth: 400, naturalHeight: 500 }),
      dataUrl: "data:image/jpeg;base64,PC",
      aspect: 0.8
    });
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValueOnce(null);
    vi.spyOn(faceImageService, "detectFaceOnImage").mockResolvedValueOnce({
      found: false,
      faceData: null,
      blendshapes: null
    });

    const input = /** @type {HTMLInputElement} */ (sheetEl.querySelector('input[type="file"]'));
    const f = new File(["x"], "pc.jpg", { type: "image/jpeg" });
    Object.defineProperty(input, "files", { value: [f], configurable: true });
    input.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(openCalib).toHaveBeenCalledTimes(1));
    expect(openCalib.mock.calls[0][0]).toMatchObject({
      noHumanDetected: true,
      autoDetected: false,
      landmarks: [],
      autoLandmarks: []
    });
    expect(loader.isActive()).toBe(false);
    expect(loader.getState().phase).toBe("idle");
    expect(softSpy).toHaveBeenCalled();

    // Stale token after detectFaceOnImage must NOT close sheet or open Calibration
    sheet.open("uploadPhoto");
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValueOnce(null);
    vi.spyOn(faceImageService, "detectFaceOnImage").mockImplementationOnce(async () => {
      loader.hideImmediate();
      return { found: true, faceData: SAMPLE_FACE, blendshapes: null };
    });
    const input2 = /** @type {HTMLInputElement} */ (sheetEl.querySelector('input[type="file"]'));
    Object.defineProperty(input2, "files", { value: [f], configurable: true });
    input2.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(loader.getState().phase).toBe("idle"));
    expect(openCalib).toHaveBeenCalledTimes(1);

    sheet.destroy();
    loader.destroy();
  });

  it("Pre-Crop single-pose: pan crop box, clickable Pozy whisper & mascot destroy", () => {
    const mentorSpy = vi.spyOn(audioFxBasket2, "playMentorTip").mockImplementation(() => {});
    const root = document.createElement("div");
    const overlay = createPreCropOverlay(root, { onConfirm: vi.fn() });
    overlay.open({
      loaded: {
        img: /** @type {any} */ ({ naturalWidth: 600, naturalHeight: 600 }),
        dataUrl: "data:image/jpeg;base64,P",
        aspect: 1,
        width: 600,
        height: 600
      }
    });

    const ratio34 = Array.from(root.querySelectorAll(".precrop-chip")).find(
      (b) => /** @type {HTMLElement} */ (b).dataset.ratio === "3:4"
    );
    /** @type {HTMLButtonElement} */ (ratio34).click();
    const beforePan = overlay.getStateSnapshot().cropRect;

    const frame = /** @type {any} */ (root.querySelector("#precrop-photo-frame"));
    frame.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200 });
    const handles = /** @type {any} */ (root.querySelector("#precrop-rect-handles"));
    handles.setPointerCapture = vi.fn();
    handles.hasPointerCapture = vi.fn(() => true);
    handles.releasePointerCapture = vi.fn();

    handles.dispatchEvent({ type: "pointerdown", pointerId: 3, clientX: 100, clientY: 100 });
    root
      .querySelector("#precrop-stage")
      ?.dispatchEvent(
        /** @type {any} */ ({ type: "pointermove", pointerId: 3, clientX: 120, clientY: 100 })
      );
    window.dispatchEvent(/** @type {any} */ ({ type: "pointerup", pointerId: 3 }));

    const afterPan = overlay.getStateSnapshot().cropRect;
    expect(afterPan.x).toBeGreaterThan(beforePan.x);
    expect(afterPan.w).toBeCloseTo(beforePan.w, 4);
    expect(afterPan.h).toBeCloseTo(beforePan.h, 4);

    const whisper = /** @type {HTMLButtonElement} */ (root.querySelector("#precrop-pozy-whisper"));
    whisper.click();
    expect(mentorSpy).toHaveBeenCalledWith(true);
    expect(
      /** @type {HTMLElement} */ (whisper.querySelector(".pozy-squircle")).dataset.emotion
    ).toBe("wink");

    overlay.cleanup();
  });

  it("Honest cascade: anatomyValid at all 3 exits, Face auto-switch, 0-human single & ShareTarget batch", async () => {
    // 1) runOrientationSweepFallback returns null if only invalid clumps exist
    const clump = makeClump(0.25);
    const sweepNull = runOrientationSweepFallback(
      /** @type {any} */ ({ naturalWidth: 300, naturalHeight: 400 }),
      () => ({ landmarks: [clump] }),
      { angleDeg: 0, shadowBoosted: false, landmarks: clump }
    );
    expect(sweepNull).toBeNull();

    // 2) mediapipeImageService returns null when heavy fails & base candidate is invalid
    const imgSvc = createMediapipeImageService({
      videoState: /** @type {any} */ ({
        enqueueOp: (fn) => fn(),
        restoreVideoMode: vi.fn()
      }),
      getVideoLandmarker: () =>
        /** @type {any} */ ({
          setOptions: vi.fn().mockResolvedValue(undefined),
          detect: () => ({ landmarks: [clump] })
        }),
      getVisionFileset: vi.fn().mockRejectedValue(new Error("no heavy")),
      createLandmarkerWithDelegateFallback: vi.fn(),
      attachWorldLandmarks: (p) => p,
      getWorldLandmarksForPose: () => null
    });
    expect(
      await imgSvc.detectPoseOnImage(/** @type {any} */ ({ naturalWidth: 300, naturalHeight: 400 }))
    ).toBeNull();

    // 3) Cascade rejects clumped pose -> falls back to Face -> returns face
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValueOnce(clump);
    vi.spyOn(faceImageService, "detectFaceOnImage").mockResolvedValueOnce({
      found: true,
      faceData: SAMPLE_FACE,
      blendshapes: null
    });
    const faceCascade = await runImportPoseCascade(
      /** @type {any} */ ({ naturalWidth: 300, naturalHeight: 400 }),
      { aspect: 0.75 }
    );
    expect(faceCascade).toMatchObject({ kind: "face", faceData: SAMPLE_FACE });

    // 4) importFlowController: single Pre-Crop Face, 0-human, and Share Target runBatch edge cases
    const preCropRoot = document.createElement("div");
    const mistLoader = createDeepEveningMistLoader(document.createElement("div"), {
      playAppearSound: () => false,
      playReadySound: () => false
    });
    const onToast = vi.fn();
    const openCalib = vi.fn(store.openCalibrationDraft);
    const saveBatchSpy = vi.fn(store.saveImportedPoseBatch);
    const thudSpy = vi.spyOn(audioFxV13, "playErrorThud").mockImplementation(() => {});
    const softSpy = vi.spyOn(AudioFX, "softDismiss").mockImplementation(() => {});

    const flow = createImportFlowController({
      preCropContainer: preCropRoot,
      getState: store.getState,
      importPosesCollection: store.importPosesCollection,
      openCalibrationDraft: openCalib,
      saveImportedPoseBatch: saveBatchSpy,
      setHubFilter: store.setHubFilter,
      setHubFavOnly: store.setHubFavOnly,
      navigateTo: store.navigateTo,
      closeSheet: vi.fn(),
      openSheet: vi.fn(() => true),
      onToast,
      mistLoader
    });

    // Single Pre-Crop -> 0 humans
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValueOnce(null);
    vi.spyOn(faceImageService, "detectFaceOnImage").mockResolvedValueOnce({
      found: false,
      faceData: null,
      blendshapes: null
    });
    await flow.openPreCrop({
      img: /** @type {any} */ ({ naturalWidth: 400, naturalHeight: 400 }),
      dataUrl: "data:image/jpeg;base64,EMPTY",
      aspect: 1,
      width: 400,
      height: 400
    });
    /** @type {HTMLButtonElement} */ (preCropRoot.querySelector("#precrop-cta")).click();
    await vi.waitFor(() => expect(openCalib).toHaveBeenCalledTimes(1));
    expect(openCalib.mock.calls[0][0]).toMatchObject({
      noHumanDetected: true,
      autoDetected: false,
      landmarks: [],
      autoLandmarks: []
    });
    expect(mistLoader.getState().phase).toBe("idle");
    expect(softSpy).toHaveBeenCalled();

    // Share Target runBatch: all 0 humans -> NEVER calls saveImportedPoseBatch([])
    vi.spyOn(cameraService, "loadImageFile").mockResolvedValue({
      img: /** @type {any} */ ({ naturalWidth: 300, naturalHeight: 400 }),
      dataUrl: "data:image/jpeg;base64,ITEM",
      aspect: 0.75
    });
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValue(null);
    vi.spyOn(faceImageService, "detectFaceOnImage").mockResolvedValue({
      found: false,
      faceData: null,
      blendshapes: null
    });
    await flow.handleShareTargetConfirm([
      new File(["1"], "a.jpg", { type: "image/jpeg" }),
      new File(["2"], "b.jpg", { type: "image/jpeg" })
    ]);
    expect(saveBatchSpy).not.toHaveBeenCalled();
    expect(thudSpy).toHaveBeenCalledWith(false);
    expect(onToast).toHaveBeenLastCalledWith(expect.stringContaining("Не нашёл человека"), {
      tone: "error"
    });

    // Share Target runBatch: partial skip (1 human + 1 non-human) -> suffix "(пропущено без человека: 1)"
    vi.spyOn(mediapipeService, "detectPoseOnImage")
      .mockResolvedValueOnce(createDefaultSkeleton())
      .mockResolvedValueOnce(null);
    vi.spyOn(faceImageService, "detectFaceOnImage").mockResolvedValueOnce({
      found: false,
      faceData: null,
      blendshapes: null
    });
    await flow.handleShareTargetConfirm([
      new File(["1"], "ok.jpg", { type: "image/jpeg" }),
      new File(["2"], "pc.jpg", { type: "image/jpeg" })
    ]);
    expect(saveBatchSpy).toHaveBeenCalledTimes(1);
    expect(onToast).toHaveBeenLastCalledWith("Добавлено поз: 1 (пропущено без человека: 1)", {
      star: true
    });

    // Share Target runBatch: mpStatus === "loading" does NOT mark no_human_detected
    store.updateRuntime({ mpStatus: "loading" });
    saveBatchSpy.mockClear();
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValueOnce(null);
    await flow.handleShareTargetConfirm([
      new File(["1"], "a.jpg", { type: "image/jpeg" }),
      new File(["2"], "b.jpg", { type: "image/jpeg" })
    ]);
    expect(saveBatchSpy).not.toHaveBeenCalled();
    expect(onToast).toHaveBeenLastCalledWith(expect.stringContaining("ещё загружается"), {
      tone: "error"
    });

    flow.cleanup();
    mistLoader.destroy();
  });

  it("Hygiene: 0 middle-dot, 0 #34D399, honest MistLoader copy & <= 350 line budgets", () => {
    expect(MIST_COPY.photoReadyFallback).not.toContain("Готово");
    expect(resolvePhotoReadyText(true, "face")).toBe("Портрет готов");
    expect(Object.values(MIST_COPY).join(" ")).not.toContain("\u00B7");

    const ownedFiles = [
      "src/ui/screens/posesScreen.js",
      "src/ui/screens/posesShelfHelpers.js",
      "src/ui/screens/posesSeriesDock.js",
      "styles/poses.css",
      "styles/posesParity.css",
      "src/ui/posesUploadSheetView.js",
      "styles/posesUploadSheet.css",
      "src/core/preCropLogic.js",
      "src/core/mistLoaderLogic.js",
      "src/services/imageFileService.js",
      "src/services/imagePreprocessService.js",
      "src/services/mediapipeImageService.js",
      "src/services/importPoseCascadeService.js",
      "src/ui/preCropDomBuilder.js",
      "src/ui/preCropDomSync.js",
      "src/ui/preCropInteractions.js",
      "src/ui/preCropOverlay.js",
      "src/ui/importFlowController.js",
      "styles/preCrop.css",
      "styles/importSheets.css"
    ];
    for (const rel of ownedFiles) {
      const text = readFileSync(resolve(process.cwd(), rel), "utf8");
      expect([text.includes("\u00B7"), /#34d399|52,\s*211,\s*153/i.test(text)], rel).toEqual([
        false,
        false
      ]);
      expect(text.trimEnd().split("\n").length, `${rel} > 350`).toBeLessThanOrEqual(350);
    }
    const readCss = (/** @type {string} */ p) => readFileSync(resolve(process.cwd(), p), "utf8");
    expect(readCss("styles/poses.css")).not.toContain("padding: 2px 32px");
    expect(readCss("styles/posesUploadSheet.css")).not.toMatch(/dashed|backdrop-filter/i);
    expect(readCss("styles/preCrop.css")).not.toContain("backdrop-filter");
  });
});
