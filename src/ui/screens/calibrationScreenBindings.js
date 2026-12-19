import {
  getRestorableJointIndicesForFraming,
  haveLandmarksChanged
} from "../../core/calibrationFramingLogic.js";
import {
  mirrorCalibrationLandmarks,
  moveJoint,
  resetCalibrationLandmarks,
  setJointVisibility
} from "../../core/calibrationLogic.js";
import {
  CALIBRATION_FRAMING_SELECTOR_OPTIONS,
  createCalibrationSnapshot
} from "../../core/calibrationLoupeLogic.js";
import { FRAMING_LABELS } from "../../core/constants.js";
import {
  DEFAULT_SILHOUETTE_OPACITY,
  validateCalibrationForMode
} from "../../core/trackingModeLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import {
  cancelCalibrationDraft,
  commitCalibrationDraft,
  updateSettings
} from "../../state/store.js";
import { CALIBRATION_LAYER_MODES } from "./calibrationDomBuilder.js";
import { CALIBRATION_TRACKING_MODES } from "./calibrationModeDom.js";
import { createCalibrationNameSync } from "./calibrationNameSync.js";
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
 * @property {() => import("../../core/types.js").TrackingMode} getTrackingMode
 * @property {(next: import("../../core/types.js").TrackingMode) => void} setTrackingMode
 * @property {() => number} getSilOpacity
 * @property {(next: number) => void} setSilOpacity
 * @property {() => void} ensureCutoutLoaded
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
 * Подключает жесты холста, режимы `Скелет | Силуэт`, слои, тулбар, кадрирование, QR и сохранение.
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
    isDisabled: () => ctx.getTrackingMode() === "silhouette",
    onDragStart: () => {
      const draft = ctx.getDraft();
      pendingDragSnapshot = draft
        ? createCalibrationSnapshot(draft.landmarks, ctx.getIsMirrored())
        : null;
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
    if (nextMode === "silhouette") {
      pendingDragSnapshot = null;
      gestures.reset();
      ctx.hideLoupe();
    }
    ctx.ensureCutoutLoaded();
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

  dom.modeUi.sparseSwitchBtn.addEventListener("click", () => {
    switchTrackingMode("silhouette");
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
      if (ctx.getTrackingMode() === "silhouette" || ctx.getCurrentFraming() === opt.key) return;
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
      ctx.ensureCutoutLoaded();
      AudioFX.tabClick(1.04);
      Haptics.tick();
      ctx.updateLayerUi();
      ctx.draw();
    });
  }

  dom.qrBtn.addEventListener("click", () => {
    if (dom.qrBtn.disabled || ctx.getTrackingMode() === "silhouette") return;
    const draft = ctx.getDraft();
    if (!draft?.id) return;
    flushNameSync(true);
    AudioFX.playTick();
    Haptics.tick();
    ctx.onOpenShareQr?.(draft.id);
  });

  dom.hiddenChipsEl.addEventListener("click", (e) => {
    const chip = /** @type {HTMLElement | null} */ (e.target)?.closest("[data-joint-index]");
    const draft = ctx.getDraft();
    if (!chip || !draft || ctx.getTrackingMode() === "silhouette") return;
    const snap = createCalibrationSnapshot(draft.landmarks, ctx.getIsMirrored());
    const idx = Number(/** @type {HTMLElement} */ (chip).dataset.jointIndex);
    if (setJointVisibility(draft.landmarks, idx, true)) {
      if (haveLandmarksChanged(snap.landmarks, draft.landmarks)) {
        ctx.commitHistorySnapshot(snap);
      }
      ctx.clearNotice();
      ctx.draw();
    }
  });

  dom.restoreAllBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft || ctx.getTrackingMode() === "silhouette") return;
    const indices = getRestorableJointIndicesForFraming(draft.landmarks, ctx.getEffectiveFraming());
    if (indices.length === 0) return;
    ctx.pushHistory(draft);
    for (const idx of indices) {
      setJointVisibility(draft.landmarks, idx, true);
    }
    ctx.clearNotice();
    ctx.draw();
  });

  const finishSoftDismiss = () => {
    ctx.clearNotice();
    AudioFX.softDismiss();
    Haptics.tick();
    ctx.draw();
  };

  dom.undoBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft || !ctx.hasHistory() || ctx.getTrackingMode() === "silhouette") return;
    const entry = ctx.popHistory();
    if (entry) {
      draft.landmarks = entry.landmarks;
      ctx.setIsMirrored(entry.isMirrored);
    }
    finishSoftDismiss();
  });

  dom.mirrorBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft) return;
    if (ctx.getTrackingMode() !== "silhouette") ctx.pushHistory(draft);
    ctx.setIsMirrored(!ctx.getIsMirrored());
    draft.landmarks = mirrorCalibrationLandmarks(draft.landmarks);
    ctx.finishToolEdit(1);
  });

  dom.resetBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft) return;
    if (ctx.getTrackingMode() === "silhouette") {
      if (!ctx.getIsMirrored() && ctx.getSilOpacity() === DEFAULT_SILHOUETTE_OPACITY) return;
      if (ctx.getIsMirrored()) draft.landmarks = mirrorCalibrationLandmarks(draft.landmarks);
      ctx.setIsMirrored(false);
      ctx.setSilOpacity(DEFAULT_SILHOUETTE_OPACITY);
      lastDetentBucket = Math.round(DEFAULT_SILHOUETTE_OPACITY / 5);
      finishSoftDismiss();
      return;
    }
    if (!haveLandmarksChanged(draft.landmarks, draft.autoLandmarks) && !ctx.getIsMirrored()) return;
    ctx.pushHistory(draft);
    draft.landmarks = resetCalibrationLandmarks(draft.autoLandmarks);
    ctx.setIsMirrored(false);
    finishSoftDismiss();
  });

  dom.backBtn.addEventListener("click", () => {
    flushNameSync(true);
    pendingDragSnapshot = null;
    gestures.reset();
    ctx.hideLoupe();
    ctx.clearNotice();
    cancelCalibrationDraft();
  });

  dom.confirmBtn.addEventListener("click", () => {
    const draft = ctx.getDraft();
    if (!draft) return;
    flushNameSync(true);
    const trackingMode = ctx.getTrackingMode();
    const skelCheck = validateCalibrationForMode(draft.landmarks, trackingMode);
    if (!skelCheck.ok) {
      ctx.showNotice(skelCheck.error, "error");
      return;
    }
    const mirrored = ctx.getIsMirrored();
    const framing = ctx.getEffectiveFraming();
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
      imageDataUrl: bakedUrl || draft.imageDataUrl,
      ...(isDataUrl && bakedUrl ? { photoUrl: bakedUrl } : {}),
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
    if (trackingMode === "silhouette") {
      updateSettings({ overlayStyle: "ghost", overlayOpacity: ctx.getSilOpacity() });
    } else {
      updateSettings({ overlayStyle: ctx.getLayerMode() });
    }
    pendingDragSnapshot = null;
    gestures.reset();
    ctx.hideLoupe();
    ctx.resetEditorSession();
    ctx.clearNotice();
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
