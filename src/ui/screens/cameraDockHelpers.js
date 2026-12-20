/** @type {readonly { key: import("../../core/types.js").CaptureMode, label: string, icon: import("../uiIcons.js").UiIconName }[]} */
export const MODE_OPTIONS = [
  { key: "manual", label: "Ручной", icon: "manual" },
  { key: "auto", label: "Авто", icon: "sparkle" },
  { key: "burst", label: "3 кадра", icon: "burst" }
];

const THRESH_TICKS = [70, 75, 80, 85, 90, 95];

/** Классы интерактивных контролов Камеры, исключённые из Focus Mode, свайпа и подгонки оверлея. */
export const CAMERA_CONTROL_CLASSES = Object.freeze(
  "cam-top cam-bottom morph-dock-wrap cam-queue-pill-wrap cam-denied-overlay cam-nopose-stage cam-nopose-card countdown-overlay cam-spot-anchor cam-anchor-btn cam-series-row cam-burst-pill cam-pozy-pill cam-pitch-perm-wrap".split(
    " "
  )
);

/** Безопасный обход предков без опоры на `Element.closest` (совместимость с DOM-моками). @param {EventTarget | null} target @returns {boolean} */
export function isCameraControlTarget(target) {
  let cur = /** @type {any} */ (target);
  while (cur && typeof cur === "object") {
    const tag = String(cur.tagName || "").toUpperCase();
    if (tag === "BUTTON" || tag === "INPUT" || tag === "SELECT" || tag === "A") return true;
    const role = typeof cur.getAttribute === "function" ? cur.getAttribute("role") : null;
    if (role === "button" || role === "slider" || role === "radio" || role === "tab") return true;
    if (CAMERA_CONTROL_CLASSES.some((c) => cur.classList?.contains?.(c))) return true;
    cur = cur.parentElement || null;
  }
  return false;
}

/** @param {import("../../core/types.js").CaptureMode} mode @param {number} autoThreshold @returns {string} */
export function getModeDescription(mode, autoThreshold) {
  if (mode === "manual") return "Снимаешь сам по нажатию на затвор";
  if (mode === "burst") return "3 быстрых кадра одной позы — выберешь лучший";
  return `Снимет сам через 0,8 с при ${autoThreshold}%`;
}

/** @template {keyof HTMLElementTagNameMap} K @param {K} tag @param {string} [cls] @param {string} [text] @returns {HTMLElementTagNameMap[K]} */
export function mkEl(tag, cls = "", text = "") {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}

/** Собирает секцию ползунка порога автозатвора для панели дока «Режим съёмки». */
export function buildDockThresholdSection() {
  const threshShell = mkEl("div", "thresh-shell");
  const threshInner = mkEl("div", "thresh-inner");
  const threshRow = mkEl("div", "thresh-row");
  const threshHead = mkEl("div", "dock-slider-head");
  const threshLabel = mkEl("span", "thresh-label", "Порог автозатвора");
  const threshVal = mkEl("span", "ctl-val tabnum");
  threshVal.id = "dock-threshold-value";
  threshHead.append(threshLabel, threshVal);

  const sliderWrap = mkEl("div", "thresh-slider-wrap");
  const rangeWrap = mkEl("div", "set-range-wrap");
  const rangeTrack = mkEl("div", "set-range-track");
  const rangeFill = mkEl("div", "set-range-fill");
  rangeTrack.appendChild(rangeFill);

  const slider = mkEl("input", "set-range-input");
  slider.id = "dock-threshold-slider";
  slider.type = "range";
  slider.min = "70";
  slider.max = "95";
  slider.step = "5";
  slider.setAttribute("aria-label", "Порог автозатвора");
  rangeWrap.append(rangeTrack, slider);

  const ticksRow = mkEl("div", "thresh-ticks");
  ticksRow.setAttribute("aria-hidden", "true");
  /** @type {Map<number, HTMLElement>} */
  const tickEls = new Map();
  for (const v of THRESH_TICKS) {
    const tick = document.createElement("span");
    tickEls.set(v, tick);
    ticksRow.appendChild(tick);
  }

  sliderWrap.append(rangeWrap, ticksRow);
  threshRow.append(threshHead, sliderWrap);
  threshInner.appendChild(threshRow);
  threshShell.appendChild(threshInner);
  return { threshShell, threshVal, rangeFill, slider, tickEls };
}
