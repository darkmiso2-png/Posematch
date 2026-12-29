/**
 * Шаг 3 (`03 Цвет и звук`, `[WELCOME-V13-COMPACT]`): интерактивный Пози (`lg`) в студийных наушниках
 * внутри `.pozy-squircle-body`, шторка вспышки, 11-полосная волна, 4 линзы тем в 1 ряд и звук.
 */
import { t } from "../core/i18n.js";
import { getWelcomeStepCopy, getWelcomeStyleMeta } from "../core/welcomeContentData.js";
import { AudioFX } from "../services/audioFx.js";
import { previewSoundProfile } from "../services/audioProfiles.js";
import { cancelSpeech } from "../services/audioVoiceService.js";
import { W } from "./welcomeFinishView.js";
import { buildHeadphonesSvg } from "./welcomeHeadphonesSvg.js";

const WAVE_H = [10, 16, 22, 14, 24, 24, 22, 18, 22, 14, 10];

/** @typedef {{ getSettings?: () => import("../core/welcomeLogic.js").WelcomeSettingsSnapshot, onUpdateSettings?: (patch: import("../core/welcomeLogic.js").WelcomeSettingsPatch) => { ok?: boolean, quotaExceeded?: boolean, error?: string } | void, getCoating?: () => import("../core/types.js").CoatingTheme, isAudioEnabled?: () => boolean }} StyleCallbacks */

