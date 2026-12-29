import { t } from "../core/i18n.js";
import {
  addIdeaPackToList,
  createCustomUserPack,
  removeUserPackFromList
} from "../core/myPacksLogic.js";
import { saveMyPacks } from "../services/myPacksService.js";

/**
 * Фабрика экшенов пользовательских подборок `myPacks` (`pozy_my_packs_v1`).
 * @param {import("../core/types.js").AppState} state
 * @param {() => void} notify
 */
export function createMyPacksActions(state, notify) {
  /**
   * Добавляет подборку из «Идей» в «Мои подборки» с защитой от дублей.
   * @param {import("../core/ideasTypes.js").IdeaPack} ideaPack
   * @returns {{ ok: true, added: boolean, pack: import("../core/ideasTypes.js").UserPack } | { ok: false, added: false, error: string }}
   */
  function addIdeaPack(ideaPack) {
    const res = addIdeaPackToList(state.myPacks, ideaPack);
    if (!res.added) {
      return { ok: true, added: false, pack: res.pack };
    }
    const saved = saveMyPacks(res.packs, state.settings.lang);
    if (!saved.ok) {
      return { ok: false, added: false, error: saved.error };
    }
    state.myPacks = res.packs;
    notify();
    return { ok: true, added: true, pack: res.pack };
  }

  /**
   * Сохраняет пользовательскую серию поз как подборку в `myPacks`.
   * @param {string} title
   * @param {readonly import("../core/types.js").PoseReference[]} poses
   * @returns {{ ok: true, pack: import("../core/ideasTypes.js").UserPack } | { ok: false, error: string }}
   */
  function addCustomUserPack(title, poses) {
    const lang = state.settings.lang;
    if (!Array.isArray(poses) || poses.length === 0) {
      return { ok: false, error: t("poses.errSelectOne", lang) };
    }
    const pack = createCustomUserPack(title, poses, Date.now(), lang);
    const nextPacks = [pack, ...state.myPacks];
    const saved = saveMyPacks(nextPacks, lang);
    if (!saved.ok) {
      return { ok: false, error: saved.error };
    }
    state.myPacks = nextPacks;
    notify();
    return { ok: true, pack };
  }

  /**
   * Удаляет подборку пользователя по ID из `myPacks` и `pozy_my_packs_v1`.
   * @param {string} packId
   * @returns {{ ok: true, removed: import("../core/ideasTypes.js").UserPack | null } | { ok: false, error: string }}
   */
  function removeUserPack(packId) {
    const res = removeUserPackFromList(state.myPacks, packId);
    if (!res.removed) {
      return { ok: true, removed: null };
    }
    const saved = saveMyPacks(res.packs, state.settings.lang);
    if (!saved.ok) {
      return { ok: false, error: saved.error };
    }
    state.myPacks = res.packs;
    notify();
    return { ok: true, removed: res.removed };
  }

  /**
   * Добавляет позу в эфемерный сессионный список «Мой сет» (не пишет в localStorage/myPacks).
   * @param {string} poseId
   * @returns {{ ok: boolean, added: boolean, ids: string[] }}
   */
  function addIdeaSetPose(poseId) {
    const id = typeof poseId === "string" ? poseId.trim() : "";
    const current = Array.isArray(state.ideaSetIds) ? state.ideaSetIds : [];
    if (!id) return { ok: false, added: false, ids: [...current] };
    if (current.includes(id)) return { ok: true, added: false, ids: [...current] };
    const next = [...current, id];
    state.ideaSetIds = next;
    notify();
    return { ok: true, added: true, ids: [...next] };
  }

  /**
   * Удаляет позу из эфемерного сессионного списка «Мой сет».
   * @param {string} poseId
   * @returns {{ ok: boolean, removed: boolean, ids: string[] }}
   */
  function removeIdeaSetPose(poseId) {
    const id = typeof poseId === "string" ? poseId.trim() : "";
    const current = Array.isArray(state.ideaSetIds) ? state.ideaSetIds : [];
    if (!id) return { ok: false, removed: false, ids: [...current] };
    if (!current.includes(id)) return { ok: true, removed: false, ids: [...current] };
    const next = current.filter((item) => item !== id);
    state.ideaSetIds = next;
    notify();
    return { ok: true, removed: true, ids: [...next] };
  }

  /**
   * Переключает наличие позы в эфемерном списке «Мой сет».
   * @param {string} poseId
   * @returns {{ ok: boolean, inSet: boolean, ids: string[] }}
   */
  function toggleIdeaSetPose(poseId) {
    const id = typeof poseId === "string" ? poseId.trim() : "";
    const current = Array.isArray(state.ideaSetIds) ? state.ideaSetIds : [];
    if (!id) return { ok: false, inSet: false, ids: [...current] };
    if (current.includes(id)) {
      const res = removeIdeaSetPose(id);
      return { ok: res.ok, inSet: false, ids: res.ids };
    }
    const res = addIdeaSetPose(id);
    return { ok: res.ok, inSet: true, ids: res.ids };
  }

  /**
   * Очищает эфемерный сессионный список «Мой сет».
   * @returns {void}
   */
  function clearIdeaSet() {
    const hadAny = Array.isArray(state.ideaSetIds) && state.ideaSetIds.length > 0;
    state.ideaSetIds = [];
    if (hadAny) notify();
  }

  return {
    addIdeaPack,
    addCustomUserPack,
    removeUserPack,
    addIdeaSetPose,
    removeIdeaSetPose,
    toggleIdeaSetPose,
    clearIdeaSet
  };
}
