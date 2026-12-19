import { getState, renameSavedCalibration } from "../../state/store.js";

/**
 * Контроллер мгновенной синхронизации названия позы (input debounce 250ms, blur, Enter, cleanup flush).
 * Вынесен из calibrationScreenBindings.js (pre-extract).
 * @param {{
 *   nameInput: HTMLInputElement,
 *   titleEl: HTMLElement,
 *   getDraft: () => import("../../core/types.js").PoseReference | null
 * }} opts
 */
export function createCalibrationNameSync({ nameInput, titleEl, getDraft }) {
  let lastValidName = "Моя поза";
  /** @type {ReturnType<typeof setTimeout> | null} */
  let nameSaveTimer = null;
  let pendingSaveDraftId = "";
  let pendingSaveName = "";

  function clearNameSaveTimer() {
    if (nameSaveTimer !== null) clearTimeout(nameSaveTimer);
    nameSaveTimer = null;
    pendingSaveDraftId = pendingSaveName = "";
  }

  /** @param {string} id @param {string} name */
  function persistSavedName(id, name) {
    const saved = id && name ? getState().savedCalibrations.find((c) => c.id === id) : null;
    if (saved && saved.name !== name) renameSavedCalibration(id, name);
  }

  function flushPendingNameTimer() {
    if (nameSaveTimer === null) return;
    const [id, name] = [pendingSaveDraftId, pendingSaveName];
    clearNameSaveTimer();
    persistSavedName(id, name);
  }

  /** @param {import("../../core/types.js").PoseReference | null | undefined} draft */
  function initNameState(draft) {
    flushPendingNameTimer();
    lastValidName = draft?.name?.trim() || "Моя поза";
  }

  /** @param {boolean} [restoreEmptyInput] */
  function flushNameSync(restoreEmptyInput = true) {
    const draft = getDraft();
    if (!draft) return flushPendingNameTimer();
    clearNameSaveTimer();
    const trimmed = nameInput.value.trim();
    const nextName = trimmed || lastValidName || draft.name?.trim() || "Моя поза";
    lastValidName = draft.name = titleEl.textContent = nextName;
    if (!trimmed && restoreEmptyInput) nameInput.value = nextName;
    persistSavedName(draft.id, nextName);
  }

  nameInput.addEventListener("input", () => {
    const draft = getDraft();
    if (!draft) return;
    const trimmed = nameInput.value.trim();
    clearNameSaveTimer();
    if (!trimmed) {
      draft.name = titleEl.textContent = lastValidName || draft.name?.trim() || "Моя поза";
      return;
    }
    lastValidName = draft.name = titleEl.textContent = trimmed;
    if (getState().savedCalibrations.some((c) => c.id === draft.id)) {
      pendingSaveDraftId = draft.id;
      pendingSaveName = trimmed;
      nameSaveTimer = setTimeout(() => {
        clearNameSaveTimer();
        const latest = getDraft();
        if (latest && latest.id === draft.id && latest.name.trim()) {
          renameSavedCalibration(latest.id, latest.name);
        }
      }, 250);
    }
  });

  nameInput.addEventListener("blur", () => flushNameSync(true));
  nameInput.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    flushNameSync(true);
    nameInput.blur?.();
  });

  return { initNameState, flushNameSync };
}
