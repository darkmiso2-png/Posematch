import {
  createCalibrationSnapshot,
  pushCalibrationHistory
} from "../../core/calibrationLoupeLogic.js";
import { unclumpLandmarks } from "../../core/calibrationUnclumpLogic.js";
import { mirrorFaceReferencePose } from "../../core/facePoseLogic.js";
import { resolvePoseFraming } from "../../core/poseCatalogLogic.js";
import { clamp } from "../../core/poseMath.js";
import {
  DEFAULT_SILHOUETTE_OPACITY,
  resolveInitialCalibrationTrackingMode
} from "../../core/trackingModeLogic.js";
import {
  sanitizeFaceGuideStyle,
  sanitizeFaceReferencePose,
  sanitizeTargetPitchDeg
} from "../../core/waveBSanitizerHelpers.js";
import { playUnclumpSpark } from "../../services/audioFxV13.js";

/**
 * @typedef {Object} InitialCalibrationSessionState
 * @property {import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection} currentFraming
 * @property {import("./calibrationSilhouetteHelper.js").CalibrationLayerMode} currentLayerMode
 * @property {import("../../core/types.js").TrackingMode} trackingMode
 * @property {number} silOpacity
 * @property {number} initialSilOpacity
 * @property {import("../../core/faceTypes.js").FaceGuideStyle} faceGuideStyle
 * @property {import("../../core/faceTypes.js").FaceGuideStyle} initialFaceGuideStyle
 * @property {number | null} targetPitchDeg
 * @property {number | null} initialTargetPitchDeg
 * @property {import("../../core/faceTypes.js").FaceReferencePose | null} initialFaceData
 * @property {import("../../core/faceTypes.js").FaceReferencePose | null} faceData
 * @property {import("../../core/calibrationLoupeLogic.js").CalibrationHistoryEntry[]} historyStack
 * @property {number[]} unclumpedJointIndices
 * @property {boolean} unclumpPillVisible
 */

/**
 * @param {string | undefined} style
 * @returns {import("./calibrationSilhouetteHelper.js").CalibrationLayerMode}
 */
function normalizeInitialLayerMode(style) {
  if (style === "outline" || style === "skeleton" || style === "ghost") return style;
  return "skeleton";
}

/**
 * Зеркально отражает портретный эталон в памяти без мутации оригинала (`[AI-40]`).
 * @param {import("../../core/faceTypes.js").FaceReferencePose | null | undefined} faceData
 * @returns {import("../../core/faceTypes.js").FaceReferencePose | null}
 */
export function mirrorDraftFacePose(faceData) {
  return mirrorFaceReferencePose(faceData);
}

/**
 * Инициализирует сессию черновика Калибровки (включая `[AI-40]` портрет и `[2.7]` целевой ракурс)
 * и при свежем авто-импорте фото (`upload + autoDetected + skeleton`) однократно разводит слипшиеся суставы.
 * @param {import("../../core/types.js").PoseReference} draft
 * @param {import("../../core/types.js").AppSettings | null | undefined} settings
 * @returns {InitialCalibrationSessionState}
 */
export function initializeCalibrationDraftSession(draft, settings) {
  const currentFraming = resolvePoseFraming(draft);
  const currentLayerMode = normalizeInitialLayerMode(settings?.overlayStyle);
  const trackingMode = resolveInitialCalibrationTrackingMode(draft);
  const savedOp = settings?.overlayOpacity;
  const silOpacity =
    typeof savedOp === "number" && Number.isFinite(savedOp)
      ? clamp(Math.round(savedOp), 0, 100)
      : DEFAULT_SILHOUETTE_OPACITY;
  const faceGuideStyle = sanitizeFaceGuideStyle(draft.faceGuideStyle);
  const targetPitchDeg = sanitizeTargetPitchDeg(draft.targetPitchDeg);
  const cleanFace = sanitizeFaceReferencePose(draft.faceData);
  const initialFaceData = cleanFace && cleanFace.autoDetected !== false ? { ...cleanFace } : null;
  const faceData = initialFaceData ? { ...initialFaceData } : null;

  /** @type {import("../../core/calibrationLoupeLogic.js").CalibrationHistoryEntry[]} */
  let historyStack = [];
  /** @type {number[]} */
  let unclumpedJointIndices = [];
  let unclumpPillVisible = false;

  if (draft.source === "upload" && draft.autoDetected === true && trackingMode === "skeleton") {
    const preUnclumpSnap = createCalibrationSnapshot(draft.landmarks, false, false, targetPitchDeg);
    const unclumped = unclumpLandmarks(draft.landmarks);
    if (unclumped.unclumped) {
      historyStack = pushCalibrationHistory([], preUnclumpSnap);
      draft.landmarks = unclumped.landmarks;
      unclumpedJointIndices = unclumped.movedIndices;
      unclumpPillVisible = true;
      playUnclumpSpark(false);
    }
  }

  return {
    currentFraming,
    currentLayerMode,
    trackingMode,
    silOpacity,
    initialSilOpacity: silOpacity,
    faceGuideStyle,
    initialFaceGuideStyle: faceGuideStyle,
    targetPitchDeg,
    initialTargetPitchDeg: targetPitchDeg,
    initialFaceData,
    faceData,
    historyStack,
    unclumpedJointIndices,
    unclumpPillVisible
  };
}

/**
 * Гонко-устойчивый загрузчик фонового фото эталона для холста Калибровки.
 * @param {{
 *   onResizeAndDraw: (w: number, h: number) => void,
 *   onDraw: () => void
 * }} callbacks
 */
export function createCalibrationImageLoader(callbacks) {
  /** @type {HTMLImageElement | null} */
  let loadedImg = null;
  /** @type {HTMLImageElement | null} */
  let pendingImg = null;
  let loadedSrc = "";
  let loadFailed = false;
  let imageLoadSeq = 0;

  function clearPendingImg() {
    if (!pendingImg) return;
    pendingImg.onload = null;
    pendingImg.onerror = null;
    pendingImg = null;
  }

  /**
   * Загружает `photoSrc`, если источник изменился; при повторном вызове с тем же URL возвращает `false`.
   * @param {string} photoSrc
   * @returns {boolean} `true`, если запущена новая загрузка/сброс холста
   */
  function load(photoSrc) {
    if (loadedSrc === photoSrc) return false;
    loadedSrc = photoSrc;
    loadedImg = null;
    loadFailed = false;
    clearPendingImg();
    const seq = ++imageLoadSeq;

    if (!photoSrc) {
      loadFailed = true;
      callbacks.onResizeAndDraw(360, 480);
      return true;
    }

    const img = new Image();
    pendingImg = img;
    img.onload = () => {
      if (pendingImg === img) pendingImg = null;
      img.onload = img.onerror = null;
      if (seq !== imageLoadSeq) return;
      loadFailed = false;
      loadedImg = img;
      callbacks.onResizeAndDraw(img.naturalWidth, img.naturalHeight);
    };
    img.onerror = () => {
      if (pendingImg === img) pendingImg = null;
      img.onload = img.onerror = null;
      if (seq !== imageLoadSeq) return;
      loadFailed = true;
      loadedImg = null;
      callbacks.onResizeAndDraw(360, 480);
    };
    img.src = photoSrc;
    callbacks.onDraw();
    return true;
  }

  function cleanup() {
    imageLoadSeq += 1;
    clearPendingImg();
    loadedSrc = "";
    loadedImg = null;
    loadFailed = false;
  }

  return {
    load,
    getImage: () => loadedImg,
    isLoading: () => pendingImg !== null,
    hasFailed: () => loadFailed,
    cleanup
  };
}
