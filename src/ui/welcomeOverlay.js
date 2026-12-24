/**
 * Главный контроллер 9-шагового приветственного кино-онбординга Pozy (`[WELCOME-V13]`, Арка А).
 * Жизненный цикл `open -> goToStep -> pauseTransient -> close -> destroy`, 9-сегментный `progressbar`,
 * свайпы/клавиатура и тихий прогрев фото Шагов 4–5.
 */
import {
  WELCOME_FAN_COVERS,
  WELCOME_IDEAS_POSE,
  WELCOME_TRAINER_POSE
} from "../core/welcomeContentData.js";
import {
  WELCOME_STEP_IDS as STEPS,
  getNextWelcomeStep,
  resolveWelcomeStepIndex
} from "../core/welcomeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { surpriseCardFlick } from "../services/audioFxV13.js";
import { Haptics } from "../services/hapticsService.js";
import { createWelcomeAudioGameView } from "./welcomeAudioGameView.js";
import { createWelcomeExploreViews } from "./welcomeExploreViews.js";
import { W, createWelcomeFinishView } from "./welcomeFinishView.js";
import { createWelcomeIntroViews } from "./welcomeIntroViews.js";
import { createWelcomeStyleView } from "./welcomeStyleView.js";
import { createWelcomeTrainerView } from "./welcomeTrainerView.js";

/** @typedef {import("../core/welcomeLogic.js").WelcomeStepId} WelcomeStepId */
/** @typedef {import("../core/welcomeLogic.js").WelcomeOpenMode} WelcomeOpenMode */
/** @typedef {import("../core/welcomeLogic.js").WelcomeExitAction} WelcomeExitAction */

/** @type {Record<string, [string, string, string, string, string]>} */
const SCENES = {
  "hero-fan": ["0.24", "blur(22px) brightness(0.62)", "scale(1.1)", "1", ""],
  "pozy-intro": ["0.08", "grayscale(1) blur(16px) brightness(0.5)", "none", "0", ""],
  obsidian: ["0.08", "grayscale(1) blur(16px) brightness(0.5)", "none", "0", ""],
  silhouette: ["1", "brightness(0.36) contrast(1.22) saturate(0.2)", "none", "1", ""],
  photo: ["1", "none", "none", "1", ""],
  viewfinder: ["1", "brightness(0.86) contrast(1.06)", "none", "1", ""],
  "audio-radar": ["0", "none", "none", "1", ""],
  offline: ["0", "none", "none", "1", ""]
};

/** @typedef {{ onExit: (action: WelcomeExitAction, mode: WelcomeOpenMode) => void, getSettings?: () => import("../core/welcomeLogic.js").WelcomeSettingsSnapshot, onUpdateSettings?: (patch: import("../core/welcomeLogic.js").WelcomeSettingsPatch) => void, getCoating?: () => import("../core/types.js").CoatingTheme, isAudioEnabled?: () => boolean }} OverlayCallbacks */

