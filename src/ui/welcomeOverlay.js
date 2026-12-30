/**
 * Главный контроллер 4-шагового приветственного онбординга и 3-шагового добровольного тура Pozy
 * (`[WELCOME-V13-COMPACT]`). Жизненный цикл `open -> goToStep -> pauseTransient -> close -> destroy`,
 * динамический `progressbar` (4 или 3 сегмента), единая кнопка `‹ Назад` и сохранение паузы речи в туре.
 */
import { normalizeUiLang } from "../core/i18n.js";
import { WELCOME_TRAINER_POSE, WELCOME_XRAY_DATA } from "../core/welcomeContentData.js";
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
import { applyWelcomeSceneAndChrome, createWelcomeShellScaffold } from "./welcomeShellChrome.js";
import { createImagePreloader } from "./welcomeStageHelpers.js";
import { createWelcomeStyleView } from "./welcomeStyleView.js";
import { createWelcomeTrainerView } from "./welcomeTrainerView.js";

/** @typedef {import("../core/welcomeLogic.js").WelcomeAnyStepId} WelcomeAnyStepId */
/** @typedef {import("../core/welcomeLogic.js").WelcomeOpenMode} WelcomeOpenMode */
/** @typedef {import("../core/welcomeLogic.js").WelcomeExitAction} WelcomeExitAction */
/** @typedef {{ onExit: (action: WelcomeExitAction, mode: WelcomeOpenMode) => void, getSettings?: () => import("../core/welcomeLogic.js").WelcomeSettingsSnapshot, onUpdateSettings?: (patch: import("../core/welcomeLogic.js").WelcomeSettingsPatch) => { ok?: boolean, quotaExceeded?: boolean } | void, getCoating?: () => import("../core/types.js").CoatingTheme, isAudioEnabled?: () => boolean, getLang?: () => import("../core/types.js").UiLang }} OverlayCallbacks */

/** @param {HTMLElement} container @param {OverlayCallbacks} callbacks */
export function createWelcomeOverlay(container, callbacks) {
  const { h, swipe } = W;
  const getLang = () => normalizeUiLang(callbacks.getLang?.());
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
    applyWelcomeSceneAndChrome(ui, { activeStep, mode, steps: getActiveSteps(), lang: getLang() });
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

  function hasPrevStep() {
    return openState && Boolean(getNextWelcomeStep(activeStep, -1, mode));
  }
  function goBackStep() {
    const prev = getNextWelcomeStep(activeStep, -1, mode);
    if (!openState || !prev) return false;
    goToStep(prev, -1);
    return true;
  }
  function exitFromBack() {
    if (!openState) return false;
    AudioFX.softDismiss(true);
    triggerExit(mode === "firstRun" ? "skip" : "closeReplay");
    return true;
  }

  /** @param {KeyboardEvent} ev */
  function onKeyDown(ev) {
    if (!openState) return;
    if (ev.key === "Escape") {
      exitFromBack();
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
    const lang = getLang();
    const sc = createWelcomeShellScaffold({
      mode,
      stepsCount: steps.length,
      lang,
      onSelectSeg: (i) => {
        const cur = getActiveSteps();
        if (cur[i] && cur[i] !== activeStep) {
          goToStep(cur[i], i > resolveWelcomeStepIndex(activeStep, mode) ? 1 : -1);
        }
      },
      onBack: goBackStep,
      onSkip: exitFromBack,
      onPhotoError: () => {
        if (activeStep === "v13-welcome-step2" && ui) {
          ui.trainer.setOffline(true);
          syncSceneAndChrome();
        }
      },
      onPhotoLoad: (ph) => {
        const step2Asset = WELCOME_TRAINER_POSE.photoUrl.replace(/^\.\//, "");
        if (
          activeStep === "v13-welcome-step2" &&
          ui?.trainer.isOffline() &&
          ph.src.includes(step2Asset)
        ) {
          ui.trainer.setOffline(false);
          syncSceneAndChrome();
        }
      }
    });

    const intro = createWelcomeIntroViews({ go: goToStep, lang });
    const style = createWelcomeStyleView({ go: goToStep, callbacks, lang });
    const trainer = createWelcomeTrainerView({
      stageWrapEl: sc.wrap,
      overlayEl: sc.ov,
      skelSvgEl: sc.skelSvg,
      photoLayerEl: sc.photoCamLayer,
      photoImgEl: sc.ph,
      go: goToStep,
      lang,
      onStyleChange: syncSceneAndChrome,
      onRetry: () => {
        sc.ph.style.opacity = "";
        sc.ph.src = WELCOME_TRAINER_POSE.photoUrl;
        syncSceneAndChrome();
      }
    });
    const explore = createWelcomeExploreViews({
      go: goToStep,
      lang,
      onFinishTour: () => {
        AudioFX.opticalDroplet(true);
        triggerExit("closeReplay");
      }
    });
    const audio = createWelcomeAudioGameView({ overlayEl: sc.ov, go: goToStep, lang });
    const finish = createWelcomeFinishView({ onExit: triggerExit, lang });

    const uC = h("div.wb-util-center!I", trainer.hudPillEl, audio.togglesEl, explore.xrayRescanBtn);
    const hdr = h(
      "header.wb-top",
      sc.st,
      h(
        "div.wb-util-row",
        h("div.wb-util-left!WE", sc.bk, sc.cx),
        uC,
        h("div.wb-util-right!I", sc.sk)
      )
    );
    const panels =
      mode === "tour"
        ? [explore.tipsPanel, audio.panel, explore.xrayPanel]
        : [intro.step1Panel, trainer.panel, style.panel, finish.panel];
    sc.wrap.append(sc.skelSvg, trainer.vfFrameEl, hdr, h("div!A", { s: "z-index:5" }, ...panels));
    sc.ov.append(
      h("div.wb-photo-bg!A", { s: "z-index:1;background:#0c0f16" }, sc.photoCamLayer),
      h("div.wb-scrim-top!A", { a: 1, s: "z-index:2" }),
      sc.hl,
      sc.wrap
    );
    resetSwipe = swipe(sc.ov, (dir) => {
      const next = getNextWelcomeStep(activeStep, dir, mode);
      if (next) goToStep(next, dir);
    });

    container.replaceChildren(sc.ov);
    const views = [intro, style, trainer, explore, audio, finish];
    return { ...sc, panels, views, intro, style, trainer, explore, audio, finish };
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

  return {
    open,
    close,
    isOpen: () => openState,
    hasPrevStep,
    goBackStep,
    exitFromBack,
    goToStep,
    pauseTransient,
    destroy: close
  };
}
