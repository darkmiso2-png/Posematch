import {
  appendShotWithLruLimit,
  removeShotAndResolveSelection,
  resolveSelectedShot
} from "../core/galleryLogic.js";
import { revokeShotObjectUrl, revokeShotsObjectUrls } from "../services/shotMediaService.js";

/**
 * Фабрика экшенов галереи и отснятых кадров сессии.
 * @param {import("../core/types.js").AppState} state
 * @param {() => void} notify
 */
export function createShotActions(state, notify) {
  /**
   * Добавляет снимок в ленту с соблюдением LRU-лимита и освобождением ObjectURL вытесненных кадров.
   * @param {import("../core/types.js").CapturedShot} shot
   * @returns {void}
   */
  function addCapturedShot(shot) {
    const { shots, evicted } = appendShotWithLruLimit(state.shots, shot);
    state.shots = shots;
    state.selectedShotId = shot.id;
    notify();
    revokeShotsObjectUrls(evicted);
  }

  /** @param {string | null} shotId */
  function selectShot(shotId) {
    const resolved = resolveSelectedShot(state.shots, shotId);
    state.selectedShotId = resolved ? resolved.id : null;
    notify();
  }

  /**
   * Удаление дубля из ленты сессии с освобождением ObjectURL и выбором соседнего снимка.
   * @param {string} shotId
   * @returns {boolean} true, если снимок был найден и удален
   */
  function deleteShot(shotId) {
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
  function clearShots() {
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
  function setShowSkeletonOverlay(show) {
    state.showSkeletonOverlay = show;
    notify();
  }

  return {
    addCapturedShot,
    selectShot,
    deleteShot,
    clearShots,
    setShowSkeletonOverlay
  };
}
