import {
  getRestorableJointIndicesForFraming,
  haveLandmarksChanged
} from "../../core/calibrationFramingLogic.js";
import {
  countActiveSegments,
  mirrorCalibrationLandmarks,
  resetCalibrationLandmarks,
  setJointVisibility
} from "../../core/calibrationLogic.js";
import { createCalibrationSnapshot } from "../../core/calibrationLoupeLogic.js";
import {
  hasSwappablePairedJoints,
  swapLeftRightLandmarks
} from "../../core/calibrationUnclumpLogic.js";
import { FRAMING_LABELS } from "../../core/constants.js";
import { cloneLandmarks, createDefaultSkeleton } from "../../core/poseMath.js";
import { isDraftNoHumanBlocked } from "../../core/trackingModeLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { cancelCalibrationDraft, navigateTo } from "../../state/store.js";
import { bindCalibrationSaveBindings } from "./calibrationSaveBindings.js";

/**
 * Подключает тулбар (`Отменить | Л ↔ П | Отразить | Сброс`), Empty-state `0 людей`,
 * закрытие пилюли раздвижки, скрытые точки, soft-disabled `QR-поза`, Назад и Сохранить.
 * @param {import("./calibrationScreenBindings.js").CalibrationBindingsContext} ctx
 * @param {{
 *   nameCtrl: ReturnType<import("./calibrationNameSync.js").createCalibrationNameSync>,
 *   resetDragState: () => void,
 *   resetDetentBucket: () => void
 * }} helpers
 */
