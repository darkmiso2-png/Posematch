/**
 * Общие скелетные примитивы (`P`) + шаги добровольного тура из Настроек (`[WELCOME-V13-COMPACT]`):
 * `v13-tour-tips` («Совет Пози» 2×2 без blur) и `v13-tour-xray` («Сканер Разбор», янтарь 81%, `--coat-c2`).
 */
import { BONE_CONNECTIONS, EDITABLE_JOINTS } from "../core/constants.js";
import { PACK_PHOTO_CALIBRATIONS } from "../core/packPhotoCalibrations.js";
import {
  WELCOME_SETUP_TIPS as TIPS,
  WELCOME_STEP_COPY as C,
  WELCOME_XRAY_DATA as XRAY
} from "../core/welcomeContentData.js";
import { computeWelcomeCoverTransform } from "../core/welcomeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playMentorTip } from "../services/audioFxBasket2.js";
import { W } from "./welcomeFinishView.js";

/** @typedef {{ x: number, y: number }} Pt */
/** @typedef {{ w: number, h: number, joints: Record<number, { x: number, y: number, v: number }> }} CalData */
/** @typedef {string | Record<string, string | number> | undefined} SvgEx */

/** @param {number} n */
const f1 = (n) => n.toFixed(1);
/** @param {SvgEx} ex */
const exA = (ex) => (typeof ex === "string" ? { class: ex } : ex);

/** @param {string} key @returns {CalData} */
function cal(key) {
  const e = PACK_PHOTO_CALIBRATIONS[key];
  /** @type {Record<number, { x: number, y: number, v: number }>} */
  const joints = {};
  if (!e) return { w: 600, h: 800, joints };
  const n = e.data.split(",").map(Number);
  EDITABLE_JOINTS.forEach((id, i) => {
    joints[id] = { x: n[i * 3] ?? 0.5, y: n[i * 3 + 1] ?? 0.5, v: n[i * 3 + 2] ?? 0 };
  });
  return { w: e.w, h: e.h, joints };
}

/** @param {CalData} c @param {number} ox @param {number} oy @param {number} w @param {number} h */
function mapJoints(c, ox, oy, w, h) {
  /** @type {Record<number, Pt>} */
  const pts = {};
  EDITABLE_JOINTS.forEach((id) => {
    const j = c.joints[id];
    if (j && j.v >= 0.5) pts[id] = { x: ox + j.x * w, y: oy + j.y * h };
  });
  return pts;
}

/** @param {string} key @param {number} wt @param {number} ht @param {number} [ay] */
function projectCal(key, wt, ht, ay = 0.18) {
  const c = cal(key);
  const sc = Math.max(wt / c.w, ht / c.h);
  const [cw, ch] = [c.w * sc, c.h * sc];
  const [ox, oy] = [(wt - cw) * 0.5, (ht - ch) * ay];
  const pts = mapJoints(c, ox, oy, cw, ch);
  /** @param {number} nx @param {number} ny */
  const at = (nx, ny) => ({ x: ox + nx * cw, y: oy + ny * ch });
  return { cal: c, sc, pts, at };
}

/** @param {string} id @param {number} x1 @param {number} y1 @param {number} x2 @param {number} y2 */
function grad(id, x1, y1, x2, y2) {
  const [a1, b1, a2, b2] = [x1, y1, x2, y2].map(Math.round);
  const a = { id, gradientUnits: "userSpaceOnUse", x1: a1, y1: b1, x2: a2, y2: b2 };
  const g = W.s("linearGradient", a);
  const stops = [
    ["0%", "--coat-c1"],
    ["50%", "--coat-c2"],
    ["100%", "--coat-c4"]
  ];
  for (const [offset, v] of stops) {
    const st = W.s("stop", { offset });
    st.style.stopColor = `var(${v})`;
    g.appendChild(st);
  }
  return g;
}

/** @param {Pt} a @param {Pt} b @param {string} stroke @param {number} w @param {SvgEx} [ex] */
const line = (a, b, stroke, w, ex) => {
  const at = { x1: f1(a.x), y1: f1(a.y), x2: f1(b.x), y2: f1(b.y), stroke };
  return W.s("line", { ...at, "stroke-width": w, "stroke-linecap": "round", ...exA(ex) });
};

