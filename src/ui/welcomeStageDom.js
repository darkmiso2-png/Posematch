/**
 * DOM-конструкторы сцены онбординга Шага 2: предзагрузчик изображений, переключатель `Контур | Силуэт`,
 * видоискатель, HUD-пилюля совпадения и ползунок выравнивания 85%.
 */
import { normalizeUiLang, t } from "../core/i18n.js";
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
 * @param {import("../core/types.js").UiLang} [lang]
 */
export function createStep2StyleToggleDom(onSelect, lang = "RU") {
  const { h, hb } = W;
  const silLbl = normalizeUiLang(lang) === "EN" ? "Silhouette" : "Силуэт";
  const defs = /** @type {const} */ ([
    ["contour", t("cam.dock.outline", lang)],
    ["silhouette", silLbl]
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
  const el = h(
    "div.wb-s2-style-toggle!IP",
    { role: "tablist", l: t("wb.st.styleAria", lang) },
    ...btns
  );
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
 * @param {import("../core/types.js").UiLang} [lang]
 */
export function createStep5ViewfinderDom(centerCirc, lang = "RU") {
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
  const centerHoldLblEl = h(
    "span#wb-center-hold-lbl.wb-center-hold-lbl.tabnum",
    t("wb.st.holdSec", lang)
  );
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
 * @param {import("../core/types.js").UiLang} [lang]
 */
export function createStep5HudDom(hudCirc, onHud, lang = "RU") {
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
  const hudStateEl = h(
    "span#wb-hud-state.wb-tr-sm",
    { s: "color:#f8fafc" },
    t("cam.hud.search", lang)
  );
  const hAt = {
    l: t("wb.st.matchAria", lang),
    title: t("wb.st.quickAria", lang),
    hide: true
  };
  const hudPillEl = hb("#wb-hud-pill.wb-hud-pill!IPEKO", onHud, hAt, ringSvg, hudPctEl, hudStateEl);
  return { hudPillEl, hudArcEl, hudPctEl, hudStateEl };
}

/**
 * Собирает ползунок выравнивания позы Шага 2 с риской `85%` и шкалой (`42% / 68% / 85% автозатвор`).
 * @param {() => void} onPointerDown
 * @param {(rawVal: number) => void} onInput
 * @param {import("../core/types.js").UiLang} [lang]
 */
export function createStep2SliderDom(onPointerDown, onInput, lang = "RU") {
  const { h } = W;
  const trainerValEl = h("span#wb-trainer-val.wb-tr-num.tabnum", "42%");
  const rangeFillEl = h("div.wb-range-fill!A");
  const slA = {
    type: "range",
    min: 35,
    max: 96,
    step: 1,
    value: 42,
    l: t("wb.st.sliderAria", lang)
  };
  const sliderEl = /** @type {HTMLInputElement} */ (
    h("input#wb-match-slider.wb-range-input!SK", slA)
  );
  sliderEl.value = "42";
  sliderEl.addEventListener("pointerdown", onPointerDown);
  sliderEl.addEventListener("input", () => onInput(Number(sliderEl.value)));
  const notch = h("span.wb-range-notch!AP", { title: t("wb.st.thrAria", lang) });
  const trk = h("div.wb-range-track!RSP", rangeFillEl, notch);
  const rangeWrap = h("div#wb-gyro-meter.wb-range-wrap!RWS", trk, sliderEl);
  const lbl = h(
    "label",
    { for: "wb-match-slider", s: "font:600 12px/1 var(--wb-f);color:var(--ink-2)" },
    t("wb.st.alignLbl", lang)
  );
  const scale = h(
    "div.wb-tr-sm.wb-range-scale.tabnum!WB",
    { a: 1 },
    h("span", "42%"),
    h("span.wb-range-scale-hint", "68%"),
    h("span.wb-range-scale-lock", t("wb.st.autoLbl", lang))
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
