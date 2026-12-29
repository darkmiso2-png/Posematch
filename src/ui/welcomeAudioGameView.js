/**
 * Тур Шаг 2 (`v13-tour-audio`, «Голос и звук»): 4-точечная слепая мини-игра (`armR -> armL -> legL -> legR`, <= 14°),
 * сигналы наведения (`AudioFX.proximityPing` + `resetProximityGate`), единый `audioVoiceService` и 0 emerald в JS.
 */
import { WELCOME_AUDIO_POSE as POSE, WELCOME_STEP_COPY as C } from "../core/welcomeContentData.js";
import {
  applyWelcomeLimbDrag as dragLimb,
  computeWelcomeAudioGameView as gameView,
  createWelcomeAudioGameState as initGame
} from "../core/welcomeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { cancelSpeech, speakRussianHint } from "../services/audioVoiceService.js";
import { Haptics } from "../services/hapticsService.js";
import { audioPingBand, computeAudioGameRig, renderAudioGamePoseSvg } from "./welcomeAudioStage.js";
import { P } from "./welcomeExploreViews.js";
import { W } from "./welcomeFinishView.js";

const M7_DONE =
  "Все 4 точки совпали на слух — так голос и автозатвор ведут на позах со скелетом и портретах";
const M7_PLAY =
  "На позах со скелетом и портретах веду голосом и сигналами наведения — выставляй точки на слух";
/** @param {() => void} fn */
const tryRun = (fn) => {
  try {
    fn();
  } catch {
    /* noop */
  }
};

