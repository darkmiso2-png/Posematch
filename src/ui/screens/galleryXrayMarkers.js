import { t } from "../../core/i18n.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Создаёт SVG-элемент с набором строковых атрибутов.
 * @param {string} tag
 * @param {Record<string, string>} attrs
 */
export function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/**
 * Создаёт SVG `<circle>` сустава X-Ray.
 * @param {string} cx
 * @param {string} cy
 * @param {string} jIdx
 * @param {Record<string, string>} extra
 */
export const mkXrayCircle = (cx, cy, jIdx, extra) =>
  svgEl("circle", { cx, cy, "data-joint-idx": jIdx, ...extra });

/**
 * Обновляет радиус/непрозрачность ореола и кольца для сфокусированного сустава X-Ray.
 * @param {Element} el
 * @param {boolean} focused
 * @param {boolean} isRing
 */
export function applyHaloStyle(el, focused, isRing) {
  el.classList.toggle("is-focused", focused);
  el.setAttribute("r", isRing ? (focused ? "11.5" : "8.5") : focused ? "18" : "12.5");
  el.setAttribute(
    isRing ? "stroke-opacity" : "fill-opacity",
    isRing ? (focused ? "0.95" : "0.72") : focused ? "0.32" : "0.2"
  );
  el.setAttribute("stroke-width", isRing ? (focused ? "2" : "1.3") : focused ? "2.6" : "1.8");
}

/**
 * Создаёт интерактивную группу сустава X-Ray (`--coat-c2`) с клавиатурным и тач-хитбоксом.
 * @param {string} cx
 * @param {string} cy
 * @param {number} idx
 * @param {{ reasonIdx: number, text: string }} lagMeta
 * @param {boolean} isFocused
 * @param {((jointIndex: number) => void) | null} onSelectJoint
 * @param {import("../../core/types.js").UiLang} [lang]
 */
export function buildLagJointHit(cx, cy, idx, lagMeta, isFocused, onSelectJoint, lang = "RU") {
  const jStr = String(idx);
  const g = svgEl("g", {
    class: `gal-xray-joint-hit${isFocused ? " is-focused" : ""}`,
    "data-joint-idx": jStr,
    "data-reason-idx": String(lagMeta.reasonIdx),
    role: "button",
    tabindex: "0",
    "aria-label": lagMeta.text || t("gal.xrayDotAria", lang)
  });
  const halo = mkXrayCircle(cx, cy, jStr, {
    fill: "var(--coat-c2)",
    stroke: "var(--coat-c2)",
    class: "gal-xray-halo"
  });
  const ring = mkXrayCircle(cx, cy, jStr, {
    fill: "none",
    stroke: "var(--coat-c2)",
    class: "gal-xray-halo-ring"
  });
  applyHaloStyle(halo, isFocused, false);
  applyHaloStyle(ring, isFocused, true);
  g.append(
    halo,
    ring,
    mkXrayCircle(cx, cy, jStr, {
      r: "5.2",
      fill: "#FFFFFF",
      stroke: "var(--coat-c2)",
      "stroke-width": "2",
      class: "gal-xray-joint"
    }),
    mkXrayCircle(cx, cy, jStr, {
      r: "28",
      fill: "transparent",
      stroke: "none",
      class: "gal-xray-joint-touch"
    })
  );
  if (onSelectJoint) {
    g.addEventListener("pointerdown", (e) => e.stopPropagation());
    g.addEventListener("click", (e) => {
      e.stopPropagation();
      onSelectJoint(idx);
    });
    g.addEventListener("keydown", (e) => {
      const ke = /** @type {KeyboardEvent} */ (e);
      if (ke.key !== "Enter" && ke.key !== " ") return;
      ke.preventDefault();
      ke.stopPropagation();
      onSelectJoint(idx);
    });
  }
  return g;
}
