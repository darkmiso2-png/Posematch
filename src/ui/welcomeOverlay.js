/**
 * Главный контроллер 4-шагового приветственного онбординга и 3-шагового добровольного тура Pozy
 * (`[WELCOME-V13-COMPACT]`). Жизненный цикл `open -> goToStep -> pauseTransient -> close -> destroy`,
 * динамический `progressbar` (4 или 3 сегмента), единая кнопка `‹ Назад` и сохранение паузы речи в туре.
 */
import {
  WELCOME_FAN_COVERS,
  WELCOME_SCENES as SCENES,
  WELCOME_TRAINER_POSE,
  WELCOME_XRAY_DATA
} from "../core/welcomeContentData.js";
import {
  WELCOME_STEP_IDS as STEPS,
  WELCOME_TOUR_STEP_IDS as TOUR_STEPS,
  getNextWelcomeStep,
  resolveWelcomeStepIndex
} from "../core/welcomeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { surpriseCardFlick } from "../services/audioFxV13.js";
import { cancelSpeech, isSpeechPaused, setSpeechPaused } from "../services/audioVoiceService.js";
import { Haptics } from "../services/hapticsService.js";
import { createWelcomeAudioGameView } from "./welcomeAudioGameView.js";
import { createWelcomeExploreViews } from "./welcomeExploreViews.js";
import { createWelcomeFinishView, W } from "./welcomeFinishView.js";
import { createWelcomeIntroViews } from "./welcomeIntroViews.js";
import { createImagePreloader } from "./welcomeStageHelpers.js";
import { createWelcomeStyleView } from "./welcomeStyleView.js";
import { createWelcomeTrainerView } from "./welcomeTrainerView.js";

/** @typedef {import("../core/welcomeLogic.js").WelcomeAnyStepId} WelcomeAnyStepId */
/** @typedef {import("../core/welcomeLogic.js").WelcomeOpenMode} WelcomeOpenMode */
/** @typedef {import("../core/welcomeLogic.js").WelcomeExitAction} WelcomeExitAction */
/** @typedef {{ onExit: (action: WelcomeExitAction, mode: WelcomeOpenMode) => void, getSettings?: () => import("../core/welcomeLogic.js").WelcomeSettingsSnapshot, onUpdateSettings?: (patch: import("../core/welcomeLogic.js").WelcomeSettingsPatch) => { ok?: boolean, quotaExceeded?: boolean } | void, getCoating?: () => import("../core/types.js").CoatingTheme, isAudioEnabled?: () => boolean }} OverlayCallbacks */

