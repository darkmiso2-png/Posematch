import {
  createDefaultOverlayTransform,
  normalizeOverlayTransform
} from "../core/overlayTransformLogic.js";
import { findPoseById } from "../core/poseCatalogLogic.js";
import { parseImportedPosesJson } from "../core/poseTransferLogic.js";
import { mergeSettingsPatch } from "../core/settingsLogic.js";
import {
  saveCalibrationsList,
  saveLastActiveReferenceId,
  saveSettings
} from "../services/storageService.js";
import { createCalibrationActions } from "./calibrationActions.js";
import { createMyPacksActions } from "./myPacksActions.js";
import { createPoseCatalogActions } from "./poseCatalogActions.js";
import { createShotActions } from "./shotActions.js";
import { cloneReference, createInitialState, mergeImportedPoses } from "./storeHelpers.js";

/** @type {Set<(state: import("../core/types.js").AppState) => void>} */
const listeners = new Set();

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
 * @param {import("../core/types.js").PoseReference} ref
 * @returns {void}
 */
export function setActiveReference(ref) {
  state.activeReference = cloneReference(ref);
  state.overlayTransform = createDefaultOverlayTransform();
  state.runtime.holdMs = 0;
  saveLastActiveReferenceId(state.activeReference?.id || null);
  notify();
}

/**
 * Сбрасывает активную позу и очередь серий, переводя Камеру в свободную съёмку.
 * @returns {void}
 */
export function clearActivePose() {
  state.activeReference = null;
  state.poseQueue = [];
  state.poseQueueIndex = 0;
  state.overlayTransform = createDefaultOverlayTransform();
  state.runtime.holdMs = 0;
  saveLastActiveReferenceId(null);
  notify();
}

/**
 * Обновляет эфемерную подгонку оверлея (Move / Scale / Flip).
 * @param {Partial<import("../core/types.js").OverlayTransform>} patch
 * @returns {void}
 */
export function setOverlayTransform(patch) {
  state.overlayTransform = normalizeOverlayTransform(patch, state.overlayTransform);
  notify();
}

/**
 * Сбрасывает эфемерную подгонку оверлея к значениям по умолчанию.
 * @returns {void}
 */
export function resetOverlayTransform() {
  state.overlayTransform = createDefaultOverlayTransform();
  notify();
}

export const {
  openCalibrationDraft,
  cancelCalibrationDraft,
  commitCalibrationDraft,
  deleteSavedCalibration,
  renameSavedCalibration
} = createCalibrationActions(state, notify);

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

export const { addCapturedShot, selectShot, deleteShot, clearShots, setShowSkeletonOverlay } =
  createShotActions(state, notify);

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
  deleteCustomPose,
  importSharedPose
} = createPoseCatalogActions(state, notify);

export const { addIdeaPack, addCustomUserPack, removeUserPack } = createMyPacksActions(
  state,
  notify
);

/**
 * Поиск позы по ID в текущем состоянии AppState (`poses → myPacks → IDEA_PACKS → draft → DEMO_REFERENCE_POSES`).
 * @param {string | null | undefined} id
 * @returns {import("../core/types.js").PoseReference | null}
 */
export function findPoseByIdInState(id) {
  return findPoseById(id, {
    savedCalibrations: state.savedCalibrations,
    presets: state.presets,
    myPacks: state.myPacks,
    customPhotoPose: state.draftCalibration
  });
}
