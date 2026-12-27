/**
 * Шаг 7 («Голос и звук»): 4-точечная слепая мини-игра Вариант А (`armR -> armL -> legL -> legR`, <= 14°),
 * сигналы наведения (`AudioFX.proximityPing` + `resetProximityGate`), прямой `speechSynthesis` (`ru-RU`) и 0 emerald в JS.
 */
import { WELCOME_AUDIO_POSE as POSE, WELCOME_STEP_COPY as C } from "../core/welcomeContentData.js";
import {
  WELCOME_AUDIO_LIMB_ORDER as ORDER,
  applyWelcomeLimbDrag as dragLimb,
  computeWelcomeAudioGameView as gameView,
  createWelcomeAudioGameState as initGame
} from "../core/welcomeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { P } from "./welcomeExploreViews.js";
import { W } from "./welcomeFinishView.js";

const M7_DONE =
  "Все 4 точки совпали на слух — так голос и автозатвор ведут на позах со скелетом и портретах";
const M7_PLAY =
  "На позах со скелетом и портретах веду голосом и сигналами наведения — выставляй точки на слух";
/** @param {number} ms */
const band = (ms) => (ms <= 130 ? 0 : ms <= 200 ? 1 : 2);
/** @param {() => void} fn */
const tryRun = (fn) => {
  try {
    fn();
  } catch {
    /* noop */
  }
};

