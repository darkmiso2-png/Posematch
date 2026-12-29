import { t } from "../core/i18n.js";
import { createDefaultOverlayTransform } from "../core/overlayTransformLogic.js";
import {
  findPoseById,
  normalizeCustomPoseTitle,
  resolvePoseDeletionState,
  sanitizePoseQueue,
  toggleSeriesSelection
} from "../core/poseCatalogLogic.js";
import { invalidateCutout } from "../services/cutoutCacheService.js";
import {
  loadPresetFavoriteOverrides,
  saveCalibrationsList,
  saveLastActiveReferenceId,
  savePresetFavoriteOverrides
} from "../services/storageService.js";
import { cloneReference, enrichPoseWithAutoTags } from "./storeHelpers.js";

/**
 * Фабрика экшенов каталога «Позы», избранного, серий и очереди съёмки.
 * @param {import("../core/types.js").AppState} state
 * @param {() => void} notify
 */
export function createPoseCatalogActions(state, notify) {
  /** @param {import("../core/types.js").HubFilter} filter */
  function setHubFilter(filter) {
    state.hubFilter = filter;
    notify();
  }

  /** @param {boolean} favOnly */
  function setHubFavOnly(favOnly) {
    state.hubFavOnly = Boolean(favOnly);
    notify();
  }

  /**
   * Переключает флаг favorite для встроенной (с сохранением override) или пользовательской позы.
   * @param {string} poseId
   * @returns {{ ok: true, favorite: boolean } | { ok: false, error: string }}
   */
  function togglePoseFavorite(poseId) {
    const lang = state.settings.lang;
    const customIdx = state.savedCalibrations.findIndex((p) => p.id === poseId);
    if (customIdx >= 0) {
      const nextFav = !state.savedCalibrations[customIdx].favorite;
      const nextSaved = state.savedCalibrations.map((p, i) =>
        i === customIdx ? { ...p, favorite: nextFav } : p
      );
      const res = saveCalibrationsList(nextSaved, lang);
      if (!res.ok) return { ok: false, error: res.error };
      state.savedCalibrations = nextSaved;
      if (state.activeReference?.id === poseId) {
        state.activeReference = { ...state.activeReference, favorite: nextFav };
      }
      notify();
      return { ok: true, favorite: nextFav };
    }

    const presetIdx = state.presets.findIndex((p) => p.id === poseId);
    if (presetIdx >= 0) {
      const nextFav = !state.presets[presetIdx].favorite;
      state.presets = state.presets.map((p, i) =>
        i === presetIdx ? { ...p, favorite: nextFav } : p
      );
      const overrides = loadPresetFavoriteOverrides();
      overrides[poseId] = nextFav;
      savePresetFavoriteOverrides(overrides, lang);
      if (state.activeReference?.id === poseId) {
        state.activeReference = { ...state.activeReference, favorite: nextFav };
      }
      notify();
      return { ok: true, favorite: nextFav };
    }

    return { ok: false, error: t("poses.errNotFound", lang) };
  }

  /** @param {boolean} enabled */
  function setSeriesMode(enabled) {
    state.seriesMode = Boolean(enabled);
    if (!state.seriesMode) state.seriesIds = [];
    notify();
  }

  /** @param {string} poseId */
  function toggleSeriesPose(poseId) {
    state.seriesIds = toggleSeriesSelection(state.seriesIds, poseId);
    notify();
  }

  function clearSeriesSelection() {
    state.seriesIds = [];
    state.seriesMode = false;
    notify();
  }

  /**
   * Запускает очередь съёмки из выбранных ID поз.
   * @param {readonly string[]} poseIds
   * @param {number} [startIndex]
   */
  function startPoseQueue(poseIds, startIndex = 0) {
    const resolvedPoses = [];
    for (const id of poseIds) {
      const found = findPoseById(id, state);
      if (found) resolvedPoses.push(found);
    }
    const { poseQueue, poseQueueIndex } = sanitizePoseQueue(poseIds, resolvedPoses, startIndex);
    state.poseQueue = poseQueue;
    state.poseQueueIndex = poseQueueIndex;
    state.seriesMode = false;
    state.seriesIds = [];
    if (poseQueue.length > 0) {
      const first = findPoseById(poseQueue[poseQueueIndex], state);
      if (first) {
        state.activeReference = cloneReference(first);
        state.overlayTransform = createDefaultOverlayTransform();
        state.cameraFaceGuideStyle = null;
        state.runtime.holdMs = 0;
        saveLastActiveReferenceId(first.id);
      }
    }
    notify();
  }

  /** @param {number} index */
  function setPoseQueueIndex(index) {
    const resolvedPoses = [];
    for (const id of state.poseQueue) {
      const found = findPoseById(id, state);
      if (found) resolvedPoses.push(found);
    }
    const { poseQueue, poseQueueIndex } = sanitizePoseQueue(state.poseQueue, resolvedPoses, index);
    state.poseQueue = poseQueue;
    state.poseQueueIndex = poseQueueIndex;
    if (poseQueue.length > 0) {
      const target = findPoseById(poseQueue[poseQueueIndex], state);
      if (target) {
        state.activeReference = cloneReference(target);
        state.overlayTransform = createDefaultOverlayTransform();
        state.cameraFaceGuideStyle = null;
        state.runtime.holdMs = 0;
        saveLastActiveReferenceId(target.id);
      }
    }
    notify();
  }

  function clearPoseQueue() {
    state.poseQueue = [];
    state.poseQueueIndex = 0;
    notify();
  }

  /**
   * Переименовывает пользовательскую позу (встроенные пресеты защищены).
   * @param {string} poseId
   * @param {string} newTitle
   * @returns {{ ok: true, name: string } | { ok: false, error: string }}
   */
  function renameCustomPose(poseId, newTitle) {
    const lang = state.settings.lang;
    if (state.presets.some((p) => p.id === poseId && !p.isCustom)) {
      return { ok: false, error: t("poses.errBuiltinRename", lang) };
    }
    const existing = state.savedCalibrations.find((p) => p.id === poseId);
    if (!existing || existing.isCustom === false) {
      return { ok: false, error: t("poses.errCustomNotFound", lang) };
    }
    const check = normalizeCustomPoseTitle(newTitle, lang);
    if (!check.ok) return { ok: false, error: check.error };
    if (existing.name === check.title) return { ok: true, name: check.title };

    const nextSaved = state.savedCalibrations.map((p) =>
      p.id === poseId ? { ...p, name: check.title } : p
    );
    const res = saveCalibrationsList(nextSaved, lang);
    if (!res.ok) return { ok: false, error: res.error };
    state.savedCalibrations = nextSaved;
    if (state.activeReference?.id === poseId) {
      state.activeReference = { ...state.activeReference, name: check.title };
    }
    notify();
    return { ok: true, name: check.title };
  }

  /**
   * Удаляет пользовательскую позу (встроенные пресеты защищены) и очищает серию/очередь.
   * @param {string} poseId
   * @returns {{ ok: true } | { ok: false, error: string }}
   */
  function deleteCustomPose(poseId) {
    const lang = state.settings.lang;
    if (state.presets.some((p) => p.id === poseId && !p.isCustom)) {
      return { ok: false, error: t("poses.errBuiltinDelete", lang) };
    }
    const existing = state.savedCalibrations.find((p) => p.id === poseId);
    if (!existing || existing.isCustom === false) {
      return { ok: false, error: t("poses.errCustomNotFound", lang) };
    }
    const nextSaved = state.savedCalibrations.filter((p) => p.id !== poseId);
    const res = saveCalibrationsList(nextSaved, lang);
    if (!res.ok) return { ok: false, error: res.error };

    state.savedCalibrations = nextSaved;
    invalidateCutout(poseId);
    const allRemaining = [...state.presets, ...nextSaved];
    const nextDel = resolvePoseDeletionState({
      poses: allRemaining,
      deletedId: poseId,
      activeReferenceId: state.activeReference?.id || null,
      seriesIds: state.seriesIds,
      poseQueue: state.poseQueue,
      poseQueueIndex: state.poseQueueIndex
    });
    state.seriesIds = nextDel.seriesIds;
    state.poseQueue = nextDel.poseQueue;
    state.poseQueueIndex = nextDel.poseQueueIndex;

    if (state.activeReference?.id === poseId) {
      const fallback = allRemaining.find((p) => p.id === nextDel.nextActiveId) || null;
      state.activeReference = cloneReference(fallback);
      state.cameraFaceGuideStyle = null;
      state.runtime.holdMs = 0;
      saveLastActiveReferenceId(state.activeReference?.id || null, lang);
    }
    notify();
    return { ok: true };
  }

  /**
   * Импортирует позу из QR/ссылки в пользовательский каталог и открывает экран «Позы».
   * @param {import("../core/types.js").PoseReference} pose
   * @returns {{ ok: true, pose: import("../core/types.js").PoseReference } | { ok: false, error: string }}
   */
  function importSharedPose(pose) {
    const lang = state.settings.lang;
    const rawCloned = cloneReference(pose);
    if (!rawCloned) return { ok: false, error: t("poses.errInvalidData", lang) };
    const cloned = enrichPoseWithAutoTags(rawCloned);
    const nextSaved = [cloned, ...state.savedCalibrations.filter((p) => p.id !== cloned.id)];
    const res = saveCalibrationsList(nextSaved, lang);
    if (!res.ok) return { ok: false, error: res.error };

    state.savedCalibrations = nextSaved;
    state.activeReference = cloneReference(cloned);
    state.poseQueue = [];
    state.poseQueueIndex = 0;
    state.overlayTransform = createDefaultOverlayTransform();
    state.cameraFaceGuideStyle = null;
    state.runtime.holdMs = 0;
    state.currentScreen = "hub";
    saveLastActiveReferenceId(cloned.id, lang);
    notify();
    return { ok: true, pose: cloned };
  }

  return {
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
  };
}
