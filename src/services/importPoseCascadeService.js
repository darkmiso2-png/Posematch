/**
 * Единый честный каскад анализа импортируемого фото (`v1.3`):
 * `Pose (anatomyValid === true) -> Face (detectFaceOnImage) -> no_human_detected`.
 */
import { FRAMING_LABELS } from "../core/constants.js";
import {
  isForeshortenedStaticPose,
  isPoseValidForStaticImage
} from "../core/orientationSweepLogic.js";
import { createDefaultSkeleton } from "../core/poseMath.js";
import { resolveUploadedPoseName } from "../core/poseNamingLogic.js";
import { isNativeCapacitorRuntime } from "./capacitorRuntime.js";
import { detectFaceOnImage } from "./faceImageService.js";
import { detectPoseOnImage, getWorldLandmarksForPose } from "./mediapipeService.js";

/**
 * @typedef {Object} ImportPoseCascadeOptions
 * @property {number} [aspect]
 * @property {() => boolean} [isStale]
 * @property {() => boolean} [isMpLoading]
 * @property {typeof detectPoseOnImage} [detectPoseOnImage]
 * @property {typeof detectFaceOnImage} [detectFaceOnImage]
 *
 * @typedef {
 *   | {
 *       kind: "pose",
 *       detected: true,
 *       anatomyValid: true,
 *       landmarks: import("../core/types.js").JointPoint[],
 *       worldLandmarks: import("../core/types.js").JointPoint[] | null
 *     }
 *   | {
 *       kind: "face",
 *       detected: true,
 *       faceData: import("../core/faceTypes.js").FaceReferencePose,
 *       blendshapes: import("../core/faceTypes.js").FaceBlendshapeCategory[] | null
 *     }
 *   | { kind: "mp_loading" }
 *   | { kind: "no_human_detected", detected: false }
 *   | { kind: "stale" }
 * } ImportPoseCascadeResult
 */

/**
 * Прогоняет честный каскад `Pose -> Face -> no_human_detected` с проверкой `isStale()` после каждого `await`.
 * @param {HTMLImageElement} img
 * @param {ImportPoseCascadeOptions} [options]
 * @returns {Promise<ImportPoseCascadeResult>}
 */
export async function runImportPoseCascade(img, options = {}) {
  const rawW = img?.naturalWidth || img?.width || 480;
  const rawH = img?.naturalHeight || img?.height || 640;
  const aspect =
    typeof options.aspect === "number" && Number.isFinite(options.aspect) && options.aspect > 0
      ? options.aspect
      : rawW / Math.max(1, rawH);
  const checkStale = () => Boolean(options.isStale?.());
  const detectPose = options.detectPoseOnImage || detectPoseOnImage;
  const detectFace = options.detectFaceOnImage || detectFaceOnImage;
  let heavyTimedOut = false;

  const detectedPose = await detectPose(img, {
    onTimeout: () => {
      heavyTimedOut = true;
    }
  });
  if (checkStale()) return { kind: "stale" };

  const poseOk =
    detectedPose &&
    (isPoseValidForStaticImage(detectedPose, aspect) ||
      isForeshortenedStaticPose(detectedPose, aspect));
  if (detectedPose && poseOk) {
    return {
      kind: "pose",
      detected: true,
      anatomyValid: true,
      landmarks: detectedPose,
      worldLandmarks: getWorldLandmarksForPose(detectedPose)
    };
  }

  if (heavyTimedOut) {
    return { kind: "no_human_detected", detected: false };
  }

  if (!isNativeCapacitorRuntime() && options.isMpLoading?.()) {
    return { kind: "mp_loading" };
  }

  const faceResult = await detectFace(img);
  if (checkStale()) return { kind: "stale" };

  if (faceResult?.found && faceResult.faceData && faceResult.faceData.autoDetected !== false) {
    return {
      kind: "face",
      detected: true,
      faceData: faceResult.faceData,
      blendshapes: faceResult.blendshapes || null
    };
  }

  return { kind: "no_human_detected", detected: false };
}

/**
 * Собирает `PoseReference` по результату каскада (скелет / портрет / честный 0-human draft).
 * @param {import("./imageFileService.js").LoadedImageResult} loaded
 * @param {Extract<ImportPoseCascadeResult, { kind: "pose" | "face" | "no_human_detected" }>} cascade
 * @param {readonly import("../core/types.js").PoseReference[]} existing
 * @param {string} id
 * @returns {import("../core/types.js").PoseReference}
 */
export function buildImportedPoseReference(loaded, cascade, existing, id) {
  const base = {
    id,
    name: resolveUploadedPoseName("", existing),
    source: /** @type {const} */ ("upload"),
    category: /** @type {const} */ ("saved"),
    favorite: false,
    isCustom: true,
    photoUrl: loaded.dataUrl,
    imageDataUrl: loaded.dataUrl,
    aspect: loaded.aspect,
    createdAt: Date.now()
  };

  if (cascade.kind === "pose") {
    return {
      ...base,
      framing: "full",
      framingLabel: FRAMING_LABELS.full,
      landmarks: cascade.landmarks,
      autoLandmarks: cascade.landmarks,
      ...(cascade.worldLandmarks ? { worldLandmarks: cascade.worldLandmarks } : {}),
      autoDetected: true,
      trackingMode: "skeleton"
    };
  }

  if (cascade.kind === "face") {
    const placeholder = createDefaultSkeleton();
    return {
      ...base,
      framing: "closeup",
      framingLabel: FRAMING_LABELS.closeup,
      landmarks: placeholder,
      autoLandmarks: placeholder,
      faceData: cascade.faceData,
      faceGuideStyle: "oval",
      autoDetected: true,
      trackingMode: "face"
    };
  }

  return {
    ...base,
    framing: "full",
    framingLabel: FRAMING_LABELS.full,
    landmarks: [],
    autoLandmarks: [],
    autoDetected: false,
    noHumanDetected: true,
    trackingMode: "skeleton"
  };
}
