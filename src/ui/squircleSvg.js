import {
  VD_CABOCHON_DOME,
  VD_EAR_L,
  VD_EAR_R,
  VD_EYE_L,
  VD_EYE_MINI_L,
  VD_EYE_MINI_R,
  VD_EYE_PATHS,
  VD_EYE_R,
  VD_INNER_BEVEL,
  VD_NOSE_PATH,
  VD_SILHOUETTE_PATH,
  VD_TOP_CATCHLIGHT,
  buildSparklePath,
  resolveVariantDMetrics
} from "../core/squircleMascotLogic.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const SPARK_HAPPY_1 = buildSparklePath(5.4);
const SPARK_HAPPY_2 = buildSparklePath(3.4);
const SPARK_WINK_1 = buildSparklePath(5.9);
const SPARK_MINI = buildSparklePath(6.4);

/** @type {Readonly<Record<string, string>>} */
const T = Object.freeze({
  C1: "var(--coat-c1, #C7D2FE)",
  C2: "var(--coat-c2, #F9A8D4)",
  C3: "var(--coat-c3, #FDE68A)",
  C4: "var(--coat-c4, #99F6E4)",
  SPM: "var(--coat-spark-mid, #FEF3C7)"
});

let uidSeq = 0;

/**
 * @param {string} tag
 * @param {Record<string, string | number>} [attrs]
 * @returns {SVGElement}
 */
function createSvgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/**
 * @param {string} d
 * @param {string} stroke
 * @param {number} sw
 * @param {Record<string, string | number>} [extra]
 */
function strokePath(d, stroke, sw, extra) {
  return createSvgEl("path", {
    d,
    fill: "none",
    stroke,
    "stroke-width": sw,
    "stroke-linecap": "round",
    ...extra
  });
}

/** @param {string} tag @param {Record<string, string | number>} attrs @param {string} stopsSpec */
function makeGrad(tag, attrs, stopsSpec) {
  const grad = createSvgEl(tag, attrs);
  for (const item of stopsSpec.split("|")) {
    const [offset, rawColor, opacity] = item.split(":");
    const color = T[rawColor] || rawColor;
    /** @type {Record<string, string | number>} */
    const sa = opacity !== undefined ? { offset, "stop-opacity": opacity } : { offset };
    const stop = createSvgEl("stop", sa);
    if (color.startsWith("var(")) stop.style.stopColor = color;
    else stop.setAttribute("stop-color", color);
    grad.appendChild(stop);
  }
  return grad;
}

/** @param {string} id @param {boolean} isFull */
function buildDefs(id, isFull) {
  const defs = createSvgEl("defs");
  const clip = createSvgEl("clipPath", { id: `${id}-clip` });
  clip.appendChild(createSvgEl("path", { d: VD_SILHOUETTE_PATH }));
  defs.appendChild(clip);

  /** @param {string} s @param {string} cx @param {string} cy @param {string} r @param {string} spec */
  const rad = (s, cx, cy, r, spec) =>
    makeGrad("radialGradient", { id: `${id}-${s}`, cx, cy, r }, spec);
  /** @param {string} s @param {number} x1 @param {number} y1 @param {number} x2 @param {number} y2 @param {string} spec */
  const lin = (s, x1, y1, x2, y2, spec) =>
    makeGrad(
      "linearGradient",
      { id: `${id}-${s}`, x1, y1, x2, y2, gradientUnits: "userSpaceOnUse" },
      spec
    );

  defs.append(
    rad("body", "38%", "22%", "76%", "0%:#232a3e|46%:#141822|86%:#0d1017|100%:#090b10"),
    rad("sheen", "24%", "16%", "66%", "0%:C1:0.28|44%:C2:0.11|100%:C4:0"),
    lin("cabochon", 32, 15, 32, 31, "0%:#FFFFFF:0.24|55%:#FFFFFF:0.06|100%:#FFFFFF:0"),
    lin("ear", 32, 7, 32, 20, "0%:C1:0.56|56%:C2:0.3|100%:C4:0.06"),
    lin("rim", 8, 6, 56, 58, "0%:#FFFFFF:0.88|22%:C1|52%:C2|78%:C3|100%:C4"),
    rad("sp", "50%", "50%", "55%", "0%:#FFFFFF|56%:#FFFFFF|84%:SPM|100%:C2")
  );
  if (isFull) {
    defs.append(
      rad("chin", "50%", "95%", "48%", "0%:C4:0.22|100%:C4:0"),
      lin("lensring", 16, 16, 48, 54, "0%:#FFFFFF:0.52|35%:C1:0.45|72%:C2:0.32|100%:C4:0.48"),
      lin("eye", 0, 30, 0, 41, "0%:#FFFFFF|68%:#F4F6FA|100%:C1"),
      rad("cheek", "50%", "50%", "50%", "0%:C2:0.95|100%:C2:0"),
      lin("nose", 32, 42, 32, 45, "0%:#FFFFFF|100%:C1")
    );
  }
  return defs;
}

