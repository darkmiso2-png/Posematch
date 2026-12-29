/**
 * Геометрия и SVG-рендер слепой мини-игры Тура Шаг 2 (`v13-tour-audio`).
 */
import { WELCOME_AUDIO_POSE as POSE, getWelcomeAudioLimbs } from "../core/welcomeContentData.js";
import { WELCOME_AUDIO_LIMB_ORDER as ORDER } from "../core/welcomeLogic.js";
import { P } from "./welcomeExploreViews.js";
import { W } from "./welcomeFinishView.js";

/** @param {number} ms */
export const audioPingBand = (ms) => (ms <= 130 ? 0 : ms <= 200 ? 1 : 2);

/**
 * Рассчитывает координаты суставов и базовые углы конечностей в рамках сцены `overlayEl`.
 * @param {HTMLElement} overlayEl
 * @param {import("../core/welcomeLogic.js").WelcomeAudioGameState} st
 */
export function computeAudioGameRig(overlayEl, st) {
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
    const deg = st.parts[id] ?? 0;
    live[mid] = P.rotPt(live[mid], p, deg);
    live[end] = P.rotPt(live[end], p, deg);
  }
  return { wt, ht, x0, y0, iw, ih, live, baseAngles };
}

/**
 * Рендерит SVG-скелет и активный маркер-рукоятку для слепой аудио-игры.
 * @param {{
 *   overlayEl: HTMLElement,
 *   photoEl: HTMLElement,
 *   poseSvg: SVGElement,
 *   handlesLayer: HTMLElement,
 *   st: import("../core/welcomeLogic.js").WelcomeAudioGameState,
 *   view: ReturnType<typeof import("../core/welcomeLogic.js").computeWelcomeAudioGameView>,
 *   lang?: import("../core/types.js").UiLang
 * }} opts
 */
export function renderAudioGamePoseSvg({
  overlayEl,
  photoEl,
  poseSvg,
  handlesLayer,
  st,
  view,
  lang = "RU"
}) {
  const { h, s, ic } = W;
  const limbs = getWelcomeAudioLimbs(lang);
  const { line, circ, ell } = P;
  const { wt, ht, x0, y0, iw, ih, live } = computeAudioGameRig(overlayEl, st);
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
    if (!st.done[id] && id !== view.activePart) continue;
    const [bS, jS] = st.done[id] ? [doneB, doneJ] : [actB, actJ];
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
  const m = limbs[view.activePart];
  const pt = live[m.end];
  if (!pt) return;
  const dur = ["0.6s", "1.0s", "1.6s"][audioPingBand(view.pingIntervalMs)];
  const hS = `left:${pt.x.toFixed(1)}px;top:${pt.y.toFixed(1)}px;--radar-dur:${dur}`;
  const core = h("div.wb-s5-handle-core!RGP", ic("grab", 15, "", 2.4));
  const [r1, r2] = [h("span.wb-radar-ring!AP"), h("span.wb-radar-ring.wb-radar-ring--2!AP")];
  const tag = h("span.wb-s5-handle-tag.wb-tr-sm!P", m.tag);
  const hA = { "data-limb-handle": view.activePart, s: hS };
  handlesLayer.appendChild(h("div.wb-s5-handle!G", hA, r1, r2, core, tag));
}
