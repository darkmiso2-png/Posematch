const SVG_NS = "http://www.w3.org/2000/svg";

/** @param {number} r */
function buildSparklePath(r) {
  const rad = Number(r.toFixed(2));
  const a = Number((r * 0.06).toFixed(2));
  const b = Number((r * 0.22).toFixed(2));
  return `M 0 ${-rad} C ${a} ${-b} ${b} ${-a} ${rad} 0 C ${b} ${a} ${a} ${b} 0 ${rad} C ${-a} ${b} ${-b} ${a} ${-rad} 0 C ${-b} ${-a} ${-a} ${-b} 0 ${-rad} Z`;
}

const SPARK_HAPPY_1 = buildSparklePath(5.0);
const SPARK_HAPPY_2 = buildSparklePath(3.15);
const SPARK_WINK_1 = buildSparklePath(5.45);
const SPARK_MINI = buildSparklePath(6.0);

let uidSeq = 0;

/**
 * @param {string} tag
 * @param {Record<string, string | number>} [attrs]
 * @returns {SVGElement}
 */
export function createSvgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

/**
 * Создаёт SVG-сцену сквиркла Pozy (опаловая рамка, группа глаз и искры).
 * @param {"lg" | "sm" | "tab" | "mini"} size
 */
export function createSquircleSvg(size) {
  const uid = ++uidSeq;
  const gradId = `pozy-opal-grad-${uid}`;
  const sparkGradId = `pozy-spark-grad-${uid}`;
  const svgSize = size === "mini" ? 24 : size === "tab" ? 41 : size === "sm" ? 44 : 60;
  const strokeWidth = size === "mini" ? 3.1 : size === "tab" ? 2.55 : size === "sm" ? 2.5 : 2.3;

  const svg = createSvgEl("svg", {
    width: svgSize,
    height: svgSize,
    viewBox: "0 0 56 56",
    fill: "none",
    overflow: "visible",
    class: "pozy-squircle-svg",
    "aria-hidden": "true"
  });

  const defs = createSvgEl("defs");
  const lg = createSvgEl("linearGradient", {
    id: gradId,
    x1: 10,
    y1: 10,
    x2: 46,
    y2: 46,
    gradientUnits: "userSpaceOnUse"
  });
  for (const [offset, color] of [
    ["0%", "var(--coat-c1, #FBCFE8)"],
    ["35%", "var(--coat-c2, #FDE68A)"],
    ["68%", "var(--coat-c3, #F5B8D4)"],
    ["100%", "var(--coat-c4, #C7D2FE)"]
  ]) {
    const s = createSvgEl("stop", { offset });
    s.style.stopColor = color;
    lg.appendChild(s);
  }
  const rg = createSvgEl("radialGradient", { id: sparkGradId, cx: "50%", cy: "50%", r: "55%" });
  for (const [offset, color] of [
    ["0%", "#FFFFFF"],
    ["56%", "#FFFFFF"],
    ["84%", "var(--coat-spark-mid, #FEF3C7)"],
    ["100%", "var(--coat-c2, #FDE68A)"]
  ]) {
    const s = createSvgEl("stop", { offset });
    s.style.stopColor = color;
    rg.appendChild(s);
  }
  defs.append(lg, rg);
  svg.appendChild(defs);

  svg.appendChild(
    createSvgEl("rect", {
      x: 10,
      y: 10,
      width: 36,
      height: 36,
      rx: 11.5,
      fill: "none",
      stroke: `url(#${gradId})`,
      "stroke-width": strokeWidth,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      class: "pozy-inner-frame"
    })
  );

  const eyesGroup = createSvgEl("g", { class: "pozy-eyes-group" });
  svg.appendChild(eyesGroup);

  const sparklesGroup = createSvgEl("g", { class: "pozy-sparkles", "pointer-events": "none" });
  const pAnchor = createSvgEl("g", { transform: "translate(47.5 8.5)" });
  const pStage = createSvgEl("g", { class: "pozy-sparkle-stage" });
  const pTwinkle = createSvgEl("g", {
    class: "pozy-sparkle-twinkle pozy-sparkle-twinkle--primary"
  });
  const pGlyph = createSvgEl("path", {
    d: size === "mini" ? SPARK_MINI : SPARK_HAPPY_1,
    fill: `url(#${sparkGradId})`,
    class: size === "mini" ? "pozy-sparkle-glyph pozy-sparkle-glyph--mini" : "pozy-sparkle-glyph"
  });
  pTwinkle.appendChild(pGlyph);
  pStage.appendChild(pTwinkle);
  pAnchor.appendChild(pStage);
  sparklesGroup.appendChild(pAnchor);

  const sStage = createSvgEl("g", { class: "pozy-sparkle-stage" });
  const sTwinkle = createSvgEl("g", {
    class: "pozy-sparkle-twinkle pozy-sparkle-twinkle--secondary"
  });
  if (size !== "mini") {
    const sAnchor = createSvgEl("g", { transform: "translate(9.5 46.5)" });
    sTwinkle.appendChild(
      createSvgEl("path", {
        d: SPARK_HAPPY_2,
        fill: `url(#${sparkGradId})`,
        class: "pozy-sparkle-glyph"
      })
    );
    sStage.appendChild(sTwinkle);
    sAnchor.appendChild(sStage);
    sparklesGroup.appendChild(sAnchor);
  }
  svg.appendChild(sparklesGroup);

  return {
    svg,
    strokeWidth,
    eyesGroup,
    pGlyph,
    pStage,
    pTwinkle,
    sStage,
    sTwinkle,
    SPARK_HAPPY_1,
    SPARK_WINK_1,
    SPARK_MINI
  };
}
