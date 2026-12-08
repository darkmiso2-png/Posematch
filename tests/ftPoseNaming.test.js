/* global document, Event, File */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  generateNextCustomPoseName,
  isRawCameraFilename,
  resolveUploadedPoseName
} from "../src/core/poseNamingLogic.js";
import {
  buildNextCustomPoseTitle,
  resolveImportedPoseTitle
} from "../src/core/poseCatalogLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import * as cameraService from "../src/services/cameraService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import {
  commitCalibrationDraft,
  deleteCustomPose,
  getState,
  navigateTo,
  openCalibrationDraft,
  renameCustomPose
} from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { createPoseRecorder } from "../src/ui/cameraPoseRecorder.js";
import { registerPosesSheetViews } from "../src/ui/posesSheetViews.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {string} id @param {string} name */
function makePose(id, name) {
  const skel = createDefaultSkeleton();
  return {
    id,
    name,
    source: /** @type {const} */ ("custom"),
    category: /** @type {const} */ ("saved"),
    framing: /** @type {const} */ ("full"),
    framingLabel: "Полный рост",
    favorite: false,
    isCustom: true,
    imageDataUrl: "data:image/png;base64,AAA",
    aspect: 0.75,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1000
  };
}

describe("FT-31: Photo Upload Unique Auto-Naming", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    navigateTo("hub");
  });

  afterEach(() => {
    for (const p of [...getState().savedCalibrations]) deleteCustomPose(p.id);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("пустой список и невалидные входные данные -> «Моя поза 1»", () => {
    expect(generateNextCustomPoseName([])).toBe("Моя поза 1");
    expect(generateNextCustomPoseName(null)).toBe("Моя поза 1");
    expect(generateNextCustomPoseName(undefined)).toBe("Моя поза 1");
    expect(generateNextCustomPoseName(/** @type {any} */ ("invalid"))).toBe("Моя поза 1");
    expect(
      generateNextCustomPoseName(
        /** @type {any} */ ([null, undefined, 42, { name: null }, makePose("a", "Стойка")])
      )
    ).toBe("Моя поза 1");
    expect(buildNextCustomPoseTitle([])).toBe("Моя поза 1");
  });

  it("legacy-коллекция с тремя «1000022405» и дублем «Моя поза 3» -> «Моя поза 4»", () => {
    const legacy = [
      makePose("l1", "1000022405"),
      makePose("l2", "1000022405"),
      makePose("l3", "1000022405"),
      makePose("d1", "Моя поза 3"),
      makePose("d2", "Моя поза 3")
    ];
    expect(generateNextCustomPoseName(legacy)).toBe("Моя поза 4");
    expect(buildNextCustomPoseTitle(legacy)).toBe("Моя поза 4");
  });

  it("пропуск в нумерации («Моя поза 1», «Моя поза 5») -> «Моя поза 6»", () => {
    const poses = [makePose("p1", "Моя поза 1"), makePose("p5", "Моя поза 5")];
    expect(generateNextCustomPoseName(poses)).toBe("Моя поза 6");
  });

  it("устойчивость к регистру и лишним пробелам («  моя   поза  2 ») -> «Моя поза 3»", () => {
    const poses = [makePose("p2", "  моя   поза  2 ")];
    expect(generateNextCustomPoseName(poses)).toBe("Моя поза 3");
  });

  it("распознаёт сырые имена файлов камеры/галереи/скриншотов/UUID и сохраняет пользовательские", () => {
    expect(isRawCameraFilename("")).toBe(true);
    expect(isRawCameraFilename("   ")).toBe(true);
    expect(isRawCameraFilename(".jpg")).toBe(true);
    expect(isRawCameraFilename("1000022405")).toBe(true);
    expect(isRawCameraFilename("1000022405.jpg")).toBe(true);
    expect(isRawCameraFilename("IMG_20261207_123456.jpg")).toBe(true);
    expect(isRawCameraFilename("PXL_20261207_091122.webp")).toBe(true);
    expect(isRawCameraFilename("DSC_0042.JPG")).toBe(true);
    expect(isRawCameraFilename("DCIM_2026.png")).toBe(true);
    expect(isRawCameraFilename("MVIMG_20261207_120000.jpg")).toBe(true);
    expect(isRawCameraFilename("Screenshot_20261207.png")).toBe(true);
    expect(isRawCameraFilename("Photo_2026-12-07.heic")).toBe(true);
    expect(isRawCameraFilename("VID_20261207_120000.jpg")).toBe(true);
    expect(isRawCameraFilename("550e8400-e29b-41d4-a716-446655440000.jpg")).toBe(true);
    expect(isRawCameraFilename("550e8400e29b41d4a716446655440000")).toBe(true);

    expect(isRawCameraFilename("Летний портрет")).toBe(false);
    expect(isRawCameraFilename("Утренний свет.png")).toBe(false);

    const existing = [makePose("p1", "Моя поза 1"), makePose("p2", "Моя поза 2")];
    expect(resolveUploadedPoseName("1000022405.jpg", existing)).toBe("Моя поза 3");
    expect(resolveUploadedPoseName("IMG_20261207_123456.jpg", existing)).toBe("Моя поза 3");
    expect(resolveUploadedPoseName("PXL_20261207_091122.webp", existing)).toBe("Моя поза 3");
    expect(resolveUploadedPoseName("Screenshot_20261207.png", existing)).toBe("Моя поза 3");

    expect(resolveUploadedPoseName("Летний портрет", existing)).toBe("Летний портрет");
    expect(resolveUploadedPoseName("  Летний   портрет  ", existing)).toBe("Летний портрет");
    expect(resolveUploadedPoseName("А".repeat(40), existing)).toHaveLength(32);
    expect(resolveImportedPoseTitle("Летний портрет", existing)).toBe("Летний портрет");
  });

  it("posesUploadSheetView никогда не подставляет file.name и учитывает все savedCalibrations", async () => {
    commitCalibrationDraft(makePose("l1", "1000022405"), true);
    commitCalibrationDraft(makePose("d1", "Моя поза 3"), true);
    commitCalibrationDraft(makePose("d2", "Моя поза 3"), true);
    navigateTo("hub");

    const sheetEl = document.createElement("div");
    const sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    registerPosesSheetViews(sheet, {
      getState,
      openCalibrationDraft,
      renameCustomPose,
      deleteCustomPose
    });

    vi.spyOn(cameraService, "loadImageFile").mockResolvedValue({
      img: /** @type {HTMLImageElement} */ ({}),
      dataUrl: "data:image/jpeg;base64,BBB",
      aspect: 0.75
    });
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValue(createDefaultSkeleton());

    sheet.open("uploadPhoto");
    const fileInput = /** @type {HTMLInputElement} */ (sheetEl.querySelector('input[type="file"]'));
    const file = new File(["img"], "1000022405.jpg", { type: "image/jpeg" });
    Object.defineProperty(fileInput, "files", { value: [file], configurable: true });
    fileInput.dispatchEvent(new Event("change"));

    await vi.waitFor(() => expect(getState().currentScreen).toBe("calibration"));
    expect(getState().draftCalibration?.name).toBe("Моя поза 4");

    sheet.destroy();
  });

  it("cameraPoseRecorder генерирует уникальное имя Моя поза 4 при существующих 1 и 3", () => {
    commitCalibrationDraft(makePose("rec-1", "Моя поза 1"), true);
    commitCalibrationDraft(makePose("rec-3", "Моя поза 3"), true);
    navigateTo("camera");

    vi.spyOn(cameraService, "captureVideoFrame").mockReturnValue("data:image/jpeg;base64,REC");
    const recorder = createPoseRecorder({
      cameraView: /** @type {any} */ ({
        video: { videoWidth: 720, videoHeight: 1280 },
        showNotice: vi.fn(),
        clearNotice: vi.fn(),
        updateHud: vi.fn(),
        triggerFlash: vi.fn()
      }),
      isStreamReady: () => true,
      isCameraMirrored: () => false,
      ensureConnect: vi.fn(),
      getUserLandmarks: () => createDefaultSkeleton()
    });

    recorder.request();
    recorder.step(3100);

    expect(getState().currentScreen).toBe("calibration");
    expect(getState().draftCalibration?.name).toBe("Моя поза 4");
  });
});