/** @param {{ overlayEl: HTMLElement, go: (stepId: import("../core/welcomeLogic.js").WelcomeStepId, dir: -1 | 1) => void }} deps */
export function createWelcomeAudioGameView({ overlayEl, go }) {
  const { h, hb, hi, s, ic } = W;
  const { line, circ, ell } = P;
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
  const s7A = W.acts(go, "v13-welcome-step6", "v13-welcome-step8", "wb-s5-audio-next", C.s7Cta);
  const dock = W.dock(h("div!WBE", h("h2.wb-title", C.s7Title), stagePillEl), m7.el, rRow, s7A);
  dock.setAttribute("style", "position:relative;z-index:3");
  const vSt = { s: "position:relative;z-index:3;pointer-events:none;margin-top:auto" };
  const vWrap = h("div!WX", vSt, voicePill);
  const pA = { "data-panel": "v13-welcome-step7", "data-game-mode": "a", s: "--pt:78px;--pg:10px" };
  const panel = h("section#panel-step5.wb-step-panel.wb-audio-panel!C", pA, posePad, vWrap, dock);

  const cancelSpeech = () => tryRun(() => window.speechSynthesis?.cancel?.());
  /** @param {string} text */
  function speakCue(text) {
    const ss = window.speechSynthesis;
    const ok = g0.voice && AudioFX.audioFxEnabled && typeof ss?.speak === "function";
    if (!ok || typeof SpeechSynthesisUtterance === "undefined") return;
    tryRun(() => {
      ss.cancel?.();
      const u = new SpeechSynthesisUtterance(text);
      Object.assign(u, { lang: "ru-RU", rate: 1.08, pitch: 1.02 });
      const ru = (ss.getVoices?.() || []).find((v) => /^ru/i.test(String(v.lang || "")));
      if (ru) u.voice = ru;
      ss.speak(u);
    });
  }

  /** @param {number} score @param {number} gapMs @param {boolean} force */
  function firePing(score, gapMs, force) {
    if (!g0.radar || !AudioFX.audioFxEnabled) return;
    const now = Date.now();
    if (!force && now - g0.ping < gapMs) return;
    g0.ping = now;
    AudioFX.proximityPing(score, 85, true, true, force);
  }

  function computeRig() {
    const [wt, ht] = W.sz(overlayEl);
    const cal = P.cal(POSE.photoUrl);
    const [top, stH] = [ht <= 700 ? 76 : 86, Math.max(220, ht - (ht <= 700 ? 372 : 414))];
    const cb = POSE.cropBox ?? { wFrac: 0.78, hFrac: 0.64, cx: 0.525, cy: 0.495 };
    const sc = Math.min((wt - 26) / (cb.wFrac * cal.w), stH / (cb.hFrac * cal.h));
    const [iw, ih] = [cal.w * sc, cal.h * sc];
    const [x0, y0] = [wt * 0.5 - cb.cx * iw, top + stH * 0.49 - cb.cy * ih];
    const live = P.mapJoints(cal, x0, y0, iw, ih);
    /** @type {Record<string, number>} */
    const baseAngles = {};
    for (const id of ORDER) {
      const { pivot, mid, end } = POSE.limbs[id];
      if (!live[pivot] || !live[mid] || !live[end]) continue;
      const p = live[pivot];
      baseAngles[id] = (Math.atan2(live[end].y - p.y, live[end].x - p.x) * 180) / Math.PI;
      const deg = g0.st.parts[id] ?? 0;
      live[mid] = P.rotPt(live[mid], p, deg);
      live[end] = P.rotPt(live[end], p, deg);
    }
    return { wt, ht, x0, y0, iw, ih, live, baseAngles };
  }
  /** @param {ReturnType<typeof gameView>} view */
  function renderPoseSvg(view) {
    const { wt, ht, x0, y0, iw, ih, live } = computeRig();
    const lk = view.allLocked;
    P.box(photoEl, x0, y0, iw, ih);
    poseSvg.setAttribute("viewBox", `0 0 ${wt} ${ht}`);
    const u = W.uid("wb-s7");
    const gN = P.grad(`${u}-g`, x0 + iw * 0.2, y0 + ih * 0.2, x0 + iw * 0.82, y0 + ih * 0.76);
    poseSvg.replaceChildren(s("defs", {}, gN));
    const kOf = (/** @type {number} */ a, /** @type {number} */ b) =>
      a < b ? `${a}-${b}` : `${b}-${a}`;
    const [actB, doneB, actJ, doneJ] = [new Set(), new Set(), new Set(), new Set()];
    for (const id of ORDER) {
      const { pivot, mid, end } = POSE.limbs[id];
      if (!g0.st.done[id] && id !== view.activePart) continue;
      const [bS, jS] = g0.st.done[id] ? [doneB, doneJ] : [actB, actJ];
      bS.add(kOf(pivot, mid)).add(kOf(mid, end));
      jS.add(pivot).add(mid).add(end);
    }
    const isHint = !lk && view.tier === "hint";
    const actC = isHint ? "#F59E0B" : "var(--coat-c1)";
    const actG = isHint ? "#fde68a8c" : "var(--coat-glow-soft)";
    P.bones(live, (pa, pb, a, b) => {
      const k = kOf(a, b);
      const [isA, isD] = [actB.has(k), doneB.has(k)];
      if (lk || isA || isD) {
        const gA = { opacity: lk ? 0.34 : isA ? 0.38 : 0.22, class: "wb-s5-bone-glow" };
        poseSvg.appendChild(line(pa, pb, isA ? actG : "var(--coat-c1)", lk || isA ? 8.5 : 6, gA));
      }
      const bC = isA ? actC : isD ? `url(#${u}-g)` : "#e2e8f070";
      poseSvg.appendChild(line(pa, pb, bC, isA || lk ? 3.4 : isD ? 2.8 : 2.2, "wb-s5-bone"));
    });
    if (live[0] && live[11] && live[12]) {
      const shW = Math.hypot(live[12].x - live[11].x, live[12].y - live[11].y);
      const rx = Math.max(11, Math.min(20, shW * 0.24));
      const { dx, dy, rollDeg } = POSE.headShiftRatio;
      const hp = { x: live[0].x + dx * shW, y: live[0].y + dy * shW };
      const hw = lk ? 2.8 : 2.1;
      poseSvg.appendChild(ell(hp, rx, rx * 1.24, rollDeg, "#e2e8f08f", hw, "wb-s5-head"));
    }
    P.joints(live, (p, id) => {
      const [isA, isD] = [actJ.has(id), doneJ.has(id)];
      const jR = lk ? 4.4 : isA ? 4.8 : isD ? 4 : 3.2;
      const jF = isA || isD ? "#fff" : "#f8fafcb8";
      const jSt = isA ? actC : isD ? "var(--coat-c1)" : "#0c0f16b3";
      poseSvg.appendChild(circ(p, jR, jF, jSt, isA || lk ? 2.2 : 1.4, "wb-s5-joint"));
    });
    handlesLayer.replaceChildren();
    if (lk || !view.activePart) return;
    const m = POSE.limbs[view.activePart];
    const pt = live[m.end];
    if (!pt) return;
    const dur = ["0.6s", "1.0s", "1.6s"][band(view.pingIntervalMs)];
    const hS = `left:${pt.x.toFixed(1)}px;top:${pt.y.toFixed(1)}px;--radar-dur:${dur}`;
    const core = h("div.wb-s5-handle-core!RGP", ic("grab", 15, "", 2.4));
    const [r1, r2] = [h("span.wb-radar-ring!AP"), h("span.wb-radar-ring.wb-radar-ring--2!AP")];
    const tag = h("span.wb-s5-handle-tag.wb-tr-sm!P", m.tag);
    const hA = { "data-limb-handle": view.activePart, s: hS };
    handlesLayer.appendChild(h("div.wb-s5-handle!G", hA, r1, r2, core, tag));
  }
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
    const tRate = ["4 сигнала/с", "2 сигнала/с", "1 сигнал/с"][band(v.pingIntervalMs)];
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
    const rig = computeRig();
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
