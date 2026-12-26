import { GALLERY_MAX_SHOTS } from "../core/constants.js";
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
   * Временно изымает снимок из ленты без освобождения ObjectURL (для отложенного Undo).
   * @param {string} shotId
   * @returns {
   *   | { removed: true, shot: import("../core/types.js").CapturedShot, index: number }
   *   | { removed: false }
   * }
   */
  function detachShotForUndo(shotId) {
    const index = state.shots.findIndex((item) => item.id === shotId);
    const res = removeShotAndResolveSelection(state.shots, shotId, state.selectedShotId);
    if (!res.removed || !res.removedShot || index < 0) return { removed: false };
    state.shots = res.shots;
    state.selectedShotId = res.selectedShotId;
    notify();
    return { removed: true, shot: res.removedShot, index };
  }

  /**
   * Идемпотентно возвращает отложенно удалённый снимок на исходную позицию с соблюдением LRU-лимита.
   * @param {import("../core/types.js").CapturedShot} shot
   * @param {number} index
   * @returns {boolean}
   */
  function restoreDetachedShot(shot, index) {
    if (!shot || !shot.id) return false;
    if (state.shots.some((item) => item.id === shot.id)) return false;
    const nextShots = [...state.shots];
    const safeIndex = Number.isFinite(index)
      ? Math.max(0, Math.min(Math.floor(index), nextShots.length))
      : 0;
    nextShots.splice(safeIndex, 0, shot);
    /** @type {import("../core/types.js").CapturedShot[]} */
    const evicted = [];
    while (nextShots.length > GALLERY_MAX_SHOTS) {
      let evictIdx = nextShots.length - 1;
      if (nextShots[evictIdx].id === shot.id) evictIdx -= 1;
      if (evictIdx < 0) break;
      const [removed] = nextShots.splice(evictIdx, 1);
      if (removed) evicted.push(removed);
    }
    state.shots = nextShots;
    state.selectedShotId = shot.id;
    notify();
    if (evicted.length > 0) revokeShotsObjectUrls(evicted);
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

  /**
   * Помечает все сохранённые дубли одной серии (`[2.2]`): проставляет `burstGroupId`,
   * 1-based `burstIndex`, `burstCount`, `isBurstBest` и `burstQualityScore` без удаления дублей,
   * и переводит `selectedShotId` на лучший кадр серии.
   * @param {string} burstGroupId
   * @param {string} bestShotId
   * @param {number} burstCount
   * @param {Readonly<Record<string, number>>} [scoreByShotId]
   * @returns {boolean}
   */
  function annotateBurstGroup(burstGroupId, bestShotId, burstCount, scoreByShotId = {}) {
    if (!burstGroupId || !bestShotId || !Number.isInteger(burstCount) || burstCount < 2) {
      return false;
    }
    const safeScores =
      scoreByShotId && typeof scoreByShotId === "object"
        ? scoreByShotId
        : /** @type {const} */ ({});
    let matched = 0;
    let hasBest = false;
    const nextShots = state.shots.map((shot) => {
      if (shot.burstGroupId !== burstGroupId) return shot;
      matched += 1;
      const isBest = shot.id === bestShotId;
      if (isBest) hasBest = true;
      const rawQuality = Object.prototype.hasOwnProperty.call(safeScores, shot.id)
        ? safeScores[shot.id]
        : shot.burstQualityScore;
      const burstQualityScore =
        typeof rawQuality === "number" && Number.isFinite(rawQuality)
          ? Math.max(0, Math.min(100, Math.round(rawQuality)))
          : undefined;
      return {
        ...shot,
        burstCount,
        isBurstBest: isBest,
        ...(burstQualityScore !== undefined ? { burstQualityScore } : {})
      };
    });
    if (matched === 0) return false;
    state.shots = nextShots;
    if (hasBest) state.selectedShotId = bestShotId;
    notify();
    return true;
  }

  return {
    addCapturedShot,
    selectShot,
    deleteShot,
    detachShotForUndo,
    restoreDetachedShot,
    clearShots,
    setShowSkeletonOverlay,
    annotateBurstGroup
  };
}
