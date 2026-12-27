import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { requestOrientationPermission } from "../../services/orientationService.js";
import { getState, updateSettings } from "../../state/store.js";
import { createAudioSettingsGroup, createEngineProfileRow } from "./settingsExtraSections.js";
import {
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
 * Секции 1–3 экрана Настроек: «Помощник позы», «Съёмка и кадр», «Видоискатель и качество».
 * Выделено из `settingsScreen.js` для соблюдения бюджета строк.
 * @param {{ onToast?: (text: string, opts?: { star?: boolean, tone?: "default" | "error" }) => void }} [options]
 */
export function createSettingsCoreSections(options = {}) {
  let lastThresholdVal = getState().settings.autoThreshold;

  /** @param {Partial<import("../../core/types.js").AppSettings>} patch */
  function commitSetting(patch) {
    const res = updateSettings(patch);
    if (!res.ok && res.quotaExceeded) {
      options.onToast?.(res.error || "Не удалось сохранить настройку", { tone: "error" });
    }
    return res;
  }

  // 1. Помощник позы
  const coachLabel = createSectionLabel("Помощник позы");
  const coachCard = createSettingsCard();
  const rowPark = createToggleRow(
    "parktronic",
    "Сигналы наведения",
    "Цветная рамка, подсказки и звуковой отклик",
    () => {
      const next = !getState().settings.parktronic;
      AudioFX.toggleSwitch(next);
      Haptics.tick();
      commitSetting({ parktronic: next });
    }
  );
  const rowThreshold = createThresholdRow((nextVal) => {
    const dir = nextVal >= lastThresholdVal ? 1 : -1;
    lastThresholdVal = nextVal;
    AudioFX.playDetent((nextVal - 70) / 25, dir);
    Haptics.tick();
    commitSetting({ autoThreshold: nextVal });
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
      commitSetting({ voiceHints: next });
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
      commitSetting({ hintLang });
    }
  });
  const engineProfileRow = createEngineProfileRow((engineProfile) => {
    AudioFX.tabClick();
    Haptics.tick();
    commitSetting({ engineProfile });
  });
  voiceSubrow.append(voiceSubCopy, hintLangSeg.el);
  voiceGroup.append(rowVoice.el, voiceSubrow);
  coachCard.append(rowPark.el, rowThreshold.el, voiceGroup, engineProfileRow.el);

  // 2. Съёмка и кадр
  const shootLabel = createSectionLabel("Съёмка и кадр");
  const shootCard = createSettingsCard();
  const aspectSeg = createSegmentedControl({
    ariaLabel: "Формат кадра",
    options: ASPECT_OPTIONS,
    onSelect: (aspectRatio) => {
      AudioFX.tabClick();
      Haptics.tick();
      commitSetting({ aspectRatio });
    }
  });
  const timerSeg = createSegmentedControl({
    ariaLabel: "Таймер",
    options: TIMER_OPTIONS,
    tabnum: true,
    onSelect: (timer) => {
      AudioFX.tabClick();
      Haptics.tick();
      commitSetting({ timer });
    }
  });
  const cameraSeg = createSegmentedControl({
    ariaLabel: "Камера по умолчанию",
    options: CAMERA_OPTIONS,
    onSelect: (defaultCamera) => {
      AudioFX.tabClick();
      Haptics.tick();
      commitSetting({ defaultCamera, activeDeviceId: "" });
    }
  });
  shootCard.append(
    createStackRow("Формат кадра", aspectSeg.el),
    createStackRow("Таймер", timerSeg.el),
    createStackRow("Камера по умолчанию", cameraSeg.el)
  );

  // 3. Видоискатель и качество
  const viewLabel = createSectionLabel("Видоискатель и качество");
  const viewCard = createSettingsCard();
  const rowGrid = createToggleRow("grid", "Сетка 3×3", undefined, () => {
    const next = !getState().settings.grid;
    AudioFX.toggleSwitch(next);
    Haptics.tick();
    commitSetting({ grid: next });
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
      commitSetting({ horizonLevel: next });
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
      commitSetting({ mirrorFrontCamera: next });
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
      commitSetting({ hdQuality: next });
    }
  );

  const audioGroup = createAudioSettingsGroup({
    onQuotaError: (error) => options.onToast?.(error, { tone: "error" })
  });
  viewCard.append(rowGrid.el, rowHorizon.el, rowMirrorFront.el, rowHd.el, audioGroup.el);

  /** @param {import("../../core/types.js").AppSettings} s */
  function update(s) {
    lastThresholdVal = s.autoThreshold;
    rowPark.setChecked(s.parktronic);
    rowThreshold.update(s.autoThreshold);
    rowVoice.setChecked(s.voiceHints);
    rowVoice.setSubtitle(
      s.voiceHints
        ? "Офлайн-подсказки по позе во время съёмки"
        : "Выключено — настройки языка скрыты"
    );
    voiceSubrow.hidden = !s.voiceHints;
    voiceSubrow.classList.toggle("is-collapsed", !s.voiceHints);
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
  }

  function destroy() {
    [rowPark, rowVoice, rowGrid, rowHorizon, rowMirrorFront, rowHd, audioGroup].forEach((c) =>
      c.destroy()
    );
  }

  return {
    elements: [coachLabel, coachCard, shootLabel, shootCard, viewLabel, viewCard],
    update,
    destroy
  };
}
