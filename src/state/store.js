import { validateCalibrationSkeleton } from "../core/calibrationLogic.js";
import {
  appendShotWithLruLimit,
  removeShotAndResolveSelection,
  resolveSelectedShot
} from "../core/galleryLogic.js";
import { parseImportedPosesJson } from "../core/poseTransferLogic.js";
import { mergeSettingsPatch } from "../core/settingsLogic.js";
import { revokeShotObjectUrl, revokeShotsObjectUrls } from "../services/shotMediaService.js";
import {
  saveCalibrationsList,
  saveLastActiveReferenceId,
  saveSettings,
  validateCalibrationName
} from "../services/storageService.js";
import {
  buildCommittedCalibration,
  cloneReference,
  createInitialState,
  mergeImportedPoses
} from "./storeHelpers.js";
import { createPoseCatalogActions } from "./poseCatalogActions.js";

/** @type {Set<(state: import("../core/types.js").AppState) => void>} */
const listeners = new Set();

/** @type {import("../core/types.js").ScreenId} */
let calibrationReturnScreen = "camera";

/** @type {import("../core/types.js").AppState} */
const state = createInitialState();

function notify() {
  for (const fn of listeners) fn(state);
}

/**
 * @returns {import("../core/types.js").AppState}
 */
export function getState() {
  return state;
}

/**
 * @param {(state: import("../core/types.js").AppState) => void} listener
 * @returns {() => void}
 */
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * @param {import("../core/types.js").ScreenId} screen
 * @returns {void}
 */
export function navigateTo(screen) {
  state.currentScreen = screen;
  notify();
}

/**
 * @param {import("../core/types.js").PresetCategory} filter
 * @returns {void}
 */
export function setActiveFilter(filter) {
  state.activeFilter = filter;
  notify();
}

/**
 * @param {import("../core/types.js").PoseReference} ref
 * @returns {void}
 */
export function setActiveReference(ref) {
  state.activeReference = cloneReference(ref);
  state.runtime.holdMs = 0;
  saveLastActiveReferenceId(state.activeReference?.id || null);
  notify();
}

/**
 * @param {import("../core/types.js").PoseReference} ref
 * @returns {void}
 */
export function openCalibrationDraft(ref) {
  if (state.currentScreen !== "calibration") {
    calibrationReturnScreen = state.currentScreen === "camera" ? "camera" : "hub";
  }
  state.draftCalibration = cloneReference(ref);
  state.currentScreen = "calibration";
  notify();
}

/**
 * Отменяет черновик калибровки без сохранения и возвращает на предыдущий экран.
 * @returns {import("../core/types.js").ScreenId}
 */
export function cancelCalibrationDraft() {
  state.draftCalibration = null;
  const target = calibrationReturnScreen === "camera" ? "camera" : "hub";
  state.currentScreen = target;
  notify();
  return target;
}

/**
 * Подтверждение и сохранение калибровки (решение 2A: всегда сохраняет в localStorage,
 * делает activeReference и переводит на экран camera).
 * @param {import("../core/types.js").PoseReference} confirmedRef
 * @param {boolean} [saveToLibrary]
 * @returns {{ ok: true, ref: import("../core/types.js").PoseReference } | { ok: false, error: string, quotaExceeded?: boolean }}
 */
export function commitCalibrationDraft(confirmedRef, saveToLibrary = true) {
  const nameCheck = validateCalibrationName(confirmedRef.name);
  if (!nameCheck.ok) {
    return { ok: false, error: nameCheck.error };
  }

  const skelCheck = validateCalibrationSkeleton(confirmedRef.landmarks);
  if (!skelCheck.ok) {
    return { ok: false, error: skelCheck.error };
  }

  const clean = buildCommittedCalibration(confirmedRef, nameCheck.name, saveToLibrary);

  if (saveToLibrary) {
    const idx = state.savedCalibrations.findIndex((c) => c.id === clean.id);
    const nextSaved =
      idx >= 0
        ? state.savedCalibrations.map((c, i) => (i === idx ? clean : c))
        : [clean, ...state.savedCalibrations];
    const res = saveCalibrationsList(nextSaved);
    if (!res.ok) {
      return { ok: false, error: res.error, quotaExceeded: res.quotaExceeded };
    }
    state.savedCalibrations = nextSaved;
  }

  state.activeReference = clean;
  state.draftCalibration = null;
  state.runtime.holdMs = 0;
  state.currentScreen = "camera";
  saveLastActiveReferenceId(clean.id);
  notify();
  return { ok: true, ref: clean };
}

/**
 * Удаление сохраненной калибровки с синхронизацией в localStorage.
 * Если удаляется текущий activeReference, переключает его на первый доступный пресет.
 * @param {string} id
 * @returns {{ ok: true } | { ok: false, error: string }}
 */
