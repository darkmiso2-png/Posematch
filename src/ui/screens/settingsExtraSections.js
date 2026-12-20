import { APP_VERSION } from "../../core/diagnosticsLogic.js";
import { ENGINE_PROFILE_SUBTITLE } from "../../core/engineProfileLogic.js";
import { AudioFX, playKalimbaNote } from "../../services/audioFx.js";
import { previewShutterCombo, previewSoundProfile } from "../../services/audioProfiles.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, updateSettings } from "../../state/store.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";
import {
  POZY_EXPRESSIONS,
  POZY_SETTINGS_SUBTITLES,
  createSegmentedControl,
  createSettingsCard,
  createToggleRow
} from "./settingsViewHelpers.js";

const SOUND_PROFILE_OPTIONS = /** @type {const} */ ([
  ["kalimba", "Калимба"],
  ["studio", "Студия"]
]);
const SHUTTER_OPTIONS = /** @type {const} */ ([
  ["crystal", "Кристалл"],
  ["leica", "Leica M"],
  ["silk", "Шёлк"],
  ["drop", "Капля"]
]);

/** @param {import("../../core/types.js").ShutterSoundId} id */
function getShutterMeta(id) {
  if (id === "crystal") return "Чистый кристальный щелчок";
  if (id === "leica") return "Механика дальномерной камеры";
  if (id === "silk") return "Мягкий плёночный спуск";
  return "Лёгкая оптическая капля";
}

/**
 * Подгруппа «Звук затвора и отклика» (профиль Калимба/Студия + 4 затвора + кнопка ▶ Пример).
 */
export function createAudioSettingsGroup() {
  const group = document.createElement("div");
  group.className = "set-voice-group";

  const rowAudio = createToggleRow(
    "audioFxEnabled",
    "Звук затвора и отклика",
    "Затвор, парктроник и отклик интерфейса",
    () => {
      const next = !getState().settings.audioFxEnabled;
      AudioFX.setEnabled(next);
      AudioFX.toggleSwitch(next, false);
      Haptics.tick();
      updateSettings({ audioFxEnabled: next });
    },
    "set-voice-head"
  );

  const profileSubrow = document.createElement("div");
  profileSubrow.className = "set-voice-subrow set-voice-subrow--stack set-row--stack";
  const profileCopy = document.createElement("div");
  profileCopy.className = "set-voice-subcopy";
  const profileTitle = document.createElement("div");
  profileTitle.className = "set-subrow-title";
  profileTitle.textContent = "Профиль звука";
  const profileMeta = document.createElement("div");
  profileMeta.className = "set-subrow-meta";
  profileCopy.append(profileTitle, profileMeta);

  const profileSeg = createSegmentedControl({
    ariaLabel: "Профиль звука",
    options: SOUND_PROFILE_OPTIONS,
    extraClass: "seg-track--timbre",
    onSelect: (soundProfile) => {
      AudioFX.setSoundProfile(soundProfile);
      previewSoundProfile(AudioFX, soundProfile);
      Haptics.tick();
      updateSettings({ soundProfile });
    }
  });
  profileSubrow.append(profileCopy, profileSeg.el);

  const shutterSubrow = document.createElement("div");
  shutterSubrow.className = "set-voice-subrow set-voice-subrow--stack set-row--stack";
  const shutterHead = document.createElement("div");
  shutterHead.className = "set-subrow-head";
  const shutterCopy = document.createElement("div");
  shutterCopy.className = "set-voice-subcopy";
  const shutterTitle = document.createElement("div");
  shutterTitle.className = "set-subrow-title";
  shutterTitle.textContent = "Звук затвора";
  const shutterMeta = document.createElement("div");
  shutterMeta.className = "set-subrow-meta";
  shutterCopy.append(shutterTitle, shutterMeta);

  const previewBtn = document.createElement("button");
  previewBtn.type = "button";
  previewBtn.className = "set-combo-btn";
  const playGlyph = document.createElement("span");
  playGlyph.setAttribute("aria-hidden", "true");
  playGlyph.textContent = "▶";
  const playText = document.createElement("span");
  playText.textContent = "Пример";
  previewBtn.append(playGlyph, playText);
  previewBtn.addEventListener("click", () => {
    const s = getState().settings;
    previewShutterCombo(AudioFX, s.shutterSoundId, s.soundProfile);
    Haptics.tick();
  });
  shutterHead.append(shutterCopy, previewBtn);

  const shutterSeg = createSegmentedControl({
    ariaLabel: "Звук затвора",
    options: SHUTTER_OPTIONS,
    extraClass: "seg-track--shutter",
    onSelect: (shutterSoundId) => {
      AudioFX.setShutterSoundId(shutterSoundId);
      AudioFX.shutter(true, false, shutterSoundId);
      Haptics.tap();
      updateSettings({ shutterSoundId });
    }
  });
  shutterSubrow.append(shutterHead, shutterSeg.el);
  group.append(rowAudio.el, profileSubrow, shutterSubrow);

  return {
    el: group,
    /** @param {import("../../core/types.js").AppSettings} s */
    update(s) {
      const enabled = s.audioFxEnabled;
      rowAudio.setChecked(enabled);
      profileSubrow.classList.toggle("is-disabled", !enabled);
      profileSubrow.setAttribute("aria-disabled", String(!enabled));
      shutterSubrow.classList.toggle("is-disabled", !enabled);
      shutterSubrow.setAttribute("aria-disabled", String(!enabled));
      previewBtn.disabled = !enabled;
      profileMeta.textContent =
        s.soundProfile === "kalimba" ? "Тёплая пентатоника" : "Чистый студийный отклик";
      shutterMeta.textContent = getShutterMeta(s.shutterSoundId);
      profileSeg.update(s.soundProfile, !enabled);
      shutterSeg.update(s.shutterSoundId, !enabled);
    },
    destroy() {
      rowAudio.destroy();
    }
  };
}

