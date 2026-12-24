/**
 * Шаги 1 (Веер с авто-циклом), 2 (Пози `lg` + облачко) и 4 (Идеи 115+, Фото/Силуэт + `-20°` голова/шея, 3 пилюли, Офлайн).
 */
import { IDEA_CONDITIONS } from "../core/ideasConditions.js";
import { buildSilhouetteDrawOps } from "../core/overlayGeometryLogic.js";
import {
  WELCOME_FAN_COVERS as FAN,
  WELCOME_HELLO_QUOTES as HELLO,
  WELCOME_IDEAS_POSE as POSE,
  WELCOME_STEP_COPY as C
} from "../core/welcomeContentData.js";
import { AudioFX } from "../services/audioFx.js";
import { playMentorTip } from "../services/audioFxBasket2.js";
import { P } from "./welcomeExploreViews.js";
import { W } from "./welcomeFinishView.js";

/** @param {Record<number, { x: number, y: number }>} pts @param {{ cx: number, cy: number, rx: number, ry: number, rollDeg: number }} hd @param {string} u @param {number} wt @param {number} ht @param {SVGElement} defs */
function renderSilhouetteSvg(pts, hd, u, wt, ht, defs) {
  const { s } = W;
  const shSpan = Math.hypot(pts[12].x - pts[11].x, pts[12].y - pts[11].y);
  const unit = Math.max(6, Math.min(Math.min(wt, ht) * 0.06, shSpan * 0.14));
  const tPts = Array.from({ length: 29 }, (_, id) =>
    pts[id] ? { ...pts[id], active: true } : { x: 0, y: 0, active: false }
  );
  const { torso, capsules } = buildSilhouetteDrawOps(tPts, unit, undefined, false);
  const f = (/** @type {number} */ n) => n.toFixed(1);
  const fp = (/** @type {number[]} */ a) => a.map(f).join(" ");
  const uG = s("g", { id: `${u}-u` });
  if (torso) {
    const qStr = torso.quads.map((q) => `Q${fp(q)}`).join(" ");
    uG.appendChild(s("path", { d: `M${fp(torso.move)} ${qStr}Z` }));
  }
  capsules.forEach((op) => {
    if ("circle" in op) {
      const [cx, cy, r] = op.circle;
      uG.appendChild(s("circle", { cx, cy, r }));
      return;
    }
    const p1 = `M${fp(op.move)}L${fp(op.line1)}Q${fp(op.q1)}Q${fp(op.q2)}`;
    uG.appendChild(s("path", { d: `${p1}L${fp(op.line2)}Q${fp(op.q3)}Q${fp(op.q4)}Z` }));
  });
  const [lS, rS] = pts[11].x < pts[12].x ? [pts[11], pts[12]] : [pts[12], pts[11]];
  const rad = (hd.rollDeg * Math.PI) / 180;
  const [dx, dy, px, py] = [-Math.sin(rad), Math.cos(rad), Math.cos(rad), Math.sin(rad)];
  const nw = unit * 0.58;
  const [ax, ay, mid] = [hd.cx + dx * hd.ry * 0.62, hd.cy + dy * hd.ry * 0.62, (lS.x + rS.x) * 0.5];
  const [lx, ly, rx, ry] = [ax - px * nw, ay - py * nw, ax + px * nw, ay + py * nw];
  const q1 = `${f((rx + mid + nw * 1.1) * 0.5)} ${f((ry + rS.y - unit * 0.45) * 0.5)}`;
  const q2 = `${f((lx + mid - nw * 1.1) * 0.5)} ${f((ly + lS.y - unit * 0.45) * 0.5)}`;
  const n1 = `M${f(lx)} ${f(ly)}L${f(rx)} ${f(ry)}Q${q1} ${f(rS.x)} ${f(rS.y - unit * 0.42)}`;
  const n2 = `L${f(rS.x)} ${f(rS.y + unit * 0.6)}L${f(lS.x)} ${f(lS.y + unit * 0.6)}`;
  const n3 = `L${f(lS.x)} ${f(lS.y - unit * 0.42)}Q${q2} ${f(lx)} ${f(ly)}Z`;
  const hp0 = { x: hd.cx, y: hd.cy };
  const hEll = P.ell(hp0, hd.rx, hd.ry, hd.rollDeg, "none", 0, { fill: "inherit" });
  uG.append(s("path", { d: `${n1}${n2}${n3}` }), hEll);
  const mkM = (/** @type {string} */ k, /** @type {string} */ bg, /** @type {string} */ fg) => {
    const mA = { id: `${u}-${k}`, maskUnits: "userSpaceOnUse", x: 0, y: 0, width: wt, height: ht };
    const mR = s("rect", { width: wt, height: ht, fill: bg });
    return s("mask", mA, mR, s("use", { href: `#${u}-u`, fill: fg }));
  };
  defs.append(uG, mkM("in", "black", "white"), mkM("out", "white", "black"));
  const ua = { href: `#${u}-u`, fill: "none", "stroke-linejoin": "round", mask: `url(#${u}-out)` };
  const fA = { width: wt, height: ht, fill: `url(#${u}-g)`, opacity: 0.18, mask: `url(#${u}-in)` };
  const u1 = s("use", { ...ua, stroke: "var(--coat-c1)", "stroke-width": 10, opacity: 0.22 });
  const u2 = s("use", { ...ua, stroke: `url(#${u}-g)`, "stroke-width": 4.4, opacity: 0.96 });
  return [s("rect", fA), u1, u2];
}

