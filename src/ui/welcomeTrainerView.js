/**
 * Шаг 5 («Автозатвор 88%»): 2-осевой гироскоп (`ctx?.state === "running"`) + fallback-слайдер,
 * горизонт 0°, правая шкала наклона, 3-цветный HUD и откалиброванный скелет (0 emerald в JS).
 */
import {
  WELCOME_STEP_COPY as C,
  WELCOME_TRAINER_POSE as POSE
} from "../core/welcomeContentData.js";
import { computeWelcomeGyroScore } from "../core/welcomeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { P } from "./welcomeExploreViews.js";
import { W } from "./welcomeFinishView.js";

const HUD_CIRC = 2 * Math.PI * 12;
/** @param {number} v @param {number} lo @param {number} hi */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** @param {{ stageWrapEl: HTMLElement, overlayEl: HTMLElement, skelSvgEl: SVGElement, go: (stepId: import("../core/welcomeLogic.js").WelcomeStepId, dir: -1 | 1) => void }} deps */
export function createWelcomeTrainerView({ stageWrapEl, overlayEl, skelSvgEl, go }) {
  const { h, hb, s, ic } = W;
  const { line, circ, ell } = P;
  let matchScore = 88;
  let wasLocked = true;
  let active = false;
  let gyroLive = false;
  let gyroGamma = 0;
  let gyroBetaDelta = 0;
  let lastGyroScore = 88;
  let lastSliderVal = 88;
  let lastLockSoundAt = 0;
  let gyroAttached = false;
  let destroyed = false;
  let iosGyroGranted = false;

  // ===== Viewfinder Frame =====
  const vfFrameEl = h("div.wb-vf-frame!A", { a: 1, hide: true });
  P.corners(vfFrameEl);
  const fSt = { s: "inset:-8px;border-radius:18px;border:1.5px solid var(--tc)" };
  const lockFlashEl = h("span#wb-lock-flash.wb-lock-flash!A", fSt);
  const horizonBarEl = h("span#wb-horizon-bar.wb-horizon-center.wb-tr-bg!P");
  const tk = { s: "width:22px;height:1.5px;background:var(--tr)" };
  const pitchDotEl = h("span#wb-pitch-dot.wb-pitch-dot.wb-tr-bg!P", { s: "width:9px;height:9px" });
  const pitchDegEl = h(
    "span#wb-pitch-deg.wb-tr-c.tabnum",
    { s: "font:700 10px/1 var(--wb-f)" },
    "0°"
  );
  const pTrack = h("span!AP", { s: "inset:13px auto 13px 13px;width:2px;background:#f8fafc38" });
  const pZSt = { s: "width:16px;height:22px;border-radius:6px" };
  const pZone = h("span.wb-pitch-zone.wb-tr-box", pZSt);
  const pGauge = h(
    "div.wb-pitch-gauge!R",
    { s: "width:28px;height:var(--pitch-h)" },
    pTrack,
    pZone,
    pitchDotEl
  );
  const hSt = { s: "position:absolute;inset:52% 0 auto;transform:translateY(-50%);gap:10px" };
  const pCs =
    "position:absolute;right:6px;top:50%;transform:translateY(-50%);align-items:center;gap:6px";
  const hRow = h("div!WX", hSt, h("span", tk), horizonBarEl, h("span", tk));
  vfFrameEl.append(lockFlashEl, hRow, h("div!C", { s: pCs }, pGauge, pitchDegEl));

  // ===== Top Bar HUD Pill =====
  const a0 = { id: "wb-hud-arc", class: "wb-hud-arc", cx: 16, cy: 16, r: 12, fill: "none" };
  const a1 = {
    "stroke-width": 2.8,
    "stroke-linecap": "round",
    "stroke-dasharray": HUD_CIRC.toFixed(2)
  };
  const a2 = { "stroke-dashoffset": "9.05", transform: "rotate(-90 16 16)" };
  const hudArcEl = s("circle", { ...a0, ...a1, ...a2 });
  const rBg = circ({ x: 16, y: 16 }, 12, "none", "#ffffff2e", 2.6);
  const rMk = line({ x: 6.8, y: 7.8 }, { x: 9.1, y: 9.8 }, "#fff", 1.8);
  const rA = { width: 28, height: 28, viewBox: "0 0 32 32", "aria-hidden": "true" };
  const ringSvg = s("svg", rA, rBg, hudArcEl, rMk);
  const hudPctEl = h("span#wb-hud-pct.wb-tr-num.tabnum", { s: "min-width:34px" }, "88%");
  const sSt = { s: "padding-left:6px;border-left:1px solid var(--tr);color:#f8fafc" };
  const hudStateEl = h("span#wb-hud-state.wb-tr-sm", sSt, "Снимаю сам");
  const requestIosGyro = async () => {
    try {
      const doe = /** @type {any} */ (globalThis.DeviceOrientationEvent);
      if (destroyed || !active || gyroAttached || typeof doe?.requestPermission !== "function") {
        return;
      }
      if ((await doe.requestPermission()) === "granted") {
        iosGyroGranted = true;
        if (!destroyed && active) attachGyro();
      }
    } catch {
      /* fallback slider */
    }
  };
  const onHud = () => {
    gyroLive = false;
    void requestIosGyro();
    matchScore = matchScore >= 85 ? 42 : matchScore < 45 ? 68 : 88;
    if (matchScore < 85) AudioFX.tabClick(0.98);
    render(true);
  };
  const hAt = { l: "Уровень совпадения", hide: true };
  const hudPillEl = hb("#wb-hud-pill.wb-hud-pill!IPEKO", onHud, hAt, ringSvg, hudPctEl, hudStateEl);

  // ===== Step 5 Panel =====
  const mSt = "min-height:44px;align-items:center";
  const m5 = W.mentor("wb-s3-whisper-text", ".wb-tr-box", C.s5Lock, "", mSt);
  const trainerValEl = h("span#wb-trainer-val.wb-tr-num.tabnum", "88%");
  const rangeFillEl = h("div.wb-range-fill!A");
  const slA = { type: "range", min: 35, max: 96, step: 1, value: 88, l: "Выравнивание позы" };
  const slNode = h("input#wb-match-slider.wb-range-input!SK", slA);
  const sliderEl = /** @type {HTMLInputElement} */ (slNode);
  sliderEl.value = "88";
  sliderEl.addEventListener("input", () => {
    if (gyroLive) return;
    const val = Number(sliderEl.value);
    const dir = val >= lastSliderVal ? 1 : -1;
    lastSliderVal = matchScore = val;
    if (val < 85) AudioFX.playDetent((val - 35) / 61, dir);
    render(true);
  });
  const notch = h("span.wb-range-notch!AP", { title: "Порог 85%" });
  const trk = h("div.wb-range-track!RSP", rangeFillEl, notch);
  const rangeWrap = h("div#wb-gyro-meter.wb-range-wrap!RWS", trk, sliderEl);
  const lA = { for: "wb-match-slider", s: "gap:6px;font:600 12.5px/1 var(--wb-f)" };
  const lbl = h("label!I", lA, ic("phone", 14, "wb-tr-c"), h("span", "Выровняй позу"));
  lbl.addEventListener("click", () => {
    void requestIosGyro();
  });
  const scA = { a: 1, s: "color:var(--ink-2);margin-top:-6px" };
  const sc2 = h("span.wb-range-scale-hint", "68%");
  const scale = h(
    "div.wb-tr-sm.tabnum!WB",
    scA,
    h("span", "42%"),
    sc2,
    h("span.wb-range-scale-lock", "88%")
  );
  const tHd = h("div!WBE", lbl, trainerValEl);
  const tBox = h("div!C", { s: "padding:4px 6px 0;gap:2px" }, tHd, rangeWrap, scale);
  const s5A = W.acts(go, "v13-welcome-step4", "v13-welcome-step6", "wb-s4-trainer-next", C.s5Cta);
  const dock = W.dock(W.copy(h("h2.wb-title", C.s5Title)), m5.el, tBox, s5A);
  const pAt = { "data-panel": "v13-welcome-step5" };
  const panel = h("section#panel-step4.wb-step-panel!C", pAt, dock);

  /** @param {DeviceOrientationEvent} ev */
  function onDeviceOrientation(ev) {
    if (!active || destroyed || !Number.isFinite(ev.beta) || !Number.isFinite(ev.gamma)) return;
    const beta = /** @type {number} */ (ev.beta);
    const gamma = /** @type {number} */ (ev.gamma);
    gyroLive = true;
    gyroGamma = gamma;
    gyroBetaDelta = beta - 86;
    const res = computeWelcomeGyroScore({ gamma, beta, baseBeta: 86 });
    if (Math.abs(res.score - lastGyroScore) < 1) return;
    const dir = res.score >= lastGyroScore ? 1 : -1;
    lastGyroScore = matchScore = res.score;
    if (res.score < 85 && AudioFX.engine.ctx?.state === "running") {
      AudioFX.playDetent((res.score - 35) / 61, dir);
    }
    render(true);
  }

  function attachGyro() {
    const ok =
      typeof window.addEventListener === "function" &&
      typeof globalThis.DeviceOrientationEvent !== "undefined";
    if (destroyed || !active || gyroAttached || !ok) return;
    window.addEventListener("deviceorientation", onDeviceOrientation);
    gyroAttached = true;
  }

  function detachGyro() {
    gyroLive = false;
    sliderEl.disabled = false;
    rangeWrap.classList.remove("is-gyro-live");
    if (!gyroAttached) return;
    window.removeEventListener?.("deviceorientation", onDeviceOrientation);
    gyroAttached = false;
  }

  /** @param {number} wt @param {number} ht */
  function renderSvg(wt, ht) {
    if (!active) return;
    skelSvgEl.setAttribute("viewBox", `0 0 ${wt} ${ht}`);
    const { cal, sc, pts, at } = P.projectCal(POSE.photoUrl, wt, ht);
    const hs = POSE.head;
    const hp = at(hs.cx, hs.cy);
    const [hrx, hry] = [hs.rxN * cal.w * sc * 0.92, hs.ryN * cal.h * sc * 0.9];
    const lk = matchScore >= 85;
    const htTier = !lk && matchScore >= 45;
    const gap = lk ? 0 : Math.max(0, (85 - matchScore) / 50);
    const dx = lk ? 0 : Math.round(gyroLive ? clamp(gyroGamma * 1.4, -34, 34) : gap * 28);
    const dy = lk ? 0 : Math.round(gyroLive ? clamp(gyroBetaDelta * 0.9, -22, 22) : gap * 12);
    const deg = lk ? 0 : Number((gyroLive ? clamp(gyroGamma * 0.35, -8, 8) : gap * 5.2).toFixed(2));
    const hasSh = Boolean(pts[11] && pts[12]);
    const piv = hasSh
      ? { x: (pts[11].x + pts[12].x) * 0.5, y: (pts[11].y + pts[12].y) * 0.5 }
      : { x: wt * 0.5, y: ht * 0.3 };
    const ambB = lk
      ? null
      : new Set(htTier ? ["12-14", "14-16"] : ["11-12", "11-13", "13-15", "12-14", "14-16"]);
    const ambJ = lk ? null : new Set(htTier ? [14, 16] : [11, 12, 13, 14, 15, 16]);
    /** @type {Record<string, string | number>} */
    const dash = lk ? {} : { "stroke-dasharray": "6 5" };
    const refG = s("g", { opacity: lk ? 0.45 : 0.9 });
    /** @type {Record<string, string | number>} */
    const lTr = lk ? {} : { transform: `translate(${dx} ${dy}) rotate(${deg} ${piv.x} ${piv.y})` };
    const liveG = s("g", lTr);
    const baseCol = htTier ? "#f8fafce0" : "#e2e8f0b8";
    const refEx = { class: "wb-skel-ref-bone", ...dash };
    P.bones(pts, (pa, pb, a, b) => {
      refG.appendChild(line(pa, pb, "#f8fafc70", lk ? 3.2 : 2.2, refEx));
      const amb = Boolean(ambB?.has(`${a}-${b}`));
      const glA = { opacity: amb ? 0.34 : 0.24, class: "wb-skel-live-glow" };
      const l1 = line(pa, pb, amb ? "#fde68acc" : "#e2e8f059", amb ? 9 : 8, glA);
      liveG.append(l1, line(pa, pb, amb ? "#F59E0B" : baseCol, 3, "wb-skel-live-bone"));
    });
    refG.appendChild(ell(hp, hrx, hry, hs.rollDeg, "#f8fafc70", lk ? 3.2 : 2.2, refEx));
    const hdEx = { opacity: 0.9, class: "wb-skel-live-head" };
    liveG.appendChild(ell(hp, hrx, hry, hs.rollDeg, baseCol, 3, hdEx));
    P.joints(pts, (p, id) => {
      const amb = Boolean(ambJ?.has(id));
      const [jf, js] = [amb ? "#FEF3C7" : "#fff", amb ? "#F59E0B" : baseCol];
      liveG.appendChild(circ(p, lk ? 4.8 : 4.2, jf, js, 2, "wb-skel-live-joint"));
    });
    skelSvgEl.replaceChildren(refG, liveG);
  }

  /** @param {boolean} fromUser */
  function render(fromUser) {
    const lk = matchScore >= 85;
    const htTier = !lk && matchScore >= 45;
    stageWrapEl.classList.toggle("is-locked", active && lk);
    stageWrapEl.classList.toggle("is-hint", active && htTier);
    const pct = clamp(((matchScore - 35) / 61) * 100, 0, 100).toFixed(1);
    rangeFillEl.style.setProperty("--range-pct", `${pct}%`);
    sliderEl.value = String(matchScore);
    sliderEl.disabled = gyroLive;
    rangeWrap.classList.toggle("is-gyro-live", gyroLive);
    trainerValEl.textContent = hudPctEl.textContent = `${matchScore}%`;

    const gap = lk ? 0 : Math.max(0, (85 - matchScore) / 50);
    const rRaw = gyroLive ? clamp(gyroGamma * 0.65, -14, 14) : gap * -9.5;
    const roll = lk ? 0 : Number(rRaw.toFixed(1));
    const pitch = lk ? 0 : Math.round(gyroLive ? clamp(gyroBetaDelta * 0.75, -18, 18) : gap * -14);
    const dRaw = 50 + (gyroLive ? clamp(-gyroBetaDelta * 1.4, -34, 34) : gap * 34);
    const dotTop = lk ? 50 : Number(dRaw.toFixed(1));
    horizonBarEl.style.transform = `rotate(${roll}deg)`;
    pitchDotEl.style.top = `${dotTop}%`;
    pitchDegEl.textContent = pitch === 0 ? "0°" : `${pitch}°`;

    hudArcEl.setAttribute("stroke-dashoffset", (HUD_CIRC * (1 - matchScore / 100)).toFixed(2));
    hudStateEl.textContent = lk ? "Снимаю сам" : matchScore >= 60 ? "Почти!" : "Наводим";
    m5.textEl.textContent = lk ? C.s5Lock : htTier ? C.s5Aim : C.s5Search;
    m5.mascot.update({ fixedExpression: lk ? "happy" : "idle" });

    if (fromUser && active && lk && !wasLocked) {
      W.retrigger(lockFlashEl, "is-flashing");
      if (Date.now() - lastLockSoundAt > 280) {
        lastLockSoundAt = Date.now();
        AudioFX.kalimbaReadyChord(true);
        Haptics.focusLock();
      }
    }
    wasLocked = lk;
    if (!active) return;
    const ovR = overlayEl.getBoundingClientRect?.();
    const dR = dock.getBoundingClientRect?.();
    if (ovR?.height && dR?.height) {
      vfFrameEl.style.bottom = `${Math.max(240, Math.round(ovR.bottom - dR.top + 12))}px`;
    }
    const [wt, ht] = W.sz(overlayEl);
    renderSvg(wt, ht);
  }

  /** @param {boolean} on */
  function setActive(on) {
    active = on;
    hudPillEl.style.display = on ? "inline-flex" : "none";
    vfFrameEl.style.display = on ? "" : "none";
    if (!on) {
      detachGyro();
      stageWrapEl.classList.remove("is-locked", "is-hint");
      return;
    }
    const doe = /** @type {any} */ (globalThis.DeviceOrientationEvent);
    if (typeof doe?.requestPermission !== "function" || iosGyroGranted) attachGyro();
    render(false);
  }

  /** @param {number} score */
  function setMatchScore(score) {
    const safe = Number.isFinite(score) ? clamp(Math.round(score), 35, 96) : 88;
    gyroLive = false;
    matchScore = lastSliderVal = lastGyroScore = safe;
    wasLocked = safe >= 85;
    if (active) render(false);
  }

  const pauseTransient = () => {
    detachGyro();
    lockFlashEl.classList.remove("is-flashing");
  };
  const destroy = () => {
    destroyed = true;
    active = false;
    pauseTransient();
    m5.mascot.destroy();
  };
  const r0 = { panel, hudPillEl, vfFrameEl, setMatchScore, setActive, renderSvg };
  return { ...r0, pauseTransient, destroy };
}
