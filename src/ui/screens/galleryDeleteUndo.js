import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { deleteShot } from "../../state/store.js";

/**
 * Контроллер удаления кадра в Галерее (pre-extract из `galleryScreen.js`).
 * @param {{
 *   stage: HTMLElement,
 *   btnDelete: HTMLButtonElement,
 *   onBeforeDelete: () => void,
 *   onShowDeleteToast?: (text: string, opts?: import("../toastController.js").ToastShowOptions) => boolean | void
 * }} deps
 */
export function createGalleryDeleteUndoController(deps) {
  /** @type {string | null} */
  let deletingId = null;
  /** @type {number | null} */
  let deleteTimerId = null;

  /** @param {string} targetId */
  function requestDelete(targetId) {
    if (!targetId || deletingId) return false;
    AudioFX.xraySuedeStop();
    AudioFX.toggleSwitch(false);
    Haptics.tick();
    deps.onBeforeDelete();
    deletingId = targetId;
    deps.btnDelete.disabled = true;
    deps.stage.classList.add("is-deleting");
    if (deleteTimerId !== null) window.clearTimeout(deleteTimerId);
    deleteTimerId = window.setTimeout(() => {
      deleteTimerId = null;
      deletingId = null;
      deps.btnDelete.disabled = false;
      if (deleteShot(targetId)) deps.onShowDeleteToast?.("Кадр удалён");
    }, 170);
    return true;
  }

  function cleanup() {
    deletingId = null;
    deps.btnDelete.disabled = false;
    if (deleteTimerId !== null) {
      window.clearTimeout(deleteTimerId);
      deleteTimerId = null;
    }
  }

  return {
    requestDelete,
    getDeletingId: () => deletingId,
    isDeleting: () => deletingId !== null,
    cleanup
  };
}
