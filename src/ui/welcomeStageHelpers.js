/**
 * Вспомогательные UI-хелперы сцены онбординга: прогрев фото, DOM-каркас видоискателя/HUD,
 * переключатель `Контур | Силуэт` и 1:1 SVG-рендер Шага 2 (0 emerald в JS).
 */
import { buildSilhouetteDrawOps } from "../core/overlayGeometryLogic.js";
import { WELCOME_TRAINER_POSE as POSE } from "../core/welcomeContentData.js";
import { P } from "./welcomeExploreViews.js";
import { W } from "./welcomeFinishView.js";

/**
 * Создаёт тихий предзагрузчик изображений с безопасной отпиской колбэков.
 * @param {readonly string[]} urls
 */
export function createImagePreloader(urls) {
  /** @type {HTMLImageElement[]} */
  let imgs = [];

  function clear() {
    imgs.forEach((img) => {
      img.onload = img.onerror = null;
    });
    imgs = [];
  }

  function start() {
    clear();
    if (typeof Image !== "function") return;
    imgs = urls.map((url) => {
      const img = new Image();
      img.onload = null;
      img.onerror = () => {};
      img.src = url;
      return img;
    });
  }

  return { start, clear };
}

/**
 * Собирает переключатель `Контур | Силуэт` для Шага 2 (`role="tablist"`).
 * @param {(mode: "contour" | "silhouette") => void} onSelect
 */
export function createStep2StyleToggleDom(onSelect) {
  const { h, hb } = W;
  const defs = /** @type {const} */ ([
    ["contour", "Контур"],
    ["silhouette", "Силуэт"]
  ]);
  const btns = defs.map(([id, label]) => {
    const on = id === "contour";
    const at = {
      "data-s2-style": id,
      "data-overlay-mode": id,
      role: "tab",
      "aria-selected": String(on)
    };
    return hb(`.wb-s2-style-btn${on ? ".is-active" : ""}!RK`, () => onSelect(id), at, label);
  });
  const el = h("div.wb-s2-style-toggle!IP", { role: "tablist", l: "Стиль подсказки" }, ...btns);
  /** @param {"contour" | "silhouette"} activeId */
  const sync = (activeId) => {
    btns.forEach((btn) => {
      const on = btn.dataset.s2Style === activeId;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-selected", String(on));
    });
  };
  return { el, btns, sync };
}

/**
 * Собирает DOM видоискателя Шага 2 (4 уголка, вспышка, шторка, линия горизонта, 0.8с кольцо).
 * @param {number} centerCirc
 */
export function createStep5ViewfinderDom(centerCirc) {
  const { h, s } = W;
  const vfFrameEl = h("div.wb-vf-frame!A", { a: 1, hide: true });
  P.corners(vfFrameEl);
  const fSt = { s: "inset:-8px;border-radius:18px;border:1.5px solid var(--tc)" };
  const lockFlashEl = h("span#wb-lock-flash.wb-lock-flash!A", fSt);
  const shutterCurtainEl = h("span#wb-shutter-curtain.wb-shutter-curtain");
  const horizonBarEl = h("span#wb-horizon-bar.wb-horizon-center.wb-tr-bg!P");
  const cBg = s("circle", { class: "wb-center-hold-bg", cx: 36, cy: 36, r: 30 });
  const cArcA = {
    id: "wb-center-hold-arc",
    class: "wb-center-hold-arc",
    cx: 36,
    cy: 36,
    r: 30,
    "stroke-dasharray": centerCirc.toFixed(2),
    "stroke-dashoffset": centerCirc.toFixed(2)
  };
  const centerHoldArcEl = s("circle", cArcA);
  const centerHoldSvg = s(
    "svg",
    { width: 72, height: 72, viewBox: "0 0 72 72" },
    cBg,
    centerHoldArcEl
  );
  const centerHoldLblEl = h("span#wb-center-hold-lbl.wb-center-hold-lbl.tabnum", "0.8с");
  const centerReticleEl = h(
    "div#wb-center-reticle.wb-center-reticle",
    centerHoldSvg,
    centerHoldLblEl
  );
  vfFrameEl.append(lockFlashEl, shutterCurtainEl, horizonBarEl, centerReticleEl);
  return {
    vfFrameEl,
    lockFlashEl,
    shutterCurtainEl,
    horizonBarEl,
    centerHoldArcEl,
    centerHoldLblEl
  };
}

