import { t } from "../../core/i18n.js";
import { playMentorTip } from "../../services/audioFxBasket2.js";
import { Haptics } from "../../services/hapticsService.js";
import { markI18n } from "../i18nDom.js";
import { createSquircleMascot } from "../squircleMascot.js";

/** @type {Readonly<Record<string, string>>} */
const STYLE_MENTOR_KEYS = Object.freeze({
  skeleton: "cam.m.skeleton",
  ghost: "cam.m.ghost",
  photo: "cam.m.photo",
  outline: "cam.m.outline",
  oval: "cam.m.oval",
  axes: "cam.m.axes"
});

/**
 * Локализованная подсказка Пози по стилю контура (`RU | EN`).
 * @param {string} styleKey
 * @param {unknown} [lang]
 * @returns {string}
 */
export function getStyleMentorTip(styleKey, lang = "RU") {
  const key = Object.prototype.hasOwnProperty.call(STYLE_MENTOR_KEYS, styleKey)
    ? STYLE_MENTOR_KEYS[styleKey]
    : STYLE_MENTOR_KEYS.ghost;
  return t(key, lang);
}

/**
 * Локализованная подсказка Пози для вкладки «Подгонка» (`RU | EN`).
 * @param {boolean} alt
 * @param {unknown} [lang]
 * @returns {string}
 */
export function getAdjustMentorTip(alt, lang = "RU") {
  return t(alt ? "cam.m.adjustSpot" : "cam.m.adjust", lang);
}

/**
 * Локализованная подсказка Пози по порогу автозатвора (`RU | EN`).
 * @param {unknown} [lang]
 * @returns {string}
 */
export function getThresholdMentorTip(lang = "RU") {
  return t("cam.m.threshold", lang);
}

/**
 * Возвращает тёплую реплику Пози для панели «Режим съёмки» (без средних точек).
 * @param {import("../../core/types.js").CaptureMode} mode
 * @param {number} autoThreshold
 * @param {boolean} isSilhouette
 * @param {boolean} [isFriend]
 * @param {unknown} [lang]
 * @returns {string}
 */
export function resolveModeMentorTip(
  mode,
  autoThreshold,
  isSilhouette,
  isFriend = false,
  lang = "RU"
) {
  if (isFriend) return t("cam.m.friend", lang);
  if (isSilhouette) return t(mode === "burst" ? "cam.m.silBurst" : "cam.m.silManual", lang);
  if (mode === "burst") return t("cam.m.burst", lang);
  if (mode === "auto") return t("cam.m.auto", lang, { thr: autoThreshold });
  return t("cam.m.manual", lang);
}

/**
 * Единая кликабельная строка Пози-наставника внутри дока Камеры («Вид» / «Режим»).
 * Играет `playMentorTip(true)` + подмигивает (`wink`) при тапе и вызывает `mascot.destroy()` в `cleanup()`.
 * @param {{
 *   initialText?: string,
 *   ariaLabel?: string,
 *   ariaKey?: string,
 *   onTap?: () => void
 * }} [options]
 */
export function createCameraDockMentor(options = {}) {
  const bar = document.createElement("button");
  bar.type = "button";
  bar.className = "dock-mentor-bar";
  if (options.ariaKey) markI18n(bar, options.ariaKey, "aria");
  else if (options.ariaLabel) bar.setAttribute("aria-label", options.ariaLabel);
  else markI18n(bar, "cam.m.title", "aria");
  bar.setAttribute("aria-live", "polite");

  const chipWrap = document.createElement("span");
  chipWrap.className = "pozy-squircle--chip";
  chipWrap.setAttribute("aria-hidden", "true");
  const mascot = createSquircleMascot({
    size: "mini",
    interactive: false,
    active: false,
    fixedExpression: "happy"
  });
  chipWrap.appendChild(mascot.el);

  const textEl = document.createElement("span");
  textEl.className = "dock-mentor-text";
  textEl.textContent = options.initialText || "";

  bar.append(chipWrap, textEl);

  /** @type {ReturnType<typeof setTimeout> | null} */
  let winkTimerId = null;

  function clearWinkTimer() {
    if (winkTimerId !== null) {
      clearTimeout(winkTimerId);
      winkTimerId = null;
    }
  }

  function triggerWink() {
    clearWinkTimer();
    mascot.update({ fixedExpression: "wink", active: false });
    winkTimerId = setTimeout(() => {
      winkTimerId = null;
      mascot.update({ fixedExpression: "happy", active: false });
    }, 650);
  }

  bar.addEventListener("click", (e) => {
    e.stopPropagation?.();
    triggerWink();
    playMentorTip(true);
    Haptics.tick();
    options.onTap?.();
  });

  return {
    el: bar,
    textEl,
    /**
     * @param {string} text
     * @param {import("../squircleMascot.js").PozyExpression} [expr]
     */
    setText(text, expr) {
      if (textEl.textContent !== text) textEl.textContent = text;
      if (expr) {
        clearWinkTimer();
        mascot.update({ fixedExpression: expr, active: false });
      }
    },
    triggerWink,
    cleanup() {
      clearWinkTimer();
      mascot.update({ active: false });
      mascot.destroy();
    }
  };
}
