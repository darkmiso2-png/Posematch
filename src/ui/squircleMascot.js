import { computeVariantDEyeLayout } from "../core/squircleMascotLogic.js";
import { playKalimbaNote } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { getState } from "../state/store.js";
import { markI18n } from "./i18nDom.js";
import { createSquircleSvg, renderSquircleEyes } from "./squircleSvg.js";

const EMOTION_NAMES = /** @type {const} */ (["idle", "happy", "wink", "squint"]);
const EMOTION_KEYS = /** @type {const} */ ([
  "mascot.idle",
  "mascot.smile",
  "mascot.wink",
  "mascot.squint"
]);

/**
 * @typedef {import("../core/squircleMascotLogic.js").PozySquircleSize} PozySquircleSize
 * @typedef {import("../core/squircleMascotLogic.js").PozyExpression} PozyExpression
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
 * Создаёт нативный DOM-маскот Pozy Варианта D («Кнопка-Чиби») с морганием, микро-эмоциями, сном и оптическими бликами.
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
  /** @type {Set<{ id: number, el: HTMLSpanElement }>} */
  const activeWaves = new Set();

  const root = document.createElement(interactive ? "button" : "div");
  if (interactive) {
    /** @type {HTMLButtonElement} */ (root).type = "button";
    markI18n(root, EMOTION_KEYS[0], "aria", getState().settings.lang);
  } else {
    root.setAttribute("aria-hidden", "true");
  }
  root.className = `pozy-squircle pozy-squircle--${size}${interactive ? "" : " is-static"}`;
  root.dataset.size = size;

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

  function render() {
    const { expr, isSleep } = getResolvedExpression();
    const effectiveBlink = blinkingOverride !== null ? blinkingOverride : blinking;
    root.className = `pozy-squircle pozy-squircle--${size} is-${expr}${isSleep ? " is-sleeping" : ""}${interactive ? "" : " is-static"}`;
    root.dataset.emotion = expr;
    root.dataset.blinking = effectiveBlink ? "true" : "false";
    root.dataset.sleeping = isSleep ? "true" : "false";
    if (interactive) markI18n(root, EMOTION_KEYS[emotionIdx], "aria", getState().settings.lang);

    const layout = computeVariantDEyeLayout({
      size,
      expr,
      isSleep,
      blinking: effectiveBlink,
      eyeShiftX
    });
    renderSquircleEyes(scene, layout);

    const isCompact = layout.metrics.isCompact;
    scene.pGlyph.setAttribute(
      "d",
      isCompact ? scene.SPARK_MINI : layout.isWinkSparkle ? scene.SPARK_WINK_1 : scene.SPARK_HAPPY_1
    );
    scene.pStage.setAttribute(
      "class",
      `pozy-sparkle-stage${layout.showPrimarySparkle ? " is-visible" : ""}${layout.isWinkSparkle ? " is-wink" : ""}${isCompact && expr === "happy" ? " is-mini-ready" : ""}`
    );
    scene.pTwinkle.setAttribute(
      "class",
      `pozy-sparkle-twinkle pozy-sparkle-twinkle--primary${layout.showPrimarySparkle ? " is-active" : ""}${layout.isWinkSparkle ? " is-wink-delay" : ""}`
    );
    scene.sStage.setAttribute(
      "class",
      `pozy-sparkle-stage${layout.showSecondarySparkle ? " is-visible" : ""}`
    );
    scene.sTwinkle.setAttribute(
      "class",
      `pozy-sparkle-twinkle pozy-sparkle-twinkle--secondary${layout.showSecondarySparkle ? " is-active" : ""}`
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
    const waveRec = { id: 0, el: wave };
    waveRec.id = window.setTimeout(() => {
      activeWaves.delete(waveRec);
      wave.remove?.();
    }, 540);
    activeWaves.add(waveRec);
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
      wakeStartId = null;
      wakeEndId = null;
      glowTimerId = null;
      for (const w of activeWaves) {
        window.clearTimeout(w.id);
        w.el.remove?.();
      }
      activeWaves.clear();
    }
  };
}
