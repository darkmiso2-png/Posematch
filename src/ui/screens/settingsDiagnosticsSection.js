import { SUPPORT_ISSUE_URL, formatDiagnosticsReport } from "../../core/diagnosticsLogic.js";
import { t } from "../../core/i18n.js";
import { AudioFX } from "../../services/audioFx.js";
import { playErrorThud } from "../../services/audioFxV13.js";
import { getCapacitorPlugin, isNativeCapacitorRuntime } from "../../services/capacitorRuntime.js";
import { copyTextSafe } from "../../services/clipboardService.js";
import {
  collectDiagnosticsSnapshot,
  resetNativeAppCache,
  resetServiceWorkerCache
} from "../../services/diagnosticsService.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState } from "../../state/store.js";
import { markI18n } from "../i18nDom.js";
import { createUiIcon } from "../uiIcons.js";
import { createSettingsCacheResetDialog } from "./settingsCacheResetDialog.js";
import { createSettingsCard } from "./settingsViewHelpers.js";

const CACHE_RESET_RELOAD_DELAY_MS = 400;

/** @param {unknown} err @returns {boolean} */
function isShareCanceledError(err) {
  if (!err || typeof err !== "object") return false;
  const e = /** @type {{ name?: unknown, message?: unknown }} */ (err);
  return /abort|cancel/i.test(`${String(e.name || "")} ${String(e.message || "")}`);
}

/**
 * @param {string} titleKey
 * @param {string} subKey
 * @param {import("../uiIcons.js").UiIconName} iconName
 * @returns {{ copy: HTMLDivElement, val: HTMLSpanElement }}
 */
function createRowContent(titleKey, subKey, iconName) {
  const copy = document.createElement("div");
  const title = document.createElement("div");
  title.className = "set-title";
  markI18n(title, titleKey);
  const sub = document.createElement("div");
  sub.className = "set-sub";
  markI18n(sub, subKey);
  copy.append(title, sub);

  const val = document.createElement("span");
  val.className = "set-val";
  val.appendChild(createUiIcon(iconName, 15, 1.9));
  return { copy, val };
}

/**
 * Секция «Диагностика» в Настройках: копирование отчёта, сброс кэша и ссылка поддержки.
 * @param {{
 *   onToast?: (text: string, opts?: { star?: boolean, tone?: "default" | "error" }) => void,
 *   onReload?: () => void,
 *   onClearShots?: () => void,
 *   onDialogOpenChange?: (open: boolean) => void
 * }} [actions]
 */
