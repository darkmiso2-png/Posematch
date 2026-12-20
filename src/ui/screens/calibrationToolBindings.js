import {
  getRestorableJointIndicesForFraming,
  haveLandmarksChanged
} from "../../core/calibrationFramingLogic.js";
import {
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
import { validateCalibrationForMode } from "../../core/trackingModeLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { playErrorThud } from "../../services/audioFxV13.js";
import { Haptics } from "../../services/hapticsService.js";
import {
  cancelCalibrationDraft,
  commitCalibrationDraft,
  updateSettings
} from "../../state/store.js";
import { bakeMirroredImageDataUrl } from "./calibrationViewHelpers.js";

/**
 * Подключает кнопки тулбара (`Отменить`, `Л ↔ П`, `Отразить`, `Сброс`), закрытие пилюли раздвижки,
 * восстановление скрытых точек, QR-позу, Назад и Сохранить (с поддержкой `[AI-40]` и `[2.7]`).
 * @param {import("./calibrationScreenBindings.js").CalibrationBindingsContext} ctx
 * @param {{
 *   flushNameSync: (immediate?: boolean) => void,
 *   resetDragState: () => void,
 *   resetDetentBucket: () => void
 * }} helpers
 */
export function bindCalibrationToolButtons(ctx, helpers) {
  const { dom } = ctx;

  const finishSoftDismiss = () => {
    ctx.clearNotice();
    AudioFX.softDismiss();
    Haptics.tick();
    ctx.draw();
  };

  dom.qrBtn.addEventListener("click", () => {
    if (dom.qrBtn.disabled || ctx.getTrackingMode() !== "skeleton") return;
    const draft = ctx.getDraft();
    if (!draft?.id) return;
    helpers.flushNameSync(true);
    AudioFX.playTick();
    Haptics.tick();
    ctx.onOpenShareQr?.(draft.id);
  });

  dom.modeUi.unclumpCloseBtn.addEventListener("click", () => {
    ctx.dismissUnclump();
    finishSoftDismiss();
  });

  dom.hiddenChipsEl.addEventListener("click", (e) => {
    const chip = /** @type {HTMLElement | null} */ (e.target)?.closest("[data-joint-index]");
    const draft = ctx.getDraft();
    if (!chip || !draft || ctx.getTrackingMode() !== "skeleton") return;
    const snap = createCalibrationSnapshot(
      draft.landmarks,
      ctx.getIsMirrored(),
      ctx.getIsSwappedLr(),
      ctx.getTargetPitchDeg()
    );
    const idx = Number(/** @type {HTMLElement} */ (chip).dataset.jointIndex);
    if (setJointVisibility(draft.landmarks, idx, true)) {
      if (haveLandmarksChanged(snap.landmarks, draft.landmarks)) {
        ctx.commitHistorySnapshot(snap);
      }
      ctx.dismissUnclump();
      ctx.clearNotice();
      ctx.draw();
    }
  });

  dom.restoreAllBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft || ctx.getTrackingMode() !== "skeleton") return;
    const indices = getRestorableJointIndicesForFraming(draft.landmarks, ctx.getEffectiveFraming());
    if (indices.length === 0) return;
    ctx.pushHistory(draft);
    for (const idx of indices) {
      setJointVisibility(draft.landmarks, idx, true);
    }
    ctx.dismissUnclump();
    ctx.clearNotice();
    ctx.draw();
  });

  dom.undoBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft || !ctx.hasHistory() || ctx.getTrackingMode() !== "skeleton") return;
    const entry = ctx.popHistory();
    if (entry) {
      draft.landmarks = entry.landmarks;
      ctx.setIsMirrored(entry.isMirrored);
      ctx.syncDraftFaceForMirror();
      const restoredSwapped = Boolean(entry.isSwappedLr);
      ctx.setIsSwappedLr(restoredSwapped);
      ctx.setSwapHintVisible(restoredSwapped);
      if ("targetPitchDeg" in entry) {
        ctx.setTargetPitchDeg(entry.targetPitchDeg ?? null);
      }
    }
    ctx.dismissUnclump();
    finishSoftDismiss();
  });

  dom.swapLrBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft || ctx.getTrackingMode() !== "skeleton" || dom.swapLrBtn.disabled) return;
    if (!hasSwappablePairedJoints(draft.landmarks)) return;
    ctx.pushHistory(draft);
    draft.landmarks = swapLeftRightLandmarks(draft.landmarks);
    const nextSwapped = !ctx.getIsSwappedLr();
    ctx.setIsSwappedLr(nextSwapped);
    ctx.setSwapHintVisible(true);
    ctx.dismissUnclump();
    ctx.clearNotice();
    AudioFX.toggleSwitch(nextSwapped);
    Haptics.tick();
    ctx.draw();
  });

  dom.mirrorBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft || dom.mirrorBtn.disabled) return;
    ctx.pushHistory(draft);
    ctx.dismissUnclump();
    ctx.setSwapHintVisible(false);
    ctx.setIsMirrored(!ctx.getIsMirrored());
    draft.landmarks = mirrorCalibrationLandmarks(draft.landmarks);
    ctx.syncDraftFaceForMirror();
    ctx.finishToolEdit(1);
  });

  dom.resetBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft) return;
    const mode = ctx.getTrackingMode();
    const pitchChanged = ctx.getTargetPitchDeg() !== ctx.getInitialTargetPitchDeg();

    if (mode === "face") {
      const styleChanged = ctx.getFaceGuideStyle() !== ctx.getInitialFaceGuideStyle();
      if (!ctx.getIsMirrored() && !styleChanged && !pitchChanged) return;
      if (ctx.getIsMirrored()) draft.landmarks = mirrorCalibrationLandmarks(draft.landmarks);
      ctx.setIsMirrored(false);
      ctx.syncDraftFaceForMirror();
      ctx.setFaceGuideStyle(ctx.getInitialFaceGuideStyle());
      ctx.setTargetPitchDeg(ctx.getInitialTargetPitchDeg());
      ctx.dismissUnclump();
      finishSoftDismiss();
      return;
    }

    if (mode === "silhouette") {
      const initialSilOpacity = ctx.getInitialSilOpacity();
      if (!ctx.getIsMirrored() && ctx.getSilOpacity() === initialSilOpacity && !pitchChanged) {
        return;
      }
      if (ctx.getIsMirrored()) draft.landmarks = mirrorCalibrationLandmarks(draft.landmarks);
      ctx.setIsMirrored(false);
      ctx.syncDraftFaceForMirror();
      ctx.setSilOpacity(initialSilOpacity);
      ctx.setTargetPitchDeg(ctx.getInitialTargetPitchDeg());
      ctx.dismissUnclump();
      helpers.resetDetentBucket();
      finishSoftDismiss();
      return;
    }

    const changed =
      haveLandmarksChanged(draft.landmarks, draft.autoLandmarks) ||
      ctx.getIsMirrored() ||
      ctx.getIsSwappedLr() ||
      pitchChanged;
    if (!changed) return;
    ctx.pushHistory(draft);
    draft.landmarks = resetCalibrationLandmarks(draft.autoLandmarks);
    ctx.setIsMirrored(false);
    ctx.syncDraftFaceForMirror();
    ctx.setIsSwappedLr(false);
    ctx.setSwapHintVisible(false);
    ctx.setTargetPitchDeg(ctx.getInitialTargetPitchDeg());
    ctx.dismissUnclump();
    finishSoftDismiss();
  });

  dom.backBtn.addEventListener("click", () => {
    helpers.flushNameSync(true);
    helpers.resetDragState();
    ctx.hideLoupe();
    ctx.clearNotice();
    cancelCalibrationDraft();
  });

  dom.confirmBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft) return;
    helpers.flushNameSync(true);
    const trackingMode = ctx.getTrackingMode();
    const faceData = ctx.getFaceData();
    const skelCheck = validateCalibrationForMode(draft.landmarks, trackingMode, faceData);
    if (!skelCheck.ok) {
      playErrorThud(true);
      Haptics.tick();
      ctx.showNotice(skelCheck.error, "error");
      return;
    }
    const mirrored = ctx.getIsMirrored();
    const framing = trackingMode === "face" ? "closeup" : ctx.getEffectiveFraming();
    const loadedImg = ctx.getLoadedImg();
    const bakedUrl =
      mirrored && loadedImg
        ? bakeMirroredImageDataUrl(loadedImg, dom.canvas.width, dom.canvas.height)
        : null;
    const isDataUrl = Boolean(bakedUrl && bakedUrl.startsWith("data:image/"));
    const payload = {
      ...draft,
      name: draft.name,
      trackingMode,
      framing,
      framingLabel: FRAMING_LABELS[framing],
      ...(faceData ? { faceData: { ...faceData } } : {}),
      ...(trackingMode === "face" ? { faceGuideStyle: ctx.getFaceGuideStyle() } : {}),
      targetPitchDeg: ctx.getTargetPitchDeg(),
      imageDataUrl: bakedUrl || draft.imageDataUrl,
      ...(isDataUrl && bakedUrl ? { photoUrl: bakedUrl } : {}),
      autoLandmarks: mirrored
        ? mirrorCalibrationLandmarks(draft.autoLandmarks)
        : draft.autoLandmarks
    };
    const res = commitCalibrationDraft(payload, true);
    if (!res.ok) {
      playErrorThud(true);
      Haptics.tick();
      ctx.showNotice(res.error, "error");
      if (res.error.toLowerCase().includes("название")) dom.nameInput.focus();
      return;
    }
    if (trackingMode === "silhouette") {
      updateSettings({ overlayStyle: "ghost", overlayOpacity: ctx.getSilOpacity() });
    } else if (trackingMode === "skeleton") {
      updateSettings({ overlayStyle: ctx.getLayerMode() });
    }
    helpers.resetDragState();
    ctx.hideLoupe();
    ctx.resetEditorSession();
    ctx.clearNotice();
  });
}