/** @param {HTMLElement} container @param {OverlayCallbacks} callbacks */
export function createWelcomeOverlay(container, callbacks) {
  const { h, hb, hi, s, ic } = W;
  let openState = false;
  /** @type {WelcomeOpenMode} */
  let mode = "firstRun";
  /** @type {WelcomeStepId} */
  let activeStep = STEPS[0];
  /** @type {HTMLImageElement[]} */
  let preloads = [];
  /** @type {number | null} */
  let rafId = null;
  /** @type {ReturnType<typeof mountDom> | null} */
  let ui = null;
  const swipe = { on: false, x: 0, y: 0 };

  function clearPreloads() {
    preloads.forEach((img) => {
      img.onload = img.onerror = null;
    });
    preloads = [];
  }

  function startSilentPreload() {
    clearPreloads();
    if (typeof Image !== "function") return;
    preloads = [WELCOME_IDEAS_POSE.photoUrl, WELCOME_TRAINER_POSE.photoUrl].map((url) => {
      const img = new Image();
      img.onload = null;
      img.onerror = () => {};
      img.src = url;
      return img;
    });
  }

  /** @param {WelcomeExitAction} action */
  function triggerExit(action) {
    const exitMode = mode;
    close();
    callbacks.onExit?.(action, exitMode);
  }

  function renderCurrentSvg() {
    if (!openState || !ui) return;
    const [wt, ht] = W.sz(ui.ov);
    if (activeStep === "v13-welcome-step4") ui.intro.renderStep4Svg(ui.skelSvg, wt, ht);
    else if (activeStep === "v13-welcome-step5") ui.trainer.renderSvg(wt, ht);
    else ui.skelSvg.replaceChildren();
    if (activeStep === "v13-welcome-step7") ui.audio.renderSvg();
    if (activeStep === "v13-welcome-step8") ui.explore.renderStep8Svg();
  }

  function syncSceneAndChrome() {
    if (!ui) return;
    const idx = Math.max(0, resolveWelcomeStepIndex(activeStep));
    W.data(ui.ov, "activeStep", activeStep);
    let scene = "obsidian";
    let phSrc = "";
    if (activeStep === "v13-welcome-step1") {
      scene = "hero-fan";
      phSrc = WELCOME_FAN_COVERS[0];
    } else if (activeStep === "v13-welcome-step2") scene = "pozy-intro";
    else if (activeStep === "v13-welcome-step4") {
      scene = ui.intro.isOffline() ? "offline" : ui.intro.getOverlayMode();
      if (!ui.intro.isOffline()) phSrc = WELCOME_IDEAS_POSE.photoUrl;
    } else if (activeStep === "v13-welcome-step5") {
      scene = "viewfinder";
      phSrc = WELCOME_TRAINER_POSE.photoUrl;
    } else if (activeStep === "v13-welcome-step7") scene = "audio-radar";
    if (phSrc) {
      ui.ph.style.opacity = "";
      ui.ph.src = phSrc;
    }
    W.data(ui.ov, "scene", scene);
    const sv = SCENES[scene] || SCENES.obsidian;
    ["--ph-op", "--ph-flt", "--ph-tr", "--scr-op"].forEach((k, i) =>
      ui?.ov.style.setProperty(k, sv[i])
    );
    ui.hl.style.opacity = sv[4];
    ui.st.setAttribute("aria-valuenow", String(idx + 1));
    ui.segs.forEach((seg, i) => {
      seg.classList.toggle("is-done", i < idx);
      seg.classList.toggle("is-active", i === idx);
    });
    ui.panels.forEach((p, i) => p.classList.toggle("is-active", i === idx));

    const [s4, s5, s7, s8, s9] = [4, 5, 7, 8, 9].map((n) => activeStep === `v13-welcome-step${n}`);
    ui.intro.modeSegEl.style.display = s4 ? "grid" : "none";
    ui.trainer.setActive(s5);
    ui.audio.setActive(s7);
    ui.explore.xrayRescanBtn.style.display = s8 ? "inline-flex" : "none";
    ui.bk.style.display = s9 ? "inline-flex" : "none";
    ui.cx.style.display = mode === "replay" && s9 ? "inline-flex" : "none";
    const hideSk = s9 && mode === "firstRun";
    ui.sk.hidden = hideSk;
    ui.sk.style.display = hideSk ? "none" : "inline-flex";
    ui.sl.textContent = mode === "replay" ? "Закрыть" : "Пропустить";
    renderCurrentSvg();
  }

  /** @param {WelcomeStepId} stepId @param {-1 | 0 | 1} [dir] */
  function goToStep(stepId, dir = 1) {
    if (!openState || !ui) return;
    const nextIdx = resolveWelcomeStepIndex(stepId);
    if (nextIdx < 0) return;
    pauseTransient();
    activeStep = stepId;
    if (dir > 0) {
      surpriseCardFlick(nextIdx, true);
      Haptics.tick();
    } else if (dir < 0) AudioFX.tabClick(0.96);
    syncSceneAndChrome();
    if (stepId === "v13-welcome-step1") ui.intro.activateStep1();
    if (stepId === "v13-welcome-step8") ui.explore.activateStep8();
  }

  /** @param {KeyboardEvent} ev */
  function onKeyDown(ev) {
    if (!openState) return;
    if (ev.key === "Escape") {
      AudioFX.softDismiss(true);
      triggerExit(mode === "replay" ? "closeReplay" : "skip");
    } else if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") {
      const tgt = /** @type {HTMLElement | null} */ (ev.target);
      if (tgt?.tagName === "INPUT") return;
      const d = ev.key === "ArrowRight" ? 1 : -1;
      const t = getNextWelcomeStep(activeStep, d);
      if (t) goToStep(t, d);
    }
  }

  function mountDom() {
    const ovA = { role: "dialog", "aria-modal": "true", l: "Добро пожаловать в Pozy" };
    const ov = h("section#wb-overlay.welcome-cinema-overlay.wb-overlay", ovA);
    const ph = hi("#wb-hero-photo.wb-photo.wb-cover-img", WELCOME_FAN_COVERS[0]);
    ph.onerror = () => {
      ph.style.opacity = "0";
      if (activeStep === "v13-welcome-step4" && ui) {
        ui.intro.setOffline(true);
        syncSceneAndChrome();
      }
    };
    ph.onload = () => (ph.style.opacity = "");
    const hl = h("div.wb-lens-halo!A", { a: 1, s: "z-index:2" });
    const wSt = { s: "width:100%;height:100%;z-index:3" };
    const wrap = h("div#wb-step3-wrapper.wb-step3-stage!R", wSt);
    const skSt = "width:100%;height:100%;z-index:3;overflow:visible";
    const skA = { id: "wb-skeleton-svg", class: "wb-abs wb-svg-layer", style: skSt };
    const skelSvg = s("svg", { ...skA, "aria-hidden": "true" });
    const segs = STEPS.map(() => {
      const tr = h("span.wb-story-track!RP", h("span.wb-story-fill!AP"));
      return h("span.wb-story-seg", tr);
    });
    const stA = { role: "progressbar", l: "Шаги", "aria-valuemin": 1 };
    const stB = { ...stA, "aria-valuemax": STEPS.length, "aria-valuenow": 1 };
    const st = h("div#wb-stories.wb-stories!K", stB, ...segs);
    st.addEventListener("click", (ev) => {
      const r = st.getBoundingClientRect?.();
      if (!r?.width) return;
      const raw = Math.floor(((ev.clientX - r.left) / r.width) * STEPS.length);
      const i = Math.max(0, Math.min(STEPS.length - 1, raw));
      if (STEPS[i] !== activeStep) {
        goToStep(STEPS[i], i > resolveWelcomeStepIndex(activeStep) ? 1 : -1);
      }
    });
    const bkF = h("span!GPO", { s: "width:34px;height:34px" }, ic("back", 18, "", 2.2));
    const onBk = () => goToStep("v13-welcome-step8", -1);
    const bk = hb("#wb-top-back.wb-top-back-btn!HI", onBk, { l: "Назад", hide: true }, bkF);
    const cx = h("span.wb-context-pill!IP", { hide: true }, "Повтор");
    const sl = h("span.wb-skip-face!IPO", "Пропустить");
    const onSkip = () => {
      AudioFX.softDismiss(true);
      triggerExit(mode === "replay" ? "closeReplay" : "skip");
    };
    const sk = hb("#wb-skip-btn.wb-skip-btn!HI", onSkip, sl);
    const onRetry = () => {
      ph.style.opacity = "";
      ph.src = WELCOME_IDEAS_POSE.photoUrl;
      syncSceneAndChrome();
    };
    const onHeroSrc = (/** @type {string} */ src) => {
      if (activeStep === "v13-welcome-step1") ph.src = src;
    };
    const iDeps = { go: goToStep, onHeroSrc, onMode: syncSceneAndChrome, onRetry };
    const intro = createWelcomeIntroViews(iDeps);
    const style = createWelcomeStyleView({ go: goToStep, callbacks });
    const tDeps = { stageWrapEl: wrap, overlayEl: ov, skelSvgEl: skelSvg, go: goToStep };
    const trainer = createWelcomeTrainerView(tDeps);
    const explore = createWelcomeExploreViews({ go: goToStep });
    const audio = createWelcomeAudioGameView({ overlayEl: ov, go: goToStep });
    const finish = createWelcomeFinishView({ onExit: triggerExit });
    const u0 = [intro.modeSegEl, trainer.hudPillEl, audio.togglesEl, explore.xrayRescanBtn];
    const uL = h("div.wb-util-left!WE", { s: "min-width:0" }, ...u0, bk, cx);
    const hdr = h("header.wb-top", st, h("div.wb-util-row!WBE", uL, sk));
    const p1 = [intro.step1Panel, intro.step2Panel, style.panel, intro.step4Panel, trainer.panel];
    const panels = [...p1, explore.step6Panel, audio.panel, explore.step8Panel, finish.panel];
    wrap.append(skelSvg, trainer.vfFrameEl, hdr, h("div!A", { s: "z-index:5" }, ...panels));
    const bg = h("div!A", { s: "z-index:1;background:#0c0f16" }, ph);
    ov.append(bg, h("div.wb-scrim-top!A", { a: 1, s: "z-index:2" }), hl, wrap);
    ov.addEventListener("pointerdown", (ev) => {
      const el = /** @type {HTMLElement | null} */ (ev.target);
      const skipSw = el?.closest?.("input[type='range'], #wb-s5-pose-pad");
      if (!skipSw) Object.assign(swipe, { on: true, x: ev.clientX, y: ev.clientY });
    });
    ov.addEventListener("pointercancel", () => {
      swipe.on = false;
    });
    ov.addEventListener("pointerup", (ev) => {
      if (!swipe.on) return;
      swipe.on = false;
      const [dx, dy] = [ev.clientX - swipe.x, ev.clientY - swipe.y];
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      const next = getNextWelcomeStep(activeStep, dx < 0 ? 1 : -1);
      if (next) goToStep(next, dx < 0 ? 1 : -1);
    });
    container.replaceChildren(ov);
    const views = [intro, style, trainer, explore, audio, finish];
    const m0 = { ov, ph, hl, skelSvg, st, segs, bk, cx, sk, sl, panels, views };
    return { ...m0, intro, style, trainer, explore, audio, finish };
  }

  /** @param {{ mode?: WelcomeOpenMode, initialStep?: WelcomeStepId, overlayMode?: "photo" | "silhouette", matchScore?: number, audioAim?: boolean }} [opts] */
  function open(opts = {}) {
    if (openState) close();
    mode = opts.mode === "replay" ? "replay" : "firstRun";
    const okStep = opts.initialStep && resolveWelcomeStepIndex(opts.initialStep) >= 0;
    const s0 = okStep && opts.initialStep ? opts.initialStep : STEPS[0];
    activeStep = s0;
    openState = true;
    ui = mountDom();
    ui.style.hydrate();
    ui.finish.setMode(mode);
    if (opts.overlayMode) ui.intro.setOverlayMode(opts.overlayMode);
    if (typeof opts.matchScore === "number") ui.trainer.setMatchScore(opts.matchScore);
    const isLk = opts.audioAim === false || s0 === "v13-welcome-step7";
    ui.audio.resetGame(opts.audioAim === true ? "aim" : isLk ? "locked" : "fresh");
    window.addEventListener?.("keydown", onKeyDown);
    window.addEventListener?.("resize", renderCurrentSvg);
    startSilentPreload();
    syncSceneAndChrome();
    if (s0 === "v13-welcome-step1") ui.intro.activateStep1();
    if (s0 === "v13-welcome-step8") ui.explore.activateStep8();
    const onRaf = () => {
      rafId = null;
      renderCurrentSvg();
    };
    rafId = window.requestAnimationFrame?.(onRaf) ?? null;
  }

  function pauseTransient() {
    if (rafId !== null) window.cancelAnimationFrame?.(rafId);
    rafId = null;
    swipe.on = false;
    ui?.views.forEach((v) => v.pauseTransient());
    AudioFX.resetProximityGate();
    try {
      window.speechSynthesis?.cancel?.();
    } catch {
      /* noop */
    }
  }

  function close() {
    pauseTransient();
    clearPreloads();
    window.removeEventListener?.("keydown", onKeyDown);
    window.removeEventListener?.("resize", renderCurrentSvg);
    if (ui) {
      ui.ph.onload = ui.ph.onerror = null;
      ui.views.forEach((v) => v.destroy());
      ui = null;
    }
    container.replaceChildren();
    openState = false;
  }

  return { open, close, isOpen: () => openState, goToStep, pauseTransient, destroy: close };
}