/** @param {{ overlayEl: HTMLElement, go: (stepId: import("../core/welcomeLogic.js").WelcomeAnyStepId, dir: -1 | 1) => void }} deps */
export function createWelcomeAudioGameView({ overlayEl, go }) {
  const { h, hb, hi, s, ic } = W;
  const A1 = { a: 1 };
  const g0 = { st: initGame(), on: false, radar: true, voice: true, ping: 0, key: "" };
  /** @type {number | null} */
  let dragId = null;

  /** @param {string} id @param {string} icon @param {string} lbl @param {() => void} fn */
  const mkT = (id, icon, lbl, fn) => {
    const face = h("span.wb-audio-toggle-face!IPO", ic(icon, 14), h("span", lbl));
    const onC = () => {
      fn();
      render();
    };
    return hb(`#${id}.wb-audio-toggle-btn.is-on!HI`, onC, { "aria-pressed": "true" }, face);
  };
  const radarBtn = mkT("wb-toggle-radar", "radar", "Радар", () => {
    g0.radar = !g0.radar;
    if (g0.radar) firePing(gameView(g0.st).score, 0, true);
    else AudioFX.toggleSwitch(false);
  });
  const voiceBtn = mkT("wb-toggle-voice", "voice", "Голос", () => {
    g0.voice = !g0.voice;
    AudioFX.toggleSwitch(g0.voice);
    if (!g0.voice) cancelSpeech();
    else speakCue(gameView(g0.st).speakText);
  });
  const tAt = { role: "group", l: "Радар и голос", hide: true };
  const togglesEl = h("div#wb-audio-toggles.wb-audio-toggles!I", tAt, radarBtn, voiceBtn);

  const photoEl = hi("#wb-s5-photo.wb-s5-photo", POSE.photoUrl);
  const cSt = "--cs:20px;--cr:7px;inset:calc(84px + var(--safe-top)) 16px var(--s5-bot)";
  const corners = P.corners(h("div.wb-vf-frame!A", { a: 1, s: cSt }));
  const flashEl = h("span#wb-s5-flash.wb-lock-flash.wb-pad-flash!A", A1);
  const svgA = { id: "wb-s5-pose-svg", class: "wb-abs", style: "width:100%;height:100%" };
  const poseSvg = s("svg", { ...svgA, "aria-hidden": "true" });
  const handlesLayer = h("div#wb-s5-handles-layer!A", A1);
  const vBg = "background:linear-gradient(#0a0c12b8,transparent 18% 56%,#0a0c12f5 76%)";
  const pBg = h("div!A", A1, photoEl, h("div!A", { s: vBg }));
  const padAt = { role: "application", l: "Собери позу вслепую" };
  const padK = [pBg, corners, flashEl, poseSvg, handlesLayer];
  const posePad = h("div#wb-s5-pose-pad.wb-s5-pose-pad!A", padAt, ...padK);

  const wQuote = h("span#wb-voice-quote.wb-voice-quote");
  const wSub = h("span#wb-voice-sub.wb-tr-sm", { s: "color:#f8fafce0" });
  const dly = (/** @type {number} */ i) => `animation-delay:${(i * 0.16).toFixed(2)}s`;
  const eqBars = [0, 1, 2, 3].map((i) => h("span.wb-eq-bar.wb-tr-bg!P", { s: dly(i) }));
  const pingSpeak = () => {
    const v = gameView(g0.st);
    firePing(v.score, 0, true);
    speakCue(v.speakText);
  };
  const vHead = h("span!IE", h("span.wb-eq!I", A1, ...eqBars), wQuote);
  const pLbl = { l: "Прослушать подсказку Пози" };
  const voicePill = hb("#wb-voice-pill.wb-voice-pill!CK", pingSpeak, pLbl, vHead, wSub);

  const stCls = "span#wb-s5-stage-pill.wb-s5-stage-pill.wb-tr-c.wb-tr-box.wb-tr-sm.tabnum!IP";
  const stagePillEl = h(stCls, { s: "flex-shrink:0;height:24px;padding:0 9px" }, "1 / 4 Пр. рука");
  const mSt = "min-height:44px;align-items:center";
  const m7 = W.mentor("wb-s5-audio-whisper", ".wb-tr-box", "", "", mSt);
  const barEls = [7, 10, 13, 16, 20].map((v) => h("span.wb-radar-bar!P", { s: `--bar-h:${v}px` }));
  const scoreEl = h("span.wb-tr-num.tabnum", "34%");
  const tempoEl = h("span.wb-tr-c.wb-tr-sm.tabnum", "1 сигнал/с");
  const rerollFace = h("span.wb-skip-face.wb-tr-box!IP", "Сначала ↻");
  const onReroll = () => {
    AudioFX.tabClick(1.06);
    resetGame("fresh");
    pingSpeak();
  };
  const rBtn = hb("#wb-audio-reroll-2d!HI", onReroll, rerollFace);
  const bWrap = h("div!I", { a: 1, s: "align-items:flex-end;gap:5px;height:20px" }, ...barEls);
  const rRow = h("div!WBE", h("div!WE", bWrap, h("div!C", scoreEl, tempoEl)), rBtn);
  const acts = W.acts(go, null, "v13-tour-xray", "wb-s5-audio-next", C.tourAudioCta);
  const dock = W.dock(
    h("div!WBE", h("h2.wb-title", C.tourAudioTitle), stagePillEl),
    m7.el,
    rRow,
    acts
  );
  dock.setAttribute("style", "position:relative;z-index:3");
  const vSt = { s: "position:relative;z-index:3;pointer-events:none;margin-top:auto" };
  const vWrap = h("div!WX", vSt, voicePill);
  const pA = {
    "data-panel": "v13-tour-audio",
    "data-game-mode": "a",
    l: "Тур 2: Тренировка по голосу",
    s: "--pt:78px;--pg:10px"
  };
  const panel = h("section#panel-step5.wb-step-panel.wb-audio-panel!C", pA, posePad, vWrap, dock);

  /** @param {string} text */
  function speakCue(text) {
    if (!g0.voice || !AudioFX.audioFxEnabled || !text) return;
    const now =
      typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : Date.now();
    cancelSpeech();
    speakRussianHint(text, true, now, 0, "", true, "RU");
  }

  /** @param {number} score @param {number} gapMs @param {boolean} force */
  function firePing(score, gapMs, force) {
    if (!g0.radar || !AudioFX.audioFxEnabled) return;
    const now = Date.now();
    if (!force && now - g0.ping < gapMs) return;
    g0.ping = now;
    AudioFX.proximityPing(score, 85, true, true, force);
  }

  /** @param {ReturnType<typeof gameView>} view */
  const renderPoseSvg = (view) =>
    renderAudioGamePoseSvg({ overlayEl, photoEl, poseSvg, handlesLayer, st: g0.st, view });

  function render() {
    const v = gameView(g0.st);
    panel.classList.toggle("is-locked", g0.on && v.allLocked);
    panel.classList.toggle("is-hint", g0.on && !v.allLocked && v.tier === "hint");
    panel.classList.toggle("is-radar-off", !g0.radar);
    panel.classList.toggle("is-voice-off", !g0.voice);
    radarBtn.classList.toggle("is-on", g0.radar);
    radarBtn.setAttribute("aria-pressed", String(g0.radar));
    voiceBtn.classList.toggle("is-on", g0.voice);
    voiceBtn.setAttribute("aria-pressed", String(g0.voice));
    wQuote.textContent = g0.voice ? `«${v.speakText}»` : "Голос выключен";
    wSub.textContent = !g0.radar && !g0.voice ? "Включи «Радар» или «Голос» сверху" : v.cueText;
    const stLbl = POSE.limbs[v.activePart || "armR"].stepLabel;
    stagePillEl.textContent = v.allLocked ? "4 / 4 Снято!" : stLbl;
    rerollFace.textContent = v.allLocked ? "Ещё раз ↻" : "Сначала ↻";
    scoreEl.textContent = `${v.score}%`;
    const tRate = ["4 сигнала/с", "2 сигнала/с", "1 сигнал/с"][audioPingBand(v.pingIntervalMs)];
    tempoEl.textContent = !g0.radar ? "Радар выкл" : v.allLocked ? "Снято!" : tRate;
    barEls.forEach((b, i) => b.classList.toggle("is-lit", g0.radar && i < v.radarBars));
    m7.textEl.textContent = v.allLocked ? M7_DONE : M7_PLAY;
    const ex = v.allLocked ? "happy" : v.tier === "hint" ? "wink" : "idle";
    m7.mascot.update({ fixedExpression: ex });
    if (g0.on) renderPoseSvg(v);
  }

  function releaseDrag() {
    if (dragId === null) return;
    const id = dragId;
    dragId = null;
    tryRun(() => posePad.releasePointerCapture?.(id));
  }

  /** @param {PointerEvent} ev */
  function handleDrag(ev) {
    const prev = gameView(g0.st);
    const rect = posePad.getBoundingClientRect?.();
    if (prev.allLocked || !prev.activePart || !rect?.width || !rect?.height) return;
    const rig = computeAudioGameRig(overlayEl, g0.st);
    const piv = rig.live[POSE.limbs[prev.activePart].pivot];
    if (!piv) return;
    const [dy, dx] = [ev.clientY - rect.top - piv.y, ev.clientX - rect.left - piv.x];
    const a0 = (Math.atan2(dy, dx) * 180) / Math.PI - rig.baseAngles[prev.activePart];
    g0.st = dragLimb(g0.st, prev.activePart, Math.round(((((a0 + 180) % 360) + 360) % 360) - 180));
    posePad.classList.add("has-moved");
    const next = gameView(g0.st);
    render();
    const locked = next.doneCount > prev.doneCount;
    if (locked) {
      releaseDrag();
      posePad.classList.remove("has-moved");
      if (next.allLocked) {
        W.retrigger(flashEl, "is-flashing");
        firePing(100, 0, true);
        Haptics.focusLock();
      } else AudioFX.playKalimbaNote(true);
    } else firePing(next.score, next.pingIntervalMs, false);
    if (locked || g0.key !== next.speakText) {
      g0.key = next.speakText;
      speakCue(g0.key);
    }
  }

  posePad.addEventListener("pointerdown", (ev) => {
    if (!g0.on || gameView(g0.st).allLocked) return;
    dragId = ev.pointerId;
    tryRun(() => posePad.setPointerCapture?.(ev.pointerId));
    handleDrag(ev);
  });
  posePad.addEventListener("pointermove", (ev) => dragId !== null && handleDrag(ev));
  for (const t of ["pointerup", "pointercancel"]) posePad.addEventListener(t, releaseDrag);

  const pauseTransient = () => {
    releaseDrag();
    cancelSpeech();
    AudioFX.resetProximityGate();
    flashEl.classList.remove("is-flashing");
  };

  /** @param {"fresh" | "aim" | "locked"} [preset] */
  function resetGame(preset = "fresh") {
    pauseTransient();
    g0.key = "";
    posePad.classList.remove("has-moved");
    const o = preset === "locked" ? { locked: true } : preset === "aim" ? { aim: true } : {};
    g0.st = initGame(o);
    render();
  }

  /** @param {boolean} on */
  const setActive = (on) => {
    g0.on = on;
    togglesEl.style.display = on ? "inline-flex" : "none";
    if (on) return render();
    pauseTransient();
    panel.classList.remove("is-locked", "is-hint");
  };

  const destroy = () => {
    pauseTransient();
    m7.mascot.destroy();
  };

  render();
  const renderSvg = () => g0.on && renderPoseSvg(gameView(g0.st));
  return { panel, togglesEl, resetGame, setActive, renderSvg, pauseTransient, destroy };
}