/** @param {{ go: (id: import("../core/welcomeLogic.js").WelcomeStepId, dir: -1 | 1) => void, onHeroSrc: (s: string) => void, onMode: () => void, onRetry: () => void }} deps */
export function createWelcomeIntroViews({ go, onHeroSrc, onMode, onRetry }) {
  const { h, hb, hi, s, ic } = W;
  const A1 = { a: 1 };
  const SLOTS = ["left", "center", "right", "back"];
  let fanOffset = 0;
  let helloIdx = 0;
  /** @type {Record<string, number>} */
  const timers = {};
  /** @type {number | null} */
  let cycleTimer = null;
  /** @type {"photo" | "silhouette"} */
  let overlayMode = "photo";
  /** @type {import("../core/ideasTypes.js").IdeaConditionId} */
  let activeCond = POSE.conditionIds[0];
  let offline = false;

  // ===== STEP 1 =====
  const initCovers = [FAN[FAN.length - 1], FAN[0], FAN[1], FAN[2]];
  const fanCards = SLOTS.map((slot, i) => {
    const img = hi(".wb-cover-img", initCovers[i]);
    return { card: h("div.wb-fan-card", { "data-slot": slot }, img), img };
  });
  const fSt = { s: "height:calc(var(--fan-h) + 18px);pointer-events:none" };
  const fanEl = h("div#wb-hero-fan!RS", fSt, ...fanCards.map((r) => r.card));
  const s1K = h("span.wb-s1-kicker", C.s1Kicker);
  const s1Copy = W.copy(s1K, h("h1.wb-title", C.s1Title), h("p.wb-subtitle", C.s1Sub));
  const s1Dock = W.dock(s1Copy, W.acts(go, null, "v13-welcome-step2", "wb-s1-next", C.s1Cta));
  s1Dock.classList.add("wb-step1-dock");
  const fanStage = h("div!RCFX", { a: 1, s: "z-index:2;align-items:center" }, fanEl);
  const s1At = { "data-panel": "v13-welcome-step1", s: "--pt:82px" };
  const s1Sp = "section#panel-step1.wb-step-panel.wb-step1-panel!CB";
  const step1Panel = h(s1Sp, s1At, fanStage, s1Dock);

  // ===== STEP 2 =====
  const greetEl = h("span#wb-speech-greeting.wb-speech-greeting", HELLO[0].title);
  const subEl = h("span#wb-speech-sub.wb-speech-sub", HELLO[0].sub);
  const cycleHello = () => {
    helloIdx = (helloIdx + 1) % HELLO.length;
    greetEl.textContent = HELLO[helloIdx].title;
    subEl.textContent = HELLO[helloIdx].sub;
  };
  const mascot2 = W.heroMascot("lg", cycleHello);
  const tSt =
    "position:absolute;top:-12px;left:50%;transform:translateX(-50%);width:28px;height:14px;pointer-events:none";
  const tp1 = s("path", { d: "M2 14C9 14 12 6 14 1c2 5 5 13 12 13Z", fill: "#141823f0" });
  const tp2A = { d: "M2 13.5C9 13.5 12 6 14 1c2 5 5 12.5 12 12.5", fill: "none" };
  const tp2B = { stroke: "var(--coat-rim-1)", "stroke-width": 1.2, "stroke-linecap": "round" };
  const tp2 = s("path", { ...tp2A, ...tp2B });
  const tail2 = s("svg", { viewBox: "0 0 28 14", "aria-hidden": "true", style: tSt }, tp1, tp2);
  const rOut = h("span.wb-pozy-ring--outer!AP", A1);
  const rIn = h("span.wb-pozy-ring--inner!AP", A1);
  const halo2 = h("div.wb-pozy-halo!RG", rOut, rIn, h("div#wb-mascot-step2-intro", mascot2.el));
  const onBub = () => {
    AudioFX.playKalimbaNote(true);
    mascot2.pulse();
    cycleHello();
  };
  const bSt = { s: "margin-top:6px;max-width:306px;min-height:44px;align-items:center" };
  const bub2 = hb("#wb-speech-bubble.wb-speech-bubble!RCK", onBub, bSt, tail2, greetEl, subEl);
  const r1 = h("span.wb-role-item!IV", ic("spark", 13), h("span", "Объясняю термины"));
  const r2 = h("span.wb-role-item!IV", ic("check", 13), h("span", "Веду до кадра"));
  const s2A = W.acts(go, "v13-welcome-step1", "v13-welcome-step3", "wb-s2-intro-next", C.s2Cta);
  const s2Cp = W.copy(h("h2.wb-title", C.s2Title), h("p.wb-subtitle", C.s2Sub));
  const s2Dock = W.dock(s2Cp, h("div.wb-role-list!W", A1, r1, r2), s2A);
  const pSt = { s: "z-index:2;align-items:center;padding:4px 8px 12px" };
  const pStage = h("div!RCFX", pSt, halo2, bub2);
  const s2At = { "data-panel": "v13-welcome-step2" };
  const step2Panel = h("section#panel-step2.wb-step-panel!CB", s2At, pStage, s2Dock);

  // ===== STEP 4 =====
  const modeDefs = /** @type {const} */ ([
    ["photo", "Фото"],
    ["silhouette", "Силуэт"]
  ]);
  const modeBtns = modeDefs.map(([mId, lbl]) => {
    const onM = () => {
      if (overlayMode === mId) return;
      setOverlayMode(mId);
      AudioFX.toggleSwitch(mId === "silhouette");
      onMode();
    };
    const on = mId === "photo";
    const a = { "data-overlay-mode": mId, role: "tab", "aria-selected": String(on) };
    return hb(`.wb-mode-btn${on ? ".is-active" : ""}!RK`, onM, a, lbl);
  });
  const segA = { role: "tablist", l: "Режим подсказки", hide: true, s: "--seg-index:0" };
  const mTh = h("span.wb-mode-thumb!A", A1);
  const modeSegEl = h("div#wb-mode-seg.wb-mode-seg!RO", segA, mTh, ...modeBtns);

  const condBtns = POSE.conditionIds.map((cId) => {
    const meta = IDEA_CONDITIONS[cId];
    const onC = () => {
      if (offline) return;
      activeCond = cId;
      playMentorTip(true);
      syncCond(true);
    };
    const face = h("span.wb-cond-face!IXPV", ic(cId, 13), h("span", meta.shortRu || meta.ru));
    const on = cId === activeCond;
    const a = { "data-cond": cId, "aria-pressed": String(on) };
    return hb(`.wb-cond-btn${on ? ".is-active" : ""}!HI`, onC, a, face);
  });
  const m4 = W.mentor("wb-mentor-text", "", "", "wb-mentor-strip");
  const onRetryClick = () => {
    AudioFX.tabClick(1.06);
    setOffline(false);
    onRetry();
  };
  const rSp = "#wb-offline-retry.wb-offline-retry-btn!IX";
  const retryBtn = hb(rSp, onRetryClick, { hide: true }, "Повторить");
  const s4Copy = W.copy(h("span.wb-s1-kicker", C.s4Kicker), h("h2.wb-title", C.s4Title));
  const cAt = { role: "group", l: "Приёмы съёмки" };
  const cRow = h("div#wb-cond-row.wb-cond-row!W", cAt, ...condBtns);
  const [p3, p5] = /** @type {const} */ (["v13-welcome-step3", "v13-welcome-step5"]);
  const s4A = W.acts(go, p3, p5, "wb-s3-tools-next", C.s4Cta, retryBtn);
  const s4Dock = W.dock(s4Copy, cRow, m4.el, s4A);
  const s4At = { "data-panel": "v13-welcome-step4" };
  const step4Panel = h("section#panel-step3.wb-step-panel!C", s4At, s4Dock);

  /** @param {boolean} anim */
  function syncCond(anim) {
    W.syncPressed(condBtns, "cond", activeCond, !offline);
    retryBtn.style.display = offline ? "inline-flex" : "none";
    m4.el.classList.toggle("wb-mentor-strip--warn", offline);
    if (offline) {
      const msg = "Фото позы недоступно без сети — показываю контур, съёмка работает локально";
      W.setMentor(m4.textEl, "Офлайн", msg);
      return;
    }
    const meta = IDEA_CONDITIONS[activeCond] || IDEA_CONDITIONS.low_angle;
    W.setMentor(m4.textEl, meta.ru, meta.coachRu);
    if (!anim) return;
    W.retrigger(m4.textEl, "is-swapping");
    W.wink(timers, "w", m4);
  }
  syncCond(false);

  /** @param {"photo" | "silhouette"} next */
  function setOverlayMode(next) {
    overlayMode = next === "silhouette" ? "silhouette" : "photo";
    modeSegEl.style.setProperty("--seg-index", overlayMode === "silhouette" ? "1" : "0");
    modeBtns.forEach((b) => {
      const a = b.dataset.overlayMode === overlayMode;
      b.classList.toggle("is-active", a);
      b.setAttribute("aria-selected", String(a));
    });
  }

  /** @param {boolean} flag */
  function setOffline(flag) {
    offline = Boolean(flag);
    syncCond(false);
  }

  function stopFanCycle() {
    W.clr(timers, ["i", "f", "s"]);
    if (cycleTimer !== null) {
      window.clearInterval(cycleTimer);
      cycleTimer = null;
    }
    step1Panel.classList.remove("is-animating");
  }

  function advanceFanOnce() {
    fanOffset = (fanOffset + 1) % FAN.length;
    /** @type {{ card: HTMLElement, img: HTMLImageElement } | null} */
    let backRec = null;
    fanCards.forEach((rec) => {
      const c = rec.card.dataset.slot;
      const n =
        c === "center" ? "left" : c === "right" ? "center" : c === "back" ? "right" : "back";
      W.data(rec.card, "slot", n);
      if (n === "back") backRec = rec;
    });
    onHeroSrc(FAN[fanOffset]);
    const upcoming = FAN[(fanOffset + 2) % FAN.length];
    W.clr(timers, ["s"]);
    timers.s = window.setTimeout(() => {
      delete timers.s;
      if (backRec) backRec.img.src = upcoming;
    }, 720);
  }

  function activateStep1() {
    stopFanCycle();
    fanOffset = 0;
    fanCards.forEach((rec, i) => {
      W.data(rec.card, "slot", SLOTS[i]);
      rec.img.src = initCovers[i];
    });
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
    step1Panel.classList.add("is-animating");
    timers.i = window.setTimeout(() => {
      delete timers.i;
      step1Panel.classList.remove("is-animating");
      timers.f = window.setTimeout(() => {
        delete timers.f;
        advanceFanOnce();
        cycleTimer = window.setInterval(advanceFanOnce, 2100);
      }, 750);
    }, 1460);
  }

  /** @param {SVGElement} skelSvg @param {number} wt @param {number} ht */
  function renderStep4Svg(skelSvg, wt, ht) {
    skelSvg.setAttribute("viewBox", `0 0 ${wt} ${ht}`);
    const { cal, sc, pts, at } = P.projectCal(POSE.photoUrl, wt, ht);
    const u = W.uid("wb-s4");
    const defs = s("defs", {}, P.grad(`${u}-g`, wt * 0.18, ht * 0.12, wt * 0.82, ht * 0.58));
    skelSvg.replaceChildren(defs);
    const hs = POSE.head;
    const hp = at(hs.cx, hs.cy);
    const [rx, ry, rollDeg] = [hs.rxN * cal.w * sc, hs.ryN * cal.h * sc, hs.rollDeg];
    const hd = { cx: hp.x, cy: hp.y, rx, ry, rollDeg };
    if ((overlayMode === "silhouette" || offline) && pts[11] && pts[12]) {
      skelSvg.append(...renderSilhouetteSvg(pts, hd, u, wt, ht, defs));
      return;
    }
    const gUrl = `url(#${u}-g)`;
    P.bones(pts, (pa, pb) => {
      const l0 = P.line(pa, pb, "var(--coat-c1)", 7.8, { opacity: 0.24 });
      skelSvg.append(l0, P.line(pa, pb, gUrl, 2.8));
    });
    const hE = P.ell(hp, rx * 0.92, ry * 0.9, rollDeg, gUrl, 2.8, { opacity: 0.9 });
    skelSvg.appendChild(hE);
    P.joints(pts, (p) => skelSvg.appendChild(P.circ(p, 4.2, "#fff", gUrl, 2)));
  }

  const pauseTransient = () => {
    stopFanCycle();
    W.clr(timers, ["w"]);
  };
  const destroy = () => {
    pauseTransient();
    mascot2.destroy();
    m4.mascot.destroy();
  };
  const ret0 = { step1Panel, step2Panel, step4Panel, modeSegEl, setOverlayMode, setOffline };
  const ret1 = { getOverlayMode: () => overlayMode, isOffline: () => offline, activateStep1 };
  return { ...ret0, ...ret1, renderStep4Svg, pauseTransient, destroy };
}