/** @param {Pt} p @param {number} r @param {string} fill @param {string} stroke @param {number} w @param {SvgEx} [ex] */
const circ = (p, r, fill, stroke, w, ex) => {
  const at = { cx: f1(p.x), cy: f1(p.y), r, fill, stroke, "stroke-width": w };
  return W.s("circle", { ...at, ...exA(ex) });
};

/** @param {Pt} p @param {number} rx @param {number} ry @param {number} deg @param {string} stroke @param {number} w @param {SvgEx} [ex] */
const ell = (p, rx, ry, deg, stroke, w, ex) => {
  const [cx, cy] = [f1(p.x), f1(p.y)];
  const at = { cx, cy, rx: f1(rx), ry: f1(ry), transform: `rotate(${deg} ${cx} ${cy})` };
  return W.s("ellipse", { ...at, fill: "none", stroke, "stroke-width": w, ...exA(ex) });
};

/** @param {HTMLElement} el @param {number} x @param {number} y @param {number} w @param {number} h */
const box = (el, x, y, w, h) => {
  const s = { left: `${f1(x)}px`, top: `${f1(y)}px`, width: `${f1(w)}px`, height: `${f1(h)}px` };
  Object.assign(el.style, s);
};

/** @param {HTMLElement} p */
const corners = (p) => {
  for (const k of ["tl", "tr", "bl", "br"]) p.appendChild(W.h(`span.wb-corner.wb-corner--${k}`));
  return p;
};

/** @param {Pt} pt @param {Pt} o @param {number} deg */
const rotPt = (pt, o, deg) => {
  const r = (deg * Math.PI) / 180;
  const [c, sn, dx, dy] = [Math.cos(r), Math.sin(r), pt.x - o.x, pt.y - o.y];
  return { x: o.x + dx * c - dy * sn, y: o.y + dx * sn + dy * c };
};

/** @param {Record<number, Pt>} pts @param {(pa: Pt, pb: Pt, a: number, b: number) => void} fn */
const bones = (pts, fn) => {
  BONE_CONNECTIONS.forEach(({ a, b }) => pts[a] && pts[b] && fn(pts[a], pts[b], a, b));
};

/** @param {Record<number, Pt>} pts @param {(p: Pt, id: number) => void} fn */
const joints = (pts, fn) => {
  EDITABLE_JOINTS.forEach((id) => id !== 0 && pts[id] && fn(pts[id], id));
};

const P0 = { cal, mapJoints, projectCal, grad, line, circ, ell, box, corners, rotPt };
export const P = { ...P0, bones, joints };

/**
 * @param {{
 *   go: (stepId: import("../core/welcomeLogic.js").WelcomeAnyStepId, dir: -1 | 1) => void,
 *   onFinishTour: () => void
 * }} deps
 */
