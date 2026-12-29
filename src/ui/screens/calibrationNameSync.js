import { t } from "../../core/i18n.js";
import { getState, renameSavedCalibration } from "../../state/store.js";

/**
 * Контроллер инлайн-редактирования названия позы в `.calib-head` (контракт B5 Wave 2):
 * единый буфер без 250ms таймера, `Enter` (с `isComposing`), `Escape`, iOS `backPointerActive`,
 * откат и блокировка сохранения при `QuotaExceededError`, lockstep `clearPendingError` и `destroy()`.
 * @param {{
 *   titleBtn: HTMLButtonElement,
 *   titleEl: HTMLElement,
 *   nameInput: HTMLInputElement,
 *   backBtn: HTMLButtonElement,
 *   confirmBtn: HTMLButtonElement,
 *   qrBtn: HTMLButtonElement,
 *   getDraft: () => import("../../core/types.js").PoseReference | null,
 *   showNotice: (text: string, tone?: "info" | "error" | "success") => void,
 *   clearNotice: () => void
 * }} opts
 */
export function createCalibrationNameSync(opts) {
  const {
    titleBtn,
    titleEl,
    nameInput,
    backBtn,
    confirmBtn,
    qrBtn,
    getDraft,
    showNotice,
    clearNotice
  } = opts;

  const uiLang = () => getState().settings.lang;
  let committedName = t("calib.defaultName", uiLang());
  let editing = false;
  let backPointerActive = false;
  let docListenersBound = false;
  let hasRenameNotice = false;
  /** @type {string | null} */
  let pendingError = null;

  /** @param {string} name */
  function syncDisplayedName(name) {
    const draft = getDraft();
    if (draft) draft.name = name;
    titleEl.textContent = name;
    nameInput.value = name;
  }

  function clearPendingError() {
    pendingError = null;
    hasRenameNotice = false;
  }

  /** @param {import("../../core/types.js").PoseReference | null | undefined} draft */
  function initNameState(draft) {
    attachDocPointerListeners();
    editing = false;
    backPointerActive = false;
    pendingError = null;
    hasRenameNotice = false;
    committedName = draft?.name?.trim() || t("calib.defaultName", uiLang());
    nameInput.hidden = true;
    titleBtn.hidden = false;
    titleEl.textContent = committedName;
    nameInput.value = committedName;
  }

  /** @param {{ preserveValue?: boolean }} [cfg] */
  function openEdit(cfg = {}) {
    const draft = getDraft();
    if (!draft || nameInput.disabled || titleBtn.disabled) return;
    editing = true;
    backPointerActive = false;
    pendingError = null;
    titleBtn.hidden = true;
    nameInput.hidden = false;
    if (!cfg.preserveValue) nameInput.value = committedName;
    nameInput.focus?.();
    if (!cfg.preserveValue) nameInput.select?.();
  }

  /** @param {{ restoreFocus?: boolean }} [cfg] */
  function cancelEdit(cfg = {}) {
    const wasEditing = editing;
    editing = false;
    backPointerActive = false;
    nameInput.hidden = true;
    titleBtn.hidden = false;
    syncDisplayedName(committedName);
    if (wasEditing && cfg.restoreFocus) {
      titleBtn.focus?.();
    }
  }

  /** @param {{ allowEmptyRestore?: boolean }} [cfg] @returns {{ ok: boolean, error?: string }} */
  function commitEdit(cfg = {}) {
    const allowEmptyRestore = cfg.allowEmptyRestore !== false;
    if (!editing) {
      if (pendingError) return { ok: false, error: pendingError };
      const draft = getDraft();
      const raw = nameInput.value.trim();
      if (!allowEmptyRestore && draft && !raw) {
        draft.name = "";
        return { ok: true };
      }
      if (draft && raw && raw !== committedName) {
        return persistNameChange(draft, raw);
      }
      return { ok: true };
    }
    editing = false;
    backPointerActive = false;
    nameInput.hidden = true;
    titleBtn.hidden = false;

    const draft = getDraft();
    if (!draft) return { ok: true };
    const trimmed = nameInput.value.trim();
    if (!trimmed) {
      pendingError = null;
      if (allowEmptyRestore) {
        syncDisplayedName(committedName);
      } else {
        draft.name = "";
      }
      return { ok: true };
    }
    if (trimmed === committedName) {
      pendingError = null;
      syncDisplayedName(committedName);
      return { ok: true };
    }
    return persistNameChange(draft, trimmed);
  }

  /**
   * @param {import("../../core/types.js").PoseReference} draft
   * @param {string} nextName
   * @returns {{ ok: boolean, error?: string }}
   */
  function persistNameChange(draft, nextName) {
    const isSaved = getState().savedCalibrations.some((c) => c.id === draft.id);
    if (isSaved) {
      const res = renameSavedCalibration(draft.id, nextName);
      if (!res.ok) {
        pendingError = res.error || t("calib.nameSaveErr", uiLang());
        hasRenameNotice = true;
        syncDisplayedName(committedName);
        showNotice(pendingError, "error");
        return { ok: false, error: pendingError };
      }
      committedName = res.name;
    } else {
      committedName = nextName;
    }
    pendingError = null;
    if (hasRenameNotice) {
      hasRenameNotice = false;
      clearNotice?.();
    }
    syncDisplayedName(committedName);
    return { ok: true };
  }

  titleBtn.addEventListener("click", () => openEdit());

  /** @param {Event} e */
  const onBackPointerDown = (e) => {
    if (!editing) return;
    e.preventDefault?.();
    backPointerActive = true;
  };
  backBtn.addEventListener("pointerdown", onBackPointerDown);
  backBtn.addEventListener("mousedown", onBackPointerDown);

  /** @param {Event} e */
  const onActionPointerDown = (e) => {
    if (!editing) return;
    e.preventDefault?.();
  };
  confirmBtn.addEventListener("pointerdown", onActionPointerDown);
  confirmBtn.addEventListener("mousedown", onActionPointerDown);

  /** @param {Event} e */
  const onQrPointerDown = (e) => {
    if (!editing || qrBtn.getAttribute("aria-disabled") === "true") return;
    e.preventDefault?.();
  };
  qrBtn.addEventListener("pointerdown", onQrPointerDown);
  qrBtn.addEventListener("mousedown", onQrPointerDown);

  /** @param {Event} e */
  const onDocPointerUp = (e) => {
    if (!backPointerActive) return;
    const target = /** @type {Node | null} */ (e.target);
    if (!target || !backBtn.contains?.(target)) {
      backPointerActive = false;
    }
  };
  const onDocPointerCancel = () => {
    backPointerActive = false;
  };
  function attachDocPointerListeners() {
    if (docListenersBound || typeof document === "undefined") return;
    document.addEventListener?.("pointerup", onDocPointerUp);
    document.addEventListener?.("pointercancel", onDocPointerCancel);
    docListenersBound = true;
  }
  function detachDocPointerListeners() {
    if (!docListenersBound || typeof document === "undefined") return;
    document.removeEventListener?.("pointerup", onDocPointerUp);
    document.removeEventListener?.("pointercancel", onDocPointerCancel);
    docListenersBound = false;
  }
  attachDocPointerListeners();

  nameInput.addEventListener("blur", (e) => {
    if (!editing) return;
    const rel = /** @type {FocusEvent} */ (e).relatedTarget;
    if (backPointerActive || rel === backBtn) {
      cancelEdit({ restoreFocus: false });
      return;
    }
    commitEdit();
  });

  nameInput.addEventListener("keydown", (e) => {
    if (!editing) return;
    if (e.key === "Escape") {
      e.preventDefault?.();
      cancelEdit({ restoreFocus: true });
      return;
    }
    if (e.key === "Enter") {
      if (/** @type {KeyboardEvent} */ (e).isComposing) return;
      e.preventDefault?.();
      commitEdit();
      nameInput.blur?.();
    }
  });

  function destroy() {
    editing = false;
    backPointerActive = false;
    pendingError = null;
    hasRenameNotice = false;
    detachDocPointerListeners();
  }

  return {
    initNameState,
    openEdit,
    commitEdit,
    cancelEdit,
    isEditing: () => editing,
    hasPendingError: () => pendingError !== null,
    clearPendingError,
    destroy
  };
}
