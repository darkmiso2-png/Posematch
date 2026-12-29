/**
 * Шаг 1 добровольного тура (`v13-tour-tips`, 2×2 советы Пози) и SVG-рендер X-Ray (`v13-tour-xray`).
 */
import { t } from "../core/i18n.js";
import {
  getWelcomeSetupTips,
  getWelcomeStepCopy,
  getWelcomeXrayData
} from "../core/welcomeContentData.js";
import { computeWelcomeCoverTransform } from "../core/welcomeLogic.js";
import { playMentorTip } from "../services/audioFxBasket2.js";
import { W } from "./welcomeFinishView.js";

/**
 * Собирает панель Шага 1 тура (`v13-tour-tips`: 2×2 карточки советов и ментор-полоса Пози).
 * @param {{
 *   go: (stepId: import("../core/welcomeLogic.js").WelcomeAnyStepId, dir: -1 | 1) => void,
 *   timers: Record<string, number>,
 *   lang?: import("../core/types.js").UiLang
 * }} opts
 */
export function createWelcomeTourTipsPanel({ go, timers, lang = "RU" }) {
  const { h, hb, ic } = W;
  const TIPS = getWelcomeSetupTips(lang);
  const C = getWelcomeStepCopy(lang);
  const A1 = { a: 1 };
  let activeTipId = /** @type {string} */ (TIPS[0].id);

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
  const tipsGrid = h(
    "div.wb-setup-grid",
    { role: "group", l: t("wb.ch.tipsTag", lang) },
    ...setupBtns
  );
  const tipsActs = W.acts(
    go,
    null,
    "v13-tour-audio",
    "wb-s7-setup-next",
    C.tourTipsCta,
    null,
    lang
  );
  const tipsBot = h("div!CE", mTips.el, tipsActs);
  const tipsPanel = h(
    "section#panel-tour-tips.wb-step-panel.wb-setup-panel!CB",
    { "data-panel": "v13-tour-tips", l: t("wb.ch.t1Aria", lang) },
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

  return {
    tipsPanel,
    destroy: () => mTips.mascot.destroy()
  };
}

/**
 * Рендерит SVG-скелет и кликабельные точки разбора на фото Шага 3 тура (`v13-tour-xray`).
 * @param {{
 *   xrayStage: HTMLElement,
 *   xrayPhoto: HTMLElement,
 *   xraySvg: SVGElement,
 *   activeXrayId: string,
 *   primitives: typeof import("./welcomeExploreViews.js").P,
 *   onSelectPoint: (pointId: string) => void,
 *   lang?: import("../core/types.js").UiLang
 * }} opts
 */
export function renderWelcomeTourXraySvg({
  xrayStage,
  xrayPhoto,
  xraySvg,
  activeXrayId,
  primitives,
  onSelectPoint,
  lang = "RU"
}) {
  const { s } = W;
  const XRAY = getWelcomeXrayData(lang);
  const { cal, box, mapJoints, bones, line, joints, circ } = primitives;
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
      onSelectPoint(pt.id);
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
