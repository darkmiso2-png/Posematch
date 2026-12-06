import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { requestOrientationPermission } from "../../services/orientationService.js";
import { getState, updateSettings } from "../../state/store.js";
import { createDiagnosticsSection } from "./settingsDiagnosticsSection.js";
import { createDiagnosticsTapToggle, downloadPosesJsonFile } from "./settingsDataHelpers.js";
import {
  createAboutPozyCard,
  createAppDataSection,
  createAudioSettingsGroup,
  createEngineProfileRow
} from "./settingsExtraSections.js";
import {
  createCoatingCard,
  createPrivacyBadge,
  createSectionLabel,
  createSegmentedControl,
  createSettingsCard,
  createThresholdRow,
  createToggleRow
} from "./settingsViewHelpers.js";

const HINT_LANG_OPTIONS = /** @type {const} */ ([
  ["auto", "Авто"],
  ["RU", "RU"],
  ["EN", "EN"]
]);
const ASPECT_OPTIONS = /** @type {const} */ ([
  ["4:3", "4:3"],
  ["16:9", "16:9"],
  ["1:1", "1:1"],
  ["full", "Полный"]
]);
const TIMER_OPTIONS = /** @type {const} */ ([
  [0, "Выкл"],
  [3, "3 сек"],
  [5, "5 сек"],
  [10, "10 сек"]
]);
const CAMERA_OPTIONS = /** @type {const} */ ([
  ["rear", "Задняя"],
  ["front", "Передняя"]
]);

/**
 * @param {string} title
 * @param {HTMLElement} control
 */
function createStackRow(title, control) {
  const row = document.createElement("div");
  row.className = "set-row set-row--static set-row--stack";
  const t = document.createElement("div");
  t.className = "set-title";
  t.textContent = title;
  row.append(t, control);
  return row;
}

/**
 * @typedef {Object} SettingsScreenActions
 * @property {() => void} onOpenPrivacySheet
 * @property {() => void} onOpenLangSheet
 * @property {() => void} onExportPoses
 * @property {() => void} onImportPoses
 * @property {(coating: import("../../core/types.js").CoatingTheme) => void} [onApplyCoating]
 * @property {(text: string, opts?: { star?: boolean, tone?: "default" | "error" }) => void} [onToast]
 * @property {() => void} [onReload]
 */

/**
 * Экран 5: Настройки (рендерится в чистый контейнер #screen-settings).
 * @param {HTMLElement} root
 * @param {SettingsScreenActions} actions
 */
