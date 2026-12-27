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
  arrowRight: [
    { tag: "path", attrs: { d: "M5 12h14" } },
    { tag: "path", attrs: { d: "M13 6l6 6-6 6" } }
  ],
  camera: [
    {
      tag: "path",
      attrs: {
        d: "M4 8.5A2.5 2.5 0 0 1 6.5 6h2l1.4-2h4.2l1.4 2h2A2.5 2.5 0 0 1 20 8.5v9A2.5 2.5 0 0 1 17.5 20h-11A2.5 2.5 0 0 1 4 17.5z"
      }
    },
    { tag: "circle", attrs: { cx: "12", cy: "13", r: "3.4" } }
  ],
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
  ],
  gridCatalog: [
    { tag: "rect", attrs: { x: "3.5", y: "3.5", width: "7", height: "7", rx: "2" } },
    { tag: "rect", attrs: { x: "13.5", y: "3.5", width: "7", height: "7", rx: "2" } },
    { tag: "rect", attrs: { x: "3.5", y: "13.5", width: "7", height: "7", rx: "2" } },
    { tag: "rect", attrs: { x: "13.5", y: "13.5", width: "7", height: "7", rx: "2" } }
  ],
  timer: [
    { tag: "circle", attrs: { cx: "12", cy: "13", r: "8" } },
    { tag: "path", attrs: { d: "M12 9v4l2.5 1.5M9 2h6" } }
  ],
  flash: [{ tag: "polygon", attrs: { points: "13 2 3 14 12 14 11 22 21 10 12 10 13 2" } }],
  flashOff: [
    {
      tag: "path",
      attrs: {
        d: "M12.4 6.8 13 2l-2.8 3.4M2 2l20 20M18.6 13.4 21 10h-5.6M8.1 8.1 3 14h9l-1 8 5.2-6.3"
      }
    }
  ],
  settings: [
    { tag: "circle", attrs: { cx: "12", cy: "12", r: "3" } },
    {
      tag: "path",
      attrs: {
        d: "M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v.1a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"
      }
    }
  ],
  switchCam: [
    { tag: "path", attrs: { d: "M21 12a9 9 0 0 0-9-9 9.7 9.7 0 0 0-6.7 2.7L3 8" } },
    { tag: "path", attrs: { d: "M3 3v5h5" } },
    { tag: "path", attrs: { d: "M3 12a9 9 0 0 0 9 9 9.7 9.7 0 0 0 6.7-2.7L21 16" } },
    { tag: "path", attrs: { d: "M16 16h5v5" } }
  ],
  gallery: [
    { tag: "rect", attrs: { x: "3", y: "3", width: "18", height: "18", rx: "4" } },
    { tag: "circle", attrs: { cx: "8.5", cy: "8.5", r: "1.5" } },
    { tag: "polyline", attrs: { points: "21 15 16 10 5 21" } }
  ],
  manual: [
    { tag: "circle", attrs: { cx: "12", cy: "12", r: "8" } },
    { tag: "circle", attrs: { cx: "12", cy: "12", r: "2.7", fill: "currentColor", stroke: "none" } }
  ],
  sparkle: [
    {
      tag: "path",
      attrs: {
        d: "M12 2.8 C12.55 8.1 15.9 11.45 21.2 12 C15.9 12.55 12.55 15.9 12 21.2 C11.45 15.9 8.1 12.55 2.8 12 C8.1 11.45 11.45 8.1 12 2.8 Z"
      }
    }
  ],
  burst: [
    { tag: "rect", attrs: { x: "3.5", y: "7.5", width: "13", height: "13", rx: "2.5" } },
    {
      tag: "path",
      attrs: {
        d: "M7.5 7.5V6A2.5 2.5 0 0 1 10 3.5h8A2.5 2.5 0 0 1 20.5 6v8a2.5 2.5 0 0 1-2.5 2.5h-1.5"
      }
    }
  ],
  opacity: [
    { tag: "circle", attrs: { cx: "12", cy: "12", r: "8.5" } },
    {
      tag: "path",
      attrs: { d: "M12 3.5a8.5 8.5 0 0 1 0 17z", fill: "currentColor", stroke: "none" }
    }
  ],
  back: [{ tag: "path", attrs: { d: "M15 6l-6 6 6 6" } }],
  undo: [
    { tag: "path", attrs: { d: "M9 14L4 9l5-5" } },
    { tag: "path", attrs: { d: "M20 20v-7a4 4 0 0 0-4-4H4" } }
  ],
  reset: [
    { tag: "path", attrs: { d: "M3 12a9 9 0 1 0 3-6.7L3 8" } },
    { tag: "path", attrs: { d: "M3 3v5h5" } }
  ],
  flip: [
    { tag: "path", attrs: { d: "M12 4v16" } },
    { tag: "path", attrs: { d: "M8 8l-4 4 4 4" } },
    { tag: "path", attrs: { d: "M16 8l4 4-4 4" } }
  ],
  qr: [
    { tag: "rect", attrs: { x: "3.5", y: "3.5", width: "6.5", height: "6.5", rx: "1" } },
    { tag: "rect", attrs: { x: "14", y: "3.5", width: "6.5", height: "6.5", rx: "1" } },
    { tag: "rect", attrs: { x: "3.5", y: "14", width: "6.5", height: "6.5", rx: "1" } },
    { tag: "path", attrs: { d: "M14 14h2.5v2.5H14zM18.5 14h2v2M14 18.5h2v2M18 18h2.5v2.5" } }
  ],
  link: [
    { tag: "path", attrs: { d: "M10 13a5 5 0 0 0 7.1 0l2.1-2.1a5 5 0 0 0-7.1-7.1L10.8 5" } },
    { tag: "path", attrs: { d: "M14 11a5 5 0 0 0-7.1 0l-2.1 2.1a5 5 0 0 0 7.1 7.1L13.2 19" } }
  ],
  star: [
    {
      tag: "path",
      attrs: {
        d: "M12 3.2l2.65 5.36 5.92.86-4.28 4.18 1.01 5.9L12 16.72 6.7 19.5l1.01-5.9-4.28-4.18 5.92-.86L12 3.2z"
      }
    }
  ],
  mapPin: [
    {
      tag: "path",
      attrs: { d: "M12 21s-6-5.2-6-10.2a6 6 0 1 1 12 0C18 15.8 12 21 12 21z" }
    },
    { tag: "circle", attrs: { cx: "12", cy: "10.5", r: "2.2" } }
  ],
  tiltAngle: [
    { tag: "path", attrs: { d: "M5 18h14" } },
    { tag: "path", attrs: { d: "M7 18L16 6" } },
    { tag: "path", attrs: { d: "M12.5 18a5.5 5.5 0 0 0-2.1-4.3" } }
  ],
  moreHorizontal: [
    {
      tag: "circle",
      attrs: { cx: "5.5", cy: "12", r: "1.45", fill: "currentColor", stroke: "none" }
    },
    {
      tag: "circle",
      attrs: { cx: "12", cy: "12", r: "1.45", fill: "currentColor", stroke: "none" }
    },
    {
      tag: "circle",
      attrs: { cx: "18.5", cy: "12", r: "1.45", fill: "currentColor", stroke: "none" }
    }
  ],
  eye: [
    {
      tag: "path",
      attrs: { d: "M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" }
    },
    { tag: "circle", attrs: { cx: "12", cy: "12", r: "2.8" } }
  ],
  eyeOff: [
    { tag: "path", attrs: { d: "M3 3l18 18" } },
    {
      tag: "path",
      attrs: { d: "M10.6 5.7A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a15.3 15.3 0 0 1-3.3 4" }
    },
    {
      tag: "path",
      attrs: { d: "M6.2 7.8C3.8 9.6 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.5 0 2.9-.4 4.1-1" }
    }
  ],
  info: [
    { tag: "circle", attrs: { cx: "12", cy: "12", r: "9" } },
    { tag: "path", attrs: { d: "M12 11v5" } },
    {
      tag: "circle",
      attrs: { cx: "12", cy: "7.8", r: "0.75", fill: "currentColor", stroke: "none" }
    }
  ],
  share: [
    { tag: "path", attrs: { d: "M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" } },
    { tag: "polyline", attrs: { points: "16 6 12 2 8 6" } },
    { tag: "line", attrs: { x1: "12", y1: "2", x2: "12", y2: "15" } }
  ]
};

/**
 * @typedef {"shield" | "check" | "x" | "next" | "arrowRight" | "camera" | "download" | "upload" | "plus" | "heart" | "layers" | "moreVertical" | "moreHorizontal" | "pencil" | "trash" | "skeletonNodes" | "gridCatalog" | "timer" | "flash" | "flashOff" | "settings" | "switchCam" | "gallery" | "manual" | "sparkle" | "burst" | "opacity" | "back" | "undo" | "reset" | "flip" | "qr" | "link" | "star" | "mapPin" | "tiltAngle" | "eye" | "eyeOff" | "info" | "share"} UiIconName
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