/**
 * Секция «Приложение и данные»: Язык интерфейса, Экспорт поз и Импорт поз.
 * @param {{
 *   onOpenLangSheet: () => void,
 *   onExportPoses: () => void,
 *   onImportPoses: () => void
 * }} actions
 */
export function createAppDataSection(actions) {
  const card = createSettingsCard();

  const langBtn = document.createElement("button");
  langBtn.type = "button";
  langBtn.className = "set-row";
  langBtn.dataset.action = "ui-lang";

  const langCopy = document.createElement("div");
  const langTitle = document.createElement("div");
  langTitle.className = "set-title";
  langTitle.textContent = "Язык интерфейса";
  const langSub = document.createElement("div");
  langSub.className = "set-sub";
  langSub.textContent = "Язык меню и подписей приложения";
  langCopy.append(langTitle, langSub);

  const langVal = document.createElement("span");
  langVal.className = "set-val";
  const langValText = document.createElement("span");
  langValText.textContent = "Русский";
  langVal.append(langValText, createUiIcon("next", 14, 2));
  langBtn.append(langCopy, langVal);
  langBtn.addEventListener("click", actions.onOpenLangSheet);

  const ioSection = document.createElement("div");
  ioSection.className = "data-io-section";
  const ioRow = document.createElement("div");
  ioRow.className = "data-io-row";

  const exportBtn = document.createElement("button");
  exportBtn.type = "button";
  exportBtn.className = "data-io-btn";
  exportBtn.dataset.action = "export-poses";
  exportBtn.appendChild(createUiIcon("download", 16, 1.9));
  const exportSpan = document.createElement("span");
  exportSpan.textContent = "Экспорт поз";
  exportBtn.appendChild(exportSpan);
  exportBtn.addEventListener("click", actions.onExportPoses);

  const importBtn = document.createElement("button");
  importBtn.type = "button";
  importBtn.className = "data-io-btn";
  importBtn.dataset.action = "import-poses";
  importBtn.appendChild(createUiIcon("upload", 16, 1.9));
  const importSpan = document.createElement("span");
  importSpan.textContent = "Импорт поз";
  importBtn.appendChild(importSpan);
  importBtn.addEventListener("click", actions.onImportPoses);

  ioRow.append(exportBtn, importBtn);
  ioSection.appendChild(ioRow);
  card.append(langBtn, ioSection);

  return {
    el: card,
    /** @param {import("../../core/types.js").UiLang} lang */
    update(lang) {
      langValText.textContent = lang === "RU" ? "Русский" : "English";
    }
  };
}

