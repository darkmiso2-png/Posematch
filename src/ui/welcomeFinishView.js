/**
 * Общие DOM/SVG-хелперы (`W`) и Шаг 9 (Вариант А: 3-карточный веер, Пози `sm` + Deep Mist CTA,
 * коллекция «Идеи» 115+, 2 тихие пилюли и режим повтора из Настроек).
 */
import {
  WELCOME_FINISH_FAN as FAN,
  WELCOME_SENDOFF_QUOTES as QUOTES,
  WELCOME_STEP_COPY as C
} from "../core/welcomeContentData.js";
import { AudioFX } from "../services/audioFx.js";
import { surpriseCardFlick } from "../services/audioFxV13.js";
import { Haptics } from "../services/hapticsService.js";
import { createSquircleMascot } from "./squircleMascot.js";

const SVG_NS = "http://www.w3.org/2000/svg";
let svgUidSeq = 0;

/** @type {Record<string, string>} */
const CLS = Object.fromEntries(
  "A:wb-abs|R:wb-rel|C:wb-col|W:wb-row|I:wb-irow|G:wb-grid-c|B:wb-between|X:wb-center|P:wb-pill|K:wb-ptr|S:wb-w100|F:wb-f1|E:wb-g8|H:wb-hit44|N:wb-no-blur|O:opal clear-glass|V:wb-ic-coat"
    .split("|")
    .map((x) => x.split(":"))
);

/** @type {Record<string, string>} */
const ICONS = {
  back: "M15 18l-6-6 6-6",
  lock: "M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z|M8 11V7a4 4 0 0 1 8 0v4",
  upload: "M12 16V4|M7 9l5-5 5 5|M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2",
  camera:
    "M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2|M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z",
  ideas: "M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2L12 3z",
  low_angle: "M12 19V5|M6 11l6-6 6 6",
  bare_wall:
    "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z|M3 10h18M9 4v6M15 10v10",
  street:
    "M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z|M9 9h.01M15 9h.01M9 13h.01M15 13h.01M10 21v-4h4v4",
  spark: "m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z",
  check: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z|m9 12 2 2 4-4",
  aperture:
    "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z|M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z|M12 3l2.5 5.8M20.6 9.2l-5.5 1.2M17.3 19.3l-3.5-4.2M6.7 19.3l3.5-4.2M3.4 9.2l5.5 1.2",
  note: "M9 18V5l12-2v13|M6 15a3 3 0 1 0 0 6a3 3 0 1 0 0-6z|M18 13a3 3 0 1 0 0 6a3 3 0 1 0 0-6z",
  phone:
    "M8.5 2h7A2.5 2.5 0 0 1 18 4.5v15a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 6 19.5v-15A2.5 2.5 0 0 1 8.5 2z|M2 12h20",
  tripod:
    "M9.5 3h5A1.5 1.5 0 0 1 16 4.5v3A1.5 1.5 0 0 1 14.5 9h-5A1.5 1.5 0 0 1 8 7.5v-3A1.5 1.5 0 0 1 9.5 3z|M12 9v6M12 15l-5 6M12 15l5 6M12 15v6",
  light:
    "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z|M12 2v2M12 20v2m-7.07-17.07 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2m-15.66 5.66-1.41 1.41m14.14-14.14-1.41 1.41",
  rear_cam:
    "M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z|M12 10a3 3 0 1 0 0 6a3 3 0 1 0 0-6z",
  clean_bg:
    "M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z|M3 15l5-5 4 4 3-3 6 6",
  scan: "M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2|M4 12h16",
  radar:
    "M4.9 19.1C1 15.2 1 8.8 4.9 4.9M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5|M12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4z|M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5M19.1 4.9C23 8.8 23 15.1 19.1 19",
  voice: "M11 5L6 9H2v6h4l5 4V5z|M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14",
  grab: "M8 7l4-4 4 4M8 17l4 4 4-4M12 3v18",
  target: "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z|M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z"
};

/** @param {HTMLElement} el @param {string} k @param {string} v */
function data(el, k, v) {
  el.dataset[k] = v;
  el.setAttribute(`data-${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`, v);
}

/** @param {string} spec @param {...(string | Node | Record<string, string | number | boolean> | null | undefined)} args @returns {HTMLElement} */
function h(spec, ...args) {
  const [base, flags = ""] = spec.split("!");
  const parts = base.split(".");
  const [tag, id] = parts[0].split("#");
  const el = document.createElement(tag || "div");
  if (id) el.setAttribute("id", id);
  const cls = [...parts.slice(1), ...[...flags].map((f) => CLS[f])].filter(Boolean).join(" ");
  if (cls) el.className = cls;
  for (const arg of args) {
    if (arg === null || arg === undefined) continue;
    if (typeof arg === "string") el.textContent = arg;
    else if (typeof arg === "object" && "tagName" in arg) {
      el.appendChild(/** @type {Node} */ (/** @type {unknown} */ (arg)));
    } else if (typeof arg === "object") {
      for (const [k, v] of Object.entries(arg)) {
        if (k === "a") el.setAttribute("aria-hidden", "true");
        else if (k === "l") el.setAttribute("aria-label", String(v));
        else if (k === "s") el.setAttribute("style", String(v));
        else if (k === "hide") el.style.display = "none";
        else if (k.startsWith("data-")) {
          el.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(v);
          el.setAttribute(k, String(v));
        } else el.setAttribute(k, String(v));
      }
    }
  }
  return el;
}

/** @param {string} spec @param {(() => void) | null} fn @param {...(string | Node | Record<string, string | number | boolean> | null | undefined)} args */
function hb(spec, fn, ...args) {
  const b = /** @type {HTMLButtonElement} */ (h(`button${spec}`, ...args));
  b.type = "button";
  if (fn) b.addEventListener("click", fn);
  return b;
}

