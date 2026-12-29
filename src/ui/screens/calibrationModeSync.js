import {
  formatCalibrationHeaderSubtitle,
  haveLandmarksChanged
} from "../../core/calibrationFramingLogic.js";
import { countActiveSegments } from "../../core/calibrationLogic.js";
import { hasSwappablePairedJoints } from "../../core/calibrationUnclumpLogic.js";
import { t } from "../../core/i18n.js";
import { getConditionLabel } from "../../core/ideasConditions.js";
import {
  formatTargetPitchPillLabel,
  formatTargetPitchShortLabel,
  sanitizeTargetPitchDeg
} from "../../core/pitchGuidanceLogic.js";
import { DEFAULT_SILHOUETTE_OPACITY, isDraftNoHumanBlocked } from "../../core/trackingModeLogic.js";
import {
  sanitizeFaceGuideStyle,
  sanitizeFaceReferencePose
} from "../../core/waveBSanitizerHelpers.js";
import { getCalibrationMentorTip } from "./calibrationMentorView.js";
import { CALIBRATION_TRACKING_MODES } from "./calibrationModeDom.js";
import { CALIBRATION_FACE_STYLES } from "./calibrationPortraitDom.js";

const MIN_SKELETON_SEGMENTS = 2;

/**
 * Вычисляет текст и состояние мини-сквиркла Пози в строке наставника `.calib-pozy-strip`.
 * @param {{
 *   trackingMode: import("../../core/types.js").TrackingMode,
 *   currentFraming?: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *   resolvedFraming?: import("../../core/types.js").PoseFraming,
 *   currentLayerMode?: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode,
 *   silOpacity?: number,
 *   isSparse?: boolean,
 *   autoDetected?: boolean,
 *   showSwapHint?: boolean,
 *   noHumanBlocked?: boolean,
 *   cutoutStatus?: import("./calibrationCutoutLoader.js").CutoutLoadStatus,
 *   faceGuideStyle?: import("../../core/faceTypes.js").FaceGuideStyle,
 *   faceStatus?: import("./calibrationFaceLoader.js").FaceLoadStatus,
 *   lang?: unknown
 * }} p
 * @returns {{ text: string, showPozy: boolean, puzzled: boolean }}
 */
export function resolveCalibrationStageHint(p) {
  const lang = p.lang ?? "RU";
  const tip = (/** @type {string} */ k) => getCalibrationMentorTip(k, lang);
  if (p.noHumanBlocked) {
    return { text: tip("default_nohuman"), showPozy: true, puzzled: true };
  }
  if (p.trackingMode === "face") {
    if (p.faceStatus === "missing" || p.faceStatus === "error") {
      return { text: tip("face_missing"), showPozy: true, puzzled: true };
    }
    if (p.faceGuideStyle === "axes") {
      return { text: tip("face_axes"), showPozy: true, puzzled: false };
    }
    return { text: tip("face_oval"), showPozy: true, puzzled: false };
  }
  if (p.trackingMode === "silhouette") {
    if ((p.silOpacity ?? DEFAULT_SILHOUETTE_OPACITY) <= 0) {
      return { text: tip("sil_hidden"), showPozy: true, puzzled: false };
    }
    if (p.cutoutStatus === "fallback") {
      return { text: tip("sil_fallback"), showPozy: true, puzzled: true };
    }
    return { text: tip("default_silhouette"), showPozy: true, puzzled: false };
  }
  if (p.isSparse) {
    return { text: tip("sparse"), showPozy: true, puzzled: true };
  }
  if (p.showSwapHint) {
    return { text: tip("swap"), showPozy: true, puzzled: false };
  }
  if (p.currentFraming && p.resolvedFraming && p.currentFraming !== "auto") {
    const frText = tip(`framing_${p.resolvedFraming}`);
    if (frText) return { text: frText, showPozy: true, puzzled: false };
  }
  return {
    text: tip("default_skeleton"),
    showPozy: true,
    puzzled: false
  };
}

