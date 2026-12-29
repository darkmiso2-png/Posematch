/**
 * Шаг 2 (`02 Тренажёр 85%`, `[WELCOME-V13-COMPACT]`): живой кадр + живой скелет 1:1 в неподвижный контур,
 * переключатель `Контур | Силуэт`, ползунок (старт `42%`), `0.8с` автозатвор и офлайн-деградация (0 emerald в JS).
 */
import { AUTO_SHUTTER_HOLD_MS } from "../core/constants.js";
import {
  WELCOME_STEP_COPY as C,
  WELCOME_TRAINER_POSE as POSE
} from "../core/welcomeContentData.js";
import { computeWelcomeStep5FrameTransform } from "../core/welcomeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { P } from "./welcomeExploreViews.js";
import { W } from "./welcomeFinishView.js";
import {
  createStep2SliderDom,
  createStep2StyleToggleDom,
  createStep5HudDom,
  createStep5ViewfinderDom,
  renderStep5TrainerSvg
} from "./welcomeStageHelpers.js";

const HUD_CIRC = 2 * Math.PI * 9.5;
const CENTER_CIRC = 2 * Math.PI * 30;
/** @param {number} v @param {number} lo @param {number} hi */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * @typedef {{
 *   stageWrapEl: HTMLElement, overlayEl: HTMLElement, skelSvgEl: SVGElement,
 *   photoLayerEl: HTMLElement, photoImgEl: HTMLImageElement,
 *   go: (stepId: import("../core/welcomeLogic.js").WelcomeAnyStepId, dir: -1 | 1) => void,
 *   onStyleChange?: () => void, onRetry?: () => void
 * }} TrainerDeps
 */