/** @param {string} spec @param {string} src @param {string} [alt] @param {string} [sVal] */
function hi(spec, src, alt = "", sVal = "") {
  const img = /** @type {HTMLImageElement} */ (h(`img${spec}`, sVal ? { s: sVal } : null));
  img.src = src;
  img.alt = alt;
  return img;
}

/** @param {string} tag @param {Record<string, string | number>} [a] @param {...SVGElement} kids */
function s(tag, a = {}, ...kids) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(a)) node.setAttribute(k, String(v));
  if (kids.length) node.append(...kids);
  return node;
}

/** @param {string} name @param {number} [sz] @param {string} [cls] @param {number} [sw] */
function ic(name, sz = 16, cls = "", sw = 2) {
  /** @type {Record<string, string | number>} */
  const a = { width: sz, height: sz, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor" };
  a["stroke-width"] = sw;
  a["stroke-linecap"] = a["stroke-linejoin"] = "round";
  a["aria-hidden"] = "true";
  if (cls) a.class = cls;
  return s("svg", a, ...(ICONS[name] || ICONS.ideas).split("|").map((d) => s("path", { d })));
}

/** @param {(id: import("../core/welcomeLogic.js").WelcomeStepId, dir: -1 | 1) => void} go @param {import("../core/welcomeLogic.js").WelcomeStepId | null} prev @param {import("../core/welcomeLogic.js").WelcomeStepId} next @param {string} id @param {string} txt @param {HTMLElement | null} [mid] */
function acts(go, prev, next, id, txt, mid = null) {
  const bk = prev
    ? hb(".wb-back-btn!GK", () => go(prev, -1), { l: "Назад" }, ic("back", 20, "", 2.2))
    : null;
  const nx = hb(`#${id}.btn-pearl.wb-cta-pearl!F`, () => go(next, 1), txt);
  return h("div!WE", { s: "margin-top:2px" }, bk, mid, nx);
}

/** @param {string} txtId @param {string} [cls] @param {string} [txt] @param {string} [wrapId] @param {string} [st] */
function mentor(txtId, cls = "", txt = "", wrapId = "", st = "") {
  const opts = { size: /** @type {const} */ ("director"), interactive: false, active: true };
  const m = createSquircleMascot({ ...opts, fixedExpression: "happy" });
  const textEl = h(`p#${txtId}.wb-mentor-text`, txt);
  const sp = `div${wrapId ? `#${wrapId}` : ""}.wb-mentor-strip${cls}`;
  return { el: h(sp, st ? { s: st } : null, m.el, textEl), textEl, mascot: m };
}

/** @param {HTMLElement} el @param {string} cls */
function retrigger(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/** @param {HTMLButtonElement[]} btns @param {string} k @param {string} v @param {boolean} [on] */
function syncPressed(btns, k, v, on = true) {
  for (const b of btns) {
    const a = on && b.dataset[k] === v;
    b.classList.toggle("is-active", a);
    b.setAttribute("aria-pressed", String(a));
  }
}

/** @param {Record<string, number>} timers @param {string[]} [keys] */
function clr(timers, keys = Object.keys(timers)) {
  for (const k of keys) {
    if (timers[k]) {
      window.clearTimeout(timers[k]);
      delete timers[k];
    }
  }
}

/** @param {Record<string, number>} timers @param {string} k @param {ReturnType<typeof mentor>} m */
function wink(timers, k, m) {
  m.mascot.update({ fixedExpression: "wink" });
  clr(timers, [k]);
  timers[k] = window.setTimeout(() => {
    delete timers[k];
    m.mascot.update({ fixedExpression: "happy" });
  }, 680);
}

/** @param {HTMLElement} el @param {number} [mw] @param {number} [mh] @param {number} [dw] @param {number} [dh] */
function sz(el, mw = 320, mh = 560, dw = 390, dh = 844) {
  const r = el.getBoundingClientRect?.();
  return [Math.max(mw, Math.round(r?.width || dw)), Math.max(mh, Math.round(r?.height || dh))];
}

/** @param {HTMLElement} el @param {string} t @param {string} b */
const setMentor = (el, t, b) => el.replaceChildren(h("span.wb-mentor-topic", t), h("span", b));
/** @param {HTMLElement[]} kids */
const dock = (...kids) => h("div.wb-dock.glass.opal!CS", ...kids);
/** @param {HTMLElement[]} kids */
const copy = (...kids) => h("div!C", { s: "padding:0 6px;gap:5px" }, ...kids);
const HERO_EMOTIONS = /** @type {const} */ (["happy", "wink", "squint", "idle"]);

/** @param {"lg" | "sm"} size @param {(() => void) | undefined} [onTap] */
function heroMascot(size, onTap) {
  let idx = 0;
  const m = createSquircleMascot({
    size,
    interactive: true,
    active: true,
    fixedExpression: HERO_EMOTIONS[0],
    onTap: () => {
      idx = (idx + 1) % HERO_EMOTIONS.length;
      m.update({ fixedExpression: HERO_EMOTIONS[idx] });
      onTap?.();
    }
  });
  return m;
}

/** @param {string} p */
const uid = (p) => `${p}-${(svgUidSeq += 1)}`;
const W0 = { uid, data, h, hb, hi, s, ic, acts, mentor, dock, copy, heroMascot };
export const W = { ...W0, retrigger, syncPressed, clr, wink, sz, setMentor };

/** @param {{ onExit: (action: import("../core/welcomeLogic.js").WelcomeExitAction) => void }} deps */
export function createWelcomeFinishView({ onExit }) {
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
