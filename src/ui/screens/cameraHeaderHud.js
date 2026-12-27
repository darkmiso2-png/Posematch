import { resolvePoseTrackingBadge } from "../../core/trackingModeLogic.js";
import { createUiIcon } from "../uiIcons.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * @template {keyof SVGElementTagNameMap} K
 * @param {K} tag
 * @param {Record<string, string>} [attrs]
 * @returns {SVGElementTagNameMap[K]}
 */
function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/**
 * Монтирует чистую 3-элементную шапку `⊞ | Clear Glass #hud-pill | •••` и парящую подсказку.
 */
export function mountCameraHeader() {
  const header = document.createElement("div");
  header.className = "cam-top";

  const barRow = document.createElement("div");
  barRow.className = "cam-bar-row";

  const leftSlot = document.createElement("div");
  leftSlot.className = "cam-left-slot cam-dimmable";
  const btnHub = document.createElement("button");
  btnHub.type = "button";
  btnHub.id = "cam-btn-hub";
  btnHub.className = "cam-catalog-btn clear-glass";
  btnHub.setAttribute("aria-label", "Позы");
  btnHub.title = "Позы";
  btnHub.appendChild(createUiIcon("gridCatalog", 18, 1.9));
  leftSlot.appendChild(btnHub);

  const hudPill = document.createElement("button");
  hudPill.type = "button";
  hudPill.id = "hud-pill";
  hudPill.className = "hud-pill clear-glass is-optical is-hidden";
  hudPill.tabIndex = -1;
  hudPill.setAttribute("aria-hidden", "true");
  hudPill.setAttribute("aria-live", "polite");
  hudPill.setAttribute("aria-label", "Точность совпадения позы");

  const ringWrap = document.createElement("div");
  ringWrap.className = "hud-ring";
  const ringSvg = svgEl("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
  const bgCircle = svgEl("circle", { class: "bg", cx: "12", cy: "12", r: "9.5" });
  const fgCircle = svgEl("circle", {
    id: "hud-ring-fg",
    class: "fg",
    cx: "12",
    cy: "12",
    r: "9.5",
    transform: "rotate(-90 12 12)"
  });
  const tickGroup = svgEl("g", { id: "hud-tick", class: "hud-tick" });
  const tickBg = svgEl("line", {
    stroke: "#0E1014",
    "stroke-width": "3.8",
    "stroke-linecap": "round"
  });
  const tickFg = svgEl("line", {
    stroke: "#FFFFFF",
    "stroke-width": "1.9",
    "stroke-linecap": "round"
  });
  tickGroup.append(tickBg, tickFg);
  ringSvg.append(bgCircle, fgCircle, tickGroup);
  ringWrap.appendChild(ringSvg);

  const hudScore = document.createElement("span");
  hudScore.id = "hud-score";
  hudScore.className = "hud-pct tabnum";
  const hudStatusLabel = document.createElement("span");
  hudStatusLabel.id = "hud-status-label";
  hudStatusLabel.className = "hud-status-lbl";
  const hudChevron = document.createElement("span");
  hudChevron.className = "hud-chevron";
  hudChevron.setAttribute("aria-hidden", "true");
  hudChevron.textContent = "›";
  hudPill.append(ringWrap, hudScore, hudStatusLabel, hudChevron);

  const moreWrap = document.createElement("div");
  moreWrap.className = "cam-more-wrap cam-dimmable";

  const btnMore = document.createElement("button");
  btnMore.type = "button";
  btnMore.id = "btn-cam-more";
  btnMore.className = "cam-more-btn clear-glass";
  btnMore.setAttribute("aria-label", "Параметры камеры");
  btnMore.setAttribute("aria-expanded", "false");
  btnMore.setAttribute("aria-controls", "cam-more-menu");
  btnMore.title = "Параметры камеры";
  btnMore.appendChild(createUiIcon("moreHorizontal", 18, 2));

  const moreDot = document.createElement("span");
  moreDot.id = "cam-more-dot";
  moreDot.className = "cam-more-dot";
  moreDot.setAttribute("aria-hidden", "true");
  btnMore.appendChild(moreDot);

  const moreMenu = document.createElement("div");
  moreMenu.id = "cam-more-menu";
  moreMenu.className = "cam-more-menu glass glass--strong opal";
  moreMenu.setAttribute("role", "menu");
  moreMenu.setAttribute("aria-label", "Параметры камеры");
  moreMenu.hidden = true;

  const btnTimer = document.createElement("button");
  btnTimer.type = "button";
  btnTimer.id = "btn-cam-timer";
  btnTimer.className = "cap-btn cam-more-item tabnum";
  btnTimer.setAttribute("role", "menuitem");
  btnTimer.title = "Таймер";
  const timerIc = document.createElement("span");
  timerIc.className = "cap-ic";
  timerIc.appendChild(createUiIcon("timer", 15, 1.9));
  const timerName = document.createElement("span");
  timerName.className = "cam-more-item-name";
  timerName.textContent = "Таймер";
  const timerLbl = document.createElement("span");
  timerLbl.className = "cap-lbl cam-more-item-val";
  btnTimer.append(timerIc, timerName, timerLbl);

  const btnFlash = document.createElement("button");
  btnFlash.type = "button";
  btnFlash.id = "btn-cam-flash";
  btnFlash.className = "cap-btn cam-more-item";
  btnFlash.setAttribute("role", "menuitem");
  btnFlash.title = "Вспышка";
  const flashIc = document.createElement("span");
  flashIc.className = "cap-ic";
  flashIc.appendChild(createUiIcon("flashOff", 15, 1.9));
  const flashName = document.createElement("span");
  flashName.className = "cam-more-item-name";
  flashName.textContent = "Вспышка";
  const flashLbl = document.createElement("span");
  flashLbl.className = "cap-lbl cam-more-item-val";
  btnFlash.append(flashIc, flashName, flashLbl);

  const btnSettings = document.createElement("button");
  btnSettings.type = "button";
  btnSettings.id = "btn-cam-settings";
  btnSettings.className = "cap-btn cam-more-item is-steady";
  btnSettings.setAttribute("role", "menuitem");
  btnSettings.setAttribute("aria-label", "Настройки");
  btnSettings.title = "Настройки";
  const setIc = document.createElement("span");
  setIc.className = "cap-ic";
  setIc.appendChild(createUiIcon("settings", 15, 1.9));
  const setName = document.createElement("span");
  setName.className = "cam-more-item-name";
  setName.textContent = "Настройки";
  btnSettings.append(setIc, setName);

  moreMenu.append(btnTimer, btnFlash, btnSettings);
  moreWrap.append(btnMore, moreMenu);
  barRow.append(leftSlot, hudPill, moreWrap);

  const activeFlagsEl = document.createElement("button");
  activeFlagsEl.type = "button";
  activeFlagsEl.id = "cam-active-flags";
  activeFlagsEl.className = "cam-active-flags cam-dimmable";
  activeFlagsEl.hidden = true;
  activeFlagsEl.setAttribute("aria-label", "Активные параметры камеры");

  const hintStack = document.createElement("div");
  hintStack.className = "cam-hint-stack";
  const silLabel = resolvePoseTrackingBadge({ trackingMode: "silhouette" }, "RU").cameraPillLabel;
  const silhouettePill = document.createElement("button");
  silhouettePill.type = "button";
  silhouettePill.id = "cam-silhouette-pill";
  silhouettePill.className = "cam-silhouette-pill clear-glass";
  silhouettePill.hidden = true;
  silhouettePill.tabIndex = -1;
  silhouettePill.setAttribute("aria-hidden", "true");
  silhouettePill.setAttribute("aria-pressed", "false");
  silhouettePill.setAttribute("aria-label", `${silLabel} — нажми для подсказки Пози`);
  const silIc = document.createElement("span");
  silIc.className = "cam-silhouette-pill-ic";
  silIc.setAttribute("aria-hidden", "true");
  silIc.appendChild(createUiIcon("timer", 13, 2));
  const silText = document.createElement("span");
  silText.className = "cam-silhouette-pill-text";
  silText.textContent = silLabel;
  silhouettePill.append(silIc, silText);

  const hudHint = document.createElement("div");
  hudHint.id = "hud-hint";
  hudHint.className = "cam-hint is-hidden";
  hudHint.setAttribute("aria-live", "polite");
  const parkMuted = document.createElement("button");
  parkMuted.type = "button";
  parkMuted.id = "cam-park-muted";
  parkMuted.className = "cam-park-muted";
  parkMuted.tabIndex = -1;
  parkMuted.setAttribute("aria-hidden", "true");
  parkMuted.textContent = "Сигналы наведения выключены";
  parkMuted.setAttribute("aria-label", "Сигналы наведения выключены — нажми, чтобы включить");
  hintStack.append(silhouettePill, hudHint, parkMuted);

  header.append(barRow, activeFlagsEl, hintStack);
  return {
    header,
    hintStack,
    btnHub,
    hudPill,
    fgCircle,
    tickGroup,
    tickBg,
    tickFg,
    hudScore,
    hudStatusLabel,
    moreWrap,
    btnMore,
    moreDot,
    moreMenu,
    activeFlagsEl,
    btnTimer,
    timerLbl,
    btnFlash,
    flashIc,
    flashLbl,
    btnSettings,
    hudHint,
    parkMuted,
    silhouettePill
  };
}
