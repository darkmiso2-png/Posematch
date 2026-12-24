/**
 * Шаг 5 («Автозатвор 88%»): живой кадр + живой скелет 1:1 в неподвижный эталонный контур,
 * ручной ползунок (0 гироскопа), честный старт 42%, 0.8с автозатвор и офлайн-деградация (0 emerald в JS).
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
  createStep5HudDom,
  createStep5ViewfinderDom,
  renderStep5TrainerSvg
} from "./welcomeStageHelpers.js";

const HUD_CIRC = 2 * Math.PI * 12;
const CENTER_CIRC = 2 * Math.PI * 30;
/** @param {number} v @param {number} lo @param {number} hi */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * @param {{
 *   stageWrapEl: HTMLElement,
 *   overlayEl: HTMLElement,
 *   skelSvgEl: SVGElement,
 *   photoLayerEl: HTMLElement,
 *   photoImgEl: HTMLImageElement,
 *   go: (stepId: import("../core/welcomeLogic.js").WelcomeStepId, dir: -1 | 1) => void
 * }} deps
 */
export function createWelcomeTrainerView({
  stageWrapEl,
  overlayEl,
  skelSvgEl,
  photoLayerEl,
  photoImgEl,
  go
}) {
  const { h, ic } = W;
  const calData = P.cal(POSE.photoUrl);

  let matchScore = 42;
  let lastSliderVal = 42;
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
    const next = matchScore >= 85 ? 42 : matchScore < 45 ? 68 : 88;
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

  // ===== Step 5 Panel =====
  const m5 = W.mentor("wb-s3-whisper-text", ".wb-tr-box.wb-s5-mentor", C.s5Search);
  const trainerValEl = h("span#wb-trainer-val.wb-tr-num.tabnum", "42%");
  const rangeFillEl = h("div.wb-range-fill!A");
  const slA = { type: "range", min: 35, max: 96, step: 1, value: 42, l: "Выравнивание позы" };
  const sliderEl = /** @type {HTMLInputElement} */ (
    h("input#wb-match-slider.wb-range-input!SK", slA)
  );
  sliderEl.value = "42";
  sliderEl.addEventListener("pointerdown", () => {
    AudioFX.unlock(true);
  });
  sliderEl.addEventListener("input", () => {
    const raw = Number(sliderEl.value);
    const val = Number.isFinite(raw) ? clamp(Math.round(raw), 35, 96) : 42;
    const dir = val >= lastSliderVal ? 1 : -1;
    lastSliderVal = matchScore = val;
    if (val < 85) {
      cancelHold();
      isCaptured = false;
      AudioFX.playDetent((val - 35) / 61, dir);
    } else if (!isHolding && !isCaptured) {
      startHold(true);
    }
    render();
  });
  const notch = h("span.wb-range-notch!AP", { title: "Порог 85%" });
  const trk = h("div.wb-range-track!RSP", rangeFillEl, notch);
  const rangeWrap = h("div#wb-gyro-meter.wb-range-wrap!RWS", trk, sliderEl);
  const lA = { for: "wb-match-slider", s: "gap:6px;font:600 12.5px/1 var(--wb-f)" };
  const lbl = h("label!I", lA, ic("phone", 14, "wb-tr-c"), h("span", "Выровняй позу"));
  const scA = { a: 1, s: "color:var(--ink-2);margin-top:-6px" };
  const scale = h(
    "div.wb-tr-sm.tabnum!WB",
    scA,
    h("span", "42%"),
    h("span.wb-range-scale-hint", "68%"),
    h("span.wb-range-scale-lock", "88%")
  );
  const tBox = h(
    "div!C",
    { s: "padding:4px 6px 0;gap:2px" },
    h("div!WBE", lbl, trainerValEl),
    rangeWrap,
    scale
  );
  const s5A = W.acts(go, "v13-welcome-step4", "v13-welcome-step6", "wb-s4-trainer-next", C.s5Cta);
  const dock = W.dock(W.copy(h("h2.wb-title", C.s5Title)), m5.el, tBox, s5A);
  const panel = h(
    "section#panel-step4.wb-step-panel!C",
    { "data-panel": "v13-welcome-step5" },
    dock
  );

  function cancelHold() {
    if (holdRafId !== null) window.cancelAnimationFrame?.(holdRafId);
    holdRafId = null;
    holdStartTs = null;
    isHolding = false;
    holdProgress = 0;
  }

  function resetPhotoLayer() {
    photoImgEl.classList.remove("is-cam-framed");
    photoImgEl.style.left = "";
    photoImgEl.style.top = "";
    photoImgEl.style.width = "";
    photoImgEl.style.height = "";
    photoLayerEl.style.transform = "";
    photoLayerEl.style.transformOrigin = "";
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
    renderStep5TrainerSvg(skelSvgEl, { wt, ht, tf, cal: calData });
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
    const lk = tf.tier === "lock";
    const htTier = tf.tier === "hint";
    stageWrapEl.classList.toggle("is-locked", active && lk);
    stageWrapEl.classList.toggle("is-hint", active && htTier);
    stageWrapEl.classList.toggle("is-holding", active && lk && isHolding);
    stageWrapEl.classList.toggle("is-captured", active && lk && isCaptured);

    const pct = clamp(((matchScore - 35) / 61) * 100, 0, 100).toFixed(1);
    rangeFillEl.style.setProperty("--range-pct", `${pct}%`);
    sliderEl.value = String(matchScore);
    sliderEl.disabled = false;
    trainerValEl.textContent = hud.hudPctEl.textContent = `${matchScore}%`;
    vf.horizonBarEl.style.transform = `rotate(${tf.rollDeg}deg)`;
    vf.pitchDotEl.style.top = `${tf.pitchDotTop}%`;
    vf.pitchDegEl.textContent = tf.pitchDeg === 0 ? "0°" : `${tf.pitchDeg}°`;
    vf.capturedStampTextEl.textContent = `Снято ${matchScore}%`;

    const holdDash = CENTER_CIRC * (1 - clamp(holdProgress, 0, 1));
    vf.centerHoldArcEl.setAttribute("stroke-dashoffset", holdDash.toFixed(2));
    const remSec = Math.max(0.1, ((1 - holdProgress) * AUTO_SHUTTER_HOLD_MS) / 1000);
    vf.centerHoldLblEl.textContent = `${remSec.toFixed(1)}с`;

    hud.hudArcEl.setAttribute("stroke-dashoffset", (HUD_CIRC * (1 - matchScore / 100)).toFixed(2));
    hud.hudStateEl.textContent = isCaptured
      ? "Снято"
      : isHolding
        ? "Замри"
        : offline
          ? "Офлайн"
          : htTier
            ? "Почти!"
            : "Наводим";

    m5.el.classList.toggle("wb-mentor-strip--warn", offline);
    if (offline) {
      m5.textEl.textContent = C.s5Offline;
      m5.mascot.update({ fixedExpression: "squint" });
    } else if (isCaptured) {
      m5.textEl.textContent = C.s5Lock.replace("88%", `${matchScore}%`);
      m5.mascot.update({ fixedExpression: "happy" });
    } else if (isHolding) {
      m5.textEl.textContent = C.s5Hold.replace("88%", `${matchScore}%`);
      m5.mascot.update({ fixedExpression: "wink" });
    } else if (htTier) {
      m5.textEl.textContent = C.s5Aim;
      m5.mascot.update({ fixedExpression: "squint" });
    } else {
      m5.textEl.textContent = C.s5Search;
      m5.mascot.update({ fixedExpression: "idle" });
    }

    if (!active) return;
    const ovR = overlayEl.getBoundingClientRect?.();
    const dR = dock.getBoundingClientRect?.();
    if (ovR?.height && dR?.height) {
      vf.vfFrameEl.style.bottom = `${Math.max(240, Math.round(ovR.bottom - dR.top + 12))}px`;
    }
  }

  /** @param {boolean} on */
  function setActive(on) {
    active = on;
    hud.hudPillEl.style.display = on ? "inline-flex" : "none";
    vf.vfFrameEl.style.display = on ? "" : "none";
    if (!on) {
      pauseTransient();
      return;
    }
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
    m5.mascot.destroy();
  }

  const r0 = { panel, hudPillEl: hud.hudPillEl, vfFrameEl: vf.vfFrameEl };
  const r1 = { setMatchScore, setActive, setOffline, isOffline: () => offline };
  return { ...r0, ...r1, renderSvg, pauseTransient, destroy };
}
