import { t } from "../../core/i18n.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { revokeShotObjectUrl } from "../../services/shotMediaService.js";
import { detachShotForUndo, restoreDetachedShot } from "../../state/store.js";

const DELETE_ANIMATION_MS = 170;
const UNDO_DURATION_MS = 4500;

/** @typedef {{ shot: import("../../core/types.js").CapturedShot, index: number, dismissToast?: (() => void) | null }} PendingDeletedShot */

/**
 * Контроллер отложенного удаления кадра в Галерее с Undo-окном `4500ms` и защитой ObjectURL.
 * @param {{
 *   stage: HTMLElement,
 *   btnDelete: HTMLButtonElement,
 *   onBeforeDelete: () => void,
 *   getLang?: () => import("../../core/types.js").UiLang,
 *   onShowDeleteToast?: (text: string, opts?: import("../toastController.js").ToastShowOptions) => boolean | void
 * }} deps
 */
export function createGalleryDeleteUndoController(deps) {
  /** @type {string | null} */
  let deletingId = null;
  /** @type {number | null} */
  let deleteTimerId = null;
  /** @type {PendingDeletedShot | null} */
  let pending = null;
  /** @type {number | null} */
  let undoTimerId = null;
  let pageHideBound = false;

  function commitPendingNow() {
    if (undoTimerId !== null) {
      window.clearTimeout(undoTimerId);
      undoTimerId = null;
    }
    const current = pending;
    if (!current) return;
    pending = null;
    const dismissToast = current.dismissToast;
    current.dismissToast = null;
    try {
      dismissToast?.();
    } finally {
      revokeShotObjectUrl(current.shot);
    }
  }

  /** @param {PendingDeletedShot} expected */
  function undoPending(expected) {
    if (pending !== expected) return;
    if (undoTimerId !== null) {
      window.clearTimeout(undoTimerId);
      undoTimerId = null;
    }
    pending = null;
    expected.dismissToast = null;
    restoreDetachedShot(expected.shot, expected.index);
  }

  function cancelAnimation() {
    if (deleteTimerId !== null) {
      window.clearTimeout(deleteTimerId);
      deleteTimerId = null;
    }
    deletingId = null;
    deps.btnDelete.disabled = false;
    deps.stage.classList.remove("is-deleting");
  }

  function handlePageHide() {
    cancelAnimation();
    commitPendingNow();
  }

  /** @param {string} targetId */
  function finishDelete(targetId) {
    cancelAnimation();
    const detached = detachShotForUndo(targetId);
    if (!detached.removed) return;
    /** @type {PendingDeletedShot} */
    const current = { shot: detached.shot, index: detached.index };
    pending = current;
    if (!deps.onShowDeleteToast) {
      commitPendingNow();
      return;
    }
    const lang = deps.getLang?.() || "RU";
    const shown = deps.onShowDeleteToast(t("gal.deleted", lang), {
      durationMs: UNDO_DURATION_MS,
      action: {
        label: t("calib.undo", lang),
        onClick: () => undoPending(current),
        onBindDismiss: (dismiss) => {
          if (pending === current) current.dismissToast = dismiss;
          else dismiss();
        }
      }
    });
    if (pending !== current) return;
    if (shown === false) {
      commitPendingNow();
      return;
    }
    undoTimerId = window.setTimeout(() => {
      undoTimerId = null;
      if (pending === current) commitPendingNow();
    }, UNDO_DURATION_MS);
  }

  /** @param {string} targetId */
  function requestDelete(targetId) {
    if (!targetId || deletingId) return false;
    commitPendingNow();
    if (!pageHideBound && typeof window.addEventListener === "function") {
      window.addEventListener("pagehide", handlePageHide);
      pageHideBound = true;
    }
    AudioFX.xraySuedeStop();
    AudioFX.toggleSwitch(false);
    Haptics.tick();
    deps.onBeforeDelete();
    deletingId = targetId;
    deps.btnDelete.disabled = true;
    deps.stage.classList.add("is-deleting");
    deleteTimerId = window.setTimeout(() => {
      finishDelete(targetId);
    }, DELETE_ANIMATION_MS);
    return true;
  }

  function cleanup() {
    cancelAnimation();
    commitPendingNow();
    window.removeEventListener?.("pagehide", handlePageHide);
    pageHideBound = false;
  }

  return {
    requestDelete,
    getDeletingId: () => deletingId,
    isDeleting: () => deletingId !== null,
    cleanup
  };
}
