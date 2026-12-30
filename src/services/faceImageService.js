/**
 * Ленивый сервис статичной IMAGE-детекции лица (`FaceLandmarker`, `[AI-40]`).
 * `createFromOptions` выполняется ВНЕ `enqueueSharedWasmOp` (`SPEC.md` #31),
 * синхронный `detect` и отложенный `close` при занятой очереди — строго ВНУТРИ `enqueueSharedWasmOp`.
 * Использует AI-44 `#9E9E9E` альфа-препроцессинг и 15% padded fallback с обязательным `0×0` в `finally`.
 */

import {
  FACE_LANDMARKER_MODEL_URL,
  FACE_MODEL_LOAD_TIMEOUT_MS,
  IMAGE_PREPROCESS_PAD_RATIO
} from "../core/constants.js";
import { extractFacePoseFromDetection } from "../core/facePoseLogic.js";
import { t } from "../core/i18n.js";
import { remapCroppedLandmarks } from "../core/imageBorderCropLogic.js";
import { cloneLandmarks, remapPaddedLandmarks } from "../core/poseMath.js";
import {
  buildPreprocessedPaddedCanvas,
  prepareBorderCroppedSource,
  releaseCanvas
} from "./imagePreprocessService.js";
import { closeLandmarkerSafe, withLoadTimeout } from "./mediapipeLoadTimeout.js";
import { enqueueSharedWasmOp, isSharedWasmQueueBusy } from "./mediapipeOpQueue.js";
import {
  getVisionFileset as getSharedVisionFileset,
  resetVisionFilesetCache
} from "./mediapipeService.js";
import { loadMediapipeTasksVision } from "./mediapipeTasksLoader.js";

/**
 * @typedef {import("@mediapipe/tasks-vision").FaceLandmarker} FaceLandmarker
 * @typedef {typeof import("@mediapipe/tasks-vision").FaceLandmarker.createFromOptions} CreateFaceLandmarkerFn
 */

const IMAGE_FACE_CONFIDENCE = 0.4;

/** @param {HTMLImageElement | HTMLCanvasElement | null | undefined} img */
function hasImageDimensions(img) {
  if (!img) return false;
  const htmlImg = /** @type {HTMLImageElement} */ (img);
  return (
    (htmlImg.naturalWidth || img.width || 0) >= 4 && (htmlImg.naturalHeight || img.height || 0) >= 4
  );
}

/**
 * @param {import("@mediapipe/tasks-vision").FaceLandmarkerResult | null | undefined} raw
 * @param {import("../core/poseMath.js").PaddedCanvasLayout | null} padLayout
 * @param {import("../core/engineTypes.js").BorderCropRect | null} borderCrop
 */
function parseImageFaceResult(raw, padLayout, borderCrop) {
  const rawLms = raw?.faceLandmarks?.[0];
  if (!Array.isArray(rawLms) || rawLms.length === 0) return null;
  let lms = cloneLandmarks(rawLms);
  if (padLayout) lms = remapPaddedLandmarks(lms, IMAGE_PREPROCESS_PAD_RATIO, padLayout);
  if (borderCrop) lms = remapCroppedLandmarks(lms, borderCrop);
  const rawMat = raw?.facialTransformationMatrixes?.[0];
  const matrix = rawMat && typeof rawMat === "object" && "data" in rawMat ? rawMat.data : rawMat;
  const faceData = extractFacePoseFromDetection({
    faceLandmarks: lms,
    transformationMatrix: matrix || null
  });
  if (!faceData) return null;
  const cats = raw?.faceBlendshapes?.[0]?.categories;
  return {
    found: true,
    faceData,
    blendshapes: Array.isArray(cats) && cats.length > 0 ? cats : null
  };
}

/**
 * Фабрика сервиса `IMAGE` `FaceLandmarker` с поддержкой DI для unit-тестов.
 * @param {{
 *   getVisionFileset?: typeof getSharedVisionFileset,
 *   createFromOptions?: CreateFaceLandmarkerFn,
 *   modelAssetPath?: string,
 *   enqueueOp?: typeof enqueueSharedWasmOp,
 *   isQueueBusy?: typeof isSharedWasmQueueBusy
 * }} [options]
 */
