import { t } from "../core/i18n.js";
import { createSquircleMascot } from "./squircleMascot.js";

/**
 * Собирает DOM-структуру Deep Evening Ambient Mist Loader (pre-extract из `mistLoader.js`).
 * @param {HTMLElement} container
 * @param {string} initialText
 */
export function mountMistLoaderDom(container, initialText) {
  const overlay = document.createElement("div");
  overlay.className = "deep-mist-overlay";
  overlay.dataset.phase = "idle";
  overlay.dataset.mode = "camera";
  overlay.setAttribute("role", "status");
  overlay.setAttribute("aria-live", "polite");
  overlay.setAttribute("aria-hidden", "true");

  const blob1 = document.createElement("span");
  blob1.className = "deep-mist-blob deep-mist-blob--1";
  blob1.setAttribute("aria-hidden", "true");

  const blob2 = document.createElement("span");
  blob2.className = "deep-mist-blob deep-mist-blob--2";
  blob2.setAttribute("aria-hidden", "true");

  const blob3 = document.createElement("span");
  blob3.className = "deep-mist-blob deep-mist-blob--3";
  blob3.setAttribute("aria-hidden", "true");

  const pill = document.createElement("div");
  pill.className = "deep-mist-pill mist-pill glass glass--strong opal";

  const sheen = document.createElement("span");
  sheen.className = "mist-pill-sheen";
  sheen.setAttribute("aria-hidden", "true");

  const miniWrap = document.createElement("span");
  miniWrap.className = "mist-mini-pozy-wrap";
  miniWrap.setAttribute("aria-hidden", "true");

  const mascot = createSquircleMascot({
    size: "mini",
    interactive: false,
    active: false,
    fixedExpression: "idle",
    blinkingOverride: false
  });
  miniWrap.appendChild(mascot.el);

  const textEl = document.createElement("span");
  textEl.className = "deep-mist-text";
  textEl.textContent = initialText;

  const dotWrap = document.createElement("span");
  dotWrap.className = "mist-dot-wrap";
  dotWrap.setAttribute("aria-hidden", "true");

  const dotRing = document.createElement("span");
  dotRing.className = "mist-dot-ring";

  const dot = document.createElement("span");
  dot.className = "mist-dot";

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "mist-cancel-btn clear-glass";
  cancelBtn.hidden = true;
  cancelBtn.textContent = t("common.cancel", "RU");

  dotWrap.append(dotRing, dot);
  pill.append(sheen, miniWrap, textEl, dotWrap);
  overlay.append(blob1, blob2, blob3, pill, cancelBtn);
  container.replaceChildren(overlay);

  return { overlay, pill, miniWrap, mascot, textEl, cancelBtn };
}
