import { markI18n } from "../i18nDom.js";
import { createUiIcon } from "../uiIcons.js";

/** @type {readonly { key: import("../../core/types.js").CaptureMode, label: string, i18nKey: string, icon: import("../uiIcons.js").UiIconName }[]} */
export const MODE_OPTIONS = [
  { key: "manual", label: "Ручной", i18nKey: "cam.dock.manual", icon: "manual" },
  { key: "auto", label: "Авто", i18nKey: "common.auto", icon: "sparkle" },
  { key: "burst", label: "3 кадра", i18nKey: "cam.dock.burst3", icon: "burst" }
];

const THRESH_TICKS = [70, 75, 80, 85, 90, 95];

/** Классы интерактивных контролов Камеры, исключённые из Focus Mode, свайпа и подгонки оверлея. */
const CAMERA_CONTROL_CLASSES = Object.freeze(
  "cam-top cam-bottom morph-dock-wrap cam-queue-pill-wrap cam-denied-overlay cam-freepose-wrap cam-freepose-bar cam-spot-anchor cam-spot-whisper cam-anchor-btn cam-series-row cam-burst-pill cam-pozy-pill cam-pitch-perm-wrap cam-hud-whisper cam-pitch-tag cam-lens-rail cam-lens-btn cam-park-muted hud-pill dock-mentor-bar cam-pip-card cam-more-wrap cam-more-menu cam-active-flags".split(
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
  const threshLabel = markI18n(mkEl("span", "thresh-label"), "set.threshold");
  const infoBtn = /** @type {HTMLButtonElement} */ (mkEl("button", "dock-info-btn", "i"));
  infoBtn.type = "button";
  infoBtn.id = "btn-dock-thresh-info";
  markI18n(infoBtn, "cam.dock.thrHelp", "aria");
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
  markI18n(slider, "set.threshold", "aria");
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

/** Собирает шапку дока «Режим съёмки» (кнопка «Убрать позу» перенесена в док «Вид»). */
export function buildModeDockHeader() {
  const head = mkEl("div", "morph-head");
  const title = markI18n(mkEl("span", "morph-title"), "cam.dock.modeTitle");
  const actions = mkEl("div", "morph-head-actions");
  const closeBtn = /** @type {HTMLButtonElement} */ (mkEl("button", "morph-close"));
  closeBtn.type = "button";
  closeBtn.id = "btn-morph-close";
  markI18n(closeBtn, "cam.dock.collapse", "aria");
  closeBtn.appendChild(createUiIcon("x", 15, 2));
  actions.append(closeBtn);
  head.append(title, actions);
  return { head, closeBtn };
}

/** @type {readonly { key: import("../../core/types.js").OverlayStyle, label: string, i18nKey: string }[]} */
export const SKELETON_STYLE_OPTIONS = [
  { key: "skeleton", label: "Скелет", i18nKey: "cam.dock.skeleton" },
  { key: "outline", label: "Контур", i18nKey: "cam.dock.outline" },
  { key: "ghost", label: "Призрак", i18nKey: "cam.dock.ghost" },
  { key: "photo", label: "Фото", i18nKey: "cam.dock.photo" }
];

/** @type {readonly { key: "oval" | "axes" | "photo", label: string, i18nKey: string }[]} */
export const FACE_STYLE_OPTIONS = [
  { key: "oval", label: "Овал", i18nKey: "cam.dock.oval" },
  { key: "axes", label: "Оси", i18nKey: "cam.dock.axes" },
  { key: "photo", label: "Фото", i18nKey: "cam.dock.photo" }
];

/** @type {readonly { key: "ghost" | "photo", label: string, i18nKey: string }[]} */
export const SILHOUETTE_STYLE_OPTIONS = [
  { key: "ghost", label: "Призрак", i18nKey: "cam.dock.ghost" },
  { key: "photo", label: "Фото", i18nKey: "cam.dock.photo" }
];

/** Собирает шапку дока «Вид» с вкладками `Стиль | Подгонка` и кнопкой `×`. */
export function buildViewDockHeader() {
  const head = mkEl("div", "morph-head");
  const tabTrack = mkEl("div", "seg-track seg-track--2");
  tabTrack.setAttribute("role", "tablist");
  markI18n(tabTrack, "cam.dock.viewTabs", "aria");
  tabTrack.style.setProperty("--seg-count", "2");
  tabTrack.style.setProperty("--seg-index", "0");
  const tabThumb = mkEl("span", "seg-sliding-thumb");
  tabThumb.setAttribute("aria-hidden", "true");

  const styleTabBtn = /** @type {HTMLButtonElement} */ (
    markI18n(mkEl("button", "seg-item seg-item--sub is-active"), "cam.dock.style")
  );
  styleTabBtn.type = "button";
  styleTabBtn.id = "btn-view-tab-style";
  styleTabBtn.setAttribute("role", "tab");
  styleTabBtn.setAttribute("aria-selected", "true");

  const adjustTabBtn = /** @type {HTMLButtonElement} */ (
    markI18n(mkEl("button", "seg-item seg-item--sub"), "cam.dock.adjust")
  );
  adjustTabBtn.type = "button";
  adjustTabBtn.id = "btn-view-tab-adjust";
  adjustTabBtn.setAttribute("role", "tab");
  adjustTabBtn.setAttribute("aria-selected", "false");

  tabTrack.append(tabThumb, styleTabBtn, adjustTabBtn);

  const closeBtn = /** @type {HTMLButtonElement} */ (mkEl("button", "morph-close"));
  closeBtn.type = "button";
  closeBtn.id = "btn-morph-view-close";
  markI18n(closeBtn, "cam.dock.collapse", "aria");
  closeBtn.appendChild(createUiIcon("x", 15, 2));
  head.append(tabTrack, closeBtn);
  return { head, tabTrack, styleTabBtn, adjustTabBtn, closeBtn };
}

/** Собирает строку ползунка прозрачности с кнопкой-глазиком `#btn-cam-eye` (`0% <-> opacity`). */
export function buildViewDockOpacityRow() {
  const ctlRow = mkEl("div", "dock-slider-inline");
  const eyeBtn = /** @type {HTMLButtonElement} */ (mkEl("button", "cam-eye-btn"));
  eyeBtn.type = "button";
  eyeBtn.id = "btn-cam-eye";
  markI18n(eyeBtn, "cam.dock.togglePose", "aria");
  eyeBtn.setAttribute("aria-pressed", "true");
  eyeBtn.appendChild(createUiIcon("eye", 15, 1.9));

  const sliderLabel = markI18n(mkEl("span", "dock-slider-label"), "cam.dock.opacity");
  const rangeWrap = mkEl("div", "set-range-wrap");
  const rangeTrack = mkEl("div", "set-range-track");
  const rangeFill = mkEl("div", "set-range-fill");
  rangeTrack.appendChild(rangeFill);

  const opacitySlider = mkEl("input", "set-range-input");
  opacitySlider.id = "dock-opacity-slider";
  opacitySlider.type = "range";
  opacitySlider.min = "0";
  opacitySlider.max = "100";
  opacitySlider.step = "1";
  markI18n(opacitySlider, "cam.dock.opacityAria", "aria");
  rangeWrap.append(rangeTrack, opacitySlider);

  const opacityVal = mkEl("span", "ctl-val tabnum");
  opacityVal.id = "dock-opacity-value";
  ctlRow.append(eyeBtn, sliderLabel, rangeWrap, opacityVal);
  return { ctlRow, eyeBtn, rangeFill, opacitySlider, opacityVal };
}

/** Собирает utility-ряд дока «Вид»: независимый тумблер «Образец в углу» (`#sw-cam-ref`) и `#btn-clear-pose`. */
export function buildViewDockUtilityRow() {
  const utilityRow = mkEl("div", "cam-dock-utility-row");
  const refToggleBtn = /** @type {HTMLButtonElement} */ (mkEl("button", "cam-dock-ref-pair"));
  refToggleBtn.type = "button";
  refToggleBtn.id = "sw-cam-ref";
  refToggleBtn.setAttribute("role", "switch");
  refToggleBtn.setAttribute("aria-checked", "false");
  const refSw = mkEl("span", "switch");
  refSw.setAttribute("aria-hidden", "true");
  const refLbl = markI18n(mkEl("span", "cam-dock-toggle-title"), "cam.dock.refPip");
  refToggleBtn.append(refSw, refLbl);

  const clearPoseBtn = /** @type {HTMLButtonElement} */ (
    markI18n(mkEl("button", "ov-clear-pose-btn"), "cam.dock.clearPose")
  );
  clearPoseBtn.type = "button";
  clearPoseBtn.id = "btn-clear-pose";

  utilityRow.append(refToggleBtn, clearPoseBtn);
  return { utilityRow, refToggleBtn, refSw, clearPoseBtn };
}