/** @param {TrainerDeps} deps */
export function createWelcomeTrainerView(deps) {
  const { stageWrapEl, overlayEl, skelSvgEl, photoLayerEl, photoImgEl, go } = deps;
  const { h, hb } = W;
  const calData = P.cal(POSE.photoUrl);

  let matchScore = 42;
  let lastSliderVal = 42;
  /** @type {"contour" | "silhouette"} */
  let trainerStyle = "contour";
  let active = false;
  let offline = false;
  let isHolding = false;
  let isCaptured = false;
  let holdProgress = 0;
  /** @type {number | null} */
  let holdStartTs = null;
  /** @type {number | null} */
  let holdRafId = null;
  let inHoldTick = false;
  let lastLockSoundAt = -Infinity;
  let destroyed = false;

  const vf = createStep5ViewfinderDom(CENTER_CIRC);
  const hud = createStep5HudDom(HUD_CIRC, () => {
    AudioFX.unlock(true);
    const next = matchScore >= 85 ? 42 : matchScore < 58 ? 68 : 88;
    matchScore = lastSliderVal = next;
    if (next < 85) {
      cancelHold();
      isCaptured = false;
      AudioFX.tabClick(0.98);
      Haptics.tick();
    } else {
      isCaptured = false;
      startHold(true);
    }
    render();
  });

  const styleToggle = createStep2StyleToggleDom((modeId) => {
    if (trainerStyle === modeId) return;
    setTrainerStyle(modeId);
    AudioFX.toggleSwitch(modeId === "silhouette");
    Haptics.tick();
    deps.onStyleChange?.();
  });

  const m2 = W.mentor(
    "wb-s3-whisper-text",
    ".wb-tr-box.wb-s5-mentor",
    C.s2Search,
    "wb-mentor-strip"
  );
  const sl = createStep2SliderDom(
    () => AudioFX.unlock(true),
    (raw) => {
      const val = Number.isFinite(raw) ? clamp(Math.round(raw), 35, 96) : 42;
      const dir = val >= lastSliderVal ? 1 : -1;
      lastSliderVal = matchScore = val;
      if (val < 85) {
        cancelHold();
        isCaptured = false;
        AudioFX.playDetent((val - 35) / 61, dir);
      } else if (!isHolding && !isCaptured) startHold(true);
      render();
    }
  );

  const onRetryTap = () => {
    AudioFX.tabClick(1.06);
    setOffline(false);
    deps.onRetry?.();
  };
  const retryBtn = hb(
    "#wb-offline-retry.wb-offline-retry-btn!IX",
    onRetryTap,
    { hide: true },
    "Повторить"
  );
  const onCta = () => go("v13-welcome-step3", 1);
  const ctaBtn = hb("#wb-s4-trainer-next.btn-pearl.wb-cta-pearl!F", onCta, C.s2Cta);
  const dock = W.dock(
    h("h2.wb-title.wb-s2-dock-title", C.s2Title),
    m2.el,
    sl.boxEl,
    h("div!WE", { s: "margin-top:2px" }, retryBtn, ctaBtn)
  );
  const dockWrap = h("div.wb-s2-dock-wrap!CS", styleToggle.el, dock);
  const pAt = { "data-panel": "v13-welcome-step2", l: "Шаг 2: Живой тренажёр 85%" };
  const panel = h("section#panel-step2.wb-step-panel!C", pAt, dockWrap);

  function cancelHold() {
    if (holdRafId !== null) window.cancelAnimationFrame?.(holdRafId);
    holdRafId = holdStartTs = null;
    isHolding = false;
    holdProgress = 0;
  }

  function resetPhotoLayer() {
    photoImgEl.classList.remove("is-cam-framed");
    photoImgEl.style.left =
      photoImgEl.style.top =
      photoImgEl.style.width =
      photoImgEl.style.height =
        "";
    photoLayerEl.style.transform = photoLayerEl.style.transformOrigin = "";
  }

  /** @param {boolean} fromUser */
  function startHold(fromUser) {
    if (destroyed || !active || isHolding || isCaptured) return;
    isHolding = true;
    holdProgress = 0;
    holdStartTs = null;
    if (fromUser && Date.now() - lastLockSoundAt >= 280) {
      lastLockSoundAt = Date.now();
      AudioFX.kalimbaReadyChord(true);
      Haptics.focusLock();
    }
    /** @param {number} ts */
    const tick = (ts) => {
      if (inHoldTick) return;
      holdRafId = null;
      if (destroyed || !active || !isHolding || matchScore < 85) return;
      inHoldTick = true;
      try {
        const nowTs = Number.isFinite(ts) ? ts : 0;
        if (holdStartTs === null) holdStartTs = nowTs;
        const elapsed = Math.max(0, nowTs - holdStartTs);
        holdProgress = clamp(elapsed / AUTO_SHUTTER_HOLD_MS, 0, 1);
        if (elapsed >= AUTO_SHUTTER_HOLD_MS) {
          isHolding = false;
          holdStartTs = null;
          holdProgress = 1;
          isCaptured = true;
          AudioFX.shutter(false);
          Haptics.shutter();
          W.retrigger(vf.lockFlashEl, "is-flashing");
          W.retrigger(vf.shutterCurtainEl, "is-flashing");
          render();
          return;
        }
        render();
        holdRafId = window.requestAnimationFrame?.(tick) ?? null;
      } finally {
        inHoldTick = false;
      }
    };
    holdRafId = window.requestAnimationFrame?.(tick) ?? null;
  }

  /** @param {number} wt @param {number} ht */
  function renderSvg(wt, ht) {
    if (!active) return;
    const tf = computeWelcomeStep5FrameTransform({
      score: matchScore,
      stageW: wt,
      stageH: ht,
      imgW: calData.w,
      imgH: calData.h,
      anchorY: 0.18
    });
    photoImgEl.classList.add("is-cam-framed");
    photoImgEl.style.left = `${tf.ox.toFixed(1)}px`;
    photoImgEl.style.top = `${tf.oy.toFixed(1)}px`;
    photoImgEl.style.width = `${tf.cw.toFixed(1)}px`;
    photoImgEl.style.height = `${tf.ch.toFixed(1)}px`;
    photoLayerEl.style.transformOrigin = `${tf.pivX}px ${tf.pivY}px`;
    photoLayerEl.style.transform =
      tf.tier === "lock"
        ? "none"
        : `translate3d(${tf.dx}px, ${tf.dy}px, 0) rotate(${tf.rollDeg}deg) scale(${tf.camScale})`;
    renderStep5TrainerSvg(skelSvgEl, { wt, ht, tf, cal: calData, styleMode: trainerStyle });
    return tf;
  }

  function render() {
    const [wt, ht] = W.sz(overlayEl);
    const tf = active
      ? renderSvg(wt, ht)
      : computeWelcomeStep5FrameTransform({
          score: matchScore,
          stageW: wt,
          stageH: ht,
          imgW: calData.w,
          imgH: calData.h,
          anchorY: 0.18
        });
    if (!tf) return;
    const [lk, htTier] = [tf.tier === "lock", tf.tier === "hint"];
    stageWrapEl.classList.toggle("is-locked", active && lk);
    stageWrapEl.classList.toggle("is-hint", active && htTier);
    stageWrapEl.classList.toggle("is-holding", active && lk && isHolding);
    stageWrapEl.classList.toggle("is-captured", active && lk && isCaptured);

    sl.rangeFillEl.style.setProperty(
      "--range-pct",
      `${clamp(((matchScore - 35) / 61) * 100, 0, 100).toFixed(1)}%`
    );
    sl.sliderEl.value = String(matchScore);
    sl.sliderEl.disabled = false;
    sl.trainerValEl.textContent = hud.hudPctEl.textContent = `${matchScore}%`;
    vf.horizonBarEl.style.transform = `rotate(${tf.rollDeg}deg)`;
    vf.centerHoldArcEl.setAttribute(
      "stroke-dashoffset",
      (CENTER_CIRC * (1 - clamp(holdProgress, 0, 1))).toFixed(2)
    );
    vf.centerHoldLblEl.textContent = `${Math.max(0.1, ((1 - holdProgress) * AUTO_SHUTTER_HOLD_MS) / 1000).toFixed(1)}с`;
    hud.hudArcEl.setAttribute("stroke-dashoffset", (HUD_CIRC * (1 - matchScore / 100)).toFixed(2));
    hud.hudStateEl.textContent = isCaptured
      ? "Готово!"
      : isHolding
        ? "Замри"
        : offline
          ? "Офлайн"
          : htTier
            ? "Почти!"
            : "Наводим";

    retryBtn.style.display = offline ? "inline-flex" : "none";
    ctaBtn.textContent = isCaptured ? C.s2CtaLock : C.s2Cta;
    m2.el.classList.toggle("wb-mentor-strip--warn", offline);
    const [txt, expr] = offline
      ? [C.s2Offline, "squint"]
      : isCaptured
        ? [C.s2Lock, "happy"]
        : isHolding
          ? [C.s2Hold, "wink"]
          : htTier
            ? [C.s2Aim, "squint"]
            : [C.s2Search, "idle"];
    m2.textEl.textContent = txt;
    m2.mascot.update({ fixedExpression: /** @type {any} */ (expr) });

    if (!active) return;
    const [ovR, dR] = [overlayEl.getBoundingClientRect?.(), dockWrap.getBoundingClientRect?.()];
    if (ovR?.height && dR?.height) {
      vf.vfFrameEl.style.bottom = `${Math.max(232, Math.round(ovR.bottom - dR.top + 10))}px`;
    }
  }

  /** @param {"contour" | "silhouette" | "photo"} mode */
  function setTrainerStyle(mode) {
    trainerStyle = mode === "silhouette" ? "silhouette" : "contour";
    styleToggle.sync(trainerStyle);
    if (active) render();
  }

  /** @param {boolean} on */
  function setActive(on) {
    active = on;
    hud.hudPillEl.style.display = on ? "inline-flex" : "none";
    vf.vfFrameEl.style.display = on ? "" : "none";
    if (!on) return pauseTransient();
    render();
  }

  /** @param {boolean} flag */
  function setOffline(flag) {
    offline = Boolean(flag);
    if (active) render();
  }

  /** @param {number} score */
  function setMatchScore(score) {
    cancelHold();
    const safe = Number.isFinite(score) ? clamp(Math.round(score), 35, 96) : 42;
    matchScore = lastSliderVal = safe;
    isCaptured = safe >= 85;
    holdProgress = isCaptured ? 1 : 0;
    if (active) render();
  }

  function pauseTransient() {
    const interruptedHold = isHolding && !isCaptured;
    cancelHold();
    if (interruptedHold) matchScore = lastSliderVal = 42;
    vf.lockFlashEl.classList.remove("is-flashing");
    vf.shutterCurtainEl.classList.remove("is-flashing");
    stageWrapEl.classList.remove("is-locked", "is-hint", "is-holding", "is-captured");
    resetPhotoLayer();
  }

  function destroy() {
    destroyed = true;
    active = false;
    pauseTransient();
    m2.mascot.destroy();
  }

  const r0 = { panel, hudPillEl: hud.hudPillEl, vfFrameEl: vf.vfFrameEl };
  const r1 = { setMatchScore, setTrainerStyle, getTrainerStyle: () => trainerStyle };
  const r2 = { setActive, setOffline, isOffline: () => offline, renderSvg };
  return { ...r0, ...r1, ...r2, pauseTransient, destroy };
}
