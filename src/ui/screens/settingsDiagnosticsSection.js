import { SUPPORT_ISSUE_URL, formatDiagnosticsReport } from "../../core/diagnosticsLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { playErrorThud } from "../../services/audioFxV13.js";
import { copyTextSafe } from "../../services/clipboardService.js";
import {
  collectDiagnosticsSnapshot,
  resetServiceWorkerCache
} from "../../services/diagnosticsService.js";
import { Haptics } from "../../services/hapticsService.js";
import { createUiIcon } from "../uiIcons.js";
import { createSettingsCacheResetDialog } from "./settingsCacheResetDialog.js";
import { createSettingsCard } from "./settingsViewHelpers.js";

const CACHE_RESET_RELOAD_DELAY_MS = 400;

/**
 * @param {string} titleText
 * @param {string} subText
 * @param {import("../uiIcons.js").UiIconName} iconName
 * @returns {{ copy: HTMLDivElement, val: HTMLSpanElement }}
 */
function createRowContent(titleText, subText, iconName) {
  const copy = document.createElement("div");
  const title = document.createElement("div");
  title.className = "set-title";
  title.textContent = titleText;
  const sub = document.createElement("div");
  sub.className = "set-sub";
  sub.textContent = subText;
  copy.append(title, sub);

  const val = document.createElement("span");
  val.className = "set-val";
  val.appendChild(createUiIcon(iconName, 15, 1.9));
  return { copy, val };
}

/**
 * Секция «Диагностика» в Настройках: копирование отчёта, сброс кэша SW и ссылка поддержки.
 * @param {{
 *   onToast?: (text: string, opts?: { star?: boolean, tone?: "default" | "error" }) => void,
 *   onReload?: () => void,
 *   onDialogOpenChange?: (open: boolean) => void
 * }} [actions]
 */
export function createDiagnosticsSection(actions = {}) {
  const card = createSettingsCard();
  let isBusy = false;
  let destroyed = false;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let reloadTimerId = null;

  const clearReloadTimer = () => {
    if (reloadTimerId === null) return;
    if (typeof window !== "undefined" && typeof window.clearTimeout === "function") {
      window.clearTimeout(reloadTimerId);
    } else {
      clearTimeout(reloadTimerId);
    }
    reloadTimerId = null;
  };

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "set-row";
  copyBtn.dataset.action = "copy-diagnostics";
  const copyContent = createRowContent(
    "Скопировать отчёт",
    "Версия, WebGL, камера и последние 5 ошибок",
    "download"
  );
  copyBtn.append(copyContent.copy, copyContent.val);
  copyBtn.addEventListener("click", () => {
    if (isBusy) return;
    isBusy = true;
    void collectDiagnosticsSnapshot()
      .then((snapshot) => copyTextSafe(formatDiagnosticsReport(snapshot)))
      .then((copied) => {
        if (destroyed) return;
        if (copied) {
          AudioFX.opticalDroplet(true);
          Haptics.tick();
          actions.onToast?.("Отчёт скопирован", { star: true });
        } else {
          playErrorThud(false);
          Haptics.tick();
          actions.onToast?.("Не удалось скопировать отчёт", { tone: "error" });
        }
      })
      .catch(() => {
        if (destroyed) return;
        playErrorThud(false);
        Haptics.tick();
        actions.onToast?.("Не удалось скопировать отчёт", { tone: "error" });
      })
      .finally(() => {
        isBusy = false;
      });
  });

  const runCacheReset = () => {
    if (isBusy) return;
    isBusy = true;
    void resetServiceWorkerCache()
      .then((res) => {
        if (destroyed) {
          isBusy = false;
          return;
        }
        if (res.ok) {
          actions.onToast?.("Кэш сброшен — обновляю...");
        } else {
          playErrorThud(false);
          Haptics.tick();
          actions.onToast?.("Не удалось полностью очистить кэш", { tone: "error" });
        }
        clearReloadTimer();
        const schedule =
          typeof window !== "undefined" && typeof window.setTimeout === "function"
            ? window.setTimeout.bind(window)
            : setTimeout;
        reloadTimerId = schedule(() => {
          reloadTimerId = null;
          isBusy = false;
          if (destroyed) return;
          if (typeof actions.onReload === "function") {
            actions.onReload();
          } else if (typeof window !== "undefined" && window.location?.reload) {
            window.location.reload();
          }
        }, CACHE_RESET_RELOAD_DELAY_MS);
      })
      .catch(() => {
        isBusy = false;
        if (destroyed) return;
        playErrorThud(false);
        Haptics.tick();
        actions.onToast?.("Не удалось полностью очистить кэш", { tone: "error" });
      });
  };

  const resetDialog = createSettingsCacheResetDialog({
    onConfirm: runCacheReset,
    onOpenChange: actions.onDialogOpenChange
  });

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "set-row";
  resetBtn.dataset.action = "reset-sw-cache";
  const resetContent = createRowContent(
    "Сбросить кэш приложения",
    "Очистит кэш Service Worker и обновит экран",
    "reset"
  );
  resetBtn.append(resetContent.copy, resetContent.val);
  resetBtn.addEventListener("click", () => {
    if (isBusy) return;
    AudioFX.playTick();
    Haptics.tick();
    resetDialog.open(resetBtn);
  });

  const issueLink = document.createElement("a");
  issueLink.className = "set-row";
  issueLink.dataset.action = "report-issue";
  issueLink.href = SUPPORT_ISSUE_URL;
  issueLink.target = "_blank";
  issueLink.rel = "noopener noreferrer";
  const issueContent = createRowContent(
    "Сообщить о проблеме",
    "Откроет страницу поддержки на GitHub",
    "next"
  );
  issueLink.append(issueContent.copy, issueContent.val);

  card.append(copyBtn, resetBtn, issueLink);

  return {
    el: card,
    dialogEl: resetDialog.el,
    closeDialog() {
      resetDialog.close(false);
    },
    destroy() {
      destroyed = true;
      resetDialog.destroy();
      clearReloadTimer();
      isBusy = false;
    }
  };
}
