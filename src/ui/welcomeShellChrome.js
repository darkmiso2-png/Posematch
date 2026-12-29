/**
 * Вспомогательный слой каркаса, верхней хромировки и синхронизации сцен Welcome/Tour overlay.
 */
import { t } from "../core/i18n.js";
import {
  WELCOME_FAN_COVERS,
  WELCOME_SCENES as SCENES,
  WELCOME_TRAINER_POSE
} from "../core/welcomeContentData.js";
import { resolveWelcomeStepIndex } from "../core/welcomeLogic.js";
import { W } from "./welcomeFinishView.js";

/**
 * Синхронизирует фон-сцену, прогресс-бар, кнопки Назад/Пропустить и активность панелей.
 * @param {{
 *   ov: HTMLElement,
 *   ph: HTMLImageElement,
 *   hl: HTMLElement,
 *   st: HTMLElement,
 *   segs: HTMLElement[],
 *   bk: HTMLElement,
 *   cx: HTMLElement,
 *   sk: HTMLElement,
 *   sl: HTMLElement,
 *   panels: HTMLElement[],
 *   trainer: { isOffline: () => boolean, getTrainerStyle: () => string, setActive: (on: boolean) => void },
 *   audio: { setActive: (on: boolean) => void },
 *   explore: { xrayRescanBtn: HTMLElement }
 * }} ui
 * @param {{
 *   activeStep: import("../core/welcomeLogic.js").WelcomeAnyStepId,
 *   mode: import("../core/welcomeLogic.js").WelcomeOpenMode,
 *   steps: readonly import("../core/welcomeLogic.js").WelcomeAnyStepId[],
 *   lang?: import("../core/types.js").UiLang
 * }} opts
 */
export function applyWelcomeSceneAndChrome(ui, { activeStep, mode, steps, lang = "RU" }) {
  const { vis } = W;
  const idx = Math.max(0, resolveWelcomeStepIndex(activeStep, mode));
  W.data(ui.ov, "activeStep", activeStep);
  W.data(ui.ov, "mode", mode);

  let scene = "obsidian";
  /** @type {string} */
  let phSrc = WELCOME_FAN_COVERS[0];
  if (activeStep === "v13-welcome-step1") {
    scene = "hero-fan";
  } else if (activeStep === "v13-welcome-step2") {
    if (ui.trainer.isOffline()) {
      scene = "offline";
      phSrc = "";
    } else {
      scene = ui.trainer.getTrainerStyle() === "silhouette" ? "silhouette" : "viewfinder";
      phSrc = WELCOME_TRAINER_POSE.photoUrl;
    }
  } else if (activeStep === "v13-tour-audio") {
    scene = "audio-radar";
    phSrc = "";
  }

  if (phSrc) {
    ui.ph.style.opacity = "";
    ui.ph.src = phSrc;
  } else {
    ui.ph.style.opacity = "0";
  }
  W.data(ui.ov, "scene", scene);

  /** @type {Record<string, readonly [string, string, string, string, string]>} */
  const sceneMap = SCENES;
  const sv = sceneMap[scene] || SCENES.obsidian;
  ["--ph-op", "--ph-flt", "--ph-tr", "--scr-op"].forEach((k, i) =>
    ui.ov.style.setProperty(k, sv[i])
  );
  ui.hl.style.opacity = sv[4];
  ui.st.setAttribute("aria-valuemax", String(steps.length));
  ui.st.setAttribute("aria-valuenow", String(idx + 1));
  ui.segs.forEach((seg, i) => {
    seg.classList.toggle("is-done", i < idx);
    seg.classList.toggle("is-active", i === idx);
  });
  ui.panels.forEach((p, i) => p.classList.toggle("is-active", i === idx));

  ui.trainer.setActive(activeStep === "v13-welcome-step2");
  ui.audio.setActive(activeStep === "v13-tour-audio");
  ui.explore.xrayRescanBtn.style.display = activeStep === "v13-tour-xray" ? "inline-flex" : "none";
  vis(ui.bk, idx > 0);
  vis(ui.cx, mode === "replay");
  vis(ui.sk, !(mode === "firstRun" && activeStep === "v13-welcome-step4"));
  ui.sl.textContent = t(mode === "firstRun" ? "wb.ch.skip" : "common.close", lang);
}

/**
 * Создаёт базовый DOM-каркас оверлея Welcome/Tour (диалог, фон, SVG-слой и верхнюю шапку).
 * @param {{
 *   mode: import("../core/welcomeLogic.js").WelcomeOpenMode,
 *   stepsCount: number,
 *   lang?: import("../core/types.js").UiLang,
 *   onSelectSeg: (index: number) => void,
 *   onBack: () => void,
 *   onSkip: () => void,
 *   onPhotoError: () => void,
 *   onPhotoLoad: (ph: HTMLImageElement) => void
 * }} opts
 */
export function createWelcomeShellScaffold(opts) {
  const { h, hb, hi, s, ic, stories } = W;
  const lang = opts.lang || "RU";
  const l = t(opts.mode === "tour" ? "wb.ch.tourAria" : "wb.ch.welcomeAria", lang);
  const ov = h("section#wb-overlay.welcome-cinema-overlay.wb-overlay", {
    role: "dialog",
    "aria-modal": "true",
    l
  });
  const ph = hi("#wb-hero-photo.wb-photo.wb-cover-img", WELCOME_FAN_COVERS[0]);
  ph.onerror = () => {
    ph.style.opacity = "0";
    opts.onPhotoError();
  };
  ph.onload = () => {
    ph.style.opacity = "";
    opts.onPhotoLoad(ph);
  };
  const hl = h("div.wb-lens-halo!A", { a: 1, s: "z-index:2" });
  const wrap = h("div#wb-step3-wrapper.wb-step3-stage!R", {
    s: "width:100%;height:100%;z-index:3"
  });
  const skelSvg = s("svg", {
    id: "wb-skeleton-svg",
    class: "wb-abs wb-svg-layer",
    style: "width:100%;height:100%;z-index:3;overflow:visible",
    "aria-hidden": "true"
  });
  const { st, segs } = stories(opts.stepsCount, opts.onSelectSeg, lang);
  const bk = hb(
    "#wb-top-back.wb-top-back-btn!GPK",
    opts.onBack,
    { l: t("common.back", lang), hide: true },
    ic("back", 18, "", 2.2)
  );
  const cx = h("span.wb-context-pill!IP", { hide: true }, t("wb.ch.replay", lang));
  bk.hidden = cx.hidden = true;
  const sl = h("span.wb-skip-face!IPO", t("wb.ch.skip", lang));
  const sk = hb("#wb-skip-btn.wb-skip-btn!HI", opts.onSkip, sl);
  const photoCamLayer = h("div#wb-photo-cam-layer.wb-photo-cam-layer", ph);

  return { ov, ph, hl, wrap, skelSvg, st, segs, bk, cx, sk, sl, photoCamLayer };
}