export function createSettingsScreen(root, actions) {
  let lastThresholdVal = getState().settings.autoThreshold;

  const scroll = document.createElement("div");
  scroll.className = "settings-scroll";

  const secHead = document.createElement("div");
  secHead.className = "sec-head";
  const h1 = document.createElement("h1");
  h1.textContent = "Настройки";
  secHead.append(
    h1,
    createPrivacyBadge(() => {
      AudioFX.playTick();
      Haptics.tick();
      actions.onOpenPrivacySheet();
    })
  );
  scroll.appendChild(secHead);

  // 1. Помощник позы
  scroll.appendChild(createSectionLabel("Помощник позы"));
  const coachCard = createSettingsCard();
  const rowPark = createToggleRow(
    "parktronic",
    "Парктроник",
    "Цветная рамка, подсказки и звуковой отклик",
    () => {
      const next = !getState().settings.parktronic;
      AudioFX.toggleSwitch(next);
      Haptics.tick();
      updateSettings({ parktronic: next });
    }
  );
  const rowThreshold = createThresholdRow((nextVal) => {
    const dir = nextVal >= lastThresholdVal ? 1 : -1;
    lastThresholdVal = nextVal;
    AudioFX.playDetent((nextVal - 70) / 25, dir);
    Haptics.tick();
    updateSettings({ autoThreshold: nextVal });
  });

  const voiceGroup = document.createElement("div");
  voiceGroup.className = "set-voice-group";
  const rowVoice = createToggleRow(
    "voiceHints",
    "Голосовые подсказки",
    "Офлайн-подсказки по позе во время съёмки",
    () => {
      const next = !getState().settings.voiceHints;
      AudioFX.toggleSwitch(next);
      Haptics.tick();
      updateSettings({ voiceHints: next });
    },
    "set-voice-head"
  );
  const voiceSubrow = document.createElement("div");
  voiceSubrow.className = "set-voice-subrow set-voice-subrow--stack set-row--stack";
  const voiceSubCopy = document.createElement("div");
  voiceSubCopy.className = "set-voice-subcopy";
  const voiceSubTitle = document.createElement("div");
  voiceSubTitle.className = "set-subrow-title";
  voiceSubTitle.textContent = "Язык подсказок";
  const voiceSubMeta = document.createElement("div");
  voiceSubMeta.className = "set-subrow-meta";
  voiceSubCopy.append(voiceSubTitle, voiceSubMeta);

  const hintLangSeg = createSegmentedControl({
    ariaLabel: "Язык подсказок",
    options: HINT_LANG_OPTIONS,
    extraClass: "seg-track--hint",
    onSelect: (hintLang) => {
      AudioFX.tabClick();
      Haptics.tick();
      updateSettings({ hintLang });
    }
  });
  const engineProfileRow = createEngineProfileRow((engineProfile) => {
    AudioFX.tabClick();
    Haptics.tick();
    updateSettings({ engineProfile });
  });
  voiceSubrow.append(voiceSubCopy, hintLangSeg.el);
  voiceGroup.append(rowVoice.el, voiceSubrow);
  coachCard.append(rowPark.el, rowThreshold.el, voiceGroup, engineProfileRow.el);
  scroll.appendChild(coachCard);

  // 2. Съёмка и кадр
  scroll.appendChild(createSectionLabel("Съёмка и кадр"));
  const shootCard = createSettingsCard();
  const aspectSeg = createSegmentedControl({
    ariaLabel: "Формат кадра",
    options: ASPECT_OPTIONS,
    onSelect: (aspectRatio) => {
      AudioFX.tabClick();
      Haptics.tick();
      updateSettings({ aspectRatio });
    }
  });
  const timerSeg = createSegmentedControl({
    ariaLabel: "Таймер",
    options: TIMER_OPTIONS,
    tabnum: true,
    onSelect: (timer) => {
      AudioFX.tabClick();
      Haptics.tick();
      updateSettings({ timer });
    }
  });
  const cameraSeg = createSegmentedControl({
    ariaLabel: "Камера по умолчанию",
    options: CAMERA_OPTIONS,
    onSelect: (defaultCamera) => {
      AudioFX.tabClick();
      Haptics.tick();
      updateSettings({ defaultCamera, activeDeviceId: "" });
    }
  });
  shootCard.append(
    createStackRow("Формат кадра", aspectSeg.el),
    createStackRow("Таймер", timerSeg.el),
    createStackRow("Камера по умолчанию", cameraSeg.el)
  );
  scroll.appendChild(shootCard);

  // 3. Видоискатель и качество
  scroll.appendChild(createSectionLabel("Видоискатель и качество"));
  const viewCard = createSettingsCard();
  const rowGrid = createToggleRow("grid", "Сетка 3×3", undefined, () => {
    const next = !getState().settings.grid;
    AudioFX.toggleSwitch(next);
    Haptics.tick();
    updateSettings({ grid: next });
  });
  const rowHorizon = createToggleRow(
    "horizonLevel",
    "Уровень горизонта",
    "Подсвечивает ровный горизонт при 0°",
    () => {
      const next = !getState().settings.horizonLevel;
      if (next) void requestOrientationPermission();
      AudioFX.toggleSwitch(next);
      Haptics.tick();
      updateSettings({ horizonLevel: next });
    }
  );
  const rowMirrorFront = createToggleRow(
    "mirrorFront",
    "Зеркалить переднюю камеру",
    undefined,
    () => {
      const next = !getState().settings.mirrorFrontCamera;
      AudioFX.toggleSwitch(next);
      Haptics.tick();
      updateSettings({ mirrorFrontCamera: next });
    }
  );
  const rowHd = createToggleRow(
    "hdQuality",
    "HD-качество",
    "Максимальное разрешение при сохранении",
    () => {
      const next = !getState().settings.hdQuality;
      AudioFX.toggleSwitch(next);
      Haptics.tick();
      updateSettings({ hdQuality: next });
    }
  );

  const audioGroup = createAudioSettingsGroup();
  viewCard.append(rowGrid.el, rowHorizon.el, rowMirrorFront.el, rowHd.el, audioGroup.el);
  scroll.appendChild(viewCard);

  // 4. Приложение и данные
  scroll.appendChild(createSectionLabel("Приложение и данные"));
  const appData = createAppDataSection({
    onOpenLangSheet: () => {
      AudioFX.playTick();
      Haptics.tick();
      actions.onOpenLangSheet();
    },
    onExportPoses: () => {
      const s = getState();
      downloadPosesJsonFile([...s.presets, ...s.savedCalibrations]);
      actions.onExportPoses();
    },
    onImportPoses: () => {
      AudioFX.playTick();
      Haptics.tick();
      actions.onImportPoses();
    }
  });
  scroll.appendChild(appData.el);

  // 5. Оттенок интерфейса
  const coatingCard = createCoatingCard((coating) => {
    if (getState().settings.coating === coating) return;
    actions.onApplyCoating?.(coating);
    AudioFX.themeChord(coating);
    Haptics.tap();
    updateSettings({ coating });
  });
  scroll.appendChild(coatingCard.el);

  // 6. Диагностика (скрыта по умолчанию, открывается 5 быстрыми нажатиями на Pozy v1.2)
  const diagnosticsWrap = document.createElement("div");
  diagnosticsWrap.className = "set-diagnostics-wrap";
  diagnosticsWrap.hidden = true;
  diagnosticsWrap.setAttribute("aria-hidden", "true");
  const diag = createDiagnosticsSection({ onToast: actions.onToast, onReload: actions.onReload });
  diagnosticsWrap.append(createSectionLabel("Диагностика"), diag.el);
  scroll.appendChild(diagnosticsWrap);

  const handleAboutTap = createDiagnosticsTapToggle((revealed) => {
    diagnosticsWrap.hidden = !revealed;
    diagnosticsWrap.setAttribute("aria-hidden", String(!revealed));
    if (revealed) AudioFX.opticalDroplet(true);
    actions.onToast?.(revealed ? "Диагностика открыта" : "Диагностика скрыта");
  });

  // 7. О приложении
  scroll.appendChild(createSectionLabel("О приложении"));
  const aboutCard = createAboutPozyCard({ onTap: handleAboutTap });
  scroll.appendChild(aboutCard.el);

  root.replaceChildren(scroll);

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    const s = state.settings;
    lastThresholdVal = s.autoThreshold;
    rowPark.setChecked(s.parktronic);
    rowThreshold.update(s.autoThreshold);
    rowVoice.setChecked(s.voiceHints);
    voiceSubrow.classList.toggle("is-disabled", !s.voiceHints);
    voiceSubrow.setAttribute("aria-disabled", String(!s.voiceHints));
    voiceSubMeta.textContent =
      s.hintLang === "auto"
        ? `Как интерфейс (${s.lang})`
        : s.hintLang === "RU"
          ? "Русский"
          : "English";
    hintLangSeg.update(s.hintLang, !s.voiceHints);
    engineProfileRow.update(s.engineProfile);
    aspectSeg.update(s.aspectRatio);
    timerSeg.update(s.timer);
    cameraSeg.update(s.defaultCamera);
    rowGrid.setChecked(s.grid);
    rowHorizon.setChecked(s.horizonLevel);
    rowMirrorFront.setChecked(s.mirrorFrontCamera);
    rowHd.setChecked(s.hdQuality);
    audioGroup.update(s);
    appData.update(s.lang);
    coatingCard.update(s.coating);
    aboutCard.setActive(state.currentScreen === "settings");
  }

  return {
    render,
    destroy() {
      [
        rowPark,
        rowVoice,
        rowGrid,
        rowHorizon,
        rowMirrorFront,
        rowHd,
        audioGroup,
        aboutCard
      ].forEach((c) => c.destroy());
    }
  };
}
