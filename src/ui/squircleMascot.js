import { playKalimbaNote } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { createSquircleSvg, createSvgEl } from "./squircleSvg.js";

const EMOTION_NAMES = /** @type {const} */ (["idle", "happy", "wink", "squint"]);
const EMOTION_LABELS = [
  "Пози в покое — нажми, чтобы сменить эмоцию",
  "Пози улыбается — нажми ещё раз",
  "Пози подмигивает — нажми ещё раз",
  "Пози прищурился — нажми, чтобы вернуться в обычный режим"
];

/**
 * @typedef {"lg" | "sm" | "tab" | "mini"} PozySquircleSize
 * @typedef {"idle" | "happy" | "wink" | "squint" | "puzzled"} PozyExpression
 *
 * @typedef {Object} SquircleOptions
 * @property {PozySquircleSize} [size]
 * @property {boolean} [interactive]
 * @property {boolean} [active]
 * @property {boolean} [enableMicroEmotions]
 * @property {PozyExpression | null} [fixedExpression]
 * @property {boolean | null} [blinkingOverride]
 * @property {boolean} [sleeping]
 * @property {() => void} [onTap]
 */

/**
 * Создаёт нативный DOM-сквиркл Pozy с морганием, микро-эмоциями, сном и оптическими бликами.
 * @param {SquircleOptions} [options]
 */
