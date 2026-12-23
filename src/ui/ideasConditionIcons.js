import { createUiIcon } from "./uiIcons.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/** @type {Readonly<Record<string, string>>} */
const CONDITION_ICON_PATHS = {
  home: "M4 11l8-6.5L20 11v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z",
  building:
    "M5 20V5.5A1.5 1.5 0 0 1 6.5 4h7A1.5 1.5 0 0 1 15 5.5V20M15 10h3.5A1.5 1.5 0 0 1 20 11.5V20M3 20h18",
  sunContrast:
    "M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  handOpen:
    "M8 12V6.5a1.2 1.2 0 0 1 2.4 0V11M10.4 11V5.5a1.2 1.2 0 0 1 2.4 0V11M12.8 11V6.5a1.2 1.2 0 0 1 2.4 0V12M15.2 12V9a1.2 1.2 0 0 1 2.4 0v5.5a5.5 5.5 0 0 1-5.5 5.5h-1a5 5 0 0 1-4.6-3.1L5.2 13a1.3 1.3 0 0 1 2.1-1.5L8 12",
  chair: "M7 4v9h10V4M7 13v7M17 13v7M7 17h10",
  mirror:
    "M7 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 9l4-2.5M9 13l6-3.8",
  wallFrame: "M4 5h16v14H4zM4 11h16M11 5v6M15 11v8",
  usersDuo:
    "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16.5 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM4 19a5 5 0 0 1 10 0M14 19a4 4 0 0 1 6.5-3.1",
  wideLens:
    "M3.5 9.5C7 6.5 17 6.5 20.5 9.5M3.5 14.5C7 17.5 17 17.5 20.5 14.5M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  angleUp: "M12 18V6M7 11l5-5 5 5",
  angleDown: "M12 6v12M7 13l5 5 5-5",
  backTurn:
    "M12 6a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6.5 19c.7-3.4 2.7-5 5.5-5s4.8 1.6 5.5 5M18.5 7.5l2 2-2 2",
  portraitFrame:
    "M5 6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM12 11a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6zM8 17c.8-2.2 2.2-3.2 4-3.2s3.2 1 4 3.2",
  warmUp: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 8.2v4.3M12 15.8h.01"
};

/**
 * Создаёт монохромную SVG-иконку условия съёмки (24x24, без innerHTML).
 * Иконки flash, burst и opacity делегируются в createUiIcon.
 * @param {string} iconName
 * @param {number} [size]
 * @returns {SVGSVGElement}
 */
export function createConditionIcon(iconName, size = 12) {
  if (iconName === "flash" || iconName === "burst" || iconName === "opacity") {
    return createUiIcon(iconName, size, 1.9);
  }

  const svg = /** @type {SVGSVGElement} */ (document.createElementNS(SVG_NS, "svg"));
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  if (Object.prototype.hasOwnProperty.call(CONDITION_ICON_PATHS, iconName)) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", CONDITION_ICON_PATHS[iconName]);
    svg.appendChild(path);
  }
  return svg;
}
