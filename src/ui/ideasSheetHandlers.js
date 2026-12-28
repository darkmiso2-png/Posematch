import { findIdeaPoseLocation } from "../core/ideaPacksData.js";
import { pluralPoses } from "../core/poseCatalogLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { Haptics } from "../services/hapticsService.js";

/**
 * Создаёт обработчики сценариев подборок «Подкинь идею» (без mistLoader и pay-gate).
 * @param {{
 *   getState: () => import("../core/types.js").AppState,
 *   addIdeaPack: (pack: import("../core/ideasTypes.js").IdeaPack) => { ok: true, added: boolean } | { ok: false, added: false, error: string },
 *   removeUserPack: (packId: string) => { ok: true, removed: import("../core/ideasTypes.js").UserPack | null } | { ok: false, error: string },
 *   startPoseQueue: (poseIds: readonly string[], startIndex?: number) => void,
 *   navigateTo: (screen: import("../core/types.js").ScreenId) => void,
 *   closeSheet: () => void,
 *   setActiveReference?: (pose: import("../core/types.js").PoseReference) => void,
 *   addCustomUserPack?: (title: string, poses: readonly import("../core/types.js").PoseReference[]) => { ok: true, pack: import("../core/ideasTypes.js").UserPack } | { ok: false, error: string },
 *   clearIdeaSet?: () => void,
 *   onToast?: (text: string, opts?: { tone?: "default" | "error", star?: boolean }) => void
 * }} deps
 */
export function createIdeasSheetHandlers(deps) {
  /**
   * @param {import("../core/ideasTypes.js").IdeaPack} pack
   * @param {boolean} [showToastOnSuccess]
   */
  function handleAddIdeaPack(pack, showToastOnSuccess = false) {
    const res = deps.addIdeaPack(pack);
    if (!res.ok) {
      playErrorThud(true);
      Haptics.tick();
      if (showToastOnSuccess) deps.onToast?.(res.error, { tone: "error" });
      return res;
    }
    AudioFX.opticalDroplet(true);
    Haptics.tap();
    if (showToastOnSuccess) {
      deps.onToast?.(res.added ? "Подборка добавлена в «Позы»" : "Подборка уже в «Позах»", {
        star: true
      });
    }
    return res;
  }

  /**
   * Запускает съёмку подборки в Камере напрямую без принудительного сохранения в `myPacks`.
   * @param {import("../core/ideasTypes.js").IdeaPack} pack
   * @returns {{ ok: true } | { ok: false, error: string }}
   */
  function handleShootIdeaPack(pack) {
    if (!pack.poses.length) return { ok: false, error: "В подборке пока нет поз." };
    AudioFX.poseSelect(true);
    Haptics.tap();
    deps.closeSheet();
    deps.startPoseQueue(
      pack.poses.map((p) => p.id),
      0
    );
    deps.navigateTo("camera");
    return { ok: true };
  }

  /**
   * @param {import("../core/ideasTypes.js").UserPack} pack
   * @param {string} [startPoseId]
   */
  function handleShootUserPack(pack, startPoseId) {
    if (!pack.poses.length) return;
    const poseIds = pack.poses.map((p) => p.id);
    const pickedIdx = startPoseId ? poseIds.indexOf(startPoseId) : 0;
    const startIdx = pickedIdx >= 0 ? pickedIdx : 0;
    AudioFX.tabClick();
    Haptics.tap();
    deps.closeSheet();
    deps.startPoseQueue(poseIds, startIdx);
    deps.navigateTo("camera");
  }

  /**
   * @param {string} packId
   * @returns {{ ok: true, removed: import("../core/ideasTypes.js").UserPack | null } | { ok: false, error: string }}
   */
  function handleRemoveUserPack(packId) {
    const res = deps.removeUserPack(packId);
    if (!res.ok) {
      playErrorThud(true);
      Haptics.tick();
      return { ok: false, error: res.error };
    }
    deps.closeSheet();
    AudioFX.softDismiss();
    Haptics.tick();
    if (res.removed) {
      deps.onToast?.(`Подборка «${res.removed.title}» удалена из «Моих подборок»`);
    }
    return { ok: true, removed: res.removed };
  }

  /**
   * Запускает съёмку одной позы в Камере без сохранения в «Мои подборки».
   * @param {import("../core/types.js").PoseReference} pose
   * @returns {{ ok: true } | { ok: false, error: string }}
   */
  function handleShootSinglePose(pose) {
    if (!pose || !pose.id) {
      playErrorThud(true);
      Haptics.tick();
      return { ok: false, error: "Не удалось открыть эту позу." };
    }
    AudioFX.poseSelect(true);
    Haptics.tap();
    deps.closeSheet();
    if (deps.setActiveReference) {
      deps.setActiveReference(pose);
    } else {
      deps.startPoseQueue([pose.id], 0);
    }
    deps.navigateTo("camera");
    return { ok: true };
  }

  /**
   * Запускает очередь подборки «Подкинь идею» в Камере без загрязнения `myPacks`.
   * @param {readonly string[]} poseIds
   * @returns {{ ok: true } | { ok: false, error: string }}
   */
  function handleShootIdeaSet(poseIds) {
    const cleanIds = Array.isArray(poseIds)
      ? poseIds.filter((id) => typeof id === "string" && id.length > 0)
      : [];
    if (cleanIds.length === 0) {
      playErrorThud(true);
      Haptics.tick();
      return { ok: false, error: "В твоей подборке пока нет поз." };
    }
    AudioFX.poseSelect(true);
    Haptics.tap();
    deps.closeSheet();
    deps.startPoseQueue(cleanIds, 0);
    deps.navigateTo("camera");
    return { ok: true };
  }

  /**
   * Сохраняет собранные в «Подкинь идею» позы в «Мои подборки» через каталожный источник
   * (`findIdeaPoseLocation`, без коллизии ID с локальными позами) и очищает `ideaSetIds` строго после `res.ok`.
   * @param {readonly string[]} poseIds
   * @returns {{ ok: true, pack: import("../core/ideasTypes.js").UserPack } | { ok: false, error: string }}
   */
  function handleSaveIdeaSet(poseIds) {
    const uniqueIds = Array.isArray(poseIds)
      ? [...new Set(poseIds.filter((id) => typeof id === "string" && id.trim().length > 0))]
      : [];
    const poses = uniqueIds
      .map((id) => findIdeaPoseLocation(id)?.pose || null)
      .filter((pose) => pose !== null);
    if (poses.length === 0) {
      playErrorThud(true);
      Haptics.tick();
      return { ok: false, error: "В твоей подборке пока нет поз." };
    }
    if (!deps.addCustomUserPack) {
      return { ok: false, error: "Сохранение подборки сейчас недоступно." };
    }
    const title = `Из «Идей» (${pluralPoses(poses.length)})`;
    const res = deps.addCustomUserPack(title, poses);
    if (!res.ok) {
      playErrorThud(true);
      Haptics.tick();
      return { ok: false, error: res.error || "Не удалось сохранить подборку." };
    }
    deps.clearIdeaSet?.();
    AudioFX.opticalDroplet(true);
    Haptics.tap();
    deps.onToast?.(`Сохранено в «Мои подборки»: «${res.pack.title}»`, { star: true });
    return { ok: true, pack: res.pack };
  }

  return {
    handleAddIdeaPack,
    handleShootIdeaPack,
    handleShootUserPack,
    handleRemoveUserPack,
    handleShootSinglePose,
    handleShootIdeaSet,
    handleSaveIdeaSet
  };
}
