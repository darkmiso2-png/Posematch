import {
  mirrorCalibrationLandmarks,
  moveJoint,
  resetCalibrationLandmarks,
  restoreAllJoints,
  setJointVisibility,
  validateCalibrationSkeleton
} from "../../core/calibrationLogic.js";
import { CALIBRATION_FRAMING_SELECTOR_OPTIONS } from "../../core/calibrationLoupeLogic.js";
import { FRAMING_LABELS } from "../../core/constants.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { cancelCalibrationDraft, commitCalibrationDraft } from "../../state/store.js";
import { CALIBRATION_LAYER_MODES } from "./calibrationDomBuilder.js";
import {
  bakeMirroredImageDataUrl,
  bindCalibrationCanvasGestures
} from "./calibrationViewHelpers.js";

/**
 * @typedef {Object} CalibrationBindingsContext
 * @property {import("./calibrationDomBuilder.js").CalibrationDomRefs} dom
 * @property {() => import("../../core/types.js").PoseReference | null} getDraft
 * @property {() => boolean} getIsMirrored
 * @property {(next: boolean) => void} setIsMirrored
 * @property {() => import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection} getCurrentFraming
 * @property {(next: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection) => void} setCurrentFraming
 * @property {() => import("../../core/types.js").PoseFraming} getEffectiveFraming
 * @property {() => import("./calibrationSilhouetteHelper.js").CalibrationLayerMode} getLayerMode
 * @property {(next: import("./calibrationSilhouetteHelper.js").CalibrationLayerMode) => void} setLayerMode
 * @property {() => HTMLImageElement | null} getLoadedImg
 * @property {() => boolean} hasHistory
 * @property {(draft: import("../../core/types.js").PoseReference) => void} pushHistory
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
 * Подключает жесты холста, слои, тулбар, кадрирование, QR и сохранение на экране Калибровки.
 * @param {CalibrationBindingsContext} ctx
 * @returns {{ reset: () => void, getDraggedJointIndex: () => number }}
 */
export function bindCalibrationScreenEvents(ctx) {
  const { dom } = ctx;

  const gestures = bindCalibrationCanvasGestures(dom.canvas, {
    getLandmarks: () => ctx.getDraft()?.landmarks || null,
    onDragStart: () => {
      const draft = ctx.getDraft();
      if (draft) ctx.pushHistory(draft);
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
      ctx.hideLoupe();
      ctx.draw();
    },
    onSingleTap: ctx.draw,
    onToggleJoint: ctx.toggleJoint,
    onRedraw: ctx.draw
  });

  for (const opt of CALIBRATION_FRAMING_SELECTOR_OPTIONS) {
    dom.framingButtons[opt.key]?.addEventListener("click", () => {
      if (ctx.getCurrentFraming() === opt.key) return;
      ctx.setCurrentFraming(opt.key);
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
      AudioFX.tabClick();
      Haptics.tick();
      ctx.updateLayerUi();
      ctx.draw();
    });
  }

  dom.qrBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft?.id) return;
    AudioFX.playTick();
    Haptics.tick();
    ctx.onOpenShareQr?.(draft.id);
  });

  dom.hiddenChipsEl.addEventListener("click", (e) => {
    const chip = /** @type {HTMLElement | null} */ (e.target)?.closest("[data-joint-index]");
    const draft = ctx.getDraft();
    if (!chip || !draft) return;
    ctx.pushHistory(draft);
    if (
      setJointVisibility(
        draft.landmarks,
        Number(/** @type {HTMLElement} */ (chip).dataset.jointIndex),
        true
      )
    ) {
      ctx.clearNotice();
      ctx.draw();
    }
  });

  dom.restoreAllBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft) return;
    ctx.pushHistory(draft);
    restoreAllJoints(draft.landmarks);
    ctx.clearNotice();
    ctx.draw();
  });

  dom.undoBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft || !ctx.hasHistory()) return;
    const entry = ctx.popHistory();
    if (entry) {
      draft.landmarks = entry.landmarks;
      ctx.setIsMirrored(entry.isMirrored);
    }
    ctx.finishToolEdit(0.95);
  });

  dom.mirrorBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft) return;
    ctx.pushHistory(draft);
    ctx.setIsMirrored(!ctx.getIsMirrored());
    draft.landmarks = mirrorCalibrationLandmarks(draft.landmarks);
    ctx.finishToolEdit(1);
  });

  dom.resetBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft) return;
    ctx.pushHistory(draft);
    draft.landmarks = resetCalibrationLandmarks(draft.autoLandmarks);
    ctx.setIsMirrored(false);
    ctx.finishToolEdit(0.9);
  });

  dom.backBtn.addEventListener("click", () => {
    gestures.reset();
    ctx.hideLoupe();
    ctx.clearNotice();
    cancelCalibrationDraft();
  });

  dom.confirmBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft) return;
    const skelCheck = validateCalibrationSkeleton(draft.landmarks);
    if (!skelCheck.ok) {
      ctx.showNotice(skelCheck.error, "error");
      return;
    }
    const mirrored = ctx.getIsMirrored();
    const framing = ctx.getEffectiveFraming();
    const loadedImg = ctx.getLoadedImg();
    const payload = {
      ...draft,
      name: dom.nameInput.value,
      framing,
      framingLabel: FRAMING_LABELS[framing],
      imageDataUrl:
        mirrored && loadedImg
          ? bakeMirroredImageDataUrl(loadedImg, dom.canvas.width, dom.canvas.height)
          : draft.imageDataUrl,
      autoLandmarks: mirrored
        ? mirrorCalibrationLandmarks(draft.autoLandmarks)
        : draft.autoLandmarks
    };
    const res = commitCalibrationDraft(payload, true);
    if (!res.ok) {
      ctx.showNotice(res.error, "error");
      if (res.error.toLowerCase().includes("название")) dom.nameInput.focus();
      return;
    }
    gestures.reset();
    ctx.hideLoupe();
    ctx.resetEditorSession();
    ctx.clearNotice();
  });

  return gestures;
}
