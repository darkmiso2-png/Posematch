import { FACE_LANDMARKER_MODEL_URL } from "../core/constants.js";
import { enqueueSharedWasmOp, isSharedWasmQueueBusy } from "./mediapipeOpQueue.js";
import { getVisionFileset as getSharedVisionFileset } from "./mediapipeService.js";
import { loadMediapipeTasksVision } from "./mediapipeTasksLoader.js";

/**
 * @typedef {import("@mediapipe/tasks-vision").FaceLandmarker} FaceLandmarker
 * @typedef {typeof import("@mediapipe/tasks-vision").FaceLandmarker.createFromOptions} CreateFaceLandmarkerFn
 */

/** @param {HTMLVideoElement | HTMLCanvasElement | null | undefined} source */
function isSourceReady(source) {
  if (!source) return false;
  if ("videoWidth" in source) {
    return (
      (typeof source.readyState !== "number" || source.readyState >= 2) &&
      source.videoWidth > 0 &&
      source.videoHeight > 0
    );
  }
  return source.width > 0 && source.height > 0;
}

/** @param {{ close?: () => void } | null | undefined} inst */
const safeClose = (inst) => {
  try {
    inst?.close?.();
  } catch {}
};

/** @param {{ close?: () => void } | null | undefined} inst */
function closeRespectingWasmQueue(inst) {
  if (!inst) return;
  if (isSharedWasmQueueBusy()) void enqueueSharedWasmOp(() => safeClose(inst));
  else safeClose(inst);
}

/**
 * Создаёт ленивый сервис Face Landmarker (VIDEO, blendshapes + 4×4 matrix) с GPU -> CPU fallback.
 * @param {{
 *   getVisionFileset?: typeof getSharedVisionFileset,
 *   loadVision?: typeof getSharedVisionFileset,
 *   createFromOptions?: CreateFaceLandmarkerFn,
 *   modelAssetPath?: string
 * }} [options]
 * @returns {import("../core/engineTypes.js").FaceLandmarkerService}
 */
export function createFaceLandmarkerService(options = {}) {
  const loadVision = options.getVisionFileset || options.loadVision || getSharedVisionFileset;
  const customCreate = options.createFromOptions || null;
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

  /** @param {CreateFaceLandmarkerFn} createFn @param {Awaited<ReturnType<typeof getSharedVisionFileset>>} vision @param {"GPU" | "CPU"} delegate */
  const buildLandmarker = (createFn, vision, delegate) =>
    createFn(vision, {
      baseOptions: { modelAssetPath, delegate },
      runningMode: "VIDEO",
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5
    });

  /** @returns {Promise<FaceLandmarker | null>} */
  function ensureInit() {
    if (instance) return Promise.resolve(instance);
    if (initPromise) return initPromise;
    if (failed) return Promise.resolve(null);
    const gen = sessionGen;
    status = "loading";
    initPromise = (async () => {
      try {
        const vision = await loadVision();
        if (gen !== sessionGen) return null;
        const createFn =
          customCreate || (await loadMediapipeTasksVision()).FaceLandmarker.createFromOptions;
        if (gen !== sessionGen) return null;
        /** @type {"gpu" | "cpu"} */
        let mode = "gpu";
        /** @type {FaceLandmarker} */
        let created;
        try {
          created = await buildLandmarker(createFn, vision, "GPU");
        } catch {
          if (gen !== sessionGen) return null;
          mode = "cpu";
          created = await buildLandmarker(createFn, vision, "CPU");
        }
        if (gen !== sessionGen) {
          closeRespectingWasmQueue(created);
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
        if (gen === sessionGen) initPromise = null;
      }
    })();
    return initPromise;
  }

  /** @param {boolean} attempted @returns {import("../core/engineTypes.js").FaceLandmarkerDetectResult} */
  const empty = (attempted) => ({
    blendshapes: null,
    faceLandmarks: null,
    transformationMatrix: null,
    attempted,
    status
  });

  /**
   * Запускает инференс лица по видеопотоку; пропускает кадр при занятой WASM-очереди.
   * @param {HTMLVideoElement | HTMLCanvasElement} source
   * @param {number} timestampMs
   * @returns {import("../core/engineTypes.js").FaceLandmarkerDetectResult}
   */
  function detectForVideo(source, timestampMs) {
    if (!isSourceReady(source) || isSharedWasmQueueBusy()) return empty(false);
    if (!instance) {
      if (!initPromise && !failed) void ensureInit();
      return empty(false);
    }
    const baseTs = Number.isFinite(timestampMs) ? Math.round(timestampMs) : lastTimestampMs + 1;
    const ts = Math.max(lastTimestampMs + 1, baseTs);
    lastTimestampMs = ts;
    try {
      const res = instance.detectForVideo(source, ts);
      const cats = res?.faceBlendshapes?.[0]?.categories;
      const lms = res?.faceLandmarks?.[0];
      const rawMat = res?.facialTransformationMatrixes?.[0];
      const mat = rawMat && typeof rawMat === "object" && "data" in rawMat ? rawMat.data : rawMat;
      return {
        blendshapes: Array.isArray(cats) && cats.length > 0 ? cats : null,
        faceLandmarks: Array.isArray(lms) && lms.length > 0 ? lms : null,
        transformationMatrix: mat && mat.length >= 16 ? mat : null,
        attempted: true,
        status
      };
    } catch {
      return empty(true);
    }
  }

  function dispose() {
    sessionGen += 1;
    const prev = instance;
    instance = null;
    initPromise = null;
    failed = false;
    lastTimestampMs = 0;
    status = "idle";
    closeRespectingWasmQueue(prev);
  }

  return {
    detectForVideo,
    getStatus: () => status,
    isInitialized: () => instance !== null,
    dispose
  };
}
