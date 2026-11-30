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
  ],
  plus: [
    { tag: "path", attrs: { d: "M12 5v14" } },
    { tag: "path", attrs: { d: "M5 12h14" } }
  ],
  heart: [
    {
      tag: "path",
      attrs: {
        d: "M12 20.4s-7-4.4-9.2-8.4C1.2 9.1 2.7 5.5 6.2 5c2-.3 3.9.7 5.8 2.6C13.9 5.7 15.8 4.7 17.8 5c3.5.5 5 4.1 3.4 7-2.2 4-9.2 8.4-9.2 8.4z"
      }
    }
  ],
  layers: [
    { tag: "path", attrs: { d: "M12 3l9 4.5-9 4.5-9-4.5L12 3z" } },
    { tag: "path", attrs: { d: "M3 12l9 4.5 9-4.5" } },
    { tag: "path", attrs: { d: "M3 16.5l9 4.5 9-4.5" } }
  ],
  moreVertical: [
    {
      tag: "circle",
      attrs: { cx: "12", cy: "5.5", r: "1.35", fill: "currentColor", stroke: "none" }
    },
    {
      tag: "circle",
      attrs: { cx: "12", cy: "12", r: "1.35", fill: "currentColor", stroke: "none" }
    },
    {
      tag: "circle",
      attrs: { cx: "12", cy: "18.5", r: "1.35", fill: "currentColor", stroke: "none" }
    }
  ],
  pencil: [{ tag: "path", attrs: { d: "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" } }],
  trash: [
    { tag: "path", attrs: { d: "M4 7h16" } },
    { tag: "path", attrs: { d: "M9 7V4.5h6V7" } },
    { tag: "path", attrs: { d: "M6.5 7l1 13h9l1-13" } }
  ],
  skeletonNodes: [
    { tag: "circle", attrs: { cx: "12", cy: "5", r: "2" } },
    { tag: "circle", attrs: { cx: "6.5", cy: "11.5", r: "1.7" } },
    { tag: "circle", attrs: { cx: "17.5", cy: "11.5", r: "1.7" } },
    { tag: "circle", attrs: { cx: "8.5", cy: "19", r: "1.7" } },
    { tag: "circle", attrs: { cx: "15.5", cy: "19", r: "1.7" } },
    { tag: "path", attrs: { d: "M12 7v4.5M8.2 11.5h7.6M10.5 13.5l-1.5 3.8M13.5 13.5l1.5 3.8" } }
  ]
};

/**
 * @typedef {"shield" | "check" | "x" | "next" | "download" | "upload" | "plus" | "heart" | "layers" | "moreVertical" | "pencil" | "trash" | "skeletonNodes"} UiIconName
 */

/**
 * Создаёт компактную SVG-иконку (без innerHTML).
 * @param {UiIconName} name
 * @param {number} [size]
 * @param {number} [strokeWidth]
 * @param {string} [fill]
 * @returns {SVGSVGElement}
 */
export function createUiIcon(name, size = 16, strokeWidth = 1.9, fill = "none") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", fill);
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