/**
 * Синхронизирует 3-вкладочный сегмент режимов (`Скелет | Силуэт | Портрет`), Empty-state `0 людей`,
 * Zero-CLS слот `88px`, `Овал | Оси`, плавающую кнопку `∠ Ракурс`, soft-disabled `QR`, Reset и CTA.
 * @param {{
 *   dom: import("./calibrationDomBuilder.js").CalibrationDomRefs,
 *   draft: import("../../core/types.js").PoseReference | null,
 *   trackingMode: import("../../core/types.js").TrackingMode,
 *   currentFraming: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *   initialFraming?: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *   resolvedFraming: import("../../core/types.js").PoseFraming,
 *   currentLayerMode: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode,
 *   isMirrored: boolean,
 *   isSwappedLr: boolean,
 *   hasHistory?: boolean,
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
 *   initialTargetPitchDeg?: number | null,
 *   lang?: unknown
 * }} p
 */
export function syncCalibrationModeUi(p) {
  const { dom, draft, trackingMode, isMirrored, isSwappedLr, silOpacity, cutoutStatus } = p;
  const lang = p.lang ?? "RU";
  const noHumanBlocked = isDraftNoHumanBlocked(draft);
  const isSilhouette = !noHumanBlocked && trackingMode === "silhouette";
  const isFace = !noHumanBlocked && trackingMode === "face";
  const isSkeleton = !noHumanBlocked && !isSilhouette && !isFace;
  const hideFramingBar = noHumanBlocked || isSilhouette || isFace;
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
  dom.modeUi.modeTrackEl.classList.toggle("is-disabled", noHumanBlocked);
  for (const [key] of CALIBRATION_TRACKING_MODES) {
    const btn = dom.modeUi.modeButtons[key];
    if (!btn) continue;
    if (key === "silhouette") btn.textContent = getConditionLabel("silhouette", lang);
    const selected = !noHumanBlocked && key === trackingMode;
    btn.disabled = noHumanBlocked;
    btn.setAttribute("aria-disabled", String(noHumanBlocked));
    btn.classList.toggle("is-active", selected);
    btn.setAttribute("aria-selected", String(selected));
  }

  dom.stageEl.classList.toggle("is-silhouette-mode", isSilhouette);
  dom.stageEl.classList.toggle("is-face-mode", isFace);
  dom.stageEl.classList.toggle("is-no-human-mode", noHumanBlocked);
  dom.stageEl.classList.toggle("is-no-framing-bar", hideFramingBar);
  dom.canvasSlotEl.classList.toggle("is-no-framing-bar", hideFramingBar);
  dom.framingBarEl.classList.toggle("is-hidden-mode", hideFramingBar);
  dom.framingBarEl.setAttribute("aria-hidden", String(hideFramingBar));
  for (const btn of Object.values(dom.framingButtons)) {
    btn.disabled = hideFramingBar;
  }

  dom.mentorUi.setNoHumanVisible(noHumanBlocked);
  dom.modeUi.sparseCardEl.hidden = noHumanBlocked || !isSparse;
  dom.modeUi.setUnclumpPill(!noHumanBlocked && isSkeleton && !isSparse && p.unclumpPillVisible);
  dom.modeUi.setFaceErrorVisible(!noHumanBlocked && isFaceUnavailable);

  const showSkeletonControls = noHumanBlocked || isSkeleton;
  dom.modeUi.silOpacityBarEl.hidden = !isSilhouette;
  dom.modeUi.silOpacityBarEl.classList.toggle("is-disabled", noHumanBlocked);
  dom.modeUi.silOpacityInput.disabled = noHumanBlocked;
  dom.modeUi.faceStyleTrackEl.hidden = !isFace;

  const faceToolsDisabled = noHumanBlocked || (isFace && !hasReadyFace);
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

  dom.undoBtn.hidden = !showSkeletonControls;
  dom.swapLrBtn.hidden = !showSkeletonControls;
  dom.dockEl.classList.toggle("calib-dock--4", showSkeletonControls);
  dom.dockEl.classList.toggle("calib-dock--2", !showSkeletonControls);

  dom.undoBtn.disabled = noHumanBlocked || !p.hasHistory;
  const canSwapLr =
    !noHumanBlocked && isSkeleton && Boolean(draft && hasSwappablePairedJoints(draft.landmarks));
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
  dom.modeUi.pitchLabelEl.textContent = formatTargetPitchPillLabel(cleanPitch, lang);
  dom.modeUi.pitchBtn.disabled = faceToolsDisabled;
  dom.modeUi.pitchBtn.setAttribute("aria-disabled", String(faceToolsDisabled));
  dom.modeUi.pitchBtn.classList.toggle("is-active", pitchActive);
  dom.modeUi.pitchBtn.setAttribute("aria-pressed", String(pitchActive));
  dom.modeUi.pitchBtn.setAttribute(
    "aria-label",
    pitchActive
      ? t("pitch.calVal", lang, { val: formatTargetPitchShortLabel(cleanPitch, lang) })
      : t("pitch.calAny", lang)
  );

  const qrSoftDisabled = noHumanBlocked || !isSkeleton || isSparse;
  dom.qrBtn.disabled = false;
  dom.qrBtn.setAttribute("aria-disabled", String(qrSoftDisabled));
  dom.qrBtn.classList.toggle("is-soft-disabled", qrSoftDisabled);

  dom.titleBtn.disabled = noHumanBlocked;
  dom.nameInput.disabled = noHumanBlocked;
  const confirmDisabled =
    noHumanBlocked || (isSkeleton ? isSparse : isFace ? !hasReadyFace : false);
  dom.confirmBtn.disabled = confirmDisabled;
  dom.confirmBtn.setAttribute("aria-disabled", String(confirmDisabled));

  const initialSilOpacity =
    typeof p.initialSilOpacity === "number" && Number.isFinite(p.initialSilOpacity)
      ? p.initialSilOpacity
      : DEFAULT_SILHOUETTE_OPACITY;
  const pitchChanged = cleanPitch !== initialPitch;
  const framingChanged = p.initialFraming !== undefined && p.currentFraming !== p.initialFraming;
  const hasResettable = faceToolsDisabled
    ? false
    : isFace
      ? isMirrored || faceStyle !== initialFaceStyle || pitchChanged
      : isSilhouette
        ? isMirrored || silOpacity !== initialSilOpacity || pitchChanged
        : Boolean(
            draft &&
            (haveLandmarksChanged(draft.landmarks, draft.autoLandmarks) ||
              isMirrored ||
              isSwappedLr ||
              pitchChanged ||
              framingChanged)
          );
  dom.resetBtn.disabled = !hasResettable;

  dom.subtitleEl.textContent = noHumanBlocked
    ? t("calib.noHumanShort", lang)
    : isFace
      ? t("poses.filterCloseup", lang)
      : isSilhouette
        ? t("calib.bySilhouette", lang)
        : formatCalibrationHeaderSubtitle(p.currentFraming, p.resolvedFraming, lang);

  const hint = resolveCalibrationStageHint({
    trackingMode,
    currentFraming: p.currentFraming,
    resolvedFraming: p.resolvedFraming,
    currentLayerMode: p.currentLayerMode,
    silOpacity,
    isSparse,
    autoDetected: draft ? draft.autoDetected !== false : true,
    showSwapHint: p.showSwapHint,
    noHumanBlocked,
    cutoutStatus,
    faceGuideStyle: faceStyle,
    faceStatus,
    lang
  });
  dom.mentorUi.syncStrip({
    defaultText: hint.text,
    mode: trackingMode,
    noHumanBlocked,
    puzzled: hint.puzzled,
    lang
  });
}
