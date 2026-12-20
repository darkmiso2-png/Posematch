import {
  formatCalibrationHeaderSubtitle,
  haveLandmarksChanged
} from "../../core/calibrationFramingLogic.js";
import { countActiveSegments } from "../../core/calibrationLogic.js";
import { getCalibrationFramingDisplay } from "../../core/calibrationLoupeLogic.js";
import { hasSwappablePairedJoints } from "../../core/calibrationUnclumpLogic.js";
import {
  formatTargetPitchShortLabel,
  sanitizeTargetPitchDeg
} from "../../core/pitchGuidanceLogic.js";
import { DEFAULT_SILHOUETTE_OPACITY } from "../../core/trackingModeLogic.js";
import {
  sanitizeFaceGuideStyle,
  sanitizeFaceReferencePose
} from "../../core/waveBSanitizerHelpers.js";
import { CALIBRATION_TRACKING_MODES } from "./calibrationModeDom.js";
import { CALIBRATION_FACE_STYLES } from "./calibrationPortraitDom.js";

const MIN_SKELETON_SEGMENTS = 2;

/**
 * Вычисляет текст и наличие мини-сквиркла Pozy в нижней подсказке сцены Калибровки.
 * @param {{
 *   trackingMode: import("../../core/types.js").TrackingMode,
 *   currentFraming: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *   resolvedFraming: import("../../core/types.js").PoseFraming,
 *   currentLayerMode: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode,
 *   silOpacity: number,
 *   isSparse: boolean,
 *   autoDetected: boolean,
 *   showSwapHint: boolean,
 *   faceGuideStyle?: import("../../core/faceTypes.js").FaceGuideStyle,
 *   faceStatus?: import("./calibrationFaceLoader.js").FaceLoadStatus
 * }} p
 * @returns {{ text: string, showPozy: boolean }}
 */
export function resolveCalibrationStageHint(p) {
  if (p.trackingMode === "face") {
    if (p.faceStatus === "missing" || p.faceStatus === "error") {
      return { text: "Выбери другой режим или другое фото", showPozy: false };
    }
    if (p.faceGuideStyle === "axes") {
      return { text: "Повторяй наклон и поворот головы по осям", showPozy: false };
    }
    return { text: "Повторяй наклон и поворот головы по овалу", showPozy: false };
  }
  if (p.trackingMode === "silhouette") {
    if (p.silOpacity <= 0) {
      return { text: "Силуэт скрыт — сдвинь ползунок вправо", showPozy: false };
    }
    if (!p.autoDetected) {
      return { text: "Можно снимать по силуэту или расставить точки вручную", showPozy: false };
    }
    return { text: "Повторяй позу по мягкому силуэту", showPozy: false };
  }
  if (p.isSparse) return { text: "Верни точки или перейди в режим «Силуэт»", showPozy: false };
  if (p.currentLayerMode === "ghost") {
    return { text: "Полупрозрачный силуэт поверх кадра", showPozy: false };
  }
  if (p.showSwapHint) return { text: "Поменял лево и право местами", showPozy: true };
  return {
    text: getCalibrationFramingDisplay(p.currentFraming, p.resolvedFraming).hint,
    showPozy: false
  };
}

/**
 * Синхронизирует 3-вкладочный сегмент режимов (`Скелет | Силуэт | Портрет`), Zero-CLS слот `88px`,
 * стиль портретной направляющей (`Овал | Оси`), ошибку лица, кнопку ракурса `[2.7]`, Reset и CTA.
 * @param {{
 *   dom: import("./calibrationDomBuilder.js").CalibrationDomRefs,
 *   draft: import("../../core/types.js").PoseReference | null,
 *   trackingMode: import("../../core/types.js").TrackingMode,
 *   currentFraming: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *   resolvedFraming: import("../../core/types.js").PoseFraming,
 *   currentLayerMode: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode,
 *   isMirrored: boolean,
 *   isSwappedLr: boolean,
 *   unclumpPillVisible: boolean,
 *   showSwapHint: boolean,
 *   silOpacity: number,
 *   initialSilOpacity?: number,
 *   cutoutStatus: import("./calibrationCutoutLoader.js").CutoutLoadStatus,
 *   faceGuideStyle?: import("../../core/faceTypes.js").FaceGuideStyle,
 *   initialFaceGuideStyle?: import("../../core/faceTypes.js").FaceGuideStyle,
 *   faceStatus?: import("./calibrationFaceLoader.js").FaceLoadStatus,
 *   faceData?: import("../../core/faceTypes.js").FaceReferencePose | null,
 *   targetPitchDeg?: number | null,
 *   initialTargetPitchDeg?: number | null
 * }} p
 */