export function createFaceImageService(options = {}) {
  const loadVision = options.getVisionFileset || getSharedVisionFileset;
  const customCreate = options.createFromOptions || null;
  const modelAssetPath = options.modelAssetPath || FACE_LANDMARKER_MODEL_URL;
  const enqueueOp = options.enqueueOp || enqueueSharedWasmOp;
  const isQueueBusy = options.isQueueBusy || isSharedWasmQueueBusy;

  /** @type {FaceLandmarker | null} */
  let instance = null;
  /** @type {Promise<FaceLandmarker | null> | null} */
  let initPromise = null;
  let sessionGen = 0;

  /** @param {CreateFaceLandmarkerFn} createFn @param {Awaited<ReturnType<typeof getSharedVisionFileset>>} vision @param {"GPU" | "CPU"} delegate */
  const buildImageLandmarker = (createFn, vision, delegate) =>
    createFn(vision, {
      baseOptions: { modelAssetPath, delegate },
      runningMode: "IMAGE",
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: IMAGE_FACE_CONFIDENCE,
      minFacePresenceConfidence: IMAGE_FACE_CONFIDENCE
    });

  /** @param {FaceLandmarker | null} inst */
  const closeSafe = (inst) => closeLandmarkerSafe(inst, isQueueBusy, enqueueOp);

  /** @returns {Promise<FaceLandmarker | null>} */
  function ensureInit() {
    if (instance) return Promise.resolve(instance);
    if (initPromise) return initPromise;
    const gen = sessionGen;
    let pending = true;
    const wasm = loadVision();
    const load = (async () => {
      const vision = await wasm;
      pending = false;
      if (gen !== sessionGen) return null;
      const createFn =
        customCreate || (await loadMediapipeTasksVision()).FaceLandmarker.createFromOptions;
      if (gen !== sessionGen) return null;
      try {
        return await buildImageLandmarker(createFn, vision, "GPU");
      } catch {
        if (gen !== sessionGen) return null;
        return await buildImageLandmarker(createFn, vision, "CPU");
      }
    })();
    const expire = () => {
      if (gen !== sessionGen) return;
      sessionGen += 1;
      initPromise = null;
      if (pending && loadVision === getSharedVisionFileset) {
        resetVisionFilesetCache(wasm);
      }
    };
    initPromise = withLoadTimeout(load, FACE_MODEL_LOAD_TIMEOUT_MS, expire, closeSafe)
      .then((created) => {
        if (gen === sessionGen && created) {
          instance = created;
          return created;
        }
        if (created) void closeSafe(created);
        return null;
      })
      .catch((err) => {
        console.warn("Face IMAGE landmarker init error:", err);
        return null;
      })
      .finally(() => {
        if (gen === sessionGen) initPromise = null;
      });
    return initPromise;
  }

  /**
   * Детектирует лицо на статичном фото (`#9E9E9E` альфа + 15% padded fallback).
   * @param {HTMLImageElement | HTMLCanvasElement} img
   * @param {unknown} [lang]
   * @returns {Promise<{ found: boolean, faceData: import("../core/faceTypes.js").FaceReferencePose | null, blendshapes: import("../core/faceTypes.js").FaceBlendshapeCategory[] | null, error?: string }>}
   */
  async function detectFaceOnImage(img, lang = "RU") {
    if (!hasImageDimensions(img)) {
      return {
        found: false,
        faceData: null,
        blendshapes: null,
        error: t("face.err.notReady", lang)
      };
    }
    const gen = sessionGen;
    const landmarker = await ensureInit();
    if (!landmarker || gen !== sessionGen) {
      return {
        found: false,
        faceData: null,
        blendshapes: null,
        error: t("face.err.modelLoad", lang)
      };
    }
    const prepared = prepareBorderCroppedSource(img);
    try {
      const raw1 = await enqueueOp(() =>
        gen === sessionGen && instance ? instance.detect(prepared.source) : null
      );
      const hit1 = parseImageFaceResult(raw1, null, prepared.crop);
      if (hit1) return hit1;
      const padded = buildPreprocessedPaddedCanvas(prepared.source, IMAGE_PREPROCESS_PAD_RATIO);
      if (!padded) return { found: false, faceData: null, blendshapes: null };
      try {
        const raw2 = await enqueueOp(() =>
          gen === sessionGen && instance ? instance.detect(padded.canvas) : null
        );
        return (
          parseImageFaceResult(raw2, padded.layout, prepared.crop) || {
            found: false,
            faceData: null,
            blendshapes: null
          }
        );
      } finally {
        releaseCanvas(padded.canvas);
      }
    } catch (err) {
      console.warn("Static face detection error:", err);
      return {
        found: false,
        faceData: null,
        blendshapes: null,
        error: t("face.err.detect", lang)
      };
    } finally {
      prepared.cleanup();
    }
  }

  /** @returns {Promise<void>} */
  function disposeFaceImageLandmarker() {
    sessionGen += 1;
    const prev = instance;
    instance = null;
    initPromise = null;
    return closeSafe(prev);
  }

  return { detectFaceOnImage, disposeFaceImageLandmarker };
}

/**
 * @typedef {{
 *   detectFaceOnImage: (img: HTMLImageElement | HTMLCanvasElement, lang?: unknown) => Promise<{ found: boolean, faceData: import("../core/faceTypes.js").FaceReferencePose | null, blendshapes: import("../core/faceTypes.js").FaceBlendshapeCategory[] | null, error?: string }>,
 *   disposeFaceImageLandmarker: () => Promise<void>
 * }} NativeFaceImageProvider
 */

/** @type {NativeFaceImageProvider | null} */
let nativeFaceImageProvider = null;

/**
 * Регистрирует (или снимает при `null`) нативный провайдер статичной IMAGE-детекции лица.
 * @param {NativeFaceImageProvider | null} provider
 */
export function setNativeFaceImageProvider(provider) {
  nativeFaceImageProvider =
    provider && typeof provider.detectFaceOnImage === "function" ? provider : null;
}

const defaultFaceImageService = createFaceImageService();

/** @param {HTMLImageElement | HTMLCanvasElement} img @param {unknown} [lang] */
export const detectFaceOnImage = (img, lang = "RU") =>
  nativeFaceImageProvider
    ? nativeFaceImageProvider.detectFaceOnImage(img, lang)
    : defaultFaceImageService.detectFaceOnImage(img, lang);

export const disposeFaceImageLandmarker = () =>
  nativeFaceImageProvider?.disposeFaceImageLandmarker
    ? nativeFaceImageProvider.disposeFaceImageLandmarker()
    : defaultFaceImageService.disposeFaceImageLandmarker();
