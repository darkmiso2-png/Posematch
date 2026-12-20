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
    clearShots,
    setShowSkeletonOverlay,
    annotateBurstGroup
  };
}