export function syncCalibrationModeUi(p) {
  const { dom, draft, trackingMode, isMirrored, isSwappedLr, silOpacity, cutoutStatus } = p;
  const isSilhouette = trackingMode === "silhouette";
  const isFace = trackingMode === "face";
  const isSkeleton = !isSilhouette && !isFace;
  const hideFramingBar = isSilhouette || isFace;
  const isSparse =
    isSkeleton && (draft ? countActiveSegments(draft.landmarks) : 0) < MIN_SKELETON_SEGMENTS;

  const faceStyle = sanitizeFaceGuideStyle(p.faceGuideStyle);
  const initialFaceStyle = sanitizeFaceGuideStyle(p.initialFaceGuideStyle);
  const faceStatus = p.faceStatus ?? "idle";
  const validFace = sanitizeFaceReferencePose(p.faceData);
  const hasReadyFace = Boolean(
    validFace && validFace.autoDetected !== false && faceStatus === "ready"
  );
  const isFaceUnavailable = isFace && (faceStatus === "missing" || faceStatus === "error");

  const modeIdx = isFace ? "2" : isSilhouette ? "1" : "0";
  dom.modeUi.modeTrackEl.style.setProperty("--seg-index", modeIdx);
  for (const [key] of CALIBRATION_TRACKING_MODES) {
    const btn = dom.modeUi.modeButtons[key];
    if (!btn) continue;
    const selected = key === trackingMode;
    btn.classList.toggle("is-active", selected);
    btn.setAttribute("aria-selected", String(selected));
  }

  dom.stageEl.classList.toggle("is-silhouette-mode", isSilhouette);
  dom.stageEl.classList.toggle("is-face-mode", isFace);
  dom.stageEl.classList.toggle("is-no-framing-bar", hideFramingBar);
  dom.canvasSlotEl.classList.toggle("is-no-framing-bar", hideFramingBar);
  dom.framingBarEl.classList.toggle("is-hidden-mode", hideFramingBar);
  dom.framingBarEl.setAttribute("aria-hidden", String(hideFramingBar));

  if (!isSilhouette) {
    dom.modeUi.setStatusChip(false);
  } else if (cutoutStatus === "fallback") {
    dom.modeUi.setStatusChip(true, "puzzled", "Фон слился, оставил мягкий контур");
  } else if (draft && draft.autoDetected === false) {
    dom.modeUi.setStatusChip(true, "puzzled", "Включил силуэт для этой позы");
  } else {
    dom.modeUi.setStatusChip(false);
  }

  dom.modeUi.sparseCardEl.hidden = !isSparse;
  dom.modeUi.setUnclumpPill(isSkeleton && !isSparse && p.unclumpPillVisible);
  dom.modeUi.setFaceErrorVisible(isFaceUnavailable);

  dom.layerDockEl.hidden = !isSkeleton;
  dom.modeUi.silOpacityBarEl.hidden = !isSilhouette;
  dom.modeUi.faceStyleTrackEl.hidden = !isFace;
  const faceToolsDisabled = isFace && !hasReadyFace;
  dom.modeUi.faceStyleTrackEl.classList.toggle("is-disabled", faceToolsDisabled);
  dom.modeUi.faceStyleTrackEl.style.setProperty("--seg-index", faceStyle === "axes" ? "1" : "0");
  for (const [styleKey] of CALIBRATION_FACE_STYLES) {
    const btn = dom.modeUi.faceStyleButtons[styleKey];
    if (!btn) continue;
    const selected = styleKey === faceStyle;
    btn.disabled = faceToolsDisabled;
    btn.setAttribute("aria-disabled", String(faceToolsDisabled));
    btn.classList.toggle("is-active", selected);
    btn.setAttribute("aria-selected", String(selected));
  }

  dom.undoBtn.hidden = !isSkeleton;
  dom.swapLrBtn.hidden = !isSkeleton;
  dom.dockEl.classList.toggle("calib-dock--4", isSkeleton);
  dom.dockEl.classList.toggle("calib-dock--2", !isSkeleton);

  const canSwapLr = isSkeleton && Boolean(draft && hasSwappablePairedJoints(draft.landmarks));
  dom.swapLrBtn.disabled = !canSwapLr;
  dom.swapLrBtn.setAttribute("aria-disabled", String(!canSwapLr));
  const swapActive = canSwapLr && isSwappedLr;
  dom.swapLrBtn.classList.toggle("is-active", swapActive);
  dom.swapLrBtn.setAttribute("aria-pressed", String(swapActive));
  dom.mirrorBtn.disabled = faceToolsDisabled;
  dom.mirrorBtn.setAttribute("aria-disabled", String(faceToolsDisabled));

  dom.modeUi.silOpacityInput.value = String(silOpacity);
  dom.modeUi.silOpacityFillEl.style.setProperty("--range-pct", `${silOpacity}%`);
  dom.modeUi.silOpacityValEl.textContent = `${silOpacity}%`;

  const cleanPitch = sanitizeTargetPitchDeg(p.targetPitchDeg);
  const initialPitch = sanitizeTargetPitchDeg(p.initialTargetPitchDeg);
  const pitchActive = cleanPitch !== null;
  const pitchText = pitchActive ? formatTargetPitchShortLabel(cleanPitch) : "Ракурс";
  dom.modeUi.pitchLabelEl.textContent = pitchText;
  dom.modeUi.pitchBtn.disabled = faceToolsDisabled;
  dom.modeUi.pitchBtn.setAttribute("aria-disabled", String(faceToolsDisabled));
  dom.modeUi.pitchBtn.classList.toggle("is-active", pitchActive);
  dom.modeUi.pitchBtn.setAttribute("aria-pressed", String(pitchActive));
  dom.modeUi.pitchBtn.setAttribute(
    "aria-label",
    pitchActive ? `Целевой ракурс камеры: ${pitchText}` : "Целевой ракурс камеры: любой"
  );

  const qrDisabled = !isSkeleton || isSparse;
  dom.qrBtn.disabled = qrDisabled;
  dom.qrBtn.setAttribute("aria-disabled", String(qrDisabled));

  const confirmDisabled = isSkeleton ? isSparse : isFace ? !hasReadyFace : false;
  dom.confirmBtn.disabled = confirmDisabled;
  dom.confirmBtn.setAttribute("aria-disabled", String(confirmDisabled));

  const initialSilOpacity =
    typeof p.initialSilOpacity === "number" && Number.isFinite(p.initialSilOpacity)
      ? p.initialSilOpacity
      : DEFAULT_SILHOUETTE_OPACITY;
  const pitchChanged = cleanPitch !== initialPitch;
  const hasResettable = isFace
    ? isMirrored || faceStyle !== initialFaceStyle || pitchChanged
    : isSilhouette
      ? isMirrored || silOpacity !== initialSilOpacity || pitchChanged
      : Boolean(
          draft &&
          (haveLandmarksChanged(draft.landmarks, draft.autoLandmarks) ||
            isMirrored ||
            isSwappedLr ||
            pitchChanged)
        );
  dom.resetBtn.disabled = !hasResettable;

  dom.subtitleEl.textContent = isFace
    ? "Портрет"
    : isSilhouette
      ? "По силуэту"
      : formatCalibrationHeaderSubtitle(p.currentFraming, p.resolvedFraming);

  const hint = resolveCalibrationStageHint({
    trackingMode,
    currentFraming: p.currentFraming,
    resolvedFraming: p.resolvedFraming,
    currentLayerMode: p.currentLayerMode,
    silOpacity,
    isSparse,
    autoDetected: draft ? draft.autoDetected !== false : true,
    showSwapHint: p.showSwapHint,
    faceGuideStyle: faceStyle,
    faceStatus
  });
  dom.framingHintTextEl.textContent = hint.text;
  dom.modeUi.hintPozyEl.hidden = !hint.showPozy;
}
