import { SUPPORT_ISSUE_URL, formatDiagnosticsReport } from "../../core/diagnosticsLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { copyTextSafe } from "../../services/clipboardService.js";
import {
  collectDiagnosticsSnapshot,
  resetServiceWorkerCache
} from "../../services/diagnosticsService.js";
import { Haptics } from "../../services/hapticsService.js";
import { createUiIcon } from "../uiIcons.js";
import { createSettingsCard } from "./settingsViewHelpers.js";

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
 *   onReload?: () => void
 * }} [actions]
 */
export function createDiagnosticsSection(actions = {}) {
  const card = createSettingsCard();
  let isBusy = false;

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
        if (copied) {
          AudioFX.opticalDroplet(true);
          Haptics.tick();
          actions.onToast?.("Отчёт скопирован", { star: true });
        } else {
          actions.onToast?.("Не удалось скопировать отчёт", { tone: "error" });
        }
      })
      .finally(() => {
        isBusy = false;
      });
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
    isBusy = true;
    AudioFX.playTick();
    Haptics.tick();
    void resetServiceWorkerCache()
      .then((res) => {
        if (res.ok) {
          actions.onToast?.("Кэш сброшен — обновляю...");
        } else {
          actions.onToast?.("Не удалось полностью очистить кэш", { tone: "error" });
        }
        if (typeof actions.onReload === "function") {
          actions.onReload();
        } else if (typeof window !== "undefined" && window.location?.reload) {
          window.location.reload();
        }
      })
      .finally(() => {
        isBusy = false;
      });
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
    el: card
  };
}
