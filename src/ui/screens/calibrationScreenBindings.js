import { haveLandmarksChanged } from "../../core/calibrationFramingLogic.js";
import { moveJoint } from "../../core/calibrationLogic.js";
import {
  CALIBRATION_FRAMING_SELECTOR_OPTIONS,
  createCalibrationSnapshot
} from "../../core/calibrationLoupeLogic.js";
import { FRAMING_LABELS } from "../../core/constants.js";
import { nextTargetPitchPreset } from "../../core/pitchGuidanceLogic.js";
import { DEFAULT_SILHOUETTE_OPACITY } from "../../core/trackingModeLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { CALIBRATION_LAYER_MODES } from "./calibrationDomBuilder.js";
import { CALIBRATION_TRACKING_MODES } from "./calibrationModeDom.js";
import { createCalibrationNameSync } from "./calibrationNameSync.js";
import { CALIBRATION_FACE_STYLES } from "./calibrationPortraitDom.js";
import { bindCalibrationToolButtons } from "./calibrationToolBindings.js";
import { bindCalibrationCanvasGestures } from "./calibrationViewHelpers.js";

/**
 * @typedef {Object} CalibrationBindingsContext
 * @property {import("./calibrationDomBuilder.js").CalibrationDomRefs} dom
 * @property {() => import("../../core/types.js").PoseReference | null} getDraft
 * @property {() => boolean} getIsMirrored
 * @property {(next: boolean) => void} setIsMirrored
 * @property {() => boolean} getIsSwappedLr
 * @property {(next: boolean) => void} setIsSwappedLr
 * @property {(visible: boolean) => void} setSwapHintVisible
 * @property {() => void} dismissUnclump
 * @property {() => import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection} getCurrentFraming
 * @property {(next: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection) => void} setCurrentFraming
 * @property {() => import("../../core/types.js").PoseFraming} getEffectiveFraming
 * @property {() => import("./calibrationSilhouetteHelper.js").CalibrationLayerMode} getLayerMode
 * @property {(next: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode) => void} setLayerMode
 * @property {() => import("../../core/types.js").TrackingMode} getTrackingMode
 * @property {(next: import("../../core/types.js").TrackingMode) => void} setTrackingMode
 * @property {() => number} getSilOpacity
 * @property {(next: number) => void} setSilOpacity
 * @property {() => number} getInitialSilOpacity
 * @property {() => import("../../core/faceTypes.js").FaceGuideStyle} getFaceGuideStyle
 * @property {(next: import("../../core/faceTypes.js").FaceGuideStyle) => void} setFaceGuideStyle
 * @property {() => import("../../core/faceTypes.js").FaceGuideStyle} getInitialFaceGuideStyle
 * @property {() => import("../../core/faceTypes.js").FaceReferencePose | null} getFaceData
 * @property {() => void} syncDraftFaceForMirror
 * @property {() => number | null} getTargetPitchDeg
 * @property {(next: number | null) => void} setTargetPitchDeg
 * @property {() => number | null} getInitialTargetPitchDeg
 * @property {() => void} ensureCutoutLoaded
 * @property {() => void} ensureFaceLoaded
 * @property {() => HTMLImageElement | null} getLoadedImg
 * @property {() => boolean} hasHistory
 * @property {(draft: import("../../core/types.js").PoseReference) => void} pushHistory
 * @property {(entry: import("../../core/calibrationLoupeLogic.js").CalibrationHistoryEntry) => void} commitHistorySnapshot
 * @property {() => import("../../core/calibrationLoupeLogic.js").CalibrationHistoryEntry | null} popHistory
 * @property {() => void} resetEditorSession
 * @property {() => void} hideLoupe
 * @property {() => void} updateFramingUi
 * @property {() => void} updateLayerUi
 * @property {(tickPitch?: number) => void} finishToolEdit
 * @property {() => void} draw
 * @property {(idx: number) => void} toggleJoint
 * @property {(text: string, tone?: "info" | "error" | "success") => void} showNotice
 * @property {() => void} clearNotice
 * @property {(poseId: string) => void} [onOpenShareQr]
 */

/**
 * Подключает жесты холста, режимы `Скелет | Силуэт | Портрет`, стиль `Овал | Оси`,
 * кнопку ракурса `[2.7]`, слои, тулбар, кадрирование, QR и сохранение.
 * @param {CalibrationBindingsContext} ctx
 * @returns {{
 *   reset: (draft?: import("../../core/types.js").PoseReference | null) => void,
 *   cleanup: () => void,
 *   getDraggedJointIndex: () => number
 * }}
 */
