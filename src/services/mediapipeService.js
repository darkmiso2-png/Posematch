import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import {
  HEAVY_MODEL_URL,
  IMAGE_POSE_CONFIDENCE,
  IMAGE_PREPROCESS_PAD_RATIO,
  MODEL_URL,
  VIDEO_MAX_POSES,
  WASM_URL
} from "../core/constants.js";
import { CUTOUT_MIN_COVERAGE, computeMaskCoverage } from "../core/cutoutMaskLogic.js";
import { cloneLandmarks, remapPaddedLandmarks } from "../core/poseMath.js";

/** @type {PoseLandmarker | null} */
let landmarker = null;
/** @type {PoseLandmarker | null} */
let heavyImageLandmarker = null;
/** @type {Promise<PoseLandmarker | null> | null} */
let heavyLandmarkerPromise = null;
/** @type {PoseLandmarker | null} */
let cutoutImageLandmarker = null;
/** @type {Promise<PoseLandmarker | null> | null} */
let cutoutLandmarkerPromise = null;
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
    try {
      landmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
        runningMode: "VIDEO",
        numPoses: VIDEO_MAX_POSES,
        outputSegmentationMasks: false,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5
      });
      onStatus("gpu", "GPU активен • Lite f16");
    } catch (gpuErr) {
      console.warn("GPU delegate fallback to CPU:", gpuErr);
      landmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
        runningMode: "VIDEO",
        numPoses: VIDEO_MAX_POSES,
        outputSegmentationMasks: false
      });
      onStatus("cpu", "CPU режим • Lite f16");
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

/** @returns {Promise<PoseLandmarker | null>} */
async function getHeavyImageLandmarker() {
  if (heavyImageLandmarker) return heavyImageLandmarker;
  if (!heavyLandmarkerPromise) {
    heavyLandmarkerPromise = createImageLandmarker(HEAVY_MODEL_URL, false)
      .then((inst) => (heavyImageLandmarker = inst))
      .catch((err) => {
        console.warn("Heavy PoseLandmarker load error:", err);
        heavyImageLandmarker = null;
        heavyLandmarkerPromise = null;
        return null;
      });
  }
  return heavyLandmarkerPromise;
}

/** @returns {Promise<PoseLandmarker | null>} */
async function getCutoutImageLandmarker() {
  if (cutoutImageLandmarker) return cutoutImageLandmarker;
  if (!cutoutLandmarkerPromise) {
    cutoutLandmarkerPromise = createImageLandmarker(MODEL_URL, true)
      .then((inst) => (cutoutImageLandmarker = inst))
      .catch((err) => {
        console.warn("Cutout PoseLandmarker load error:", err);
        cutoutImageLandmarker = null;
        cutoutLandmarkerPromise = null;
        return null;
      });
  }
  return cutoutLandmarkerPromise;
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
    const segLandmarker = await getCutoutImageLandmarker();
    if (!segLandmarker) return null;
    const res = segLandmarker.detect(imageSource);
    const masks = res?.segmentationMasks;
    try {
      const primary = Array.isArray(masks) ? masks[0] : null;
      if (!primary || typeof primary.getAsFloat32Array !== "function") return null;
      const { width, height } = primary;
      if (!width || !height) return null;
      const raw = primary.getAsFloat32Array();
      if (!raw || raw.length < width * height) return null;
      const data = new Float32Array(raw);
      const coverage = computeMaskCoverage(data);
      return coverage >= CUTOUT_MIN_COVERAGE ? { width, height, data, coverage } : null;
    } finally {
      if (Array.isArray(masks)) {
        for (const mask of masks) {
          try {
            mask?.close?.();
          } catch {}
        }
      }
      try {
        res?.close?.();
      } catch {}
    }
  } catch (err) {
    console.warn("Cutout segmentation error:", err);
    return null;
  }
}

/**
 * Рисует копию изображения на сером фоне с отступами 15% и мягким фильтром.
 * @param {HTMLImageElement} img
 * @returns {{ canvas: HTMLCanvasElement, layout: import("../core/poseMath.js").PaddedCanvasLayout } | null}
 */
function buildPreprocessedPaddedCanvas(img) {
  if (typeof document === "undefined") return null;
  const srcW = img.naturalWidth || img.width || 480;
  const srcH = img.naturalHeight || img.height || 640;
  const scale = Math.min(1, 1024 / Math.max(srcW, srcH));
  const imgW = Math.max(1, Math.round(srcW * scale));
  const imgH = Math.max(1, Math.round(srcH * scale));
  const padX = Math.round(imgW * IMAGE_PREPROCESS_PAD_RATIO);
  const padY = Math.round(imgH * IMAGE_PREPROCESS_PAD_RATIO);
  const canvasW = imgW + padX * 2;
  const canvasH = imgH + padY * 2;

  const canvas = document.createElement("canvas");
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, canvasW, canvasH);
  ctx.save();
  ctx.filter = "contrast(1.18) brightness(1.15) blur(1px)";
  ctx.drawImage(img, padX, padY, imgW, imgH);
  ctx.restore();
  return { canvas, layout: { imgX: padX, imgY: padY, imgW, imgH, canvasW, canvasH } };
}

/** @param {HTMLImageElement} img @returns {Promise<import("../core/types.js").JointPoint[] | null>} */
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
      await landmarker.setOptions({
        runningMode: "VIDEO",
        numPoses: VIDEO_MAX_POSES,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5
      });
    } catch (e) {
      console.warn("Restore VIDEO mode error:", e);
    }
    isAnalyzingImage = false;
  }
}

/**
 * Каскад детекции на фото: Lite (0.2) -> Heavy (0.2) -> Heavy на padded-холсте.
 * @param {HTMLImageElement} img
 * @returns {Promise<import("../core/types.js").JointPoint[] | null>}
 */
export async function detectPoseOnImage(img) {
  try {
    const liteDetected = await detectWithLiteImage(img);
    if (liteDetected) return liteDetected;
    const heavy = await getHeavyImageLandmarker();
    if (!heavy) return null;
    const heavyOrig = heavy.detect(img);
    if (heavyOrig?.landmarks?.length) {
      return attachWorldLandmarks(
        cloneLandmarks(heavyOrig.landmarks[0]),
        heavyOrig.worldLandmarks?.[0]
      );
    }
    const prep = buildPreprocessedPaddedCanvas(img);
    if (!prep) return null;
    const heavyPadded = heavy.detect(prep.canvas);
    if (heavyPadded?.landmarks?.length) {
      return attachWorldLandmarks(
        remapPaddedLandmarks(
          cloneLandmarks(heavyPadded.landmarks[0]),
          IMAGE_PREPROCESS_PAD_RATIO,
          prep.layout
        ),
        heavyPadded.worldLandmarks?.[0]
      );
    }
    return null;
  } catch (err) {
    console.warn("Image pose cascade error:", err);
    return null;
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