export function createDiagnosticsSection(actions = {}) {
  const isNative = isNativeCapacitorRuntime();
  const card = createSettingsCard();
  let isBusy = false;
  let destroyed = false;
  let opGen = 0;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let reloadTimerId = null;

  const isStale = (/** @type {number} */ gen) => destroyed || gen !== opGen;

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
  copyBtn.setAttribute("data-action", "copy-diagnostics");
  const copyContent = createRowContent(
    "set.diagCopy",
    isNative ? "set.diagCopySubNative" : "set.diagCopySub",
    "download"
  );
  copyBtn.append(copyContent.copy, copyContent.val);
  copyBtn.addEventListener("click", () => {
    if (isBusy) return;
    isBusy = true;
    const myGen = ++opGen;
    const lang = getState().settings.lang;
    void (async () => {
      try {
        const snapshot = await collectDiagnosticsSnapshot();
        if (isStale(myGen)) return;
        const report = formatDiagnosticsReport(snapshot, lang);
        const copied = await copyTextSafe(report);
        if (isStale(myGen)) return;
        const curLang = getState().settings.lang;
        if (copied) {
          AudioFX.opticalDroplet(true);
          Haptics.tick();
          actions.onToast?.(t("set.diagCopied", curLang), { star: true });
          return;
        }
        const sharePlugin = isNativeCapacitorRuntime() ? getCapacitorPlugin("Share") : null;
        if (sharePlugin && typeof sharePlugin.share === "function") {
          try {
            const shareRes = await sharePlugin.share({ title: "Pozy Diagnostics", text: report });
            if (isStale(myGen)) return;
            const picked =
              typeof shareRes?.activityType === "string" && shareRes.activityType.trim().length > 0;
            if (picked) {
              AudioFX.opticalDroplet(true);
              Haptics.tick();
              actions.onToast?.(t("set.diagShared", getState().settings.lang), { star: true });
            }
            return;
          } catch (shareErr) {
            if (isStale(myGen) || isShareCanceledError(shareErr)) return;
          }
        }
        if (isStale(myGen)) return;
        playErrorThud(false);
        Haptics.tick();
        actions.onToast?.(t("set.diagCopyErr", getState().settings.lang), { tone: "error" });
      } catch {
        if (isStale(myGen)) return;
        playErrorThud(false);
        Haptics.tick();
        actions.onToast?.(t("set.diagCopyErr", getState().settings.lang), { tone: "error" });
      } finally {
        if (myGen === opGen) isBusy = false;
      }
    })();
  });

  const runCacheReset = () => {
    if (isBusy) return;
    isBusy = true;
    const myGen = ++opGen;
    if (isNativeCapacitorRuntime()) {
      void resetNativeAppCache({ onClearShots: actions.onClearShots })
        .then((res) => {
          if (myGen === opGen) isBusy = false;
          if (isStale(myGen)) return;
          const curLang = getState().settings.lang;
          if (res.ok) {
            AudioFX.opticalDroplet(true);
            Haptics.tick();
            actions.onToast?.(t("set.diagClearedNative", curLang), { star: true });
          } else {
            playErrorThud(false);
            Haptics.tick();
            actions.onToast?.(t("set.diagResetErr", curLang), { tone: "error" });
          }
        })
        .catch(() => {
          if (myGen === opGen) isBusy = false;
          if (isStale(myGen)) return;
          playErrorThud(false);
          Haptics.tick();
          actions.onToast?.(t("set.diagResetErr", getState().settings.lang), { tone: "error" });
        });
      return;
    }
    void resetServiceWorkerCache()
      .then((res) => {
        if (isStale(myGen)) {
          if (myGen === opGen) isBusy = false;
          return;
        }
        const curLang = getState().settings.lang;
        if (res.ok) {
          actions.onToast?.(t("set.diagCleared", curLang));
        } else {
          playErrorThud(false);
          Haptics.tick();
          actions.onToast?.(t("set.diagResetErr", curLang), { tone: "error" });
        }
        clearReloadTimer();
        const schedule =
          typeof window !== "undefined" && typeof window.setTimeout === "function"
            ? window.setTimeout.bind(window)
            : setTimeout;
        reloadTimerId = schedule(() => {
          reloadTimerId = null;
          if (myGen === opGen) isBusy = false;
          if (isStale(myGen)) return;
          if (typeof actions.onReload === "function") {
            actions.onReload();
          } else if (typeof window !== "undefined" && window.location?.reload) {
            window.location.reload();
          }
        }, CACHE_RESET_RELOAD_DELAY_MS);
      })
      .catch(() => {
        if (myGen === opGen) isBusy = false;
        if (isStale(myGen)) return;
        playErrorThud(false);
        Haptics.tick();
        actions.onToast?.(t("set.diagResetErr", getState().settings.lang), { tone: "error" });
      });
  };

  const resetDialog = createSettingsCacheResetDialog({
    isNative,
    onConfirm: runCacheReset,
    onOpenChange: actions.onDialogOpenChange
  });

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "set-row";
  resetBtn.dataset.action = "reset-sw-cache";
  resetBtn.setAttribute("data-action", "reset-sw-cache");
  const resetContent = createRowContent(
    "set.diagReset",
    isNative ? "set.diagResetSubNative" : "set.diagResetSub",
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
  issueLink.setAttribute("data-action", "report-issue");
  issueLink.href = SUPPORT_ISSUE_URL;
  issueLink.target = "_blank";
  issueLink.rel = "noopener noreferrer";
  const issueContent = createRowContent("set.diagIssue", "set.diagIssueSub", "next");
  issueLink.append(issueContent.copy, issueContent.val);

  card.append(copyBtn, resetBtn, issueLink);

  return {
    el: card,
    dialogEl: resetDialog.el,
    isDialogOpen: () => resetDialog.isOpen(),
    closeDialog() {
      resetDialog.close(false);
    },
    cancelPending() {
      opGen += 1;
      clearReloadTimer();
      isBusy = false;
    },
    destroy() {
      destroyed = true;
      opGen += 1;
      resetDialog.destroy();
      clearReloadTimer();
      isBusy = false;
    }
  };
}
