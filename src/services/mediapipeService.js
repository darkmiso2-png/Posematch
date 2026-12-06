import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import {
  HEAVY_MODEL_URL,
  IMAGE_POSE_CONFIDENCE,
  IMAGE_PREPROCESS_PAD_RATIO,
  MODEL_URL,
  WASM_URL
} from "../core/constants.js";
import { CUTOUT_MIN_COVERAGE, computeMaskCoverage } from "../core/cutoutMaskLogic.js";
import { getVideoNumPoses } from "../core/engineProfileLogic.js";
import { remapCroppedLandmarks } from "../core/imageBorderCropLogic.js";
import { isPoseValidForStaticImage } from "../core/orientationSweepLogic.js";
import { cloneLandmarks, remapPaddedLandmarks } from "../core/poseMath.js";
import {
  buildPreprocessedPaddedCanvas,
  prepareBorderCroppedSource,
  releaseCanvas,
  runOrientationSweepFallback
} from "./imagePreprocessService.js";

const VIDEO_POSE_DETECTION_CONFIDENCE = 0.68;
const VIDEO_POSE_PRESENCE_CONFIDENCE = 0.68;

const VIDEO_POSE_OPTIONS_BASE = {
  runningMode: /** @type {const} */ ("VIDEO"),
  outputSegmentationMasks: false,
  minPoseDetectionConfidence: VIDEO_POSE_DETECTION_CONFIDENCE,
  minPosePresenceConfidence: VIDEO_POSE_PRESENCE_CONFIDENCE,
  minTrackingConfidence: 0.65
};
let currentVideoNumPoses = getVideoNumPoses("basic");
const getVideoPoseOptions = () => ({ ...VIDEO_POSE_OPTIONS_BASE, numPoses: currentVideoNumPoses });

/** @type {PoseLandmarker | null} */
let landmarker = null;
/** @type {Promise<Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>> | null} */
let visionFilesetPromise = null;
let isAnalyzingImage = false;
/** @type {WeakMap<import("../core/types.js").JointPoint[], import("../core/types.js").JointPoint[]>} */
const poseWorldMap = new WeakMap();

/**
 * Привязывает 3D worldLandmarks к массиву 2D-точек через WeakMap без утечки памяти.
 * @param {import("../core/types.js").JointPoint[]} pose
 * @param {import("../core/types.js").JointPoint[] | null | undefined} rawWorld
 * @returns {import("../core/types.js").JointPoint[]}
 */
function attachWorldLandmarks(pose, rawWorld) {
  if (Array.isArray(rawWorld) && rawWorld.length > 0) {
    poseWorldMap.set(pose, cloneLandmarks(rawWorld));
  }
  return pose;
}

/**
 * Возвращает 3D worldLandmarks (в метрах относительно таза) для ранее распознанного скелета.
 * @param {import("../core/types.js").JointPoint[] | null | undefined} pose
 * @returns {import("../core/types.js").JointPoint[] | null}
 */
export function getWorldLandmarksForPose(pose) {
  return pose ? poseWorldMap.get(pose) || null : null;
}

/**
 * Переиспользует единый инициализированный FilesetResolver для всех детекторов.
 * @returns {Promise<Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>>}
 */
function getVisionFileset() {
  if (!visionFilesetPromise) {
    visionFilesetPromise = FilesetResolver.forVisionTasks(WASM_URL).catch((err) => {
      visionFilesetPromise = null;
      throw err;
    });
  }
  return visionFilesetPromise;
}

export async function setVideoEngineProfile(engineProfile) {
  const nextNumPoses = getVideoNumPoses(engineProfile);
  if (nextNumPoses === currentVideoNumPoses) return;
  currentVideoNumPoses = nextNumPoses;
  if (landmarker && !isAnalyzingImage) {
    try {
      await landmarker.setOptions(getVideoPoseOptions());
    } catch (err) {
      console.warn("Update VIDEO numPoses error:", err);
    }
  }
}

export function getVideoEngineNumPoses() {
  return currentVideoNumPoses;
}

/**
 * Инициализация MediaPipe PoseLandmarker (VIDEO) с GPU -> CPU fallback.
 * Живой VIDEO-детектор всегда работает с outputSegmentationMasks: false.
 * @param {(status: "loading" | "gpu" | "cpu" | "error", msg: string) => void} onStatus
 * @returns {Promise<PoseLandmarker | null>}
 */