/** @param {string} id @param {boolean} isFull @param {boolean} isCompact */
function buildSparkles(id, isFull, isCompact) {
  const el = createSvgEl;
  const fill = `url(#${id}-sp)`;
  const group = el("g", { class: "pozy-sparkles", "pointer-events": "none" });
  const pAnchor = el("g", { transform: "translate(56.8 6.8)" });
  const pStage = el("g", { class: "pozy-sparkle-stage" });
  const pTwinkle = el("g", { class: "pozy-sparkle-twinkle pozy-sparkle-twinkle--primary" });
  const pGlyph = el("path", {
    d: isCompact ? SPARK_MINI : SPARK_HAPPY_1,
    fill,
    class: isCompact ? "pozy-sparkle-glyph pozy-sparkle-glyph--mini" : "pozy-sparkle-glyph"
  });
  pTwinkle.appendChild(pGlyph);
  pStage.appendChild(pTwinkle);
  pAnchor.appendChild(pStage);
  group.appendChild(pAnchor);

  const sStage = el("g", { class: "pozy-sparkle-stage" });
  const sTwinkle = el("g", { class: "pozy-sparkle-twinkle pozy-sparkle-twinkle--secondary" });
  if (isFull) {
    const sAnchor = el("g", { transform: "translate(8.0 52.0)" });
    sTwinkle.appendChild(el("path", { d: SPARK_HAPPY_2, fill, class: "pozy-sparkle-glyph" }));
    sStage.appendChild(sTwinkle);
    sAnchor.appendChild(sStage);
    group.appendChild(sAnchor);
  }
  return { group, pGlyph, pStage, pTwinkle, sStage, sTwinkle };
}

/**
 * Создаёт SVG-сцену маскота Pozy Варианта D («Кнопка-Чиби», viewBox 0 0 64 64).
 * @param {import("../core/squircleMascotLogic.js").PozySquircleSize} size
 */
export function createSquircleSvg(size) {
  const m = resolveVariantDMetrics(size);
  const id = `vd-${++uidSeq}`;
  const el = createSvgEl;
  const u = (/** @type {string} */ k) => `url(#${id}-${k})`;

  const svg = el("svg", {
    width: m.px,
    height: m.px,
    viewBox: "0 0 64 64",
    fill: "none",
    overflow: "visible",
    class: "pozy-squircle-svg",
    "aria-hidden": "true"
  });
  svg.appendChild(buildDefs(id, m.isFull));

  if (m.isFull) {
    const plinth = el("g", { class: "pozy-plinth", transform: "translate(0 2.6)" });
    plinth.appendChild(
      strokePath(VD_SILHOUETTE_PATH, "rgba(255,255,255,0.08)", 0.9, { fill: "#05070c" })
    );
    svg.appendChild(plinth);
  }

  svg.append(
    el("path", { d: VD_SILHOUETTE_PATH, fill: u("body") }),
    el("path", { d: VD_SILHOUETTE_PATH, fill: u("sheen") })
  );
  if (m.isFull) svg.appendChild(el("path", { d: VD_SILHOUETTE_PATH, fill: u("chin") }));

  /** @type {Record<string, string | number>} */
  const earA = m.isFull
    ? { fill: u("ear"), stroke: T.C1, "stroke-opacity": 0.32, "stroke-width": 0.75 }
    : { fill: u("ear") };
  const earGroup = el("g", { class: "pozy-ear-breath", opacity: m.earInnerOpacity });
  earGroup.append(el("path", { d: VD_EAR_L, ...earA }), el("path", { d: VD_EAR_R, ...earA }));
  svg.appendChild(earGroup);

  const clipGroup = el("g", { "clip-path": u("clip") });
  /** @type {SVGElement | null} */
  let cheekLeft = null;
  /** @type {SVGElement | null} */
  let cheekRight = null;
  if (m.isFull) {
    const chk = (/** @type {number} */ cx) =>
      el("ellipse", { cx, cy: 43.8, rx: 5.2, ry: 2.8, fill: u("cheek"), opacity: 0.16 });
    cheekLeft = chk(16.4);
    cheekRight = chk(47.6);
    clipGroup.append(
      el("circle", {
        cx: 32,
        cy: 35.6,
        r: 19.6,
        fill: "none",
        stroke: u("lensring"),
        "stroke-width": 1.05,
        opacity: 0.52
      }),
      el("path", { d: VD_CABOCHON_DOME, fill: u("cabochon") }),
      strokePath(VD_INNER_BEVEL, "#FFFFFF", 0.85, { "stroke-opacity": 0.16 }),
      cheekLeft,
      cheekRight
    );
  } else {
    clipGroup.appendChild(el("path", { d: VD_CABOCHON_DOME, fill: u("cabochon"), opacity: 0.36 }));
  }
  svg.appendChild(clipGroup);

  svg.appendChild(
    strokePath(VD_SILHOUETTE_PATH, u("rim"), m.rimWidth, {
      "stroke-linejoin": "round",
      class: "pozy-inner-frame pozy-rim-breath"
    })
  );
  if (m.isFull) svg.appendChild(strokePath(VD_TOP_CATCHLIGHT, "#FFFFFF", 1.05, { opacity: 0.62 }));

  /** @type {SVGElement | null} */
  let noseGroup = null;
  if (m.isFull) {
    noseGroup = el("g", { class: "pozy-nose" });
    noseGroup.appendChild(el("path", { d: VD_NOSE_PATH, fill: u("nose") }));
    svg.appendChild(noseGroup);
  }

  const eyesGroup = el("g", { class: "pozy-eyes-group" });
  const sp = buildSparkles(id, m.isFull, m.isCompact);
  svg.append(eyesGroup, sp.group);

  return {
    ...sp,
    id,
    svg,
    metrics: m,
    eyesGroup,
    noseGroup,
    cheekLeft,
    cheekRight,
    SPARK_HAPPY_1,
    SPARK_WINK_1,
    SPARK_MINI
  };
}

