/**
 * SVG студийных наушников Пози для Шага «Твой Pozy» (`pre-extract` из `welcomeStyleView.js`).
 */
import { W } from "./welcomeDomHelpers.js";

const GU = "userSpaceOnUse";
/** @type {Array<[string, Record<string, string | number>, string]>} */
const HP_GRADS = [
  [
    "linearGradient",
    { x1: 4, y1: -8, x2: 60, y2: 30, gradientUnits: GU },
    "0%:#354059|48%:#191f2e|100%:#0e121c"
  ],
  [
    "linearGradient",
    { x1: 4, y1: -8, x2: 60, y2: 42, gradientUnits: GU },
    "0%:#fff:0.9|28%:var(--coat-c1,#c7d2fe)|68%:var(--coat-c2,#f9a8d4)|100%:var(--coat-c4,#99f6e4)"
  ],
  ["radialGradient", { cx: "35%", cy: "28%", r: "74%" }, "0%:#34405a|56%:#171c29|100%:#0b0e16"],
  [
    "linearGradient",
    { x1: 0, y1: 28, x2: 0, y2: 42, gradientUnits: GU },
    "0%:var(--coat-c1,#c7d2fe)|100%:var(--coat-c2,#f9a8d4)"
  ]
];

/** @returns {SVGElement} */
export function buildHeadphonesSvg() {
  const { s } = W;
  const u = W.uid("wb-hp");
  const ids = ["b", "r", "c", "l"];
  const [gb, gr, gc, gl] = ids.map((k) => `url(#${u}-${k})`);
  const mkStop = (/** @type {string} */ it) => {
    const [offset, col, op] = it.split(":");
    const st = s("stop", op ? { offset, "stop-opacity": op } : { offset });
    if (col.startsWith("var(")) st.style.stopColor = col;
    else st.setAttribute("stop-color", col);
    return st;
  };
  const gNodes = HP_GRADS.map(([t, a, sp], i) => {
    const stops = sp.split("|").map(mkStop);
    return s(t, { id: `${u}-${ids[i]}`, ...a }, ...stops);
  });
  /** @param {string} d @param {string} stroke @param {number} w @param {Record<string, string | number>} [ex] */
  const p = (d, stroke, w, ex) => {
    const at = { d, fill: "none", stroke, "stroke-width": w, "stroke-linecap": "round" };
    return s("path", { ...at, ...ex });
  };
  /** @param {number[]} xs @param {number} y @param {number} width @param {number} height @param {number} rx @param {Record<string, string | number>} ex */
  const pr = (xs, y, width, height, rx, ex) =>
    xs.map((x) => s("rect", { x, y, width, height, rx, ...ex }));
  const arcD = [
    ["M-5.8 31.2c-1.6 2.4-1.6 6 0 8.4", 1.35, 1],
    ["M-9.2 28.4c-2.4 3.8-2.4 10.2 0 14", 1.1, 0.58],
    ["M69.8 31.2c1.6 2.4 1.6 6 0 8.4", 1.35, 1],
    ["M73.2 28.4c2.4 3.8 2.4 10.2 0 14", 1.1, 0.58]
  ];
  const arcs = arcD.map(([d, w, op]) => {
    /** @type {Record<string, string | number>} */
    const ex = op === 1 ? { class: "wb-hp-arc" } : { class: "wb-hp-arc", opacity: Number(op) };
    return p(String(d), gl, Number(w), ex);
  });
  const e1 = { fill: "#181e2d", stroke: "#ffffff24", "stroke-width": 0.6 };
  const r1 = pr([4.6, 55], 26.4, 4.4, 18.2, 2.2, e1);
  const r2 = pr([-2.2, 57.6], 25.2, 8.6, 20.4, 4.3, { fill: gc, stroke: gr, "stroke-width": 1.15 });
  const r3 = pr([-0.2, 61.8], 29.4, 2.4, 12, 1.2, { class: "wb-hp-led", fill: gl });
  const rootA = { id: "wb-pozy-headphones", class: "wb-pozy-headphones", viewBox: "-16 -12 96 80" };
  const bands = [
    p("M3.2 31C2.2 4 14.5-7.5 32-7.5S61.8 4 60.8 31", gb, 5.2),
    p("M19-5.1C24-6.6 40-6.6 45-5.1", "#1c2335", 3.2),
    p("M5.6 19C7.5 1.5 18-8.2 32-8.2S56.5 1.5 58.4 19", gr, 1.35, { opacity: 0.92 }),
    p("M3.2 22.5v4.7M60.8 22.5v4.7", gr, 1.6)
  ];
  const kids = [s("defs", {}, ...gNodes), ...bands, ...r1, ...r2, ...r3, ...arcs];
  return s("svg", { ...rootA, "aria-hidden": "true" }, ...kids);
}