/** @param {HTMLElement} container @param {OverlayCallbacks} callbacks */
export function createWelcomeOverlay(container, callbacks) {
  const { h, hb, hi, s, ic, vis, stories, swipe } = W;
  let openState = false;
  /** @type {WelcomeOpenMode} */
  let mode = "firstRun";
  /** @type {WelcomeAnyStepId} */
  let activeStep = STEPS[0];
  /** @type {boolean | null} */
  let savedSpeechPaused = null;
  const preloader = createImagePreloader([
    WELCOME_TRAINER_POSE.photoUrl,
    WELCOME_XRAY_DATA.photoUrl
  ]);
  /** @type {number | null} */
  let rafId = null;
  /** @type {ReturnType<typeof mountDom> | null} */
  let ui = null;
  let resetSwipe = () => {};
  const getActiveSteps = () => (mode === "tour" ? TOUR_STEPS : STEPS);

  function syncTourSpeechGate() {
    if (activeStep === "v13-tour-audio") {
      if (savedSpeechPaused === null) savedSpeechPaused = isSpeechPaused();
      setSpeechPaused(false);
    }
  }

  const onVis = () => {
    if (!openState) return;
    if (typeof document !== "undefined" && document.hidden) pauseTransient();
    else syncTourSpeechGate();
  };

  /** @param {WelcomeExitAction} action */
  function triggerExit(action) {
    const exitMode = mode;
    close();
    callbacks.onExit?.(action, exitMode);
  }

  function renderCurrentSvg() {
    if (!openState || !ui) return;
    const [wt, ht] = W.sz(ui.ov);
    if (activeStep === "v13-welcome-step2") ui.trainer.renderSvg(wt, ht);
    else ui.skelSvg.replaceChildren();
    if (activeStep === "v13-tour-audio") ui.audio.renderSvg();
    if (activeStep === "v13-tour-xray") ui.explore.renderXraySvg();
  }

  function syncSceneAndChrome() {
    if (!ui) return;
    const steps = getActiveSteps();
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
    } else ui.ph.style.opacity = "0";
    W.data(ui.ov, "scene", scene);
    /** @type {Record<string, readonly [string, string, string, string, string]>} */
    const sceneMap = SCENES;
    const sv = sceneMap[scene] || SCENES.obsidian;
    ["--ph-op", "--ph-flt", "--ph-tr", "--scr-op"].forEach((k, i) =>
      ui?.ov.style.setProperty(k, sv[i])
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
    ui.explore.xrayRescanBtn.style.display =
      activeStep === "v13-tour-xray" ? "inline-flex" : "none";
    vis(ui.bk, idx > 0);
    vis(ui.cx, mode === "replay");
    vis(ui.sk, !(mode === "firstRun" && activeStep === "v13-welcome-step4"));
    ui.sl.textContent = mode === "firstRun" ? "Пропустить" : "Закрыть";
    renderCurrentSvg();
  }

  /** @param {WelcomeAnyStepId} stepId @param {-1 | 0 | 1} [dir] */
  function goToStep(stepId, dir = 1) {
    if (!openState || !ui) return;
    const nextIdx = resolveWelcomeStepIndex(stepId, mode);
    if (nextIdx < 0) return;
    pauseTransient();
    activeStep = stepId;
    syncTourSpeechGate();
    if (dir > 0) {
      surpriseCardFlick(nextIdx, true);
      Haptics.tick();
    } else if (dir < 0) AudioFX.tabClick(0.96);
    syncSceneAndChrome();
    if (stepId === "v13-welcome-step1") ui.intro.activateStep1();
    if (stepId === "v13-tour-xray") ui.explore.activateXray();
  }

  /** @param {KeyboardEvent} ev */
  function onKeyDown(ev) {
    if (!openState) return;
    if (ev.key === "Escape") {
      AudioFX.softDismiss(true);
      triggerExit(mode === "firstRun" ? "skip" : "closeReplay");
    } else if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") {
      const tgt = /** @type {HTMLElement | null} */ (ev.target);
      if (tgt?.tagName === "INPUT") return;
      const d = ev.key === "ArrowRight" ? 1 : -1;
      const t = getNextWelcomeStep(activeStep, d, mode);
      if (t) goToStep(t, d);
    }
  }

  function mountDom() {
    const steps = getActiveSteps();
    const l = mode === "tour" ? "Тур по подсказкам Pozy" : "Добро пожаловать в Pozy";
    const ovA = { role: "dialog", "aria-modal": "true", l };
    const ov = h("section#wb-overlay.welcome-cinema-overlay.wb-overlay", ovA);
    const ph = hi("#wb-hero-photo.wb-photo.wb-cover-img", WELCOME_FAN_COVERS[0]);
    ph.onerror = () => {
      ph.style.opacity = "0";
      if (activeStep === "v13-welcome-step2" && ui) {
        ui.trainer.setOffline(true);
        syncSceneAndChrome();
      }
    };
    ph.onload = () => {
      ph.style.opacity = "";
      const step2Asset = WELCOME_TRAINER_POSE.photoUrl.replace(/^\.\//, "");
      if (
        activeStep === "v13-welcome-step2" &&
        ui?.trainer.isOffline() &&
        ph.src.includes(step2Asset)
      ) {
        ui.trainer.setOffline(false);
        syncSceneAndChrome();
      }
    };
    const hl = h("div.wb-lens-halo!A", { a: 1, s: "z-index:2" });
    const wrap = h("div#wb-step3-wrapper.wb-step3-stage!R", {
      s: "width:100%;height:100%;z-index:3"
    });
    const skSt = "width:100%;height:100%;z-index:3;overflow:visible";
    const skA = { id: "wb-skeleton-svg", class: "wb-abs wb-svg-layer", style: skSt };
    const skelSvg = s("svg", { ...skA, "aria-hidden": "true" });

    const { st, segs } = stories(steps.length, (i) => {
      const cur = getActiveSteps();
      if (cur[i] && cur[i] !== activeStep) {
        goToStep(cur[i], i > resolveWelcomeStepIndex(activeStep, mode) ? 1 : -1);
      }
    });
    const onBk = () => {
      const prev = getNextWelcomeStep(activeStep, -1, mode);
      if (prev) goToStep(prev, -1);
    };
    const bkA = { l: "Назад", hide: true };
    const bk = hb("#wb-top-back.wb-top-back-btn!GPK", onBk, bkA, ic("back", 18, "", 2.2));
    const cx = h("span.wb-context-pill!IP", { hide: true }, "Повтор");
    bk.hidden = cx.hidden = true;
    const sl = h("span.wb-skip-face!IPO", "Пропустить");
    const onSkip = () => {
      AudioFX.softDismiss(true);
      triggerExit(mode === "firstRun" ? "skip" : "closeReplay");
    };
    const sk = hb("#wb-skip-btn.wb-skip-btn!HI", onSkip, sl);

    const intro = createWelcomeIntroViews({ go: goToStep });
    const style = createWelcomeStyleView({ go: goToStep, callbacks });
    const photoCamLayer = h("div#wb-photo-cam-layer.wb-photo-cam-layer", ph);
    const trainer = createWelcomeTrainerView({
      stageWrapEl: wrap,
      overlayEl: ov,
      skelSvgEl: skelSvg,
      photoLayerEl: photoCamLayer,
      photoImgEl: ph,
      go: goToStep,
      onStyleChange: syncSceneAndChrome,
      onRetry: () => {
        ph.style.opacity = "";
        ph.src = WELCOME_TRAINER_POSE.photoUrl;
        syncSceneAndChrome();
      }
    });
    const explore = createWelcomeExploreViews({
      go: goToStep,
      onFinishTour: () => {
        AudioFX.opticalDroplet(true);
        triggerExit("closeReplay");
      }
    });
    const audio = createWelcomeAudioGameView({ overlayEl: ov, go: goToStep });
    const finish = createWelcomeFinishView({ onExit: triggerExit });

    const uC = h("div.wb-util-center!I", trainer.hudPillEl, audio.togglesEl, explore.xrayRescanBtn);
    const hdr = h(
      "header.wb-top",
      st,
      h("div.wb-util-row", h("div.wb-util-left!WE", bk, cx), uC, h("div.wb-util-right!I", sk))
    );
    const panels =
      mode === "tour"
        ? [explore.tipsPanel, audio.panel, explore.xrayPanel]
        : [intro.step1Panel, trainer.panel, style.panel, finish.panel];
    wrap.append(skelSvg, trainer.vfFrameEl, hdr, h("div!A", { s: "z-index:5" }, ...panels));
    ov.append(
      h("div.wb-photo-bg!A", { s: "z-index:1;background:#0c0f16" }, photoCamLayer),
      h("div.wb-scrim-top!A", { a: 1, s: "z-index:2" }),
      hl,
      wrap
    );
    resetSwipe = swipe(ov, (dir) => {
      const next = getNextWelcomeStep(activeStep, dir, mode);
      if (next) goToStep(next, dir);
    });

    container.replaceChildren(ov);
    const views = [intro, style, trainer, explore, audio, finish];
    const m0 = { ov, ph, hl, skelSvg, st, segs, bk, cx, sk, sl, panels, views };
    return { ...m0, intro, style, trainer, explore, audio, finish };
  }

  /** @param {{ mode?: WelcomeOpenMode, initialStep?: WelcomeAnyStepId, overlayMode?: "contour" | "photo" | "silhouette", matchScore?: number, audioAim?: boolean, audioFresh?: boolean }} [opts] */
  function open(opts = {}) {
    if (openState) close();
    mode = opts.mode === "tour" ? "tour" : opts.mode === "replay" ? "replay" : "firstRun";
    const steps = getActiveSteps();
    const okStep = opts.initialStep && resolveWelcomeStepIndex(opts.initialStep, mode) >= 0;
    const s0 = okStep && opts.initialStep ? opts.initialStep : steps[0];
    activeStep = s0;
    openState = true;
    syncTourSpeechGate();
    ui = mountDom();
    ui.style.hydrate();
    ui.finish.setMode(mode);
    if (opts.overlayMode) ui.trainer.setTrainerStyle(opts.overlayMode);
    if (typeof opts.matchScore === "number") ui.trainer.setMatchScore(opts.matchScore);
    const isLk =
      opts.audioAim === false ||
      (s0 === "v13-tour-audio" && opts.audioAim === undefined && opts.audioFresh !== true);
    ui.audio.resetGame(opts.audioAim === true ? "aim" : isLk ? "locked" : "fresh");
    window.addEventListener?.("keydown", onKeyDown);
    window.addEventListener?.("resize", renderCurrentSvg);
    if (typeof document !== "undefined") document.addEventListener?.("visibilitychange", onVis);
    preloader.start();
    syncSceneAndChrome();
    if (s0 === "v13-welcome-step1") ui.intro.activateStep1();
    if (s0 === "v13-tour-xray") ui.explore.activateXray();
    rafId =
      window.requestAnimationFrame?.(() => {
        rafId = null;
        renderCurrentSvg();
      }) ?? null;
  }

  function pauseTransient() {
    if (rafId !== null) window.cancelAnimationFrame?.(rafId);
    rafId = null;
    resetSwipe();
    ui?.views.forEach((v) => v.pauseTransient());
    AudioFX.resetProximityGate();
    cancelSpeech();
    if (savedSpeechPaused !== null) {
      const restore = savedSpeechPaused;
      savedSpeechPaused = null;
      setSpeechPaused(restore);
    }
  }

  function close() {
    pauseTransient();
    preloader.clear();
    window.removeEventListener?.("keydown", onKeyDown);
    window.removeEventListener?.("resize", renderCurrentSvg);
    if (typeof document !== "undefined") document.removeEventListener?.("visibilitychange", onVis);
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
