import { MODEL_URL, WASM_URL } from "../core/constants.js";
import { getVideoNumPoses } from "../core/engineProfileLogic.js";
import { t } from "../core/i18n.js";
import { cloneLandmarks } from "../core/poseMath.js";
import { createMediapipeImageService } from "./mediapipeImageService.js";
import { createMediapipeVideoState } from "./mediapipeOpQueue.js";
import { getLoadedMediapipeTasksVision, loadMediapipeTasksVision } from "./mediapipeTasksLoader.js";

/**
 * @typedef {import("@mediapipe/tasks-vision").PoseLandmarker} PoseLandmarker
 * @typedef {Awaited<ReturnType<typeof import("@mediapipe/tasks-vision").FilesetResolver.forVisionTasks>>} VisionFileset
 * @typedef {Omit<Parameters<typeof import("@mediapipe/tasks-vision").PoseLandmarker.createFromOptions>[1], "baseOptions">} PoseLandmarkerCreateOpts
 */

const VIDEO_POSE_DETECTION_CONFIDENCE = 0.68;
const VIDEO_POSE_PRESENCE_CONFIDENCE = 0.68;

const videoState = createMediapipeVideoState({
  minPoseDetectionConfidence: VIDEO_POSE_DETECTION_CONFIDENCE,
  minPosePresenceConfidence: VIDEO_POSE_PRESENCE_CONFIDENCE
});

/** @type {PoseLandmarker | null} */
let landmarker = null;
/** @type {Promise<VisionFileset> | null} */
let visionFilesetPromise = null;
/** @type {WeakMap<import("../core/types.js").JointPoint[], import("../core/types.js").JointPoint[]>} */
const poseWorldMap = new WeakMap();
/** @type {((img: HTMLImageElement, options?: import("./mediapipeImageService.js").DetectPoseOnImageOptions) => Promise<import("../core/types.js").JointPoint[] | null>) | null} */
let nativePoseImageProvider = null;

/**
 * Регистрирует (или снимает при `null`) нативный провайдер статичной IMAGE-детекции поз.
 * @param {((img: HTMLImageElement, options?: import("./mediapipeImageService.js").DetectPoseOnImageOptions) => Promise<import("../core/types.js").JointPoint[] | null>) | null} provider
 */
export function setNativePoseImageProvider(provider) {
  nativePoseImageProvider = typeof provider === "function" ? provider : null;
}

/**
 * Привязывает 3D worldLandmarks к массиву 2D-точек через WeakMap без утечки памяти.
 * @param {import("../core/types.js").JointPoint[]} pose
 * @param {import("../core/types.js").JointPoint[] | null | undefined} rawWorld
 * @returns {import("../core/types.js").JointPoint[]}
 */