export function bindCalibrationScreenEvents(ctx) {
  const { dom } = ctx;
  /** @type {import("../../core/calibrationLoupeLogic.js").CalibrationHistoryEntry | null} */
  let pendingDragSnapshot = null;
  let lastDetentBucket = Math.round(DEFAULT_SILHOUETTE_OPACITY / 5);
  const { initNameState, flushNameSync } = createCalibrationNameSync({
    nameInput: dom.nameInput,
    titleEl: dom.titleEl,
    getDraft: ctx.getDraft
  });

  const gestures = bindCalibrationCanvasGestures(dom.canvas, {
    getLandmarks: () => ctx.getDraft()?.landmarks || null,
    isDisabled: () => ctx.getTrackingMode() !== "skeleton",
    onDragStart: () => {
      const draft = ctx.getDraft();
      pendingDragSnapshot = draft
        ? createCalibrationSnapshot(
            draft.landmarks,
            ctx.getIsMirrored(),
            ctx.getIsSwappedLr(),
            ctx.getTargetPitchDeg()
          )
        : null;
      ctx.dismissUnclump();
      ctx.setSwapHintVisible(false);
      ctx.clearNotice();
      AudioFX.playTick(1.1);
      Haptics.tick();
    },
    onDragMove: (jointIdx, normX, normY) => {
      const draft = ctx.getDraft();
      if (!draft) return;
      draft.landmarks = moveJoint(draft.landmarks, jointIdx, normX, normY);
      ctx.draw();
    },
    onDragEnd: () => {
      const draft = ctx.getDraft();
      if (
        pendingDragSnapshot &&
        draft &&
        haveLandmarksChanged(pendingDragSnapshot.landmarks, draft.landmarks)
      ) {
        ctx.commitHistorySnapshot(pendingDragSnapshot);
      }
      pendingDragSnapshot = null;
      ctx.hideLoupe();
      ctx.draw();
    },
    onSingleTap: ctx.draw,
    onToggleJoint: ctx.toggleJoint,
    onRedraw: ctx.draw
  });

  /** @param {import("../../core/types.js").TrackingMode} nextMode */
  function switchTrackingMode(nextMode) {
    if (ctx.getTrackingMode() === nextMode) return;
    ctx.setTrackingMode(nextMode);
    const draft = ctx.getDraft();
    if (draft) draft.trackingMode = nextMode;
    ctx.dismissUnclump();
    ctx.setSwapHintVisible(false);
    if (nextMode !== "skeleton") {
      pendingDragSnapshot = null;
      gestures.reset();
      ctx.hideLoupe();
    }
    ctx.ensureCutoutLoaded();
    ctx.ensureFaceLoaded();
    ctx.clearNotice();
    AudioFX.tabClick(1.04);
    Haptics.tick();
    ctx.updateFramingUi();
    ctx.draw();
  }

  for (const [modeKey] of CALIBRATION_TRACKING_MODES) {
    dom.modeUi.modeButtons[modeKey]?.addEventListener("click", () => {
      switchTrackingMode(modeKey);
    });
  }

  for (const [styleKey] of CALIBRATION_FACE_STYLES) {
    const btn = dom.modeUi.faceStyleButtons[styleKey];
    btn?.addEventListener("click", () => {
      if (btn.disabled || ctx.getFaceGuideStyle() === styleKey) return;
      ctx.setFaceGuideStyle(styleKey);
      ctx.clearNotice();
      AudioFX.tabClick(1.04);
      Haptics.tick();
      ctx.draw();
    });
  }

  dom.modeUi.sparseSwitchBtn.addEventListener("click", () => {
    switchTrackingMode("silhouette");
  });

  dom.modeUi.faceSwitchSkeletonBtn.addEventListener("click", () => {
    switchTrackingMode("skeleton");
  });

  dom.modeUi.pitchBtn.addEventListener("click", () => {
    if (dom.modeUi.pitchBtn.disabled) return;
    const draft = ctx.getDraft();
    if (draft) ctx.pushHistory(draft);
    const next = nextTargetPitchPreset(ctx.getTargetPitchDeg());
    ctx.setTargetPitchDeg(next);
    ctx.clearNotice();
    AudioFX.playTick(next === null ? 0.94 : 1.06);
    Haptics.tick();
    ctx.draw();
  });

  dom.modeUi.silOpacityInput.addEventListener("input", () => {
    const prev = ctx.getSilOpacity();
    const raw = Number(dom.modeUi.silOpacityInput.value);
    const next = Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : prev;
    ctx.setSilOpacity(next);
    const bucket = Math.round(next / 5);
    if (bucket !== lastDetentBucket) {
      const dir = next >= prev ? 1 : -1;
      lastDetentBucket = bucket;
      AudioFX.playDetent(next / 100, dir);
      Haptics.tick();
    }
    ctx.draw();
  });

  for (const opt of CALIBRATION_FRAMING_SELECTOR_OPTIONS) {
    dom.framingButtons[opt.key]?.addEventListener("click", () => {
      if (ctx.getTrackingMode() !== "skeleton" || ctx.getCurrentFraming() === opt.key) return;
      ctx.setCurrentFraming(opt.key);
      ctx.setSwapHintVisible(false);
      const effectiveFraming = ctx.getEffectiveFraming();
      const draft = ctx.getDraft();
      if (draft) {
        draft.framing = effectiveFraming;
        draft.framingLabel = FRAMING_LABELS[effectiveFraming];
      }
      AudioFX.tabClick();
      Haptics.tick();
      ctx.updateFramingUi();
      ctx.draw();
    });
  }

  for (const [layerKey] of CALIBRATION_LAYER_MODES) {
    dom.layerButtons[layerKey]?.addEventListener("click", () => {
      if (ctx.getLayerMode() === layerKey) return;
      ctx.setLayerMode(layerKey);
      ctx.ensureCutoutLoaded();
      AudioFX.tabClick(1.04);
      Haptics.tick();
      ctx.updateLayerUi();
      ctx.draw();
    });
  }

  bindCalibrationToolButtons(ctx, {
    flushNameSync,
    resetDragState: () => {
      pendingDragSnapshot = null;
      gestures.reset();
    },
    resetDetentBucket: () => {
      lastDetentBucket = Math.round(ctx.getInitialSilOpacity() / 5);
    }
  });

  return {
    reset: (nextDraft = null) => {
      pendingDragSnapshot = null;
      lastDetentBucket = Math.round(ctx.getSilOpacity() / 5);
      initNameState(nextDraft || ctx.getDraft());
      gestures.reset();
    },
    cleanup: () => {
      flushNameSync(true);
      pendingDragSnapshot = null;
      gestures.reset();
    },
    getDraggedJointIndex: gestures.getDraggedJointIndex
  };
}