const ENGINE_PROFILE_OPTIONS = /** @type {const} */ ([
  ["basic", "Базовый"],
  ["advanced", "Продвинутый"]
]);

/**
 * Переключатель профиля движка («Базовый» / «Продвинутый»).
 * @param {(profile: import("../../core/types.js").EngineProfile) => void} onSelect
 */
export function createEngineProfileRow(onSelect) {
  const row = document.createElement("div");
  row.className = "set-row set-row--static set-row--stack";
  row.dataset.settingKey = "engineProfile";

  const copy = document.createElement("div");
  const title = document.createElement("div");
  title.className = "set-title";
  title.textContent = "Профиль движка";
  const sub = document.createElement("div");
  sub.className = "set-sub";
  sub.textContent = ENGINE_PROFILE_SUBTITLE;
  copy.append(title, sub);

  const seg = createSegmentedControl({
    ariaLabel: "Профиль движка",
    options: ENGINE_PROFILE_OPTIONS,
    onSelect
  });
  row.append(copy, seg.el);

  return {
    el: row,
    /** @param {import("../../core/types.js").EngineProfile} profile */
    update(profile) {
      seg.update(profile);
    }
  };
}

/**
 * Карточка «О приложении» — Pozy v1.3 («Здесь живёт Пози.») со сквирклом Pozy.
 * @param {{ onTap?: () => boolean | void }} [opts]
 */
export function createAboutPozyCard(opts = {}) {
  let emotionIdx = 0;

  const card = document.createElement("button");
  card.type = "button";
  card.className = "pozy-settings-card glass opal";

  const squircle = createSquircleMascot({
    size: "sm",
    interactive: false,
    active: false,
    fixedExpression: "idle"
  });

  const copy = document.createElement("div");
  copy.className = "pozy-settings-copy";
  const top = document.createElement("div");
  top.className = "pozy-settings-top";
  const title = document.createElement("div");
  title.className = "pozy-settings-title tabnum";
  title.textContent = APP_VERSION;
  const badge = document.createElement("span");
  badge.className = "pozy-settings-badge";
  badge.textContent = "Здесь живёт Пози.";
  top.append(title, badge);

  const sub = document.createElement("div");
  sub.className = "pozy-settings-sub";
  copy.append(top, sub);
  card.append(squircle.el, copy);

  function syncCard() {
    const subtitle = POZY_SETTINGS_SUBTITLES[emotionIdx];
    sub.textContent = subtitle;
    card.classList.toggle("is-awake", emotionIdx !== 0);
    card.setAttribute("aria-label", `${APP_VERSION} — ${subtitle}`);
    squircle.update({ fixedExpression: POZY_EXPRESSIONS[emotionIdx] });
  }

  card.addEventListener("click", () => {
    const toggled = opts.onTap?.() === true;
    if (!toggled) playKalimbaNote();
    Haptics.tap();
    emotionIdx = (emotionIdx + 1) % POZY_EXPRESSIONS.length;
    syncCard();
    squircle.pulse();
  });

  syncCard();

  return {
    el: card,
    /** @param {boolean} active */
    setActive(active) {
      squircle.update({ active });
    },
    destroy() {
      squircle.destroy();
    }
  };
}