export function attachWorldLandmarks(pose, rawWorld) {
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
 * Сбрасывает кэш WASM-окружения, если в нём всё ещё хранится указанная попытка.
 * @param {Promise<VisionFileset> | null} expected
 */
export function resetVisionFilesetCache(expected) {
  if (visionFilesetPromise === expected) {
    visionFilesetPromise = null;
  }
}

/**
 * Переиспользует единый инициализированный FilesetResolver для всех детекторов (Pose и Face).
 * @returns {Promise<VisionFileset>}
 */
export function getVisionFileset() {
  if (!visionFilesetPromise) {
    const loaded = getLoadedMediapipeTasksVision();
    const attempt = loaded
      ? loaded.FilesetResolver.forVisionTasks(WASM_URL)
      : loadMediapipeTasksVision().then(({ FilesetResolver }) =>
          FilesetResolver.forVisionTasks(WASM_URL)
        );
    visionFilesetPromise = attempt;
    void attempt.catch(() => resetVisionFilesetCache(attempt));
  }
  return visionFilesetPromise;
}

/**
 * Создаёт PoseLandmarker с GPU -> CPU fallback.
 * @param {VisionFileset} vision
 * @param {PoseLandmarkerCreateOpts} options
 * @param {string} modelAssetPath
 * @param {string} warnPrefix
 * @param {() => boolean} [shouldContinue]
 * @returns {Promise<{ instance: PoseLandmarker, delegate: "gpu" | "cpu" }>}
 */
async function createLandmarkerWithDelegateFallback(
  vision,
  options,
  modelAssetPath,
  warnPrefix,
  shouldContinue = () => true
) {
  const mp = getLoadedMediapipeTasksVision() || (await loadMediapipeTasksVision());
  const create = (/** @type {"GPU" | "CPU"} */ delegate) =>
    mp.PoseLandmarker.createFromOptions(vision, {
      ...options,
      baseOptions: { modelAssetPath, delegate }
    });
  try {
    return { instance: await create("GPU"), delegate: "gpu" };
  } catch (gpuErr) {
    if (!shouldContinue()) throw new Error("Expired delegate load");
    console.warn(warnPrefix, gpuErr);
    return { instance: await create("CPU"), delegate: "cpu" };
  }
}

const imageService = createMediapipeImageService({
  videoState,
  getVideoLandmarker: () => landmarker,
  getVisionFileset,
  resetVisionFilesetCache,
  createLandmarkerWithDelegateFallback,
  attachWorldLandmarks,
  getWorldLandmarksForPose
});

/**
 * Устанавливает профиль VIDEO-детектора и сериализованно применяет numPoses на PoseLandmarker.
 * @param {import("../core/types.js").EngineProfile | unknown} engineProfile
 * @returns {Promise<void>}
 */
export async function setVideoEngineProfile(engineProfile) {
  const nextNumPoses = getVideoNumPoses(engineProfile);
  if (
    nextNumPoses === videoState.getDesiredNumPoses() &&
    (!landmarker || videoState.getAppliedNumPoses() === nextNumPoses)
  ) {
    return;
  }
  videoState.setDesiredNumPoses(nextNumPoses);
  if (!landmarker) return;
  await videoState.enqueueOp(async () => {
    if (!landmarker) return;
    videoState.setAppliedNumPoses(await videoState.syncDesiredNumPoses(landmarker));
  });
}

export function getVideoEngineNumPoses() {
  return videoState.getDesiredNumPoses();
}

/**
 * Возвращает локализованный текст статуса MediaPipe (`loading | gpu | cpu | error`).
 * @param {"loading" | "gpu" | "cpu" | "error"} status
 * @param {unknown} [lang]
 * @returns {string}
 */
export function getMediaPipeStatusText(status, lang = "RU") {
  if (status === "gpu") return t("mp.gpu", lang);
  if (status === "cpu") return t("mp.cpu", lang);
  if (status === "error") return t("mp.error", lang);
  return t("mp.loading", lang);
}

/**
 * Инициализация MediaPipe PoseLandmarker (VIDEO) с GPU -> CPU fallback.
 * Живой VIDEO-детектор всегда работает с outputSegmentationMasks: false.
 * @param {(status: "loading" | "gpu" | "cpu" | "error", msg: string) => void} onStatus
 * @param {unknown} [lang]
 * @returns {Promise<PoseLandmarker | null>}
 */
export async function initPoseLandmarker(onStatus, lang = "RU") {
  onStatus("loading", getMediaPipeStatusText("loading", lang));
  try {
    const vision = await getVisionFileset();
    const initNumPoses = videoState.getDesiredNumPoses();
    const { instance: created, delegate } = await createLandmarkerWithDelegateFallback(
      vision,
      videoState.getVideoPoseOptions(initNumPoses),
      MODEL_URL,
      "GPU delegate fallback to CPU:"
    );
    const applied = await videoState.enqueueOp(() =>
      videoState.syncDesiredNumPoses(created, initNumPoses)
    );
    videoState.setAppliedNumPoses(applied);
    landmarker = created;
    onStatus(delegate, getMediaPipeStatusText(delegate, lang));
    return landmarker;
  } catch (err) {
    console.error("MediaPipe init error:", err);
    landmarker = null;
    videoState.setAppliedNumPoses(null);
    onStatus("error", getMediaPipeStatusText("error", lang));
    return null;
  }
}

/**
 * Сегментирует силуэт человека на статичном изображении через отдельный IMAGE-инстанс.
 * @param {HTMLImageElement | HTMLCanvasElement} imageSource
 * @returns {Promise<{ width: number, height: number, data: Float32Array, coverage: number } | null>}
 */
export function segmentPersonMaskOnImage(imageSource) {
  return imageService.segmentPersonMaskOnImage(imageSource);
}

/**
 * Каскад статичной детекции на фото: AI-44 + AI-35 -> Lite -> Heavy (+ Flip TTA) -> Padded -> AI-33/BUG-69.
 * @param {HTMLImageElement} img
 * @param {import("./mediapipeImageService.js").DetectPoseOnImageOptions} [options]
 * @returns {Promise<import("../core/types.js").JointPoint[] | null>}
 */
export function detectPoseOnImage(img, options) {
  if (nativePoseImageProvider) return nativePoseImageProvider(img, options);
  return imageService.detectPoseOnImage(img, options);
}

/**
 * Детекция всех поз на текущем кадре видеопотока (до VIDEO_MAX_POSES субъектов; Flip TTA никогда не запускается).
 * @param {HTMLVideoElement} video
 * @param {number} timestampMs
 * @returns {import("../core/types.js").JointPoint[][]}
 */
export function detectPosesOnVideo(video, timestampMs) {
  if (!landmarker || videoState.isBusy() || video.readyState < 2 || !video.videoWidth) return [];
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