export async function initPoseLandmarker(onStatus) {
  onStatus("loading", "Загрузка ИИ...");
  try {
    const vision = await getVisionFileset();
    const initNumPoses = currentVideoNumPoses;
    try {
      landmarker = await PoseLandmarker.createFromOptions(vision, {
        ...getVideoPoseOptions(),
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" }
      });
      onStatus("gpu", "GPU активен • Lite f16");
    } catch (gpuErr) {
      console.warn("GPU delegate fallback to CPU:", gpuErr);
      landmarker = await PoseLandmarker.createFromOptions(vision, {
        ...getVideoPoseOptions(),
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" }
      });
      onStatus("cpu", "CPU режим • Lite f16");
    }
    if (landmarker && currentVideoNumPoses !== initNumPoses) {
      await landmarker.setOptions(getVideoPoseOptions());
    }
    return landmarker;
  } catch (err) {
    console.error("MediaPipe init error:", err);
    landmarker = null;
    onStatus("error", "Ошибка загрузки модели");
    return null;
  }
}

/**
 * Создаёт IMAGE-инстанс PoseLandmarker (GPU -> CPU fallback) с переиспользованием FilesetResolver.
 * @param {string} modelAssetPath
 * @param {boolean} outputSegmentationMasks
 * @returns {Promise<PoseLandmarker | null>}
 */
async function createImageLandmarker(modelAssetPath, outputSegmentationMasks) {
  const vision = await getVisionFileset();
  const base = {
    runningMode: /** @type {const} */ ("IMAGE"),
    numPoses: 1,
    outputSegmentationMasks,
    minPoseDetectionConfidence: IMAGE_POSE_CONFIDENCE,
    minPosePresenceConfidence: IMAGE_POSE_CONFIDENCE
  };
  try {
    return await PoseLandmarker.createFromOptions(vision, {
      ...base,
      baseOptions: { modelAssetPath, delegate: "GPU" }
    });
  } catch (gpuErr) {
    console.warn("Image GPU delegate fallback to CPU:", gpuErr);
    return await PoseLandmarker.createFromOptions(vision, {
      ...base,
      baseOptions: { modelAssetPath, delegate: "CPU" }
    });
  }
}

/** @type {{ heavy: { inst: PoseLandmarker | null, promise: Promise<PoseLandmarker | null> | null, url: string, seg: boolean }, cutout: { inst: PoseLandmarker | null, promise: Promise<PoseLandmarker | null> | null, url: string, seg: boolean } }} */
const IMAGE_SLOTS = {
  heavy: { inst: null, promise: null, url: HEAVY_MODEL_URL, seg: false },
  cutout: { inst: null, promise: null, url: MODEL_URL, seg: true }
};

/** @param {"heavy" | "cutout"} key @returns {Promise<PoseLandmarker | null>} */
function getImageSlotLandmarker(key) {
  const slot = IMAGE_SLOTS[key];
  if (slot.inst) return Promise.resolve(slot.inst);
  if (!slot.promise) {
    slot.promise = createImageLandmarker(slot.url, slot.seg)
      .then((inst) => (slot.inst = inst))
      .catch((err) => {
        console.warn(`${key} PoseLandmarker load error:`, err);
        slot.promise = null;
        return (slot.inst = null);
      });
  }
  return slot.promise;
}

/**
 * Сегментирует силуэт человека на статичном изображении через отдельный IMAGE-инстанс.
 * Не затрагивает живой VIDEO-детектор и гарантированно освобождает все WASM-маски в finally.
 * @param {HTMLImageElement | HTMLCanvasElement} imageSource
 * @returns {Promise<{ width: number, height: number, data: Float32Array, coverage: number } | null>}
 */
export async function segmentPersonMaskOnImage(imageSource) {
  if (!imageSource) return null;
  try {
    const segLandmarker = await getImageSlotLandmarker("cutout");
    if (!segLandmarker) return null;
    const res = segLandmarker.detect(imageSource);
    const masks = res?.segmentationMasks;
    try {
      const primary = Array.isArray(masks) ? masks[0] : null;
      if (!primary || typeof primary.getAsFloat32Array !== "function") return null;
      const { width, height } = primary;
      const raw = width && height ? primary.getAsFloat32Array() : null;
      if (!raw || raw.length < width * height) return null;
      const data = new Float32Array(raw);
      const coverage = computeMaskCoverage(data);
      return coverage >= CUTOUT_MIN_COVERAGE ? { width, height, data, coverage } : null;
    } finally {
      if (Array.isArray(masks))
        masks.forEach((m) => {
          try {
            m?.close?.();
          } catch {}
        });
      try {
        res?.close?.();
      } catch {}
    }
  } catch (err) {
    console.warn("Cutout segmentation error:", err);
    return null;
  }
}