export function createSquircleMascot(options = {}) {
  const size = options.size || "lg";
  const interactive = options.interactive !== false;
  const enableMicroEmotions = Boolean(options.enableMicroEmotions);

  let active = options.active !== false;
  let sleeping = Boolean(options.sleeping);
  /** @type {PozyExpression | null} */
  let fixedExpression = options.fixedExpression ?? null;
  /** @type {boolean | null} */
  let blinkingOverride = options.blinkingOverride ?? null;
  let emotionIdx = 0;
  let blinking = false;
  /** @type {"wink" | "happy" | null} */
  let microEmotion = null;
  let eyeShiftX = 0;

  /** @type {number | null} */
  let blinkWaitId = null;
  /** @type {number | null} */
  let blinkEndId = null;
  /** @type {number | null} */
  let wakeStartId = null;
  /** @type {number | null} */
  let wakeEndId = null;
  /** @type {number | null} */
  let microWaitId = null;
  /** @type {number | null} */
  let microHoldId = null;
  /** @type {number | null} */
  let glowTimerId = null;

  const root = document.createElement(interactive ? "button" : "div");
  if (interactive) {
    /** @type {HTMLButtonElement} */ (root).type = "button";
    root.setAttribute("aria-label", EMOTION_LABELS[0]);
  } else {
    root.setAttribute("aria-hidden", "true");
  }
  root.className = `pozy-squircle pozy-squircle--${size}${interactive ? "" : " is-static"}`;

  const body = document.createElement("span");
  body.className = "pozy-squircle-body";
  root.appendChild(body);

  const scene = createSquircleSvg(size);
  body.appendChild(scene.svg);

  function getResolvedExpression() {
    const base = fixedExpression ?? EMOTION_NAMES[emotionIdx];
    const isSleep = sleeping && fixedExpression !== "happy";
    if (isSleep) return { expr: /** @type {PozyExpression} */ ("squint"), isSleep: true };
    if (base === "idle" && microEmotion) return { expr: microEmotion, isSleep: false };
    return { expr: base, isSleep: false };
  }

  /** @param {PozyExpression} expr */
  function renderEyes(expr) {
    scene.eyesGroup.replaceChildren();
    const effectiveBlink = blinkingOverride !== null ? blinkingOverride : blinking;
    const isBlink = expr === "idle" && effectiveBlink;
    const leftArc = expr === "happy" || expr === "wink";
    const leftDash = expr === "squint" || expr === "puzzled" || isBlink;
    const rightArc = expr === "happy";
    const rightDash = expr === "squint" || isBlink;

    const addEye = (isArc, isDash, cx, pathD, x1, x2) => {
      if (isArc) {
        scene.eyesGroup.appendChild(
          createSvgEl("path", {
            d: pathD,
            fill: "none",
            stroke: "#FFFFFF",
            "stroke-width": scene.strokeWidth,
            "stroke-linecap": "round",
            "stroke-linejoin": "round"
          })
        );
      } else if (isDash) {
        scene.eyesGroup.appendChild(
          createSvgEl("line", {
            x1,
            y1: 28.1,
            x2,
            y2: 28.1,
            stroke: "#FFFFFF",
            "stroke-width": scene.strokeWidth,
            "stroke-linecap": "round"
          })
        );
      } else {
        scene.eyesGroup.appendChild(
          createSvgEl("circle", { cx, cy: 28.1, r: 2.65, fill: "#FFFFFF" })
        );
      }
    };

    addEye(leftArc, leftDash, 22.6, "M19.4 29.5 Q22.6 24.8 25.8 29.5", 19.6, 25.6);
    addEye(rightArc, rightDash, 33.4, "M30.2 29.5 Q33.4 24.8 36.6 29.5", 30.4, 36.4);
  }

  function render() {
    const { expr, isSleep } = getResolvedExpression();
    const effectiveBlink = blinkingOverride !== null ? blinkingOverride : blinking;
    root.className = `pozy-squircle pozy-squircle--${size} is-${expr}${isSleep ? " is-sleeping" : ""}${interactive ? "" : " is-static"}`;
    root.dataset.emotion = expr;
    root.dataset.blinking = effectiveBlink ? "true" : "false";
    root.dataset.sleeping = isSleep ? "true" : "false";
    if (interactive) root.setAttribute("aria-label", EMOTION_LABELS[emotionIdx]);

    const shift = isSleep ? 0 : size === "mini" ? eyeShiftX * 1.25 : eyeShiftX;
    scene.eyesGroup.style.transform = `translateX(${shift}px)`;
    renderEyes(expr);

    const isMini = size === "mini";
    const showPrimary = expr === "happy" || (!isMini && expr === "wink");
    const showSecondary = !isMini && expr === "happy";
    const isWink = !isMini && expr === "wink";
    scene.pGlyph.setAttribute(
      "d",
      isMini ? scene.SPARK_MINI : isWink ? scene.SPARK_WINK_1 : scene.SPARK_HAPPY_1
    );
    scene.pStage.setAttribute(
      "class",
      `pozy-sparkle-stage${showPrimary ? " is-visible" : ""}${isWink ? " is-wink" : ""}${isMini && expr === "happy" ? " is-mini-ready" : ""}`
    );
    scene.pTwinkle.setAttribute(
      "class",
      `pozy-sparkle-twinkle pozy-sparkle-twinkle--primary${showPrimary ? " is-active" : ""}${isWink ? " is-wink-delay" : ""}`
    );
    scene.sStage.setAttribute("class", `pozy-sparkle-stage${showSecondary ? " is-visible" : ""}`);
    scene.sTwinkle.setAttribute(
      "class",
      `pozy-sparkle-twinkle pozy-sparkle-twinkle--secondary${showSecondary ? " is-active" : ""}`
    );
  }

  function clearBlinkTimers() {
    if (blinkWaitId !== null) window.clearTimeout(blinkWaitId);
    if (blinkEndId !== null) window.clearTimeout(blinkEndId);
    blinkWaitId = null;
    blinkEndId = null;
  }

  function scheduleBlink() {
    clearBlinkTimers();
    if (blinkingOverride !== null) return;
    const { expr, isSleep } = getResolvedExpression();
    if (!active || isSleep || expr !== "idle") {
      if (blinking) {
        blinking = false;
        render();
      }
      return;
    }
    const delayMs = enableMicroEmotions ? 4000 + Math.round(Math.random() * 2000) : 4500;
    blinkWaitId = window.setTimeout(() => {
      blinkWaitId = null;
      blinking = true;
      render();
      blinkEndId = window.setTimeout(() => {
        blinkEndId = null;
        blinking = false;
        render();
        scheduleBlink();
      }, 150);
    }, delayMs);
  }

  function clearMicroTimers() {
    if (microWaitId !== null) window.clearTimeout(microWaitId);
    if (microHoldId !== null) window.clearTimeout(microHoldId);
    microWaitId = null;
    microHoldId = null;
  }

  function scheduleMicro() {
    clearMicroTimers();
    const base = fixedExpression ?? EMOTION_NAMES[emotionIdx];
    const isSleep = sleeping && fixedExpression !== "happy";
    if (!enableMicroEmotions || !active || isSleep || base !== "idle") {
      if (microEmotion !== null) {
        microEmotion = null;
        render();
      }
      return;
    }
    const waitMs = 14000 + Math.round(Math.random() * 8000);
    microWaitId = window.setTimeout(() => {
      microWaitId = null;
      const nextKind = Math.random() < 0.5 ? "wink" : "happy";
      const holdMs = nextKind === "wink" ? 1200 : 1600;
      blinking = false;
      microEmotion = nextKind;
      render();
      microHoldId = window.setTimeout(() => {
        microHoldId = null;
        microEmotion = null;
        render();
        scheduleBlink();
        scheduleMicro();
      }, holdMs);
    }, waitMs);
  }

  function pulse() {
    body.classList.remove("is-bouncing");
    void body.offsetWidth;
    body.classList.add("is-bouncing", "is-glowing");
    const wave = document.createElement("span");
    wave.className = "pozy-squircle-wave";
    wave.setAttribute("aria-hidden", "true");
    root.insertBefore(wave, body);
    window.setTimeout(() => wave.remove(), 540);
    if (glowTimerId !== null) window.clearTimeout(glowTimerId);
    glowTimerId = window.setTimeout(() => {
      glowTimerId = null;
      body.classList.remove("is-glowing", "is-bouncing");
    }, 520);
  }

  function triggerWakeBlink() {
    if (wakeStartId !== null) window.clearTimeout(wakeStartId);
    if (wakeEndId !== null) window.clearTimeout(wakeEndId);
    const { isSleep } = getResolvedExpression();
    if (!active || isSleep) return;
    microEmotion = null;
    blinking = false;
    render();
    wakeStartId = window.setTimeout(() => {
      wakeStartId = null;
      blinking = true;
      render();
      wakeEndId = window.setTimeout(() => {
        wakeEndId = null;
        blinking = false;
        render();
      }, 150);
    }, 110);
  }

  if (interactive) {
    root.addEventListener("click", () => {
      playKalimbaNote();
      Haptics.tap();
      blinking = false;
      microEmotion = null;
      emotionIdx = sleeping ? 1 : (emotionIdx + 1) % 4;
      sleeping = false;
      pulse();
      render();
      scheduleBlink();
      scheduleMicro();
      options.onTap?.();
    });
  }

  render();
  scheduleBlink();
  scheduleMicro();

  return {
    el: root,
    pulse,
    triggerWakeBlink,
    /** @param {{ active?: boolean, sleeping?: boolean, fixedExpression?: PozyExpression | null, blinkingOverride?: boolean | null, eyeShiftX?: number }} patch */
    update(patch) {
      if (patch.active !== undefined) active = Boolean(patch.active);
      if (patch.sleeping !== undefined) sleeping = Boolean(patch.sleeping);
      if (patch.fixedExpression !== undefined) fixedExpression = patch.fixedExpression;
      if (patch.blinkingOverride !== undefined) blinkingOverride = patch.blinkingOverride;
      if (patch.eyeShiftX !== undefined) eyeShiftX = patch.eyeShiftX;
      render();
      scheduleBlink();
      scheduleMicro();
    },
    destroy() {
      clearBlinkTimers();
      clearMicroTimers();
      if (wakeStartId !== null) window.clearTimeout(wakeStartId);
      if (wakeEndId !== null) window.clearTimeout(wakeEndId);
      if (glowTimerId !== null) window.clearTimeout(glowTimerId);
    }
  };
}
