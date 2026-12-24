/**
 * Вспомогательные UI-хелперы сцены онбординга: прогрев фото, DOM-каркас видоискателя/HUD
 * и 1:1 SVG-рендер Шага 5 (0 emerald в JS).
 */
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
 * Собирает DOM видоискателя Шага 5 (углы, вспышка, шторка, штамп, горизонт, 0.8с кольцо, шкала наклона).
 * @param {number} centerCirc
 */
export function createStep5ViewfinderDom(centerCirc) {
  const { h, s } = W;
  const vfFrameEl = h("div.wb-vf-frame!A", { a: 1, hide: true });
  P.corners(vfFrameEl);
  const fSt = { s: "inset:-8px;border-radius:18px;border:1.5px solid var(--tc)" };
  const lockFlashEl = h("span#wb-lock-flash.wb-lock-flash!A", fSt);
  const shutterCurtainEl = h("span#wb-shutter-curtain.wb-shutter-curtain");
  const capturedStampTextEl = h("span#wb-captured-stamp-text", "Снято 88%");
  const capturedStampEl = h(
    "div#wb-captured-stamp.wb-captured-stamp.tabnum",
    h("span", "✓"),
    capturedStampTextEl
  );
  const horizonBarEl = h("span#wb-horizon-bar.wb-horizon-center.wb-tr-bg!P");
  const tk = { s: "width:22px;height:1.5px;background:var(--tr)" };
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
  const pitchDotEl = h("span#wb-pitch-dot.wb-pitch-dot.wb-tr-bg!P", { s: "width:9px;height:9px" });
  const pitchDegEl = h("span#wb-pitch-deg.wb-pitch-deg-pill.wb-tr-c.tabnum", "-12°");
  const pTrack = h("span!AP", { s: "inset:13px auto 13px 13px;width:2px;background:#f8fafc38" });
  const pZone = h("span.wb-pitch-zone.wb-tr-box", {
    s: "width:16px;height:22px;border-radius:6px"
  });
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
  vfFrameEl.append(
    lockFlashEl,
    shutterCurtainEl,
    capturedStampEl,
    hRow,
    centerReticleEl,
    h("div!C", { s: pCs }, pGauge, pitchDegEl)
  );
  return {
    vfFrameEl,
    lockFlashEl,
    shutterCurtainEl,
    capturedStampTextEl,
    horizonBarEl,
    centerHoldArcEl,
    centerHoldLblEl,
    pitchDotEl,
    pitchDegEl
  };
}

/**
 * Собирает верхнюю HUD-пилюлю совпадения для Шага 5.
 * @param {number} hudCirc
 * @param {() => void} onHud
 */
export function createStep5HudDom(hudCirc, onHud) {
  const { h, hb, s } = W;
  const { line, circ } = P;
  const a0 = { id: "wb-hud-arc", class: "wb-hud-arc", cx: 16, cy: 16, r: 12, fill: "none" };
  const a1 = {
    "stroke-width": 2.8,
    "stroke-linecap": "round",
    "stroke-dasharray": hudCirc.toFixed(2)
  };
  const a2 = {
    "stroke-dashoffset": (hudCirc * (1 - 0.42)).toFixed(2),
    transform: "rotate(-90 16 16)"
  };
  const hudArcEl = s("circle", { ...a0, ...a1, ...a2 });
  const rBg = circ({ x: 16, y: 16 }, 12, "none", "#ffffff2e", 2.6);
  const rMk = line({ x: 6.8, y: 7.8 }, { x: 9.1, y: 9.8 }, "#fff", 1.8);
  const rA = { width: 28, height: 28, viewBox: "0 0 32 32", "aria-hidden": "true" };
  const ringSvg = s("svg", rA, rBg, hudArcEl, rMk);
  const hudPctEl = h("span#wb-hud-pct.wb-tr-num.tabnum", { s: "min-width:34px" }, "42%");
  const sSt = { s: "padding-left:6px;border-left:1px solid var(--tr);color:#f8fafc" };
  const hudStateEl = h("span#wb-hud-state.wb-tr-sm", sSt, "Наводим");
  const hAt = { l: "Уровень совпадения", hide: true };
  const hudPillEl = hb("#wb-hud-pill.wb-hud-pill!IPEKO", onHud, hAt, ringSvg, hudPctEl, hudStateEl);
  return { hudPillEl, hudArcEl, hudPctEl, hudStateEl };
}

/**
 * Рисует неподвижный эталонный контур (`refG`) и синхронизированный с фото живой скелет (`liveG`).
 * @param {SVGElement} skelSvgEl
 * @param {{
 *   wt: number,
 *   ht: number,
 *   tf: import("../core/welcomeLogic.js").WelcomeStep5FrameTransform,
 *   cal: import("./welcomeExploreViews.js").CalData
 * }} opts
 */
export function renderStep5TrainerSvg(skelSvgEl, { wt, ht, tf, cal }) {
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
  const dash = lk ? {} : { "stroke-dasharray": "7 5" };
  const refG = s("g", { opacity: lk ? 0.5 : 0.94 });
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
  const baseCol = htTier ? "#f8fafce8" : "#e2e8f0d8";
  const refStroke = lk ? "#f8fafc9e" : "#f8fafcd6";
  const refEx = { class: "wb-skel-ref-bone", ...dash };

  P.bones(pts, (pa, pb, a, b) => {
    refG.append(
      line(pa, pb, "rgba(8,10,15,0.5)", lk ? 5.8 : 5, dash),
      line(pa, pb, refStroke, lk ? 3.2 : 2.4, refEx)
    );
    const amb = Boolean(ambB?.has(`${a}-${b}`));
    const glA = { opacity: amb ? 0.34 : 0.22, class: "wb-skel-live-glow" };
    liveG.append(
      line(pa, pb, "rgba(8,10,15,0.48)", 6.2),
      line(pa, pb, amb ? "#fde68acc" : "#e2e8f059", amb ? 9 : 7.5, glA),
      line(pa, pb, amb ? "#F59E0B" : baseCol, 2.8, "wb-skel-live-bone")
    );
  });

  refG.append(
    ell(hp, hrx, hry, hs.rollDeg, "rgba(8,10,15,0.5)", lk ? 5.6 : 4.8, dash),
    ell(hp, hrx, hry, hs.rollDeg, refStroke, lk ? 3.2 : 2.4, refEx)
  );
  liveG.append(
    ell(hp, hrx, hry, hs.rollDeg, "rgba(8,10,15,0.48)", 6),
    ell(hp, hrx, hry, hs.rollDeg, baseCol, 2.8, { opacity: 0.94, class: "wb-skel-live-head" })
  );

  P.joints(pts, (p, id) => {
    if (!lk) {
      refG.appendChild(circ(p, 3.6, "rgba(8,10,15,0.55)", "#f8fafcc8", 1.4));
    }
    const amb = Boolean(ambJ?.has(id));
    const [jf, js] = [amb ? "#FEF3C7" : "#ffffff", amb ? "#F59E0B" : baseCol];
    liveG.append(
      circ(p, lk ? 6.2 : 5.4, "rgba(8,10,15,0.45)", "none", 0),
      circ(p, lk ? 4.6 : 4, jf, js, 2, "wb-skel-live-joint")
    );
  });

  skelSvgEl.replaceChildren(liveG, refG);
}
