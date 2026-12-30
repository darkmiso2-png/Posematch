import { t } from "../../core/i18n.js";
import { AudioFX } from "../../services/audioFx.js";
import { isNativeCapacitorRuntime } from "../../services/capacitorRuntime.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, updateSettings } from "../../state/store.js";
import { applyI18nTree, markI18n } from "../i18nDom.js";
import { createCoatingCard, createPrivacyBadge } from "./settingsCoatingCard.js";
import { createSettingsCoreSections } from "./settingsCoreSections.js";
import {
  createDiagnosticsTapToggle,
  downloadPosesJsonFile,
  exportPosesJsonWithNativeBridge
} from "./settingsDataHelpers.js";
import { createDiagnosticsSection } from "./settingsDiagnosticsSection.js";
import { createAboutPozyCard, createAppDataSection } from "./settingsExtraSections.js";
import { createSectionLabel } from "./settingsViewHelpers.js";

/**
 * @typedef {Object} SettingsScreenActions
 * @property {() => void} onOpenPrivacySheet
 * @property {() => void} onOpenLangSheet
 * @property {(fileSaved?: boolean) => void} onExportPoses
 * @property {() => void} onImportPoses
 * @property {(coating: import("../../core/types.js").CoatingTheme) => void} [onApplyCoating]
 * @property {(text: string, opts?: { star?: boolean, tone?: "default" | "error" }) => void} [onToast]
 * @property {() => void} [onReload]
 * @property {() => void} [onClearShots]
 * @property {() => void} [onReplayWelcome]
 * @property {() => void} [onOpenTour]
 */

/**
 * Экран 5: Настройки (рендерится в чистый контейнер #screen-settings).
 * @param {HTMLElement} root
 * @param {SettingsScreenActions} actions
 */
export function createSettingsScreen(root, actions) {
  let isExporting = false;
  let destroyed = false;

  const scroll = document.createElement("div");
  scroll.className = "settings-scroll";

  const secHead = document.createElement("div");
  secHead.className = "sec-head";
  const h1 = document.createElement("h1");
  markI18n(h1, "tab.settings");
  secHead.append(
    h1,
    createPrivacyBadge(() => {
      AudioFX.playTick();
      Haptics.tick();
      actions.onOpenPrivacySheet();
    })
  );
  scroll.appendChild(secHead);

  // 0. Оттенок интерфейса (4 оптические линзы сразу под шапкой)
  const coatingCard = createCoatingCard((coating) => {
    const prev = getState().settings.coating;
    if (prev === coating) return;
    const res = updateSettings({ coating });
    if (!res.ok && res.quotaExceeded) {
      actions.onApplyCoating?.(prev);
      actions.onToast?.(res.error || t("set.saveErr", getState().settings.lang), { tone: "error" });
      return;
    }
    actions.onApplyCoating?.(coating);
    AudioFX.themeChord(coating);
    Haptics.tap();
  });
  scroll.appendChild(coatingCard.el);

  // 1–3. Помощник позы, Съёмка и кадр, Видоискатель и качество
  const coreSections = createSettingsCoreSections({ onToast: actions.onToast });
  scroll.append(...coreSections.elements);

  // 4. Приложение и данные
  scroll.appendChild(createSectionLabel("set.appData"));
  const appData = createAppDataSection({
    onOpenLangSheet: () => {
      AudioFX.playTick();
      Haptics.tick();
      actions.onOpenLangSheet();
    },
    onExportPoses: () => {
      const s = getState();
      const allPoses = [...s.presets, ...s.savedCalibrations];
      if (!isNativeCapacitorRuntime()) {
        const fileSaved = downloadPosesJsonFile(allPoses);
        actions.onExportPoses(fileSaved);
        return;
      }
      if (isExporting) return;
      isExporting = true;
      void (async () => {
        try {
          const res = await exportPosesJsonWithNativeBridge(allPoses);
          if (destroyed || res.method === "aborted") return;
          if (res.ok) {
            AudioFX.opticalDroplet(true);
            Haptics.tick();
            actions.onToast?.(t("imp.savedFile", getState().settings.lang), { star: true });
            return;
          }
          actions.onExportPoses(false);
        } catch {
          if (!destroyed) actions.onExportPoses(false);
        } finally {
          isExporting = false;
        }
      })();
    },
    onImportPoses: () => {
      AudioFX.playTick();
      Haptics.tick();
      actions.onImportPoses();
    }
  });
  scroll.appendChild(appData.el);

  // 5. Диагностика (в нативном APK открыта сразу для тестеров; на вебе открывается 5 быстрыми нажатиями)
  const isNative = isNativeCapacitorRuntime();
  const diagnosticsWrap = document.createElement("div");
  diagnosticsWrap.className = "set-diagnostics-wrap";
  diagnosticsWrap.hidden = !isNative;
  diagnosticsWrap.setAttribute("aria-hidden", String(!isNative));
  const diag = createDiagnosticsSection({
    onToast: actions.onToast,
    onReload: actions.onReload,
    onClearShots: actions.onClearShots,
    onDialogOpenChange: (open) => {
      root.classList.toggle("has-alert-dialog", open);
      scroll.inert = open;
      scroll.setAttribute("aria-hidden", String(open));
    }
  });
  diagnosticsWrap.append(createSectionLabel("set.diagnostics"), diag.el);
  scroll.appendChild(diagnosticsWrap);

  const webDiagTapToggle = createDiagnosticsTapToggle((revealed) => {
    diagnosticsWrap.hidden = !revealed;
    diagnosticsWrap.setAttribute("aria-hidden", String(!revealed));
    if (revealed) AudioFX.opticalDroplet(true);
    else AudioFX.softDismiss();
  });
  const handleAboutTap = () => (isNative ? false : webDiagTapToggle());

  // 6. О приложении
  scroll.appendChild(createSectionLabel("set.about"));
  const aboutCard = createAboutPozyCard({
    onTap: handleAboutTap,
    onReplayWelcome: actions.onReplayWelcome,
    onOpenTour: actions.onOpenTour
  });
  scroll.appendChild(aboutCard.el);

  root.replaceChildren(scroll, diag.dialogEl);

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    const s = state.settings;
    applyI18nTree(root, s.lang);
    coreSections.update(s);
    appData.update(s.lang);
    coatingCard.update(s.coating);
    aboutCard.setLang(s.lang);
    aboutCard.setActive(state.currentScreen === "settings");
  }

  /** @param {boolean} active */
  function setActive(active) {
    aboutCard.setActive(active);
  }

  function cleanup() {
    diag.cancelPending();
    diag.closeDialog();
    aboutCard.setActive(false);
  }

  return {
    render,
    cleanup,
    setActive,
    isDialogOpen: () => diag.isDialogOpen(),
    closeDialog: () => diag.closeDialog(),
    destroy() {
      destroyed = true;
      diag.destroy();
      coreSections.destroy();
      aboutCard.destroy();
    }
  };
}
