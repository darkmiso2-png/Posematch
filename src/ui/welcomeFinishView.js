/**
 * Шаг 9 (Вариант А: 3-карточный веер, Пози `sm` + Deep Mist CTA, коллекция «Идеи» 115+,
 * 2 тихие пилюли и режим повтора из Настроек). Реэкспортирует `W` для обратной совместимости.
 */
import {
  WELCOME_FINISH_FAN as FAN,
  WELCOME_SENDOFF_QUOTES as QUOTES,
  WELCOME_STEP_COPY as C
} from "../core/welcomeContentData.js";
import { AudioFX } from "../services/audioFx.js";
import { surpriseCardFlick } from "../services/audioFxV13.js";
import { Haptics } from "../services/hapticsService.js";
import { W } from "./welcomeDomHelpers.js";

export { W };

/** @param {{ onExit: (action: import("../core/welcomeLogic.js").WelcomeExitAction) => void }} deps */
export function createWelcomeFinishView({ onExit }) {
  const { data, h, hb, hi, s, ic, heroMascot } = W;
  /** @type {import("../core/welcomeLogic.js").WelcomeOpenMode} */
  let mode = "firstRun";
  let qIdx = 0;
  let flick = 0;
  const A1 = { a: 1 };
  const titleEl = h("h2#wb-s5-title.wb-step4-title", C.s9Title);
  const subEl = h("span#wb-s5-sub", C.s9Privacy);
  const pLine = h("div.wb-s8-privacy-line!WV", A1, ic("lock", 12), subEl);
  const hSt = { s: "align-items:flex-start;gap:5px;padding:2px 4px 0" };
  const hero = h("div!C", hSt, titleEl, pLine);
  const fPos = "object-position:50% 18%";
  const fanCards = ["left", "center", "right"].map((sl, i) => {
    const img = hi(".wb-cover-img", FAN[i], "", fPos);
    return h("span.wb-s9a-card", { "data-s9a-slot": sl }, img);
  });
  const onFan = () => {
    surpriseCardFlick((flick += 1), true);
    Haptics.tick();
    fanCards.forEach((c) => {
      const k = c.dataset.s9aSlot;
      data(c, "s9aSlot", k === "left" ? "center" : k === "center" ? "right" : "left");
    });
  };
  const gSt =
    "inset:auto;width:240px;height:170px;background:radial-gradient(circle,var(--coat-ambient-1),transparent 72%)";
  const glow = h("span!AP", { a: 1, s: gSt });
  const stage = h("span#wb-s9a-stage.wb-s9a-stage!RG", A1, ...fanCards);
  const fSp = "#wb-s9a-fan-btn.wb-s9a-fan-btn!RFSWXKN";
  const fanBtn = hb(fSp, onFan, { l: "Перелистать" }, glow, stage);
  const qTitle = h("span.wb-s5b-quote-title", QUOTES[0].title);
  const qSub = h("span.wb-speech-sub", QUOTES[0].sub);
  const cycleQ = () => {
    qIdx = (qIdx + 1) % QUOTES.length;
    qTitle.textContent = QUOTES[qIdx].title;
    qSub.textContent = QUOTES[qIdx].sub;
  };
  const mascot = heroMascot("sm", cycleQ);
  const tp = "M10 2C6 5 2 7 0 9c2 2 6 4 10 7";
  const tSt =
    "position:absolute;left:-9px;top:50%;width:10px;height:18px;transform:translateY(-50%);pointer-events:none";
  const p1 = s("path", { d: `${tp}Z`, fill: "#141823eb" });
  const p2 = s("path", { d: tp, fill: "none", stroke: "var(--coat-rim-1)", "stroke-width": 1.2 });
  const tail = s("svg", { viewBox: "0 0 10 18", "aria-hidden": "true", style: tSt }, p1, p2);
  const onBub = () => {
    AudioFX.playKalimbaNote(true);
    mascot.pulse();
    cycleQ();
  };
  const bubHd = hb("#wb-s5b-bubble.wb-s5b-bubble-head!CXSK", onBub, qTitle, qSub);
  const onSurp = () => {
    AudioFX.opticalDroplet(true);
    mascot.pulse();
    onExit("surprise");
  };
  const spk = h("span.wb-surprise-spark!GP", A1, "✦");
  const sLbl = h("span!IER", { s: "z-index:2" }, spk, h("span", "Подкинь идею"));
  const shn = h("span.wb-surprise-sheen", A1);
  const arr = h("span.wb-surprise-arrow!R", A1, "→");
  const sBtn = hb("#wb-s8-bubble-surprise.wb-surprise-btn.opal!RWBSKP", onSurp, shn, sLbl, arr);
  const halo = h("div.wb-pozy-halo!RG", h("span.wb-s5b-ring!AP", A1), mascot.el);
  const bub = h("div.wb-speech-bubble!RCF", tail, bubHd, sBtn);
  const sendoff = h("div.wb-s5b-sendoff!W", halo, bub);
  const ideasT = h("span.wb-entry-title", C.s9IdeasTitle);
  const ideasS = h("span.wb-entry-sub", C.s9IdeasSub);
  const t1 = hi(".wb-mini-thumb.wb-mini-thumb--back", FAN[0]);
  const t2 = hi(".wb-mini-thumb.wb-mini-thumb--front", FAN[2]);
  const thumbs = h("div.wb-entry-thumbs!R", A1, t1, t2);
  const onIdeas = () => {
    if (mode === "replay") AudioFX.softDismiss(true);
    else AudioFX.opticalDroplet(true);
    onExit(mode === "replay" ? "closeReplay" : "ideas");
  };
  const iC = h("div!CF", { s: "gap:2px" }, ideasT, ideasS);
  const iBtn = hb("#wb-entry-ideas.wb-entry-card.wb-entry-card--calm!RWBSKN", onIdeas, iC, thumbs);
  const [lIc, lTxt] = [h("span", A1), h("span", "Своё фото")];
  const [rIc, rTxt] = [h("span", A1), h("span", "Камера")];
  const tapExit = (/** @type {boolean} */ left) => () => {
    AudioFX.opticalDroplet(true);
    onExit(mode === "replay" ? (left ? "ideas" : "upload") : left ? "upload" : "camera");
  };
  const pL = hb("#wb-entry-upload.wb-s8-quiet-pill!IXKVN", tapExit(true), lIc, lTxt);
  const pR = hb("#wb-entry-camera.wb-s8-quiet-pill!IXKVN", tapExit(false), rIc, rTxt);
  const ents = h("div!CE", iBtn, h("div.wb-s8-pill-pair", pL, pR));
  const pA = { "data-panel": "v13-welcome-step9", "data-s9-layout": "a" };
  const kids = [hero, fanBtn, sendoff, ents];
  const panel = h("section#panel-step9.wb-step-panel.wb-step4-panel!CB", pA, ...kids);

  /** @param {import("../core/welcomeLogic.js").WelcomeOpenMode} nextMode */
  function setMode(nextMode) {
    mode = nextMode === "replay" ? "replay" : "firstRun";
    const r = mode === "replay";
    data(panel, "s9Layout", r ? "replay" : "a");
    fanBtn.hidden = sBtn.hidden = r;
    fanBtn.style.display = sBtn.style.display = thumbs.style.display = r ? "none" : "";
    iBtn.classList.toggle("wb-entry-card--pearl", r);
    iBtn.classList.toggle("wb-entry-card--calm", !r);
    /** @type {Array<[HTMLElement, string, string]>} */
    const rows = [
      [titleEl, C.s9ReplayTitle, C.s9Title],
      [subEl, C.s9ReplaySub, C.s9Privacy],
      [qTitle, "Я рядом!", QUOTES[0].title],
      [qSub, "Проведу тебя до идеального кадра", QUOTES[0].sub],
      [ideasT, "Вернуться в Настройки", C.s9IdeasTitle],
      [ideasS, "Закрыть инструкцию", C.s9IdeasSub],
      [lTxt, C.s9ReplayIdeasPill, "Своё фото"],
      [rTxt, "Своё фото", "Камера"]
    ];
    for (const [el, a, b] of rows) el.textContent = r ? a : b;
    lIc.replaceChildren(ic(r ? "ideas" : "upload", 16));
    rIc.replaceChildren(ic(r ? "upload" : "camera", 16));
  }
  setMode("firstRun");
  return { panel, setMode, pauseTransient: () => {}, destroy: () => mascot.destroy() };
}
