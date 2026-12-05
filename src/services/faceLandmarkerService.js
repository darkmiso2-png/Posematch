import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { FACE_LANDMARKER_MODEL_URL, WASM_URL } from "../core/constants.js";

/** @type {Promise<Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>> | null} */
let sharedVisionFilesetPromise = null;

/**
 * Переиспользует единый FilesetResolver из @mediapipe/tasks-vision@0.10.14 со сбросом при ошибке.
 * @returns {Promise<Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>>}
 */
function getDefaultVisionFileset() {
  if (!sharedVisionFilesetPromise) {
    sharedVisionFilesetPromise = FilesetResolver.forVisionTasks(WASM_URL).catch((err) => {
      sharedVisionFilesetPromise = null;
      throw err;
    });
  }
  return sharedVisionFilesetPromise;
}

/**
 * Проверяет готовность видеокадра или offscreen canvas перед подачей в FaceLandmarker.
 * @param {HTMLVideoElement | HTMLCanvasElement | null | undefined} source
 */
function isSourceReady(source) {
  if (!source) return false;
  if ("videoWidth" in source) {
    const readyStateOk = typeof source.readyState !== "number" || source.readyState >= 2;
    return readyStateOk && source.videoWidth > 0 && source.videoHeight > 0;
  }
  return source.width > 0 && source.height > 0;
}

/** @param {{ close?: () => void } | null | undefined} inst */
function safeClose(inst) {
  try {
    inst?.close?.();
  } catch {}
}

/**
 * Создаёт ленивый сервис Face Landmarker (VIDEO, outputFaceBlendshapes: true) с GPU -> CPU fallback.
 * Модель НЕ загружается при создании сервиса — инициализация стартует только при первом вызове `detectForVideo`.
 * @param {{
 *   getVisionFileset?: typeof getDefaultVisionFileset,
 *   createFromOptions?: typeof FaceLandmarker.createFromOptions,
 *   modelAssetPath?: string
 * }} [options]
 * @returns {import("../core/engineTypes.js").FaceLandmarkerService}
 */
export function createFaceLandmarkerService(options = {}) {
  const getVisionFileset = options.getVisionFileset || getDefaultVisionFileset;
  const createFromOptions = options.createFromOptions || FaceLandmarker.createFromOptions;
  const modelAssetPath = options.modelAssetPath || FACE_LANDMARKER_MODEL_URL;

  /** @type {import("../core/engineTypes.js").FaceLandmarkerStatus} */
  let status = "idle";
  /** @type {FaceLandmarker | null} */
  let instance = null;
  /** @type {Promise<FaceLandmarker | null> | null} */
  let initPromise = null;
  let failed = false;
  let sessionGen = 0;
  let lastTimestampMs = 0;

  /** @param {Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>} vision @param {"GPU" | "CPU"} delegate */
  function buildLandmarker(vision, delegate) {
    return createFromOptions(vision, {
      baseOptions: { modelAssetPath, delegate },
      runningMode: "VIDEO",
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: false,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5
    });
  }

  /** @returns {Promise<FaceLandmarker | null>} */
  function ensureInit() {
    if (instance) return Promise.resolve(instance);
    if (initPromise) return initPromise;
    if (failed) return Promise.resolve(null);

    const gen = sessionGen;
    status = "loading";

    initPromise = (async () => {
      try {
        const vision = await getVisionFileset();
        if (gen !== sessionGen) return null;
        /** @type {"gpu" | "cpu"} */
        let mode = "gpu";
        /** @type {FaceLandmarker} */
        let created;
        try {
          created = await buildLandmarker(vision, "GPU");
        } catch {
          if (gen !== sessionGen) return null;
          mode = "cpu";
          created = await buildLandmarker(vision, "CPU");
        }
        if (gen !== sessionGen) {
          safeClose(created);
          return null;
        }
        instance = created;
        status = mode;
        return created;
      } catch {
        if (gen === sessionGen) {
          instance = null;
          failed = true;
          status = "error";
        }
        return null;
      } finally {
        if (gen === sessionGen) {
          initPromise = null;
        }
      }
    })();

    return initPromise;
  }

  /**
   * Запускает инференс мимики по видеопотоку; при первом обращении инициирует ленивую загрузку.
   * @param {HTMLVideoElement | HTMLCanvasElement} source
   * @param {number} timestampMs
   * @returns {import("../core/engineTypes.js").FaceLandmarkerDetectResult}
   */
  function detectForVideo(source, timestampMs) {
    if (!isSourceReady(source)) {
      return { blendshapes: null, attempted: false, status };
    }
    if (!instance) {
      if (!initPromise && !failed) {
        void ensureInit();
      }
      return { blendshapes: null, attempted: false, status };
    }
    const baseTs = Number.isFinite(timestampMs) ? Math.round(timestampMs) : lastTimestampMs + 1;
    const ts = Math.max(lastTimestampMs + 1, baseTs);
    lastTimestampMs = ts;
    try {
      const res = instance.detectForVideo(source, ts);
      const cats = res?.faceBlendshapes?.[0]?.categories;
      return {
        blendshapes: Array.isArray(cats) && cats.length > 0 ? cats : null,
        attempted: true,
        status
      };
    } catch {
      return { blendshapes: null, attempted: true, status };
    }
  }

  function dispose() {
    sessionGen += 1;
    safeClose(instance);
    instance = null;
    initPromise = null;
    failed = false;
    lastTimestampMs = 0;
    status = "idle";
  }

  return {
    detectForVideo,
    getStatus: () => status,
    isInitialized: () => instance !== null,
    dispose
  };
}
