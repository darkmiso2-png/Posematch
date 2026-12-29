import { getEngineProfileSubtitle } from "../../core/engineProfileLogic.js";
import { t } from "../../core/i18n.js";
import { AudioFX } from "../../services/audioFx.js";
import { previewShutterCombo, previewSoundProfile } from "../../services/audioProfiles.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, updateSettings } from "../../state/store.js";
import { markI18n } from "../i18nDom.js";
import { createUiIcon } from "../uiIcons.js";
import { createAboutPozyCard } from "./settingsAboutCard.js";
import {
  createSegmentedControl,
  createSettingsCard,
  createToggleRow
} from "./settingsViewHelpers.js";

export { createAboutPozyCard };

const SOUND_PROFILE_OPTIONS = /** @type {const} */ ([
  ["kalimba", "sound.kalimba"],
  ["studio", "sound.studio"]
]);
const SHUTTER_OPTIONS = /** @type {const} */ ([
  ["crystal", "sound.crystal"],
  ["leica", "sound.leica"],
  ["silk", "sound.silk"],
  ["drop", "sound.drop"]
]);

/**
 * @param {import("../../core/types.js").ShutterSoundId} id
 * @param {unknown} lang
 */
function getShutterMeta(id, lang) {
  if (id === "crystal") return t("sound.crystalDesc", lang);
  if (id === "leica") return t("sound.leicaDesc", lang);
  if (id === "silk") return t("sound.silkDesc", lang);
  return t("sound.dropDesc", lang);
}

/**
 * Подгруппа «Звук затвора и отклика» (профиль Калимба/Студия + 4 затвора + кнопка ▶ Пример).
 * @param {{ onQuotaError?: (error: string) => void }} [options]
 */
