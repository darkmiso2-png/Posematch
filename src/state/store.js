import { t } from "../core/i18n.js";
import {
  createDefaultOverlayTransform,
  normalizeOverlayTransform
} from "../core/overlayTransformLogic.js";
import { findPoseById } from "../core/poseCatalogLogic.js";
import { parseImportedPosesJsonWithReason } from "../core/poseTransferLogic.js";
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
import {
  cloneReference,
  createInitialState,
  enrichPoseWithAutoTags,
  mergeImportedPoses
} from "./storeHelpers.js";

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
  state.poseQueue = [];
  state.poseQueueIndex = 0;
  state.overlayTransform = createDefaultOverlayTransform();
  state.cameraFaceGuideStyle = null;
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
  state.cameraFaceGuideStyle = null;
  state.runtime.holdMs = 0;
  saveLastActiveReferenceId(null);
  notify();
}

/**
 * Задаёт эфемерный стиль портретной направляющей в Камере ("oval" | "axes" | null).
 * Сбрасывается в null при смене активной позы.
 * @param {import("../core/faceTypes.js").FaceGuideStyle | null} style
 * @returns {void}
 */
export function setCameraFaceGuideStyle(style) {
  state.cameraFaceGuideStyle = style === "oval" || style === "axes" ? style : null;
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
  getCalibrationReturnScreen,
  cancelCalibrationDraft,
  commitCalibrationDraft,
  deleteSavedCalibration,
  renameSavedCalibration
} = createCalibrationActions(state, notify);

/**
 * @param {Partial<import("../core/types.js").AppSettings>} patch
 * @returns {import("../services/storageService.js").StorageWriteResult}
 */
export function updateSettings(patch) {
  const nextSettings = mergeSettingsPatch(state.settings, patch);
  const res = saveSettings(nextSettings, state.settings.lang);
  if (!res.ok && res.quotaExceeded) {
    notify();
    return res;
  }
  state.settings = nextSettings;
  notify();
  return res;
}

/**
 * Импорт коллекции поз из JSON ("Pozy" / "PoseMatch") с сохранением пользовательских поз.
 * @param {string} rawJson
 * @param {unknown} [lang]
 * @returns {import("../core/shareTargetLogic.js").ImportPosesJsonResult}
 */
export function importPosesCollection(rawJson, lang = state.settings.lang) {
  const catalog = [...state.presets, ...state.savedCalibrations];
  const parsed = parseImportedPosesJsonWithReason(rawJson, catalog, lang);
  if (!parsed.ok) {
    return { ok: false, reason: parsed.reason, error: parsed.error };
  }
  const { nextPresets, nextSaved } = mergeImportedPoses(
    state.presets,
    state.savedCalibrations,
    parsed.poses
  );
  if (nextSaved.length > 0) {
    const res = saveCalibrationsList(nextSaved, lang);
    if (!res.ok) {
      return { ok: false, error: res.error, quotaExceeded: res.quotaExceeded };
    }
  }
  state.presets = nextPresets;
  state.savedCalibrations = nextSaved;
  notify();
  return { ok: true, importedCount: parsed.importedCount };
}

/**
 * Атомарно сохраняет пачку (`2..4`) поз из коллажа / Web Share Target в «Мои» (`0` частичных записей при `quotaExceeded`).
 * @param {readonly import("../core/types.js").PoseReference[]} poses
 * @param {unknown} [lang]
 * @returns {
 *   | { ok: true, savedCount: number, poses: import("../core/types.js").PoseReference[] }
 *   | { ok: false, error: string, quotaExceeded?: boolean }
 * }
 */
export function saveImportedPoseBatch(poses, lang = state.settings.lang) {
  if (!Array.isArray(poses) || poses.length === 0) {
    return { ok: false, error: t("poses.errNoPosesSave", lang) };
  }
  /** @type {import("../core/types.js").PoseReference[]} */
  const prepared = [];
  for (const raw of poses) {
    const cloned = cloneReference(raw);
    if (!cloned) continue;
    const enriched = enrichPoseWithAutoTags(cloned, { overrideUploadDefault: true });
    prepared.push({
      ...enriched,
      source: "custom",
      category: "saved",
      isCustom: true
    });
  }
  if (prepared.length === 0) {
    return { ok: false, error: t("poses.errNoPosesSave", lang) };
  }
  const incomingIds = new Set(prepared.map((p) => p.id));
  const nextSaved = [
    ...prepared,
    ...state.savedCalibrations.filter((item) => !incomingIds.has(item.id))
  ];
  const res = saveCalibrationsList(nextSaved, lang);
  if (!res.ok) {
    return { ok: false, error: res.error, quotaExceeded: res.quotaExceeded };
  }
  state.savedCalibrations = nextSaved;
  state.hubFilter = "mine";
  state.hubFavOnly = false;
  state.currentScreen = "hub";
  notify();
  return { ok: true, savedCount: prepared.length, poses: prepared };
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
    holdMs: 0,
    shutterCooldownMs: 0
  };
  notify();
}

export const {
  addCapturedShot,
  selectShot,
  deleteShot,
  detachShotForUndo,
  restoreDetachedShot,
  clearShots,
  setShowSkeletonOverlay,
  annotateBurstGroup
} = createShotActions(state, notify);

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

export const {
  addIdeaPack,
  addCustomUserPack,
  removeUserPack,
  addIdeaSetPose,
  removeIdeaSetPose,
  toggleIdeaSetPose,
  clearIdeaSet
} = createMyPacksActions(state, notify);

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