export function deleteSavedCalibration(id) {
  const nextSaved = state.savedCalibrations.filter((c) => c.id !== id);
  if (nextSaved.length === state.savedCalibrations.length) {
    return { ok: true };
  }

  const res = saveCalibrationsList(nextSaved);
  if (!res.ok) {
    return { ok: false, error: res.error };
  }

  state.savedCalibrations = nextSaved;

  if (state.activeReference?.id === id) {
    state.activeReference = cloneReference(state.presets[0] || null);
    state.runtime.holdMs = 0;
    saveLastActiveReferenceId(state.activeReference?.id || null);
  }

  notify();
  return { ok: true };
}

/**
 * Переименование сохраненной калибровки с валидацией и синхронизацией в localStorage.
 * @param {string} id
 * @param {string} rawName
 * @returns {{ ok: true, name: string } | { ok: false, error: string }}
 */
export function renameSavedCalibration(id, rawName) {
  const validation = validateCalibrationName(rawName);
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }

  const existing = state.savedCalibrations.find((c) => c.id === id);
  if (!existing) {
    return { ok: false, error: "Калибровка не найдена." };
  }

  if (existing.name === validation.name) {
    return { ok: true, name: validation.name };
  }

  const nextSaved = state.savedCalibrations.map((c) =>
    c.id === id ? { ...c, name: validation.name } : c
  );
  const res = saveCalibrationsList(nextSaved);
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

/**
 * @param {Partial<import("../core/types.js").AppSettings>} patch
 * @returns {void}
 */
export function updateSettings(patch) {
  state.settings = mergeSettingsPatch(state.settings, patch);
  saveSettings(state.settings);
  notify();
}

/**
 * Импорт коллекции поз из JSON ("Pozy" / "PoseMatch") с сохранением пользовательских поз.
 * @param {string} rawJson
 * @returns {{ ok: true, importedCount: number } | { ok: false, error: string }}
 */
export function importPosesCollection(rawJson) {
  const catalog = [...state.presets, ...state.savedCalibrations];
  const parsed = parseImportedPosesJson(rawJson, catalog);
  if (!parsed) {
    return { ok: false, error: "Не удалось прочитать коллекцию." };
  }
  const { nextPresets, nextSaved } = mergeImportedPoses(
    state.presets,
    state.savedCalibrations,
    parsed.poses
  );
  if (nextSaved.length > 0) {
    const res = saveCalibrationsList(nextSaved);
    if (!res.ok) return { ok: false, error: res.error };
  }
  state.presets = nextPresets;
  state.savedCalibrations = nextSaved;
  notify();
  return { ok: true, importedCount: parsed.importedCount };
}

/**
 * @param {Partial<import("../core/types.js").RuntimeStatus>} patch
 * @returns {void}
 */
export function updateRuntime(patch) {
  state.runtime = { ...state.runtime, ...patch };
  notify();
}

/**
 * Сброс эфемерного состояния камеры при паузе/выходе с экрана съемки.
 * @returns {void}
 */
export function resetCameraRuntime() {
  state.runtime = {
    ...state.runtime,
    cameraReady: false,
    isRecordingPose: false,
    countdownSec: 0,
    holdMs: 0,
    shutterCooldownMs: 0
  };
  notify();
}

/**
 * Добавляет снимок в ленту с соблюдением LRU-лимита и освобождением ObjectURL вытесненных кадров.
 * @param {import("../core/types.js").CapturedShot} shot
 * @returns {void}
 */
export function addCapturedShot(shot) {
  const { shots, evicted } = appendShotWithLruLimit(state.shots, shot);
  state.shots = shots;
  state.selectedShotId = shot.id;
  notify();
  revokeShotsObjectUrls(evicted);
}

/** @param {string | null} shotId */
export function selectShot(shotId) {
  const resolved = resolveSelectedShot(state.shots, shotId);
  state.selectedShotId = resolved ? resolved.id : null;
  notify();
}

/**
 * Удаление дубля из ленты сессии с освобождением ObjectURL и выбором соседнего снимка.
 * @param {string} shotId
 * @returns {boolean} true, если снимок был найден и удален
 */
export function deleteShot(shotId) {
  const res = removeShotAndResolveSelection(state.shots, shotId, state.selectedShotId);
  if (!res.removed) return false;
  state.shots = res.shots;
  state.selectedShotId = res.selectedShotId;
  notify();
  revokeShotObjectUrl(res.removedShot);
  return true;
}

/**
 * Полная очистка всех снимков сессии с освобождением всех связанных ObjectURL.
 * @returns {number} количество удаленных кадров
 */
export function clearShots() {
  if (state.shots.length === 0) {
    state.selectedShotId = null;
    return 0;
  }
  const removed = state.shots;
  state.shots = [];
  state.selectedShotId = null;
  notify();
  revokeShotsObjectUrls(removed);
  return removed.length;
}

/** @param {boolean} show */
export function setShowSkeletonOverlay(show) {
  state.showSkeletonOverlay = show;
  notify();
}

export const {
  setHubFilter,
  setHubFavOnly,
  togglePoseFavorite,
  setSeriesMode,
  toggleSeriesPose,
  clearSeriesSelection,
  startPoseQueue,
  setPoseQueueIndex,
  clearPoseQueue,
  renameCustomPose,
  deleteCustomPose
} = createPoseCatalogActions(state, notify);
