const SVG_NS = "http://www.w3.org/2000/svg";

/** @type {Record<string, readonly { tag: string, attrs: Record<string, string> }[]>} */
const ICON_SPECS = {
  shield: [
    {
      tag: "path",
      attrs: { d: "M12 3l7 3v5.5c0 4.5-3 7.8-7 9.5-4-1.7-7-5-7-9.5V6l7-3z" }
    },
    { tag: "path", attrs: { d: "M9.2 12.2l2 2 3.8-4.2" } }
  ],
  check: [{ tag: "path", attrs: { d: "M5 12.5l4.2 4.2L19 7" } }],
  x: [
    { tag: "path", attrs: { d: "M6 6l12 12" } },
    { tag: "path", attrs: { d: "M18 6L6 18" } }
  ],
  next: [{ tag: "path", attrs: { d: "M9 6l6 6-6 6" } }],
  download: [
    { tag: "path", attrs: { d: "M12 4v11" } },
    { tag: "path", attrs: { d: "M7.5 11.5L12 16l4.5-4.5" } },
    { tag: "path", attrs: { d: "M5 19.5h14" } }
  ],
  upload: [
    { tag: "path", attrs: { d: "M12 16V5" } },
    { tag: "path", attrs: { d: "M7.5 9.5L12 5l4.5 4.5" } },
    { tag: "path", attrs: { d: "M5 19.5h14" } }
  ]
};

/**
 * Создаёт компактную SVG-иконку (без innerHTML).
 * @param {"shield" | "check" | "x" | "next" | "download" | "upload"} name
 * @param {number} [size]
 * @param {number} [strokeWidth]
 * @returns {SVGSVGElement}
 */
export function createUiIcon(name, size = 16, strokeWidth = 1.9) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(strokeWidth));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  const specs = ICON_SPECS[name] || [];
  for (const item of specs) {
    const node = document.createElementNS(SVG_NS, item.tag);
    for (const [k, v] of Object.entries(item.attrs)) {
      node.setAttribute(k, v);
    }
    svg.appendChild(node);
  }
  return svg;
}
