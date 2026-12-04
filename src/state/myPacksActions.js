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
    const saved = saveMyPacks(res.packs);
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
    if (!Array.isArray(poses) || poses.length === 0) {
      return { ok: false, error: "Выберите хотя бы одну позу для подборки." };
    }
    const pack = createCustomUserPack(title, poses);
    const nextPacks = [pack, ...state.myPacks];
    const saved = saveMyPacks(nextPacks);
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
    const saved = saveMyPacks(res.packs);
    if (!saved.ok) {
      return { ok: false, error: saved.error };
    }
    state.myPacks = res.packs;
    notify();
    return { ok: true, removed: res.removed };
  }

  return {
    addIdeaPack,
    addCustomUserPack,
    removeUserPack
  };
}
