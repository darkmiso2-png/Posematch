import {
  createCalibrationSnapshot,
  pushCalibrationHistory
} from "../../core/calibrationLoupeLogic.js";
import { unclumpLandmarks } from "../../core/calibrationUnclumpLogic.js";
import { resolvePoseFraming } from "../../core/poseCatalogLogic.js";
import { clamp } from "../../core/poseMath.js";
import {
  DEFAULT_SILHOUETTE_OPACITY,
  resolveInitialCalibrationTrackingMode
} from "../../core/trackingModeLogic.js";
import { playUnclumpSpark } from "../../services/audioFxV13.js";

/**
 * @typedef {Object} InitialCalibrationSessionState
 * @property {import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection} currentFraming
 * @property {import("./calibrationSilhouetteHelper.js").CalibrationLayerMode} currentLayerMode
 * @property {import("../../core/types.js").TrackingMode} trackingMode
 * @property {number} silOpacity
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
 * Инициализирует сессию черновика Калибровки и при свежем авто-импорте фото (`upload + autoDetected + skeleton`)
 * однократно мягко разводит слипшиеся суставы с сохранением Undo-снимка и тихим звуковым откликом.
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

  /** @type {import("../../core/calibrationLoupeLogic.js").CalibrationHistoryEntry[]} */
  let historyStack = [];
  /** @type {number[]} */
  let unclumpedJointIndices = [];
  let unclumpPillVisible = false;

  if (draft.source === "upload" && draft.autoDetected === true && trackingMode === "skeleton") {
    const preUnclumpSnap = createCalibrationSnapshot(draft.landmarks, false, false);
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
    clearPendingImg();
    const seq = ++imageLoadSeq;

    if (!photoSrc) {
      callbacks.onResizeAndDraw(360, 480);
      return true;
    }

    const img = new Image();
    pendingImg = img;
    img.onload = () => {
      if (pendingImg === img) pendingImg = null;
      img.onload = img.onerror = null;
      if (seq !== imageLoadSeq) return;
      loadedImg = img;
      callbacks.onResizeAndDraw(img.naturalWidth, img.naturalHeight);
    };
    img.onerror = () => {
      if (pendingImg === img) pendingImg = null;
      img.onload = img.onerror = null;
      if (seq !== imageLoadSeq) return;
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
  }

  return {
    load,
    getImage: () => loadedImg,
    cleanup
  };
}
