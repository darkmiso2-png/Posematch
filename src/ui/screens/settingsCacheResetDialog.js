import { AudioFX } from "../../services/audioFx.js";
import { isNativeCapacitorRuntime } from "../../services/capacitorRuntime.js";
import { Haptics } from "../../services/hapticsService.js";
import { markI18n } from "../i18nDom.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * Доступный диалог подтверждения сброса кэша приложения (`role="alertdialog"`).
 * На вебе предупреждает о сбросе кэша Service Worker и перезагрузке; в нативе — об очистке
 * временных снимков сессии и кэша вырезок без удаления сохранённых поз и настроек.
 * @param {{
 *   isNative?: boolean,
 *   lang?: import("../../core/types.js").UiLang,
 *   onConfirm: () => void,
 *   onCancel?: () => void,
 *   onOpenChange?: (open: boolean) => void
 * }} callbacks
 */
export function createSettingsCacheResetDialog(callbacks) {
  const isNative =
    typeof callbacks.isNative === "boolean" ? callbacks.isNative : isNativeCapacitorRuntime();
  const initialLang = callbacks.lang || "RU";
  let isOpen = false;
  /** @type {HTMLElement | null} */
  let openerEl = null;

  const backdrop = document.createElement("div");
  backdrop.className = "cache-reset-backdrop";
  backdrop.hidden = true;

  const dialog = document.createElement("div");
  dialog.className = "cache-reset-dialog glass glass--strong opal";
  dialog.setAttribute("role", "alertdialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", "cache-reset-title");
  dialog.setAttribute("aria-describedby", "cache-reset-desc");
  dialog.hidden = true;

  const head = document.createElement("div");
  head.className = "cache-reset-head";
  const iconWrap = document.createElement("span");
  iconWrap.className = "cache-reset-ic";
  iconWrap.setAttribute("aria-hidden", "true");
  iconWrap.appendChild(createUiIcon("reset", 18, 2));

  const title = document.createElement("h2");
  title.id = "cache-reset-title";
  title.className = "cache-reset-title";
  markI18n(title, isNative ? "set.cacheDlgTitleNative" : "set.cacheDlgTitle", "text", initialLang);
  head.append(iconWrap, title);

  const desc = document.createElement("p");
  desc.id = "cache-reset-desc";
  desc.className = "cache-reset-desc";
  markI18n(desc, isNative ? "set.cacheDlgDescNative" : "set.cacheDlgDesc", "text", initialLang);

  const actionsRow = document.createElement("div");
  actionsRow.className = "cache-reset-actions";

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "cache-reset-btn cache-reset-btn--cancel";
  cancelBtn.dataset.action = "cache-reset-cancel";
  cancelBtn.setAttribute("data-action", "cache-reset-cancel");
  markI18n(cancelBtn, "common.cancel", "text", initialLang);

  const confirmBtn = document.createElement("button");
  confirmBtn.type = "button";
  confirmBtn.className = "cache-reset-btn cache-reset-btn--danger";
  confirmBtn.dataset.action = "cache-reset-confirm";
  confirmBtn.setAttribute("data-action", "cache-reset-confirm");
  markI18n(
    confirmBtn,
    isNative ? "set.cacheDlgConfirmNative" : "set.cacheDlgConfirm",
    "text",
    initialLang
  );

  actionsRow.append(cancelBtn, confirmBtn);
  dialog.append(head, desc, actionsRow);
  backdrop.appendChild(dialog);

  /** @param {KeyboardEvent} e */
  function handleKeydown(e) {
    if (!isOpen) return;
    if (e.key === "Escape") {
      e.preventDefault?.();
      e.stopPropagation?.();
      close(true);
      return;
    }
    if (e.key === "Tab") {
      const active = typeof document !== "undefined" ? document.activeElement : null;
      e.preventDefault?.();
      if (e.shiftKey) (active === cancelBtn ? confirmBtn : cancelBtn).focus?.();
      else (active === confirmBtn ? cancelBtn : confirmBtn).focus?.();
    }
  }

  /** @param {boolean} [restoreFocus] */
  function close(restoreFocus = false) {
    if (!isOpen) return;
    isOpen = false;
    backdrop.hidden = true;
    dialog.hidden = true;
    callbacks.onOpenChange?.(false);
    if (typeof window !== "undefined") {
      window.removeEventListener?.("keydown", handleKeydown);
    }
    if (restoreFocus) {
      openerEl?.focus?.();
    }
    openerEl = null;
  }

  /** @param {HTMLElement | null} [triggerEl] */
  function open(triggerEl = null) {
    if (isOpen) return;
    isOpen = true;
    openerEl = triggerEl;
    backdrop.hidden = false;
    dialog.hidden = false;
    callbacks.onOpenChange?.(true);
    if (typeof window !== "undefined") {
      window.addEventListener?.("keydown", handleKeydown);
    }
    cancelBtn.focus?.();
  }

  cancelBtn.addEventListener("click", () => {
    AudioFX.softDismiss();
    Haptics.tick();
    close(true);
    callbacks.onCancel?.();
  });

  confirmBtn.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    close(false);
    callbacks.onConfirm();
  });

  backdrop.addEventListener("click", (e) => {
    if (e.target !== backdrop) return;
    AudioFX.softDismiss();
    Haptics.tick();
    close(true);
    callbacks.onCancel?.();
  });

  return {
    el: backdrop,
    dialog,
    open,
    close,
    isOpen: () => isOpen,
    destroy() {
      close(false);
    }
  };
}