/** @param {HTMLImageElement | HTMLCanvasElement} img @returns {Promise<import("../core/types.js").JointPoint[] | null>} */
async function detectWithLiteImage(img) {
  if (!landmarker) return null;
  isAnalyzingImage = true;
  try {
    await landmarker.setOptions({
      runningMode: "IMAGE",
      numPoses: 1,
      minPoseDetectionConfidence: IMAGE_POSE_CONFIDENCE,
      minPosePresenceConfidence: IMAGE_POSE_CONFIDENCE
    });
    const res = landmarker.detect(img);
    return res?.landmarks?.length
      ? attachWorldLandmarks(cloneLandmarks(res.landmarks[0]), res.worldLandmarks?.[0])
      : null;
  } catch (err) {
    console.warn("Lite image pose detection error:", err);
    return null;
  } finally {
    try {
      await landmarker.setOptions(getVideoPoseOptions());
    } catch (e) {
      console.warn("Restore VIDEO mode error:", e);
    }
    isAnalyzingImage = false;
  }
}

/**
 * Извлекает 2D- и 3D-точки первого обнаруженного человека, с обратным маппингом padded-холста при наличии layout.
 * @param {{ landmarks?: import("../core/types.js").JointPoint[][], worldLandmarks?: import("../core/types.js").JointPoint[][] } | null | undefined} res
 * @param {import("../core/poseMath.js").PaddedCanvasLayout | null} [layout]
 * @returns {import("../core/types.js").JointPoint[] | null}
 */
function extractDetectedPose(res, layout = null) {
  if (!res?.landmarks?.length) return null;
  const cloned = cloneLandmarks(res.landmarks[0]);
  const mapped = layout ? remapPaddedLandmarks(cloned, IMAGE_PREPROCESS_PAD_RATIO, layout) : cloned;
  return attachWorldLandmarks(mapped, res.worldLandmarks?.[0]);
}

/**
 * Каскад детекции на фото: авто-кроп чёрных полей -> Lite -> Heavy -> Heavy Padded -> AI-33.
 * @param {HTMLImageElement} img
 * @returns {Promise<import("../core/types.js").JointPoint[] | null>}
 */
export async function detectPoseOnImage(img) {
  const prepared = prepareBorderCroppedSource(img);
  /** @param {import("../core/types.js").JointPoint[] | null} pose */
  const finalize = (pose) =>
    pose && prepared.crop
      ? attachWorldLandmarks(
          remapCroppedLandmarks(pose, prepared.crop),
          getWorldLandmarksForPose(pose)
        )
      : pose;
  try {
    const src = prepared.source;
    const aspect = prepared.aspect;
    /** @type {{ candidate: import("../core/engineTypes.js").SweepCandidateInput | null }} */
    const baseState = { candidate: null };
    /** @param {import("../core/types.js").JointPoint[] | null} pose */
    const acceptValidOrRemember = (pose) => {
      if (!pose) return null;
      if (isPoseValidForStaticImage(pose, aspect)) return pose;
      if (!baseState.candidate) {
        baseState.candidate = {
          angleDeg: 0,
          shadowBoosted: false,
          landmarks: pose,
          worldLandmarks: getWorldLandmarksForPose(pose)
        };
      }
      return null;
    };

    const validLite = acceptValidOrRemember(await detectWithLiteImage(src));
    if (validLite) return finalize(validLite);
    const heavy = await getImageSlotLandmarker("heavy");
    if (!heavy) return finalize(baseState.candidate?.landmarks || null);
    const validHeavy = acceptValidOrRemember(extractDetectedPose(heavy.detect(src)));
    if (validHeavy) return finalize(validHeavy);
    const prep = buildPreprocessedPaddedCanvas(src);
    if (prep) {
      try {
        const validPadded = acceptValidOrRemember(
          extractDetectedPose(heavy.detect(prep.canvas), prep.layout)
        );
        if (validPadded) return finalize(validPadded);
      } finally {
        releaseCanvas(prep.canvas);
      }
    }
    const swept = runOrientationSweepFallback(src, (c) => heavy.detect(c), baseState.candidate);
    return finalize(
      swept ? attachWorldLandmarks(cloneLandmarks(swept.landmarks), swept.worldLandmarks) : null
    );
  } catch (err) {
    console.warn("Image pose cascade error:", err);
    return null;
  } finally {
    prepared.cleanup();
  }
}

/**
 * Детекция всех поз на текущем кадре видеопотока (до VIDEO_MAX_POSES субъектов).
 * @param {HTMLVideoElement} video
 * @param {number} timestampMs
 * @returns {import("../core/types.js").JointPoint[][]}
 */
export function detectPosesOnVideo(video, timestampMs) {
  if (!landmarker || isAnalyzingImage || video.readyState < 2 || !video.videoWidth) return [];
  try {
    const res = landmarker.detectForVideo(video, timestampMs);
    if (res && Array.isArray(res.landmarks) && res.landmarks.length > 0) {
      return res.landmarks.map((pose, idx) =>
        attachWorldLandmarks(cloneLandmarks(pose), res.worldLandmarks?.[idx])
      );
    }
  } catch (err) {
    console.warn("Video pose detection error:", err);
  }
  return [];
}
