import { createUiIcon } from "../uiIcons.js";

/** @type {readonly { key: import("../../core/types.js").CaptureMode, label: string, icon: import("../uiIcons.js").UiIconName }[]} */
export const MODE_OPTIONS = [
  { key: "manual", label: "Ручной", icon: "manual" },
  { key: "auto", label: "Авто", icon: "sparkle" },
  { key: "burst", label: "3 кадра", icon: "burst" }
];

const THRESH_TICKS = [70, 75, 80, 85, 90, 95];

/** Классы интерактивных контролов Камеры, исключённые из Focus Mode, свайпа и подгонки оверлея. */
const CAMERA_CONTROL_CLASSES = Object.freeze(
  "cam-top cam-bottom morph-dock-wrap cam-queue-pill-wrap cam-denied-overlay cam-nopose-stage cam-nopose-card cam-spot-anchor cam-anchor-btn cam-series-row cam-burst-pill cam-pozy-pill cam-pitch-perm-wrap cam-hud-whisper cam-pitch-tag cam-park-muted hud-pill dock-mentor-bar".split(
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

/** @template {keyof HTMLElementTagNameMap} K @param {K} tag @param {string} [cls] @param {string} [text] @returns {HTMLElementTagNameMap[K]} */
function mkEl(tag, cls = "", text = "") {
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
  const threshTitleWrap = mkEl("span", "thresh-title-wrap");
  const threshLabel = mkEl("span", "thresh-label", "Порог автозатвора");
  const infoBtn = /** @type {HTMLButtonElement} */ (mkEl("button", "dock-info-btn", "i"));
  infoBtn.type = "button";
  infoBtn.id = "btn-dock-thresh-info";
  infoBtn.setAttribute("aria-label", "Что такое порог автозатвора");
  infoBtn.setAttribute("aria-expanded", "false");
  threshTitleWrap.append(threshLabel, infoBtn);
  const threshVal = mkEl("span", "ctl-val tabnum");
  threshVal.id = "dock-threshold-value";
  threshHead.append(threshTitleWrap, threshVal);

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
  return { threshShell, threshVal, rangeFill, slider, tickEls, infoBtn };
}

/** Собирает шапку дока «Режим съёмки» с кнопкой `Убрать позу` (`#btn-clear-pose`) и `×`. */
export function buildModeDockHeader() {
  const head = mkEl("div", "morph-head");
  const title = mkEl("span", "morph-title", "Режим съёмки");
  const actions = mkEl("div", "morph-head-actions");
  const clearBtn = /** @type {HTMLButtonElement} */ (
    mkEl("button", "ov-clear-pose-btn ov-clear-pose-btn--head", "Убрать позу")
  );
  clearBtn.type = "button";
  clearBtn.id = "btn-clear-pose";
  const closeBtn = /** @type {HTMLButtonElement} */ (mkEl("button", "morph-close"));
  closeBtn.type = "button";
  closeBtn.id = "btn-morph-close";
  closeBtn.setAttribute("aria-label", "Свернуть");
  closeBtn.appendChild(createUiIcon("x", 15, 2));
  actions.append(clearBtn, closeBtn);
  head.append(title, actions);
  return { head, clearBtn, closeBtn };
}

/** @type {readonly { key: import("../../core/types.js").OverlayStyle, label: string }[]} */
export const SKELETON_STYLE_OPTIONS = [
  { key: "skeleton", label: "Скелет" },
  { key: "ghost", label: "Призрак" },
  { key: "photo", label: "Фото" },
  { key: "outline", label: "Контур" }
];

/** @type {readonly { key: "oval" | "axes" | "photo", label: string }[]} */
export const FACE_STYLE_OPTIONS = [
  { key: "oval", label: "Овал" },
  { key: "axes", label: "Оси" },
  { key: "photo", label: "Фото" }
];

/** @type {readonly { key: "ghost" | "photo", label: string }[]} */
export const SILHOUETTE_STYLE_OPTIONS = [
  { key: "ghost", label: "Призрак" },
  { key: "photo", label: "Фото" }
];

/** Собирает шапку дока «Вид» с вкладками `Стиль | Подгонка` и кнопкой `×`. */
export function buildViewDockHeader() {
  const head = mkEl("div", "morph-head");
  const tabTrack = mkEl("div", "seg-track seg-track--2");
  tabTrack.setAttribute("role", "tablist");
  tabTrack.setAttribute("aria-label", "Вкладки вида");
  tabTrack.style.setProperty("--seg-count", "2");
  tabTrack.style.setProperty("--seg-index", "0");
  const tabThumb = mkEl("span", "seg-sliding-thumb");
  tabThumb.setAttribute("aria-hidden", "true");

  const styleTabBtn = /** @type {HTMLButtonElement} */ (
    mkEl("button", "seg-item seg-item--sub is-active", "Стиль")
  );
  styleTabBtn.type = "button";
  styleTabBtn.id = "btn-view-tab-style";
  styleTabBtn.setAttribute("role", "tab");
  styleTabBtn.setAttribute("aria-selected", "true");

  const adjustTabBtn = /** @type {HTMLButtonElement} */ (
    mkEl("button", "seg-item seg-item--sub", "Подгонка")
  );
  adjustTabBtn.type = "button";
  adjustTabBtn.id = "btn-view-tab-adjust";
  adjustTabBtn.setAttribute("role", "tab");
  adjustTabBtn.setAttribute("aria-selected", "false");

  tabTrack.append(tabThumb, styleTabBtn, adjustTabBtn);

  const closeBtn = /** @type {HTMLButtonElement} */ (mkEl("button", "morph-close"));
  closeBtn.type = "button";
  closeBtn.id = "btn-morph-view-close";
  closeBtn.setAttribute("aria-label", "Свернуть");
  closeBtn.appendChild(createUiIcon("x", 15, 2));
  head.append(tabTrack, closeBtn);
  return { head, tabTrack, styleTabBtn, adjustTabBtn, closeBtn };
}
