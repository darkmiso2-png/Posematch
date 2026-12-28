import { playMentorTip } from "../../services/audioFxBasket2.js";
import { Haptics } from "../../services/hapticsService.js";
import { createSquircleMascot } from "../squircleMascot.js";

/** @type {Readonly<Record<string, string>>} */
export const STYLE_MENTOR_TIPS = Object.freeze({
  skeleton: "Скелет — точные линии плеч, рук и ног для максимального процента.",
  ghost: "Призрак — мягкий силуэт позы, с ним проще всего совместить фигуру.",
  photo: "Фото — полупрозрачный референс поверх кадра, виден взгляд и осанка.",
  outline: "Контур — лёгкий обрис силуэта без лишних линий внутри кадра.",
  oval: "Овал — ловит поворот головы, наклон и направление взгляда.",
  axes: "Оси — точные линии глаз и подбородка для журнальных портретов."
});

export const ADJUST_MENTOR_PRIMARY =
  "Силуэт можно двигать и сжимать прямо на экране — а здесь точнее настроить или отразить.";
export const ADJUST_MENTOR_ALT =
  "«Отразить» развернёт саму позу, а «Метка на полу» запомнит, где стоять в кадре.";

export const THRESHOLD_MENTOR_TIP =
  "85% — золотая середина. Сделай 75%, если хочется проще, или 90% для точного повтора.";

/**
 * Возвращает тёплую реплику Пози для панели «Режим съёмки» (без средних точек).
 * @param {import("../../core/types.js").CaptureMode} mode
 * @param {number} autoThreshold
 * @param {boolean} isSilhouette
 * @param {boolean} [isFriend]
 * @returns {string}
 */
export function resolveModeMentorTip(mode, autoThreshold, isSilhouette, isFriend = false) {
  if (isFriend) {
    return "Режим «Друг»: автозатвор выключен — направляй модель и снимай вручную или серией из 3 кадров.";
  }
  if (isSilhouette) {
    if (mode === "burst") {
      return "Силуэт работает по контуру без голоса и автозатвора — 3 кадра снимутся по кнопке или таймеру 5с.";
    }
    return "Силуэт работает по контуру без голоса и автозатвора — нажми затвор или включи таймер 5с.";
  }
  if (mode === "burst") {
    return "3 кадра подряд — Пози сам выберет самый чёткий, без моргания.";
  }
  if (mode === "auto") {
    return `Автозатвор снимет сам через 0,8 с, когда попадёшь в ${autoThreshold}%.`;
  }
  return "Ручной режим: нажимай затвор или используй таймер в удобный момент.";
}

/**
 * Единая кликабельная строка Пози-наставника внутри дока Камеры («Вид» / «Режим»).
 * Играет `playMentorTip(true)` + подмигивает (`wink`) при тапе и вызывает `mascot.destroy()` в `cleanup()`.
 * @param {{
 *   initialText?: string,
 *   ariaLabel?: string,
 *   onTap?: () => void
 * }} [options]
 */
export function createCameraDockMentor(options = {}) {
  const bar = document.createElement("button");
  bar.type = "button";
  bar.className = "dock-mentor-bar";
  bar.setAttribute("aria-label", options.ariaLabel || "Совет Пози");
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
