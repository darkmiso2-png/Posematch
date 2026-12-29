/**
 * Вспомогательные UI-хелперы сцены онбординга: 1:1 SVG-рендер Шага 2 (0 emerald в JS)
 * и реэкспорт DOM-конструкторов из `welcomeStageDom.js`.
 */
import { buildSilhouetteDrawOps } from "../core/overlayGeometryLogic.js";
import { WELCOME_TRAINER_POSE as POSE } from "../core/welcomeContentData.js";
import { P } from "./welcomeExploreViews.js";
import { W } from "./welcomeFinishView.js";

export {
  createImagePreloader,
  createStep2SliderDom,
  createStep2StyleToggleDom,
  createStep5HudDom,
  createStep5ViewfinderDom
} from "./welcomeStageDom.js";

/**
 * @param {Record<number, { x: number, y: number }>} pts
 * @param {{ cx: number, cy: number, rx: number, ry: number, rollDeg: number }} hd
 * @param {number} wt
 * @param {number} ht
 */
function buildSilhouetteGroup(pts, hd, wt, ht) {
  const { s } = W;
  if (!pts[11] || !pts[12]) return null;
  const shSpan = Math.hypot(pts[12].x - pts[11].x, pts[12].y - pts[11].y);
  const unit = Math.max(6, Math.min(Math.min(wt, ht) * 0.06, shSpan * 0.14));
  const tPts = Array.from({ length: 29 }, (_, id) =>
    pts[id] ? { ...pts[id], active: true } : { x: 0, y: 0, active: false }
  );
  const { torso, capsules } = buildSilhouetteDrawOps(tPts, unit, undefined, false);
  const f = (/** @type {number} */ n) => n.toFixed(1);
  const fp = (/** @type {number[]} */ a) => a.map(f).join(" ");
  const g = s("g", {
    class: "wb-skel-ref-bone",
    fill: "rgba(199,210,254,0.14)",
    stroke: "var(--coat-c1)",
    "stroke-width": 1.8,
    opacity: 0.78
  });
  if (torso) {
    const qStr = torso.quads.map((q) => `Q${fp(q)}`).join(" ");
    g.appendChild(s("path", { d: `M${fp(torso.move)} ${qStr}Z` }));
  }
  capsules.forEach((op) => {
    if ("circle" in op) {
      const [cx, cy, r] = op.circle;
      g.appendChild(s("circle", { cx, cy, r }));
      return;
    }
    const p1 = `M${fp(op.move)}L${fp(op.line1)}Q${fp(op.q1)}Q${fp(op.q2)}`;
    g.appendChild(s("path", { d: `${p1}L${fp(op.line2)}Q${fp(op.q3)}Q${fp(op.q4)}Z` }));
  });
  g.appendChild(
    P.ell({ x: hd.cx, y: hd.cy }, hd.rx, hd.ry, hd.rollDeg, "var(--coat-c1)", 2, {
      fill: "rgba(199,210,254,0.14)"
    })
  );
  return g;
}

/**
 * Рисует неподвижный эталонный контур (`refG`) и синхронизированный с фото живой скелет (`liveG`).
 * @param {SVGElement} skelSvgEl
 * @param {{
 *   wt: number,
 *   ht: number,
 *   tf: import("../core/welcomeLogic.js").WelcomeStep5FrameTransform,
 *   cal: import("./welcomeExploreViews.js").CalData,
 *   styleMode?: "contour" | "silhouette"
 * }} opts
 */