/**
 * Отрисовывает глаза, зрачки, носик и румянец Варианта D в существующей SVG-сцене (без innerHTML).
 * @param {ReturnType<typeof createSquircleSvg>} scene
 * @param {import("../core/squircleMascotLogic.js").VariantDEyeLayout} layout
 */
export function renderSquircleEyes(scene, layout) {
  const { metrics: m, eyeMode } = layout;
  const el = createSvgEl;

  scene.eyesGroup.style.transform = `translateX(${layout.eyeTx}px)`;
  if (scene.noseGroup) scene.noseGroup.style.transform = `translateX(${layout.noseTx}px)`;
  if (scene.cheekLeft) scene.cheekLeft.setAttribute("opacity", String(layout.cheekOpacity));
  if (scene.cheekRight) scene.cheekRight.setAttribute("opacity", String(layout.cheekOpacity));

  /** @param {string} d @param {number} [opacity] */
  const arc = (d, opacity) =>
    strokePath(d, "#FFFFFF", m.eyeStroke, opacity !== undefined ? { opacity } : undefined);

  /** @param {"L" | "R"} side @param {number} [scale] @param {number} [dy] */
  const openEye = (side, scale = 1, dy = 0) => {
    const isL = side === "L";
    const cx = m.isFull ? (isL ? 21.8 : 42.2) : isL ? 23.0 : 41.0;
    const d = m.isFull ? (isL ? VD_EYE_L : VD_EYE_R) : isL ? VD_EYE_MINI_L : VD_EYE_MINI_R;
    const wrap = el("g");
    if (scale !== 1 || dy !== 0) {
      wrap.setAttribute(
        "transform",
        `translate(${cx} ${35.5 + dy}) scale(${scale}) translate(${-cx} -35.5)`
      );
    }
    if (!m.isFull) {
      wrap.appendChild(el("path", { d, fill: "#FFFFFF" }));
      return wrap;
    }
    const p = isL ? layout.leftPupil : layout.rightPupil;
    const pupil = el("g", { class: "pozy-pupil" });
    pupil.append(
      el("ellipse", {
        cx: p.cx,
        cy: 35.4,
        rx: 1.85,
        ry: 3.0,
        transform: `rotate(${p.rot} ${p.cx} 35.4)`,
        fill: "#0E1118",
        opacity: 0.86
      }),
      el("circle", { cx: p.g1x, cy: 33.5, r: 1.4, fill: "#FFFFFF" }),
      el("circle", { cx: p.g2x, cy: 37.35, r: 0.62, fill: "#FFFFFF", opacity: 0.92 })
    );
    wrap.append(el("path", { d, fill: `url(#${scene.id}-eye)` }), pupil);
    return wrap;
  };

  scene.eyesGroup.replaceChildren();
  if (eyeMode === "sleeping") {
    scene.eyesGroup.append(arc(VD_EYE_PATHS.sleepL, 0.84), arc(VD_EYE_PATHS.sleepR, 0.84));
  } else if (eyeMode === "blinking") {
    scene.eyesGroup.append(arc(VD_EYE_PATHS.blinkL), arc(VD_EYE_PATHS.blinkR));
  } else if (eyeMode === "happy") {
    scene.eyesGroup.append(arc(VD_EYE_PATHS.happyL), arc(VD_EYE_PATHS.happyR));
  } else if (eyeMode === "wink") {
    scene.eyesGroup.append(arc(VD_EYE_PATHS.winkL), openEye("R"));
  } else if (eyeMode === "squint") {
    scene.eyesGroup.append(arc(VD_EYE_PATHS.squintL), arc(VD_EYE_PATHS.squintR));
  } else if (eyeMode === "puzzled") {
    scene.eyesGroup.append(arc(VD_EYE_PATHS.puzzledL), openEye("R", 1.07, -0.7));
    if (m.isFull) {
      scene.eyesGroup.appendChild(
        strokePath(VD_EYE_PATHS.puzzledBrowR, T.C1, 1.2, { opacity: 0.62 })
      );
    }
  } else {
    scene.eyesGroup.append(openEye("L"), openEye("R"));
  }
}