export function createAudioSettingsGroup(options = {}) {
  const group = document.createElement("div");
  group.className = "set-voice-group";

  /** @param {Partial<import("../../core/types.js").AppSettings>} patch */
  function commitAudioSetting(patch) {
    const res = updateSettings(patch);
    if (!res.ok && res.quotaExceeded) {
      options.onQuotaError?.(res.error || t("set.saveErr", getState().settings.lang));
    }
    return res;
  }

  const rowAudio = createToggleRow(
    "audioFxEnabled",
    "set.soundTitle",
    "set.soundSub",
    () => {
      const prev = getState().settings.audioFxEnabled;
      const next = !prev;
      const res = commitAudioSetting({ audioFxEnabled: next });
      if (!res.ok && res.quotaExceeded) return;
      AudioFX.setEnabled(next);
      AudioFX.toggleSwitch(next, false);
      Haptics.tick();
    },
    "set-voice-head"
  );

  const profileSubrow = document.createElement("div");
  profileSubrow.className = "set-voice-subrow set-voice-subrow--stack set-row--stack";
  const profileCopy = document.createElement("div");
  profileCopy.className = "set-voice-subcopy";
  const profileTitle = document.createElement("div");
  profileTitle.className = "set-subrow-title";
  markI18n(profileTitle, "sound.profile");
  const profileMeta = document.createElement("div");
  profileMeta.className = "set-subrow-meta";
  profileCopy.append(profileTitle, profileMeta);

  const profileSeg = createSegmentedControl({
    ariaLabel: "sound.profile",
    options: SOUND_PROFILE_OPTIONS,
    extraClass: "seg-track--timbre",
    onSelect: (soundProfile) => {
      const res = commitAudioSetting({ soundProfile });
      if (!res.ok && res.quotaExceeded) return;
      AudioFX.setSoundProfile(soundProfile);
      previewSoundProfile(AudioFX, soundProfile);
      Haptics.tick();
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
  markI18n(shutterTitle, "sound.shutter");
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
  markI18n(playText, "sound.preview");
  previewBtn.append(playGlyph, playText);
  previewBtn.addEventListener("click", () => {
    const s = getState().settings;
    previewShutterCombo(AudioFX, s.shutterSoundId, s.soundProfile);
    Haptics.tick();
  });
  shutterHead.append(shutterCopy, previewBtn);

  const shutterSeg = createSegmentedControl({
    ariaLabel: "sound.shutter",
    options: SHUTTER_OPTIONS,
    extraClass: "seg-track--shutter",
    onSelect: (shutterSoundId) => {
      const res = commitAudioSetting({ shutterSoundId });
      if (!res.ok && res.quotaExceeded) return;
      AudioFX.setShutterSoundId(shutterSoundId);
      AudioFX.shutter(true, false, shutterSoundId);
      Haptics.tap();
    }
  });
  shutterSubrow.append(shutterHead, shutterSeg.el);
  group.append(rowAudio.el, profileSubrow, shutterSubrow);

  return {
    el: group,
    /** @param {import("../../core/types.js").AppSettings} s */
    update(s) {
      const enabled = s.audioFxEnabled;
      const lang = s.lang;
      rowAudio.setChecked(enabled);
      rowAudio.setSubtitle(t(enabled ? "set.soundSub" : "set.soundHidden", lang));
      profileSubrow.hidden = !enabled;
      profileSubrow.classList.toggle("is-collapsed", !enabled);
      profileSubrow.classList.toggle("is-disabled", !enabled);
      profileSubrow.setAttribute("aria-disabled", String(!enabled));
      shutterSubrow.hidden = !enabled;
      shutterSubrow.classList.toggle("is-collapsed", !enabled);
      shutterSubrow.classList.toggle("is-disabled", !enabled);
      shutterSubrow.setAttribute("aria-disabled", String(!enabled));
      previewBtn.disabled = !enabled;
      profileMeta.textContent = t(
        s.soundProfile === "kalimba" ? "sound.kalimbaDesc" : "sound.studioDesc",
        lang
      );
      shutterMeta.textContent = getShutterMeta(s.shutterSoundId, lang);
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
  markI18n(langTitle, "set.uiLang");
  const langSub = document.createElement("div");
  langSub.className = "set-sub";
  markI18n(langSub, "set.uiLangSub");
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
  markI18n(exportSpan, "set.exportPoses");
  exportBtn.appendChild(exportSpan);
  exportBtn.addEventListener("click", actions.onExportPoses);

  const importBtn = document.createElement("button");
  importBtn.type = "button";
  importBtn.className = "data-io-btn";
  importBtn.dataset.action = "import-poses";
  importBtn.appendChild(createUiIcon("upload", 16, 1.9));
  const importSpan = document.createElement("span");
  markI18n(importSpan, "set.importPoses");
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
  ["basic", "set.engineBasic"],
  ["advanced", "set.engineAdv"]
]);

/**
 * Переключатель точности распознавания («Базовый» / «Продвинутый»).
 * @param {(profile: import("../../core/types.js").EngineProfile) => void} onSelect
 */
export function createEngineProfileRow(onSelect) {
  const row = document.createElement("div");
  row.className = "set-row set-row--static set-row--stack";
  row.dataset.settingKey = "engineProfile";

  const copy = document.createElement("div");
  const title = document.createElement("div");
  title.className = "set-title";
  markI18n(title, "set.engineTitle");
  const sub = document.createElement("div");
  sub.className = "set-sub";
  sub.textContent = getEngineProfileSubtitle("basic", "RU");
  copy.append(title, sub);

  const seg = createSegmentedControl({
    ariaLabel: "set.engineTitle",
    options: ENGINE_PROFILE_OPTIONS,
    onSelect
  });
  row.append(copy, seg.el);

  return {
    el: row,
    /**
     * @param {import("../../core/types.js").EngineProfile} profile
     * @param {unknown} [lang]
     */
    update(profile, lang = "RU") {
      sub.textContent = getEngineProfileSubtitle(profile, lang);
      seg.update(profile);
    }
  };
}
