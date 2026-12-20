/** 3-сегментное опаловое SVG-кольцо серии вокруг затвора (`[2.2]` Best-Shot Burst). */
const SVG_NS = "http://www.w3.org/2000/svg";

const BURST_SEGMENTS = Object.freeze([
  { id: "burst-arc-1", dashoffset: "0" },
  { id: "burst-arc-2", dashoffset: "-69.1" },
  { id: "burst-arc-3", dashoffset: "-138.2" }
]);

/**
 * @param {string} tag
 * @param {Record<string, string>} attrs
 * @returns {SVGElement}
 */
function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/**
 * Монтирует и синхронизирует 3 раздельных сегмента-дуги (`--coat-c1` / `--coat-c2`) вокруг `.shutter`.
 * @param {HTMLButtonElement} btnShutter
 */
export function createCameraBurstRing(btnShutter) {
  let svg = btnShutter.querySelector("svg");
  if (!svg) {
    svg = /** @type {SVGSVGElement} */ (
      svgEl("svg", { viewBox: "0 0 72 72", "aria-hidden": "true" })
    );
    btnShutter.appendChild(svg);
  }

  const arcsGroup = svgEl("g", {
    id: "shutter-burst-arcs",
    class: "shutter-burst-arcs",
    "aria-hidden": "true"
  });
  arcsGroup.style.display = "none";

  /** @type {SVGElement[]} */
  const segments = BURST_SEGMENTS.map((seg) => {
    const circle = svgEl("circle", {
      id: seg.id,
      class: "burst-seg",
      cx: "36",
      cy: "36",
      r: "33",
      "stroke-dasharray": "58 150",
      "stroke-dashoffset": seg.dashoffset
    });
    arcsGroup.appendChild(circle);
    return circle;
  });

  svg.appendChild(arcsGroup);

  /** @type {import("../cameraBurstPlaylistFlow.js").BurstRingMode} */
  let currentMode = "off";
  let currentCompleted = 0;

  /**
   * Обновляет режим 3-сегментного кольца серии (`off` | `idle` | `capturing` | `done`).
   * @param {import("../cameraBurstPlaylistFlow.js").BurstRingMode} mode
   * @param {number} [completedCount]
   */
  function setState(mode, completedCount = 0) {
    const isBurstMode = mode !== "off";
    const done = isBurstMode ? Math.max(0, Math.min(3, Math.trunc(completedCount || 0))) : 0;
    currentMode = isBurstMode ? mode : "off";
    currentCompleted = done;

    btnShutter.classList.toggle("is-burst-mode", isBurstMode);
    btnShutter.classList.toggle("is-burst-capturing", mode === "capturing");
    arcsGroup.style.display = isBurstMode ? "" : "none";

    segments.forEach((seg, idx) => {
      const step = idx + 1;
      const isDone = isBurstMode && step <= done;
      seg.classList.toggle("is-done", isDone);
      seg.classList.toggle("is-done-2", isDone && step === 2);
      seg.classList.toggle("is-done-3", isDone && step === 3);
    });
  }

  return {
    el: arcsGroup,
    segments,
    setState,
    getState: () => ({ mode: currentMode, completedCount: currentCompleted }),
    cleanup() {
      setState("off", 0);
    }
  };
}
