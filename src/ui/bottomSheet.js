import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import {
  renderImportPosesSheet,
  renderPrivacySheet,
  renderUiLangSheet
} from "./bottomSheetViews.js";

/**
 * @typedef {"privacy" | "uiLang" | "importPoses" | string} SheetKind
 * @typedef {(panel: HTMLElement, payload: Record<string, unknown>, ctx: import("./bottomSheetViews.js").SheetRenderContext) => void} SheetViewRenderer
 *
 * @typedef {Object} BottomSheetOptions
 * @property {HTMLElement} container
 * @property {() => import("../core/types.js").UiLang} getUiLang
 * @property {(lang: import("../core/types.js").UiLang) => void} onSelectUiLang
 * @property {(rawJson: string) => boolean | import("../core/shareTargetLogic.js").ImportPosesJsonResult} onImportPosesJson
 * @property {() => void} [onOpenMyPoses]
 * @property {() => void} [onBeforeOpen]
 */

/**
 * Единый расширяемый контроллер нижних шторок (BottomSheet).
 * Поддерживает встроенные шторки (privacy, uiLang, importPoses) и регистрацию новых (0.3 / 0.6b / 0.15).
 * @param {BottomSheetOptions} options
 */
export function createBottomSheetController(options) {
  const { container, getUiLang, onSelectUiLang, onImportPosesJson, onOpenMyPoses, onBeforeOpen } =
    options;

  /** @type {Map<string, SheetViewRenderer>} */
  const registry = new Map([
    ["privacy", (panel, _payload, ctx) => renderPrivacySheet(panel, ctx)],
    ["uiLang", (panel, _payload, ctx) => renderUiLangSheet(panel, ctx)],
    ["importPoses", (panel, _payload, ctx) => renderImportPosesSheet(panel, ctx)]
  ]);

  let openState = false;
  /** @type {string | null} */
  let activeKind = null;
  /** @type {Array<() => void>} */
  let activeCleanups = [];

  /** Реентрантно-безопасный запуск всех зарегистрированных cleanup-обработчиков текущей шторки. */
  function runActiveCleanups() {
    if (activeCleanups.length === 0) return;
    const pending = activeCleanups;
    activeCleanups = [];
    for (const fn of pending) {
      try {
        fn();
      } catch {
        // изолируем сбой отдельного cleanup
      }
    }
  }

  /** @param {() => void} fn */
  function registerCleanup(fn) {
    if (typeof fn === "function") activeCleanups.push(fn);
  }

  /** @returns {HTMLSpanElement} */
  function createSheetHandle() {
    const handle = document.createElement("span");
    handle.className = "sheet-handle";
    handle.setAttribute("aria-hidden", "true");
    return handle;
  }

  const BASE_PANEL_CLASS = "sheet glass glass--strong opal";

  function resetPanelClass() {
    panel.className = BASE_PANEL_CLASS;
  }

  container.className = "sheet-bg";
  container.setAttribute("aria-hidden", "true");

  const panel = document.createElement("div");
  resetPanelClass();
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "false");
  panel.appendChild(createSheetHandle());
  container.replaceChildren(panel);

  /**
   * Закрывает шторку. При явном закрытии (×, «Понятно», Escape) играет softDismiss + Haptics.tick.
   * @param {boolean} [explicit]
   */
  function close(explicit = false) {
    runActiveCleanups();
    resetPanelClass();
    if (!openState) return;
    if (explicit) {
      AudioFX.softDismiss();
      Haptics.tick();
    }
    openState = false;
    activeKind = null;
    container.classList.remove("is-open");
    container.setAttribute("aria-hidden", "true");
    panel.setAttribute("aria-modal", "false");
  }

  /**
   * Открывает шторку указанного типа.
   * @param {SheetKind} kind
   * @param {Record<string, unknown>} [payload]
   * @returns {boolean}
   */
  function open(kind, payload = {}) {
    const renderer = registry.get(kind);
    if (!renderer) return false;

    runActiveCleanups();
    onBeforeOpen?.();
    resetPanelClass();
    panel.scrollTop = 0;
    panel.replaceChildren(createSheetHandle());

    let closedInRender = false;
    renderer(panel, payload, {
      close: (explicit = false) => {
        closedInRender = true;
        close(explicit);
      },
      uiLang: getUiLang(),
      onSelectUiLang,
      onImportPosesJson,
      ...(onOpenMyPoses ? { onOpenMyPoses } : {}),
      registerCleanup
    });

    if (closedInRender) {
      runActiveCleanups();
      resetPanelClass();
      openState = false;
      activeKind = null;
      container.classList.remove("is-open");
      container.setAttribute("aria-hidden", "true");
      panel.setAttribute("aria-modal", "false");
      return false;
    }

    openState = true;
    activeKind = kind;
    container.classList.add("is-open");
    container.setAttribute("aria-hidden", "false");
    panel.setAttribute("aria-modal", "true");
    return true;
  }

  /**
   * Регистрация дополнительных шаблонов шторок (для будущих задач 0.3 / 0.6b).
   * @param {string} kind
   * @param {SheetViewRenderer} renderer
   */
  function registerView(kind, renderer) {
    registry.set(kind, renderer);
  }

  /** @param {MouseEvent} e */
  function handleBackdropClick(e) {
    if (e.target === container) close(false);
  }

  /** @param {KeyboardEvent} e */
  function handleKeyDown(e) {
    if (e.key === "Escape" && openState) {
      close(true);
    }
  }

  container.addEventListener("click", handleBackdropClick);
  document.addEventListener("keydown", handleKeyDown);

  return {
    open,
    close,
    registerView,
    isOpen() {
      return openState;
    },
    getKind() {
      return activeKind;
    },
    destroy() {
      runActiveCleanups();
      container.removeEventListener("click", handleBackdropClick);
      document.removeEventListener("keydown", handleKeyDown);
    }
  };
}