/** @param {{ go: (stepId: import("../core/welcomeLogic.js").WelcomeAnyStepId, dir: -1 | 1) => void, callbacks: StyleCallbacks, lang?: import("../core/types.js").UiLang }} deps */
export function createWelcomeStyleView({ go, callbacks, lang = "RU" }) {
  const { h, hb, s, ic } = W;
  const C = getWelcomeStepCopy(lang);
  const M = getWelcomeStyleMeta(lang);
  const A1 = { a: 1 };
  /** @type {import("../core/types.js").CoatingTheme} */
  let coating = "opal";
  /** @type {"kalimba" | "studio" | "mute"} */
  let soundMode = "kalimba";
  /** @type {import("../core/types.js").ShutterSoundId} */
  let shutterSoundId = "crystal";
  /** @type {Record<string, number>} */
  const timers = {};

  const flashCurtain = h("span#wb-s8b-flash.wb-s8-flash-curtain!A", A1);
  const coatChipLbl = h("span#wb-s8b-coat-chip", M.coatLabels.opal);
  const soundChipLbl = h("span#wb-s8b-sound-chip", M.shutterNames.crystal);
  const onCycle = () => {
    const nxt = M.coatOrder[(M.coatOrder.indexOf(coating) + 1) % M.coatOrder.length];
    selectCoating(nxt);
  };
  const onPreview = () => {
    if (soundMode === "mute") return;
    AudioFX.shutter(true, false, shutterSoundId);
    triggerFeedback(true, true, true);
  };
  const cFace = h("span.wb-s8-chip!IP", h("span.wb-s8-chip-dot!P"), coatChipLbl);
  const sFace = h("span.wb-s8-chip!IP", ic("aperture", 13, "wb-s8-chip-ic"), soundChipLbl);
  const coatChipBtn = hb(
    "#wb-s8b-coat-btn.wb-s8-chip-btn!HI",
    onCycle,
    { l: t("coating.short", lang) },
    cFace
  );
  const shutChipBtn = hb(
    "#wb-s8b-shutter-btn.wb-s8-chip-btn!HI",
    onPreview,
    { l: t("sound.shutterShort", lang) },
    sFace
  );

  const mTap = () => triggerFeedback(true, false, false);
  const mascot = W.heroMascot("lg", mTap);
  mascot.el.querySelector(".pozy-squircle-body")?.appendChild(buildHeadphonesSvg());
  const bars = WAVE_H.map((ht, i) => {
    const st = `--bar-h:${ht}px;animation-delay:${(i * 0.14).toFixed(2)}s`;
    return h("span.wb-s8b-bar!P", { s: st });
  });
  const waveEl = h("div#wb-s8b-wave.wb-s8b-wave!RWXS", A1, ...bars);
  const hpWrap = h("div.wb-pozy-hp-wrap!RG", h("div#wb-mascot-step3-style", mascot.el));
  const rOut = h("span.wb-s8b-ring.wb-s8b-ring--outer!AP");
  const center = h("div.wb-s8b-center!RG", rOut, h("span.wb-s8b-ring!AP"), hpWrap);
  const topRow = h("div.wb-s8b-top!RWBES", coatChipBtn, shutChipBtn);
  const stage = h("div#wb-s8b-stage.wb-s8b-stage.opal!RCF", flashCurtain, topRow, center, waveEl);

  const coatMeta = h("span.wb-style-card-meta", M.coatLabels.opal);
  const profMeta = h("span.wb-style-card-meta", M.profileLabels.kalimba);
  const shutMeta = h("span.wb-style-card-meta", M.shutterNames.crystal);
  const rA = (/** @type {string} */ k, /** @type {string} */ v) => ({
    [k]: v,
    role: "radio",
    "aria-checked": "false"
  });
  const coatBtns = M.coatOrder.map((id) => {
    const lens = h(`span.wb-s8-lens-mini.wb-style-lens--${id}!G`, h("span.wb-style-lens-core"));
    const at = rA("data-style-coat", id);
    return hb(
      ".wb-s8-coat-pill!CK",
      () => selectCoating(id),
      at,
      lens,
      h("span", M.coatLabels[id])
    );
  });
  const profs = /** @type {const} */ ([
    ["kalimba", M.profileLabels.kalimba],
    ["studio", M.profileLabels.studio],
    ["mute", M.profileLabels.mute]
  ]);
  const profBtns = profs.map(([id, lbl]) => {
    const at = rA("data-style-profile", id);
    return hb(".wb-style-pill!IXK", () => selectProfile(id), at, h("span", lbl));
  });
  const shutIds = /** @type {const} */ (["crystal", "leica", "silk", "drop"]);
  const triA = { class: "wb-style-play-ic", viewBox: "0 0 12 12", fill: "currentColor" };
  const shutBtns = shutIds.map((id) => {
    const tri = s(
      "svg",
      { ...triA, "aria-hidden": "true" },
      s("path", { d: "M2.5 1.8l7.5 4.2-7.5 4.2z" })
    );
    const at = rA("data-style-shutter", id);
    return hb(
      ".wb-style-pill.wb-style-shutter-pill!WBK",
      () => selectShutter(id),
      at,
      h("span", M.shutterNames[id]),
      tri
    );
  });
  /** @param {string} t @param {HTMLElement} m @param {HTMLElement} body @param {string} [sp] */
  const mkSec = (t, m, body, sp = "") => {
    const hdr = h("div!WBE", h("span.wb-style-card-title", t), m);
    return h(`div${sp}.wb-s8-console-sec!C`, hdr, body);
  };
  const coatTitle = t("coating.title", lang);
  const shutTitle = t("sound.shutter", lang);
  const cRow = h("div.wb-s8-coat-pills", { role: "radiogroup", l: coatTitle }, ...coatBtns);
  const pRow = h(
    "div.wb-style-profile-row",
    { role: "radiogroup", l: t("sound.profile", lang) },
    ...profBtns
  );
  const sRow = h("div.wb-style-shutter-grid", { role: "radiogroup", l: shutTitle }, ...shutBtns);
  const coatSec = mkSec(coatTitle, coatMeta, cRow);
  const shutSec = mkSec(shutTitle, shutMeta, sRow, "#wb-s8bc-shutter-sec.wb-style-shutter-sec");
  const soundCard = h(
    "div.wb-s8-console!CN",
    mkSec(t("sound.uiSounds", lang), profMeta, pRow),
    shutSec
  );
  const coatCard = h("div.wb-s8-console!CN", coatSec);

  const head = h(
    "div.wb-s8bc-head!C",
    h("span.wb-s1-kicker", C.s3Kicker),
    h("h2#wb-s8bc-style-title.wb-style-title", C.s3Title)
  );
  const errBanner = h("p#wb-style-err.wb-style-err", { role: "alert" });
  errBanner.hidden = true;
  const layout = h("div.wb-s8bc-layout!CF", head, stage, coatCard, soundCard, errBanner);
  const bottom = h(
    "div.wb-s3-bottom!C",
    h("div.wb-s3-hint", C.s3Hint),
    W.acts(go, null, "v13-welcome-step4", "wb-s8-style-next", C.s3Cta, null, lang)
  );
  const panel = h(
    "section#panel-step3.wb-step-panel.wb-style-panel!C",
    { "data-panel": "v13-welcome-step3", l: t("wb.ch.s3Aria", lang) },
    layout,
    bottom
  );

  /** @param {string} k @param {HTMLElement} el @param {string} cls @param {number} ms */
  function pulse(k, el, cls, ms) {
    W.retrigger(el, cls);
    W.clr(timers, [k]);
    timers[k] = window.setTimeout(() => {
      delete timers[k];
      el.classList.remove(cls);
    }, ms);
  }

  /** @param {boolean} ring @param {boolean} shut @param {boolean} m */
  function triggerFeedback(ring, shut, m) {
    if (m) mascot.pulse();
    if (ring) pulse("r", stage, "is-pulsing", 280);
    if (soundMode !== "mute") pulse("w", waveEl, "is-burst", 420);
    if (shut) pulse("f", flashCurtain, "is-flashing", 280);
  }

  /** @param {HTMLButtonElement[]} btns @param {string} k @param {string} v @param {boolean} dis */
  function syncR(btns, k, v, dis) {
    btns.forEach((b) => {
      const a = b.dataset[k] === v;
      b.classList.toggle("is-active", a);
      b.setAttribute("aria-checked", String(a));
      b.disabled = dis;
    });
  }

  function syncUi() {
    const muted = soundMode === "mute";
    const offLbl = t("sound.off", lang);
    coatMeta.textContent = coatChipLbl.textContent = M.coatLabels[coating] || M.coatLabels.opal;
    profMeta.textContent = M.profileLabels[soundMode];
    shutMeta.textContent = muted ? offLbl : M.shutterNames[shutterSoundId];
    soundChipLbl.textContent = muted
      ? offLbl
      : M.shutterNames[shutterSoundId] || M.shutterNames.crystal;
    shutChipBtn.disabled = muted;
    [stage, waveEl, shutSec].forEach((el) => el.classList.toggle("is-muted", muted));
    syncR(coatBtns, "styleCoat", coating, false);
    syncR(profBtns, "styleProfile", soundMode, false);
    syncR(shutBtns, "styleShutter", shutterSoundId, muted);
  }

  /** @param {string} [msg] */
  function setErr(msg = "") {
    errBanner.textContent = msg;
    errBanner.hidden = !msg;
  }

  /** @param {string} [msg] */
  function rollbackFromSettings(msg) {
    const snap = callbacks.getSettings?.();
    if (snap) {
      AudioFX.setEnabled(snap.audioFxEnabled);
      AudioFX.setSoundProfile(snap.soundProfile);
      AudioFX.setShutterSoundId(snap.shutterSoundId);
    }
    hydrate();
    setErr(msg || t("set.saveErr", lang));
  }

  /** @param {import("../core/types.js").CoatingTheme} next */
  function selectCoating(next) {
    const res = callbacks.onUpdateSettings?.({ coating: next });
    if (res && res.ok === false && res.quotaExceeded) return rollbackFromSettings(res.error);
    coating = next;
    setErr();
    if (soundMode !== "mute") AudioFX.themeChord(next);
    triggerFeedback(true, false, true);
    syncUi();
  }

  /** @param {"kalimba" | "studio" | "mute"} next */
  function selectProfile(next) {
    if (next === "mute") {
      cancelSpeech();
      AudioFX.setEnabled(false);
      const res = callbacks.onUpdateSettings?.({ audioFxEnabled: false });
      if (res && res.ok === false && res.quotaExceeded) return rollbackFromSettings(res.error);
      soundMode = next;
      setErr();
    } else {
      AudioFX.setEnabled(true);
      AudioFX.setSoundProfile(next);
      const res = callbacks.onUpdateSettings?.({ audioFxEnabled: true, soundProfile: next });
      if (res && res.ok === false && res.quotaExceeded) return rollbackFromSettings(res.error);
      soundMode = next;
      setErr();
      previewSoundProfile(AudioFX, next);
      triggerFeedback(true, false, true);
    }
    syncUi();
  }

  /** @param {import("../core/types.js").ShutterSoundId} next */
  function selectShutter(next) {
    if (soundMode === "mute") return;
    AudioFX.setShutterSoundId(next);
    const res = callbacks.onUpdateSettings?.({ shutterSoundId: next });
    if (res && res.ok === false && res.quotaExceeded) return rollbackFromSettings(res.error);
    shutterSoundId = next;
    setErr();
    AudioFX.shutter(true, false, next);
    triggerFeedback(true, true, true);
    syncUi();
  }

  function hydrate() {
    const snap = callbacks.getSettings?.();
    coating = snap?.coating ?? callbacks.getCoating?.() ?? "opal";
    const fbOn = callbacks.isAudioEnabled?.() ?? AudioFX.audioFxEnabled;
    const on = snap ? snap.audioFxEnabled : fbOn;
    soundMode = on ? (snap?.soundProfile ?? AudioFX.soundProfile ?? "kalimba") : "mute";
    shutterSoundId = snap?.shutterSoundId ?? AudioFX.shutterSoundId ?? "crystal";
    setErr();
    syncUi();
  }

  function pauseTransient() {
    W.clr(timers);
    setErr();
    stage.classList.remove("is-pulsing");
    waveEl.classList.remove("is-burst");
    flashCurtain.classList.remove("is-flashing");
  }

  hydrate();
  const destroy = () => {
    pauseTransient();
    mascot.destroy();
  };
  return { panel, hydrate, pauseTransient, destroy };
}
