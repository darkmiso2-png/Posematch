import {
  getRestorableJointIndicesForFraming,
  haveLandmarksChanged
} from "../../core/calibrationFramingLogic.js";
import {
  mirrorCalibrationLandmarks,
  moveJoint,
  resetCalibrationLandmarks,
  setJointVisibility,
  validateCalibrationSkeleton
} from "../../core/calibrationLogic.js";
import {
  CALIBRATION_FRAMING_SELECTOR_OPTIONS,
  createCalibrationSnapshot
} from "../../core/calibrationLoupeLogic.js";
import { FRAMING_LABELS } from "../../core/constants.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import {
  cancelCalibrationDraft,
  commitCalibrationDraft,
  getState,
  renameSavedCalibration,
  updateSettings
} from "../../state/store.js";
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
 * Подключает жесты холста, слои, тулбар, кадрирование, QR и сохранение на экране Калибровки.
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
  let lastValidName = "Моя поза";
  /** @type {ReturnType<typeof setTimeout> | null} */
  let nameSaveTimer = null;
  let pendingSaveDraftId = "";
  let pendingSaveName = "";

  function clearNameSaveTimer() {
    if (nameSaveTimer !== null) clearTimeout(nameSaveTimer);
    nameSaveTimer = null;
    pendingSaveDraftId = pendingSaveName = "";
  }

  /** @param {string} id @param {string} name */
  function persistSavedName(id, name) {
    const saved = id && name ? getState().savedCalibrations.find((c) => c.id === id) : null;
    if (saved && saved.name !== name) renameSavedCalibration(id, name);
  }

  function flushPendingNameTimer() {
    if (nameSaveTimer === null) return;
    const [id, name] = [pendingSaveDraftId, pendingSaveName];
    clearNameSaveTimer();
    persistSavedName(id, name);
  }

  /** @param {import("../../core/types.js").PoseReference | null | undefined} draft */
  function initNameState(draft) {
    flushPendingNameTimer();
    lastValidName = draft?.name?.trim() || "Моя поза";
  }

  /** @param {boolean} [restoreEmptyInput] */
  function flushNameSync(restoreEmptyInput = true) {
    const draft = ctx.getDraft();
    if (!draft) return flushPendingNameTimer();
    clearNameSaveTimer();
    const trimmed = dom.nameInput.value.trim();
    const nextName = trimmed || lastValidName || draft.name?.trim() || "Моя поза";
    lastValidName = draft.name = dom.titleEl.textContent = nextName;
    if (!trimmed && restoreEmptyInput) dom.nameInput.value = nextName;
    persistSavedName(draft.id, nextName);
  }

  const gestures = bindCalibrationCanvasGestures(dom.canvas, {
    getLandmarks: () => ctx.getDraft()?.landmarks || null,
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

  dom.nameInput.addEventListener("input", () => {
    const draft = ctx.getDraft();
    if (!draft) return;
    const trimmed = dom.nameInput.value.trim();
    clearNameSaveTimer();
    if (!trimmed) {
      draft.name = dom.titleEl.textContent = lastValidName || draft.name?.trim() || "Моя поза";
      return;
    }
    lastValidName = draft.name = dom.titleEl.textContent = trimmed;
    if (getState().savedCalibrations.some((c) => c.id === draft.id)) {
      pendingSaveDraftId = draft.id;
      pendingSaveName = trimmed;
      nameSaveTimer = setTimeout(() => {
        clearNameSaveTimer();
        const latest = ctx.getDraft();
        if (latest && latest.id === draft.id && latest.name.trim()) {
          renameSavedCalibration(latest.id, latest.name);
        }
      }, 250);
    }
  });

  dom.nameInput.addEventListener("blur", () => flushNameSync(true));
  dom.nameInput.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    flushNameSync(true);
    dom.nameInput.blur?.();
  });

  dom.qrBtn.addEventListener("click", () => {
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
    if (!chip || !draft) return;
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
    if (!draft) return;
    const indices = getRestorableJointIndicesForFraming(draft.landmarks, ctx.getEffectiveFraming());
    if (indices.length === 0) return;
    ctx.pushHistory(draft);
    for (const idx of indices) {
      setJointVisibility(draft.landmarks, idx, true);
    }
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
    if (!haveLandmarksChanged(draft.landmarks, draft.autoLandmarks) && !ctx.getIsMirrored()) {
      return;
    }
    ctx.pushHistory(draft);
    draft.landmarks = resetCalibrationLandmarks(draft.autoLandmarks);
    ctx.setIsMirrored(false);
    ctx.finishToolEdit(0.9);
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
      name: draft.name,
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
    updateSettings({ overlayStyle: ctx.getLayerMode() });
    pendingDragSnapshot = null;
    gestures.reset();
    ctx.hideLoupe();
    ctx.resetEditorSession();
    ctx.clearNotice();
  });

  return {
    reset: (nextDraft = null) => {
      pendingDragSnapshot = null;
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