/**
 * Собирает верхнюю HUD-пилюлю совпадения для Шага 2.
 * @param {number} hudCirc
 * @param {() => void} onHud
 */
export function createStep5HudDom(hudCirc, onHud) {
  const { h, hb, s } = W;
  const { circ } = P;
  const a0 = { id: "wb-hud-arc", class: "wb-hud-arc", cx: 12, cy: 12, r: 9.5, fill: "none" };
  const a1 = {
    "stroke-width": 2.4,
    "stroke-linecap": "round",
    "stroke-dasharray": hudCirc.toFixed(2)
  };
  const a2 = {
    "stroke-dashoffset": (hudCirc * (1 - 0.42)).toFixed(2),
    transform: "rotate(-90 12 12)"
  };
  const hudArcEl = s("circle", { ...a0, ...a1, ...a2 });
  const rBg = circ({ x: 12, y: 12 }, 9.5, "none", "rgba(255,255,255,0.22)", 2.4);
  const rA = { width: 18, height: 18, viewBox: "0 0 24 24", "aria-hidden": "true" };
  const ringSvg = s("svg", rA, rBg, hudArcEl);
  const hudPctEl = h("span#wb-hud-pct.wb-tr-num.tabnum", "42%");
  const hudStateEl = h("span#wb-hud-state.wb-tr-sm", { s: "color:#f8fafc" }, "Наводим");
  const hAt = {
    l: "Уровень совпадения",
    title: "Нажми для быстрого переключения 42% / 68% / 88%",
    hide: true
  };
  const hudPillEl = hb("#wb-hud-pill.wb-hud-pill!IPEKO", onHud, hAt, ringSvg, hudPctEl, hudStateEl);
  return { hudPillEl, hudArcEl, hudPctEl, hudStateEl };
}

/**
 * Собирает ползунок выравнивания позы Шага 2 с риской `85%` и шкалой (`42% / 68% / 85% автозатвор`).
 * @param {() => void} onPointerDown
 * @param {(rawVal: number) => void} onInput
 */
export function createStep2SliderDom(onPointerDown, onInput) {
  const { h } = W;
  const trainerValEl = h("span#wb-trainer-val.wb-tr-num.tabnum", "42%");
  const rangeFillEl = h("div.wb-range-fill!A");
  const slA = { type: "range", min: 35, max: 96, step: 1, value: 42, l: "Выравнивание позы" };
  const sliderEl = /** @type {HTMLInputElement} */ (
    h("input#wb-match-slider.wb-range-input!SK", slA)
  );
  sliderEl.value = "42";
  sliderEl.addEventListener("pointerdown", onPointerDown);
  sliderEl.addEventListener("input", () => onInput(Number(sliderEl.value)));
  const notch = h("span.wb-range-notch!AP", { title: "Порог автозатвора 85%" });
  const trk = h("div.wb-range-track!RSP", rangeFillEl, notch);
  const rangeWrap = h("div#wb-gyro-meter.wb-range-wrap!RWS", trk, sliderEl);
  const lbl = h(
    "label",
    { for: "wb-match-slider", s: "font:600 12px/1 var(--wb-f);color:var(--ink-2)" },
    "Выровняй позу"
  );
  const scale = h(
    "div.wb-tr-sm.wb-range-scale.tabnum!WB",
    { a: 1 },
    h("span", "42%"),
    h("span.wb-range-scale-hint", "68%"),
    h("span.wb-range-scale-lock", "85% автозатвор")
  );
  const boxEl = h(
    "div!C",
    { s: "padding:2px 4px 0;gap:2px" },
    h("div!WBE", lbl, trainerValEl),
    rangeWrap,
    scale
  );
  return { boxEl, sliderEl, rangeFillEl, trainerValEl };
}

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
