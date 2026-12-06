import { getAddedIdeaPackIds } from "../core/ideasScreenLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";

const PAID_PACK_GATE_MSG =
  "Оплата авторских подборок откроется совсем скоро — пока доступны бесплатные подборки.";

/**
 * Создаёт обработчики сценариев подборок для `main.js` и тестов.
 * @param {{
 *   getState: () => import("../core/types.js").AppState,
 *   addIdeaPack: (pack: import("../core/ideasTypes.js").IdeaPack) => { ok: true, added: boolean } | { ok: false, added: false, error: string },
 *   removeUserPack: (packId: string) => { ok: true, removed: import("../core/ideasTypes.js").UserPack | null } | { ok: false, error: string },
 *   startPoseQueue: (poseIds: readonly string[], startIndex?: number) => void,
 *   navigateTo: (screen: import("../core/types.js").ScreenId) => void,
 *   closeSheet: () => void,
 *   onToast?: (text: string, opts?: { tone?: "default" | "error", star?: boolean }) => void
 * }} deps
 */
export function createIdeasSheetHandlers(deps) {
  /**
   * @param {import("../core/ideasTypes.js").IdeaPack} pack
   * @returns {boolean}
   */
  function isPaidLocked(pack) {
    if (pack.priceRub === null) return false;
    return !getAddedIdeaPackIds(deps.getState().myPacks).has(pack.id);
  }

  /**
   * @param {import("../core/ideasTypes.js").IdeaPack} pack
   * @param {boolean} [showToastOnSuccess]
   */
  function handleAddIdeaPack(pack, showToastOnSuccess = false) {
    if (isPaidLocked(pack)) {
      AudioFX.softDismiss();
      Haptics.tick();
      if (showToastOnSuccess) deps.onToast?.(PAID_PACK_GATE_MSG);
      return { ok: false, added: false, error: PAID_PACK_GATE_MSG };
    }
    const res = deps.addIdeaPack(pack);
    if (!res.ok) {
      AudioFX.softDismiss();
      Haptics.tick();
      if (showToastOnSuccess) deps.onToast?.(res.error, { tone: "error" });
      return res;
    }
    AudioFX.opticalDroplet(true);
    Haptics.tap();
    if (showToastOnSuccess) {
      deps.onToast?.(
        res.added ? "Подборка добавлена в «Мои подборки»" : "Подборка уже в «Моих подборках»",
        { star: true }
      );
    }
    return res;
  }

  /** @param {import("../core/ideasTypes.js").IdeaPack} pack */
  function handleShootIdeaPack(pack) {
    if (!pack.poses.length) return;
    if (isPaidLocked(pack)) {
      AudioFX.softDismiss();
      Haptics.tick();
      deps.onToast?.(PAID_PACK_GATE_MSG);
      return;
    }
    const res = deps.addIdeaPack(pack);
    if (!res.ok) {
      deps.onToast?.(res.error, { tone: "error" });
      return;
    }
    AudioFX.tabClick();
    Haptics.tap();
    deps.closeSheet();
    deps.startPoseQueue(
      pack.poses.map((p) => p.id),
      0
    );
    deps.navigateTo("camera");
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

  /** @param {string} packId */
  function handleRemoveUserPack(packId) {
    const res = deps.removeUserPack(packId);
    if (!res.ok) {
      deps.onToast?.(res.error, { tone: "error" });
      return;
    }
    deps.closeSheet();
    AudioFX.softDismiss();
    Haptics.tick();
    if (res.removed) {
      deps.onToast?.(`Подборка «${res.removed.title}» удалена из «Моих подборок»`);
    }
  }

  return {
    handleAddIdeaPack,
    handleShootIdeaPack,
    handleShootUserPack,
    handleRemoveUserPack
  };
}