export function createWelcomeExploreViews({ go, onFinishTour }) {
  const { h, hb, hi, s, ic } = W;
  const A1 = { a: 1 };
  let activeTipId = /** @type {string} */ (TIPS[0].id);
  let activeXrayId = /** @type {string} */ (XRAY.points[0].id);
  /** @type {Record<string, number>} */
  const timers = {};

  // ===== TOUR STEP 1: v13-tour-tips =====
  const setupBtns = TIPS.map((tip) => {
    const onP = () => {
      activeTipId = tip.id;
      playMentorTip(true);
      syncSetup(true);
    };
    const cp = h(
      "div",
      h("div.wb-setup-card-title", tip.title),
      h("div.wb-setup-card-sub", tip.sub)
    );
    const icBox = h("span.wb-setup-ic!G", A1, ic(tip.id, 18));
    const on = tip.id === activeTipId;
    const at = { "data-setup-tip": tip.id, "aria-pressed": String(on) };
    return hb(`.wb-setup-card${on ? ".is-active" : ""}!CKN`, onP, at, icBox, cp);
  });
  const mTips = W.mentor("wb-setup-mentor-text", ".wb-setup-mentor");
  const tipsHero = h(
    "div.wb-setup-hero!C",
    h("span.wb-s1-kicker", C.tourTipsKicker),
    h("h2.wb-title", C.tourTipsTitle),
    h("p.wb-setup-sub", C.tourTipsSub)
  );
  const tipsGrid = h("div.wb-setup-grid", { role: "group", l: "Советы" }, ...setupBtns);
  const tipsActs = W.acts(go, null, "v13-tour-audio", "wb-s7-setup-next", C.tourTipsCta);
  const tipsBot = h("div!CE", mTips.el, tipsActs);
  const tipsPanel = h(
    "section#panel-tour-tips.wb-step-panel.wb-setup-panel!CB",
    { "data-panel": "v13-tour-tips", l: "Тур 1: Советы съёмки" },
    tipsHero,
    tipsGrid,
    tipsBot
  );

  /** @param {boolean} anim */
  function syncSetup(anim) {
    W.syncPressed(setupBtns, "setupTip", activeTipId);
    const tip = TIPS.find((t) => t.id === activeTipId) || TIPS[0];
    W.setMentor(mTips.textEl, tip.topic, tip.text);
    if (anim) {
      W.retrigger(mTips.textEl, "is-swapping");
      W.wink(timers, "tips", mTips);
    }
  }
  syncSetup(false);

  // ===== TOUR STEP 3: v13-tour-xray =====
  const scanF = h("span.wb-audio-toggle-face!IPO", ic("scan", 14), h("span", "Сканировать ↻"));
  const onRes = () => {
    AudioFX.toggleSwitch(true);
    triggerScan();
    W.wink(timers, "xray", mXray);
  };
  const xrayRescanBtn = hb(
    "#wb-xray-rescan-btn.wb-audio-toggle-btn.is-on!HI",
    onRes,
    { l: "Сканировать", hide: true },
    scanF
  );
  const xrayPhoto = hi("#wb-xray-photo.wb-xray-photo", XRAY.photoUrl, "Пример Разбора");
  const xSvgA = { id: "wb-xray-svg", class: "wb-xray-svg wb-abs", role: "group" };
  const xraySvg = s("svg", { ...xSvgA, "aria-label": "Точки разбора" });
  const scanline = h("div#wb-xray-scanline.wb-xray-scanline!A", A1);
  const sB = h("span.wb-xray-score-label", XRAY.badgeLabel);
  const scorePill = h("div.wb-xray-score-pill.tabnum!IPO", A1, h("span", XRAY.scoreLabel), sB);
  const tapH = h("span.wb-xray-tap-hint!P", A1, "Нажми на светящуюся точку на фото");
  const stKids = [xrayPhoto, h("div.wb-xray-vignette!A"), xraySvg, scanline, scorePill, tapH];
  const xrayStage = h("div#wb-xray-stage.wb-xray-stage!RFK", ...stKids);
  xrayStage.addEventListener("click", () => {
    AudioFX.toggleSwitch(true);
    triggerScan();
  });
  const xrayChips = XRAY.points.map((pt) => {
    const onP = () => {
      activeXrayId = pt.id;
      playMentorTip(true);
      renderXray(true);
    };
    const face = h("span.wb-cond-face!IXPV", ic("target", 13), h("span", pt.chip));
    const on = pt.id === activeXrayId;
    const at = { "data-xray-pt": pt.id, "aria-pressed": String(on) };
    return hb(`.wb-cond-btn${on ? ".is-active" : ""}!HI`, onP, at, face);
  });
  const mXray = W.mentor("wb-xray-mentor-text");
  const cRow = h(
    "div#wb-xray-chips.wb-cond-row!W",
    { role: "group", l: "Точки разбора" },
    ...xrayChips
  );
  const xrayActs = W.acts(go, null, onFinishTour, "wb-s6-xray-next", C.tourXrayCta);
  const xrayDock = W.dock(W.copy(h("h2.wb-title", C.tourXrayTitle)), cRow, mXray.el, xrayActs);
  const xrayPanel = h(
    "section#panel-tour-xray.wb-step-panel.wb-xray-panel!CB",
    { "data-panel": "v13-tour-xray", l: "Тур 3: Разбор кадра" },
    xrayStage,
    xrayDock
  );
  const triggerScan = () => {
    const red = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (!red) W.retrigger(scanline, "is-scanning");
  };

  /** @param {boolean} anim */
  function renderXray(anim) {
    const pt0 = XRAY.points.find((p) => p.id === activeXrayId) || XRAY.points[0];
    W.setMentor(mXray.textEl, pt0.topic, pt0.text);
    W.syncPressed(xrayChips, "xrayPt", activeXrayId);
    if (anim) {
      W.retrigger(mXray.textEl, "is-swapping");
      W.wink(timers, "xray", mXray);
    }
    const [wt, ht] = W.sz(xrayStage, 260, 180, 358, 340);
    const cd = cal(XRAY.photoUrl);
    const covIn = { stageW: wt, stageH: ht, imgW: cd.w, imgH: cd.h, anchorY: XRAY.anchorY };
    const cr = computeWelcomeCoverTransform(covIn);
    box(xrayPhoto, cr.imgLeft, cr.imgTop, cr.imgW, cr.imgH);
    const pts = mapJoints(cd, cr.imgLeft, cr.imgTop, cr.imgW, cr.imgH);
    xraySvg.setAttribute("viewBox", `0 0 ${wt} ${ht}`);
    xraySvg.replaceChildren();
    bones(pts, (pa, pb) => {
      const l1 = line(pa, pb, "var(--coat-c1)", 5.5, { opacity: 0.22 });
      xraySvg.append(l1, line(pa, pb, "#f8fafcd1", 2.2));
    });
    const lagSet = new Set(/** @type {number[]} */ (XRAY.points.map((p) => p.jointIdx)));
    joints(pts, (p, id) => {
      if (!lagSet.has(id)) xraySvg.appendChild(circ(p, 3.2, "#f8fafcd1", "#0c0f16b8", 1.2));
    });
    XRAY.points.forEach((pt) => {
      const p = pts[pt.jointIdx];
      if (!p) return;
      const f = pt.id === activeXrayId;
      const c2 = "var(--coat-c2)";
      const gA = { class: `wb-xray-joint-hit${f ? " is-focused" : ""}`, "data-xray-joint": pt.id };
      const gB = { ...gA, role: "button", tabindex: 0, "aria-label": `${pt.topic}: ${pt.text}` };
      const c1 = circ(p, f ? 19 : 13, c2, c2, f ? 2.4 : 1.5, { "fill-opacity": f ? 0.32 : 0.18 });
      const hEx = { "stroke-opacity": f ? 0.95 : 0.72, class: "wb-xray-halo-ring" };
      const cH = circ(p, f ? 12 : 8.5, "none", c2, f ? 2 : 1.3, hEx);
      const c3 = circ(p, f ? 5.6 : 4.8, "#fff", c2, 2);
      const g = s("g", gB, c1, cH, c3, circ(p, 26, "transparent", "none", 0));
      const onP = (/** @type {Event} */ ev) => {
        ev.stopPropagation();
        activeXrayId = pt.id;
        playMentorTip(true);
        renderXray(true);
      };
      g.addEventListener("click", onP);
      g.addEventListener("keydown", (ev) => {
        const k = /** @type {KeyboardEvent} */ (ev).key;
        if (k === "Enter" || k === " ") {
          ev.preventDefault();
          onP(ev);
        }
      });
      xraySvg.appendChild(g);
    });
  }

  function pauseTransient() {
    W.clr(timers);
    scanline.classList.remove("is-scanning");
  }

  renderXray(false);
  const activateXray = () => {
    renderXray(false);
    triggerScan();
  };
  const destroy = () => {
    pauseTransient();
    mTips.mascot.destroy();
    mXray.mascot.destroy();
  };
  return {
    tipsPanel,
    xrayPanel,
    xrayRescanBtn,
    pauseTransient,
    activateXray,
    renderXraySvg: () => renderXray(false),
    destroy
  };
}