export function renderStep5TrainerSvg(skelSvgEl, { wt, ht, tf, cal, styleMode = "contour" }) {
  const { s } = W;
  const { line, circ, ell } = P;
  skelSvgEl.setAttribute("viewBox", `0 0 ${wt} ${ht}`);
  const pts = P.mapJoints(cal, tf.ox, tf.oy, tf.cw, tf.ch);
  const hs = POSE.head;
  const hp = { x: tf.ox + hs.cx * tf.cw, y: tf.oy + hs.cy * tf.ch };
  const [hrx, hry] = [hs.rxN * cal.w * tf.sc * 0.92, hs.ryN * cal.h * tf.sc * 0.9];
  const lk = tf.tier === "lock";
  const htTier = tf.tier === "hint";
  const ambB = lk
    ? null
    : new Set(htTier ? ["12-14", "14-16"] : ["11-12", "11-13", "13-15", "12-14", "14-16"]);
  const ambJ = lk ? null : new Set(htTier ? [14, 16] : [11, 12, 13, 14, 15, 16]);
  /** @type {Record<string, string | number>} */
  const dash = lk ? {} : { "stroke-dasharray": "6 5" };
  const refG = s("g", { opacity: lk ? 0.56 : 0.94 });
  if (styleMode === "silhouette") {
    const silG = buildSilhouetteGroup(
      pts,
      { cx: hp.x, cy: hp.y, rx: hrx, ry: hry, rollDeg: hs.rollDeg },
      wt,
      ht
    );
    if (silG) refG.appendChild(silG);
  }
  const tx = (tf.pivX + tf.dx).toFixed(1);
  const ty = (tf.pivY + tf.dy).toFixed(1);
  const nx = (-tf.pivX).toFixed(1);
  const ny = (-tf.pivY).toFixed(1);
  /** @type {Record<string, string | number>} */
  const lTr = lk
    ? {}
    : {
        transform: `translate(${tx} ${ty}) rotate(${tf.rollDeg}) scale(${tf.camScale}) translate(${nx} ${ny})`
      };
  const liveG = s("g", lTr);
  const baseCol = htTier ? "#f8fafce8" : "var(--coat-c1)";
  const refStroke = lk ? "#f8fafc9e" : htTier ? "#FBBF24" : "#f8fafcd6";
  const refEx = { class: "wb-skel-ref-bone", ...dash };

  P.bones(pts, (pa, pb, a, b) => {
    refG.append(
      line(pa, pb, "rgba(8,10,15,0.5)", lk ? 5.6 : 4.8, dash),
      line(pa, pb, refStroke, lk ? 3 : 2.4, refEx)
    );
    const amb = Boolean(ambB?.has(`${a}-${b}`));
    const glA = { opacity: amb ? 0.34 : 0.2, class: "wb-skel-live-glow" };
    liveG.append(
      line(pa, pb, "rgba(8,10,15,0.48)", 6),
      line(pa, pb, amb ? "#fde68acc" : "var(--coat-glow-soft)", amb ? 8.5 : 7, glA),
      line(pa, pb, amb ? "#F59E0B" : baseCol, 2.7, "wb-skel-live-bone")
    );
  });

  refG.append(
    ell(hp, hrx, hry, hs.rollDeg, "rgba(8,10,15,0.5)", lk ? 5.4 : 4.6, dash),
    ell(hp, hrx, hry, hs.rollDeg, refStroke, lk ? 3 : 2.4, refEx)
  );
  liveG.append(
    ell(hp, hrx, hry, hs.rollDeg, "rgba(8,10,15,0.48)", 5.8),
    ell(hp, hrx, hry, hs.rollDeg, baseCol, 2.6, { opacity: 0.92, class: "wb-skel-live-head" })
  );

  P.joints(pts, (p, id) => {
    if (!lk) {
      refG.appendChild(circ(p, 3.5, "rgba(8,10,15,0.55)", "#f8fafcc8", 1.4));
    }
    const amb = Boolean(ambJ?.has(id));
    const [jf, js] = [amb ? "#FEF3C7" : "#ffffff", amb ? "#F59E0B" : baseCol];
    liveG.append(
      circ(p, lk ? 6 : 5.2, "rgba(8,10,15,0.45)", "none", 0),
      circ(p, lk ? 4.5 : 4, jf, js, 2, "wb-skel-live-joint")
    );
  });

  skelSvgEl.replaceChildren(liveG, refG);
}