export function bindCalibrationToolButtons(ctx, helpers) {
  const { dom } = ctx;

  const getActiveDraft = () => {
    const d = ctx.getDraft();
    return d && !isDraftNoHumanBlocked(d) ? d : null;
  };
  const getSkeletonDraft = () => {
    const d = getActiveDraft();
    return d && ctx.getTrackingMode() === "skeleton" ? d : null;
  };
  const clearTransientUi = () => {
    ctx.dismissUnclump();
    ctx.clearMentorTip();
    ctx.clearNotice();
  };
  const finishSoftDismiss = () => {
    ctx.clearNotice();
    AudioFX.softDismiss();
    Haptics.tick();
    ctx.draw();
  };
  /** @param {import("../../core/types.js").PoseReference} draft */
  const syncDraftFraming = (draft) => {
    const effFraming = ctx.getEffectiveFraming();
    draft.framing = effFraming;
    draft.framingLabel = FRAMING_LABELS[effFraming];
  };
  /** @param {import("../../core/types.js").PoseReference} draft @param {number | null} pitch */
  const resetMirroredAndPitch = (draft, pitch) => {
    if (ctx.getIsMirrored()) draft.landmarks = mirrorCalibrationLandmarks(draft.landmarks);
    ctx.setIsMirrored(false);
    ctx.syncDraftFaceForMirror();
    ctx.setTargetPitchDeg(pitch);
    draft.targetPitchDeg = pitch;
    clearTransientUi();
  };

  dom.mentorUi.pickOtherBtn.addEventListener("click", () => {
    AudioFX.opticalDroplet(true);
    Haptics.tap();
    if (typeof ctx.onOpenUploadPhoto === "function") return ctx.onOpenUploadPhoto();
    helpers.resetDragState();
    ctx.hideLoupe();
    ctx.clearNotice();
    cancelCalibrationDraft();
    navigateTo("hub");
  });

  dom.mentorUi.manualPlaceBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft || !isDraftNoHumanBlocked(draft)) return;
    draft.noHumanDetected = false;
    if (countActiveSegments(draft.landmarks) < 2) {
      draft.landmarks = createDefaultSkeleton();
      draft.autoLandmarks = cloneLandmarks(draft.landmarks);
    } else if (countActiveSegments(draft.autoLandmarks) < 2) {
      draft.autoLandmarks = cloneLandmarks(draft.landmarks);
    }
    ctx.setTrackingMode("skeleton");
    draft.trackingMode = "skeleton";
    ctx.setCurrentFraming("full");
    ctx.setInitialFraming("full");
    syncDraftFraming(draft);
    ctx.resetEditorSession();
    ctx.clearNotice();
    ctx.updateFramingUi();
    ctx.explainMentor("manual_unlocked", { wink: true, playSound: true });
    Haptics.tick();
    ctx.draw();
  });

  dom.modeUi.unclumpCloseBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    ctx.dismissUnclump();
    finishSoftDismiss();
  });

  dom.hiddenChipsEl.addEventListener("click", (e) => {
    const chip = /** @type {HTMLElement | null} */ (e.target)?.closest("[data-joint-index]");
    const draft = getSkeletonDraft();
    if (!chip || !draft) return;
    const snap = createCalibrationSnapshot(
      draft.landmarks,
      ctx.getIsMirrored(),
      ctx.getIsSwappedLr(),
      ctx.getTargetPitchDeg(),
      ctx.getCurrentFraming()
    );
    const idx = Number(/** @type {HTMLElement} */ (chip).dataset.jointIndex);
    if (setJointVisibility(draft.landmarks, idx, true)) {
      if (haveLandmarksChanged(snap.landmarks, draft.landmarks)) ctx.commitHistorySnapshot(snap);
      clearTransientUi();
      ctx.draw();
    }
  });

  dom.restoreAllBtn.addEventListener("click", () => {
    const draft = getSkeletonDraft();
    if (!draft) return;
    const indices = getRestorableJointIndicesForFraming(draft.landmarks, ctx.getEffectiveFraming());
    if (indices.length === 0) return;
    ctx.pushHistory(draft);
    for (const idx of indices) setJointVisibility(draft.landmarks, idx, true);
    clearTransientUi();
    ctx.draw();
  });

  dom.undoBtn.addEventListener("click", () => {
    const draft = getSkeletonDraft();
    if (!draft || !ctx.hasHistory()) return;
    const entry = ctx.popHistory();
    if (entry) {
      draft.landmarks = entry.landmarks;
      ctx.setIsMirrored(entry.isMirrored);
      ctx.syncDraftFaceForMirror();
      const restoredSwapped = Boolean(entry.isSwappedLr);
      ctx.setIsSwappedLr(restoredSwapped);
      ctx.setSwapHintVisible(restoredSwapped);
      if ("targetPitchDeg" in entry) {
        const nextPitch = entry.targetPitchDeg ?? null;
        ctx.setTargetPitchDeg(nextPitch);
        draft.targetPitchDeg = nextPitch;
      }
      if ("currentFraming" in entry && entry.currentFraming) {
        ctx.setCurrentFraming(entry.currentFraming);
        syncDraftFraming(draft);
        ctx.updateFramingUi();
      }
    }
    clearTransientUi();
    finishSoftDismiss();
  });

  dom.swapLrBtn.addEventListener("click", () => {
    const draft = getSkeletonDraft();
    if (!draft || dom.swapLrBtn.disabled || !hasSwappablePairedJoints(draft.landmarks)) return;
    ctx.pushHistory(draft);
    draft.landmarks = swapLeftRightLandmarks(draft.landmarks);
    const nextSwapped = !ctx.getIsSwappedLr();
    ctx.setIsSwappedLr(nextSwapped);
    ctx.setSwapHintVisible(true);
    ctx.dismissUnclump();
    ctx.clearNotice();
    ctx.explainMentor("swap", { wink: true, playSound: false });
    AudioFX.toggleSwitch(nextSwapped);
    Haptics.tick();
    ctx.draw();
  });

  dom.mirrorBtn.addEventListener("click", () => {
    const draft = getActiveDraft();
    if (!draft || dom.mirrorBtn.disabled) return;
    ctx.pushHistory(draft);
    ctx.dismissUnclump();
    ctx.setSwapHintVisible(false);
    ctx.setIsMirrored(!ctx.getIsMirrored());
    draft.landmarks = mirrorCalibrationLandmarks(draft.landmarks);
    ctx.syncDraftFaceForMirror();
    ctx.explainMentor("mirror", { wink: false, playSound: false });
    ctx.finishToolEdit(1);
  });

  dom.resetBtn.addEventListener("click", () => {
    const draft = getActiveDraft();
    if (!draft || dom.resetBtn.disabled) return;
    const mode = ctx.getTrackingMode();
    const initialPitch = ctx.getInitialTargetPitchDeg();
    const pitchChanged = ctx.getTargetPitchDeg() !== initialPitch;

    if (mode === "face") {
      if (
        !ctx.getIsMirrored() &&
        ctx.getFaceGuideStyle() === ctx.getInitialFaceGuideStyle() &&
        !pitchChanged
      ) {
        return;
      }
      resetMirroredAndPitch(draft, initialPitch);
      ctx.setFaceGuideStyle(ctx.getInitialFaceGuideStyle());
      return finishSoftDismiss();
    }
    if (mode === "silhouette") {
      const initialSil = ctx.getInitialSilOpacity();
      if (!ctx.getIsMirrored() && ctx.getSilOpacity() === initialSil && !pitchChanged) return;
      resetMirroredAndPitch(draft, initialPitch);
      ctx.setSilOpacity(initialSil);
      helpers.resetDetentBucket();
      return finishSoftDismiss();
    }

    const framingChanged = ctx.getCurrentFraming() !== ctx.getInitialFraming();
    const changed =
      haveLandmarksChanged(draft.landmarks, draft.autoLandmarks) ||
      ctx.getIsMirrored() ||
      ctx.getIsSwappedLr() ||
      pitchChanged ||
      framingChanged;
    if (!changed) return;
    ctx.pushHistory(draft);
    draft.landmarks = resetCalibrationLandmarks(draft.autoLandmarks);
    ctx.setIsMirrored(false);
    ctx.syncDraftFaceForMirror();
    ctx.setIsSwappedLr(false);
    ctx.setSwapHintVisible(false);
    ctx.setTargetPitchDeg(initialPitch);
    draft.targetPitchDeg = initialPitch;
    ctx.setCurrentFraming(ctx.getInitialFraming());
    syncDraftFraming(draft);
    ctx.updateFramingUi();
    clearTransientUi();
    finishSoftDismiss();
  });

  bindCalibrationSaveBindings(ctx, { ...helpers, syncDraftFraming });
}
