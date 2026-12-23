import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isForeshortenedStaticPose,
  isPoseValidForStaticImage
} from "../src/core/orientationSweepLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { decodeStockPhotoLandmarks, getStockPhotoAspect } from "../src/core/stockPhotoCatalog.js";
import * as faceImageService from "../src/services/faceImageService.js";
import { runImportPoseCascade } from "../src/services/importPoseCascadeService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";

vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { forVisionTasks: vi.fn() },
  PoseLandmarker: { createFromOptions: vi.fn() },
  FaceLandmarker: { createFromOptions: vi.fn() }
}));

const FORESHORTENED_POSE = "./assets/packs/b01-silhouette/05-look-down-cool.webp";

/** Комок суставов вокруг одной точки (анти-комок обязан отсеять даже на мягком пороге). */
function makeClump() {
  return createDefaultSkeleton().map((p) => ({
    ...p,
    x: 0.5 + (p.x - 0.5) * 0.05,
    y: 0.5 + (p.y - 0.5) * 0.05,
    visibility: 0.99
  }));
}

describe("Basket 2: final static fallback for 2D-foreshortened limbs", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("accepts a real 2D-foreshortened pose only via the foreshortened check and still rejects clumps", () => {
    const lms = decodeStockPhotoLandmarks(FORESHORTENED_POSE);
    const aspect = getStockPhotoAspect(FORESHORTENED_POSE);
    expect(isPoseValidForStaticImage(lms, aspect)).toBe(false);
    expect(isForeshortenedStaticPose(lms, aspect)).toBe(true);
    expect(isForeshortenedStaticPose(makeClump(), 0.75)).toBe(false);
    expect(isForeshortenedStaticPose(null, 0.75)).toBe(false);
  });

  it("routes a foreshortened pose to kind: pose without falling back to Face", async () => {
    const lms = decodeStockPhotoLandmarks(FORESHORTENED_POSE);
    const aspect = getStockPhotoAspect(FORESHORTENED_POSE);
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValueOnce(lms);
    const faceSpy = vi
      .spyOn(faceImageService, "detectFaceOnImage")
      .mockResolvedValue({ found: false, faceData: null, blendshapes: null });
    const res = await runImportPoseCascade(
      /** @type {any} */ ({ naturalWidth: 600, naturalHeight: 800 }),
      { aspect }
    );
    expect(res.kind).toBe("pose");
    expect(faceSpy).not.toHaveBeenCalled();
  });

  it("keeps clumped detections honest: falls back to Face and then no_human_detected", async () => {
    vi.spyOn(mediapipeService, "detectPoseOnImage").mockResolvedValueOnce(makeClump());
    const faceSpy = vi
      .spyOn(faceImageService, "detectFaceOnImage")
      .mockResolvedValue({ found: false, faceData: null, blendshapes: null });
    const res = await runImportPoseCascade(
      /** @type {any} */ ({ naturalWidth: 480, naturalHeight: 640 }),
      { aspect: 0.75 }
    );
    expect(res.kind).toBe("no_human_detected");
    expect(faceSpy).toHaveBeenCalledTimes(1);
  });
});
