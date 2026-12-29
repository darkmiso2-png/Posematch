import { normalizeUiLang, t } from "../core/i18n.js";
import { getLocalizedPackTitle } from "../core/i18nCatalogEn.js";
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
  const getLang = () => normalizeUiLang(deps.getState().settings?.lang);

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
      deps.onToast?.(t(res.added ? "ideas.addedToast" : "ideas.alreadyToast", getLang()), {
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
    if (!pack.poses.length) return { ok: false, error: t("ideas.packNoPoses", getLang()) };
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
      const lang = getLang();
      const title = getLocalizedPackTitle(res.removed, lang);
      deps.onToast?.(t("ideas.packRemoved", lang, { title }));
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
      return { ok: false, error: t("ideas.openPoseErr", getLang()) };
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
      return { ok: false, error: t("ideas.setNoPoses", getLang()) };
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
    const lang = getLang();
    const uniqueIds = Array.isArray(poseIds)
      ? [...new Set(poseIds.filter((id) => typeof id === "string" && id.trim().length > 0))]
      : [];
    const poses = uniqueIds
      .map((id) => findIdeaPoseLocation(id)?.pose || null)
      .filter((pose) => pose !== null);
    if (poses.length === 0) {
      playErrorThud(true);
      Haptics.tick();
      return { ok: false, error: t("ideas.setNoPoses", lang) };
    }
    if (!deps.addCustomUserPack) {
      return { ok: false, error: t("ideas.saveUnavail", lang) };
    }
    const title = t("ideas.fromIdeas", lang, { count: pluralPoses(poses.length, lang) });
    const res = deps.addCustomUserPack(title, poses);
    if (!res.ok) {
      playErrorThud(true);
      Haptics.tick();
      return { ok: false, error: res.error || t("ideas.savePackErr", lang) };
    }
    deps.clearIdeaSet?.();
    AudioFX.opticalDroplet(true);
    Haptics.tap();
    deps.onToast?.(t("poses.savedPack", lang, { title: res.pack.title }), { star: true });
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
