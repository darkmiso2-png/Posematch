import { countActiveSegments, mirrorCalibrationLandmarks } from "../../core/calibrationLogic.js";
import { FRAMING_LABELS } from "../../core/constants.js";
import { isDraftNoHumanBlocked, validateCalibrationForMode } from "../../core/trackingModeLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { playErrorThud } from "../../services/audioFxV13.js";
import { Haptics } from "../../services/hapticsService.js";
import {
  cancelCalibrationDraft,
  commitCalibrationDraft,
  getState,
  updateSettings
} from "../../state/store.js";
import { bakeMirroredImageDataUrl } from "./calibrationViewHelpers.js";

/**
 * Привязывает кнопки `QR-поза`, `Назад` и `Снимать эту позу` (`pre-extract` из `calibrationToolBindings.js`).
 * @param {import("./calibrationScreenBindings.js").CalibrationBindingsContext} ctx
 * @param {{
 *   nameCtrl: ReturnType<import("./calibrationNameSync.js").createCalibrationNameSync>,
 *   resetDragState: () => void,
 *   syncDraftFraming: (draft: import("../../core/types.js").PoseReference) => void
 * }} helpers
 */
export function bindCalibrationSaveBindings(ctx, helpers) {
  const { dom } = ctx;
  const { nameCtrl } = helpers;

  dom.qrBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft) return;
    const mode = ctx.getTrackingMode();
    const blockKey = isDraftNoHumanBlocked(draft)
      ? "qr_locked_nohuman"
      : mode !== "skeleton"
        ? "qr_locked_mode"
        : countActiveSegments(draft.landmarks) < 2
          ? "qr_locked_sparse"
          : null;
    if (blockKey) {
      ctx.explainMentor(blockKey, { wink: blockKey !== "qr_locked_nohuman", playSound: true });
      Haptics.tick();
      return;
    }
    if (!draft.id || nameCtrl.hasPendingError()) return;
    if (!nameCtrl.commitEdit().ok) return;
    draft.trackingMode = mode;
    helpers.syncDraftFraming(draft);
    AudioFX.playTick();
    Haptics.tick();
    ctx.onOpenShareQr?.(draft.id);
  });

  dom.backBtn.addEventListener("click", () => {
    nameCtrl.cancelEdit({ restoreFocus: false });
    nameCtrl.clearPendingError();
    helpers.resetDragState();
    ctx.hideLoupe();
    ctx.clearNotice();
    cancelCalibrationDraft();
  });

  dom.confirmBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft || nameCtrl.hasPendingError()) return;
    if (!nameCtrl.commitEdit({ allowEmptyRestore: false }).ok) return;
    const trackingMode = ctx.getTrackingMode();
    const faceData = ctx.getFaceData();
    const skelCheck = validateCalibrationForMode(
      draft.landmarks,
      trackingMode,
      faceData,
      isDraftNoHumanBlocked(draft),
      getState().settings.lang
    );
    if (!skelCheck.ok) {
      playErrorThud(true);
      Haptics.tick();
      return ctx.showNotice(skelCheck.error, "error");
    }
    const mirrored = ctx.getIsMirrored();
    const framing = trackingMode === "face" ? "closeup" : ctx.getEffectiveFraming();
    const loadedImg = ctx.getLoadedImg();
    const bakedUrl =
      mirrored && loadedImg
        ? bakeMirroredImageDataUrl(loadedImg, dom.canvas.width, dom.canvas.height)
        : null;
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
      ...(bakedUrl?.startsWith("data:image/") ? { photoUrl: bakedUrl } : {}),
      autoLandmarks: mirrored
        ? mirrorCalibrationLandmarks(draft.autoLandmarks)
        : draft.autoLandmarks
    };
    const res = commitCalibrationDraft(payload, true);
    if (!res.ok) {
      playErrorThud(true);
      Haptics.tick();
      ctx.showNotice(res.error, "error");
      if (res.code === "empty_name") nameCtrl.openEdit({ preserveValue: true });
      return;
    }
    if (trackingMode === "silhouette") {
      updateSettings({ overlayStyle: "ghost", overlayOpacity: ctx.getSilOpacity() });
    }
    helpers.resetDragState();
    ctx.hideLoupe();
    ctx.resetEditorSession();
    ctx.clearNotice();
  });
}
