import { FRAMING_LABELS } from "../core/constants.js";
import { t } from "../core/i18n.js";
import { createDefaultOverlayTransform } from "../core/overlayTransformLogic.js";
import { resolvePoseTrackingMode, validateCalibrationForMode } from "../core/trackingModeLogic.js";
import {
  sanitizeFaceGuideStyle,
  sanitizeFaceReferencePose,
  sanitizeTargetPitchDeg
} from "../core/waveBSanitizerHelpers.js";
import { invalidateCutout } from "../services/cutoutCacheService.js";
import {
  saveCalibrationsList,
  saveLastActiveReferenceId,
  validateCalibrationName
} from "../services/storageService.js";
import {
  buildCommittedCalibration,
  cloneReference,
  enrichPoseWithAutoTags
} from "./storeHelpers.js";

/**
 * Фабрика экшенов черновика и сохранённых калибровок.
 * @param {import("../core/types.js").AppState} state
 * @param {() => void} notify
 */
export function createCalibrationActions(state, notify) {
  /** @type {import("../core/types.js").ScreenId} */
  let calibrationReturnScreen = "camera";

  /**
   * @param {import("../core/types.js").PoseReference} ref
   * @returns {void}
   */
  function openCalibrationDraft(ref) {
    if (state.currentScreen !== "calibration") {
      calibrationReturnScreen = state.currentScreen === "camera" ? "camera" : "hub";
    }
    const cloned = cloneReference(ref);
    state.draftCalibration = cloned
      ? enrichPoseWithAutoTags(cloned, { overrideUploadDefault: true })
      : null;
    state.currentScreen = "calibration";
    notify();
  }

  /**
   * Возвращает экран, на который вернёт кнопка «Назад» в Калибровке (`"camera"` или `"hub"`).
   * @returns {"camera" | "hub"}
   */
  function getCalibrationReturnScreen() {
    return calibrationReturnScreen === "camera" ? "camera" : "hub";
  }

  /**
   * Отменяет черновик калибровки без сохранения и возвращает на предыдущий экран.
   * @returns {import("../core/types.js").ScreenId}
   */
  function cancelCalibrationDraft() {
    state.draftCalibration = null;
    const target = getCalibrationReturnScreen();
    state.currentScreen = target;
    notify();
    return target;
  }

  /**
   * Подтверждение и сохранение калибровки (решение 2A: всегда сохраняет в localStorage,
   * делает activeReference и переводит на экран camera).
   * @param {import("../core/types.js").PoseReference} confirmedRef
   * @param {boolean} [saveToLibrary]
   * @returns {{ ok: true, ref: import("../core/types.js").PoseReference } | { ok: false, error: string, code?: string, quotaExceeded?: boolean }}
   */
  function commitCalibrationDraft(confirmedRef, saveToLibrary = true) {
    const lang = state.settings.lang;
    if (confirmedRef.noHumanDetected) {
      return { ok: false, error: t("calib.err.noHuman", lang) };
    }
    const nameCheck = validateCalibrationName(confirmedRef.name, lang);
    if (!nameCheck.ok) {
      return { ok: false, code: nameCheck.code, error: nameCheck.error };
    }

    const trackingMode = resolvePoseTrackingMode(confirmedRef);
    const faceData = sanitizeFaceReferencePose(confirmedRef.faceData);
    const faceGuideStyle =
      trackingMode === "face" || confirmedRef.faceGuideStyle !== undefined
        ? sanitizeFaceGuideStyle(confirmedRef.faceGuideStyle)
        : undefined;
    const targetPitchDeg = sanitizeTargetPitchDeg(confirmedRef.targetPitchDeg);

    const skelCheck = validateCalibrationForMode(
      confirmedRef.landmarks,
      trackingMode,
      faceData,
      false,
      lang
    );
    if (!skelCheck.ok) {
      return { ok: false, error: skelCheck.error };
    }

    const normalizedRef = {
      ...confirmedRef,
      trackingMode,
      ...(trackingMode === "face"
        ? { framing: /** @type {const} */ ("closeup"), framingLabel: FRAMING_LABELS.closeup }
        : {}),
      faceData,
      ...(faceGuideStyle ? { faceGuideStyle } : {}),
      targetPitchDeg
    };

    const clean = buildCommittedCalibration(normalizedRef, nameCheck.name, saveToLibrary);

    if (saveToLibrary) {
      const idx = state.savedCalibrations.findIndex((c) => c.id === clean.id);
      const nextSaved =
        idx >= 0
          ? state.savedCalibrations.map((c, i) => (i === idx ? clean : c))
          : [clean, ...state.savedCalibrations];
      const res = saveCalibrationsList(nextSaved, lang);
      if (!res.ok) {
        return { ok: false, error: res.error, quotaExceeded: res.quotaExceeded };
      }
      state.savedCalibrations = nextSaved;
      if (idx >= 0) invalidateCutout(clean.id);
    }

    state.activeReference = clean;
    state.overlayTransform = createDefaultOverlayTransform();
    state.cameraFaceGuideStyle = null;
    state.draftCalibration = null;
    state.runtime.holdMs = 0;
    state.currentScreen = "camera";
    saveLastActiveReferenceId(clean.id, lang);
    notify();
    return { ok: true, ref: clean };
  }

  /**
   * Удаление сохраненной калибровки с синхронизацией в localStorage.
   * Если удаляется текущий activeReference, переключает его на первый доступный пресет.
   * @param {string} id
   * @returns {{ ok: true } | { ok: false, error: string }}
   */
  function deleteSavedCalibration(id) {
    const lang = state.settings.lang;
    const nextSaved = state.savedCalibrations.filter((c) => c.id !== id);
    if (nextSaved.length === state.savedCalibrations.length) {
      return { ok: true };
    }

    const res = saveCalibrationsList(nextSaved, lang);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }

    state.savedCalibrations = nextSaved;
    invalidateCutout(id);

    if (state.activeReference?.id === id) {
      state.activeReference = cloneReference(state.presets[0] || null);
      state.cameraFaceGuideStyle = null;
      state.runtime.holdMs = 0;
      saveLastActiveReferenceId(state.activeReference?.id || null, lang);
    }

    notify();
    return { ok: true };
  }

  /**
   * Переименование сохраненной калибровки с валидацией и синхронизацией в localStorage.
   * @param {string} id
   * @param {string} rawName
   * @returns {{ ok: true, name: string } | { ok: false, error: string, code?: string }}
   */
  function renameSavedCalibration(id, rawName) {
    const lang = state.settings.lang;
    const validation = validateCalibrationName(rawName, lang);
    if (!validation.ok) {
      return { ok: false, code: validation.code, error: validation.error };
    }

    const existing = state.savedCalibrations.find((c) => c.id === id);
    if (!existing) {
      return { ok: false, error: t("calib.err.notFound", lang) };
    }

    if (existing.name === validation.name) {
      return { ok: true, name: validation.name };
    }

    const nextSaved = state.savedCalibrations.map((c) =>
      c.id === id ? { ...c, name: validation.name } : c
    );
    const res = saveCalibrationsList(nextSaved, lang);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }

    state.savedCalibrations = nextSaved;
    if (state.activeReference?.id === id) {
      state.activeReference = {
        ...state.activeReference,
        name: validation.name
      };
    }

    notify();
    return { ok: true, name: validation.name };
  }

  return {
    openCalibrationDraft,
    getCalibrationReturnScreen,
    cancelCalibrationDraft,
    commitCalibrationDraft,
    deleteSavedCalibration,
    renameSavedCalibration
  };
}
