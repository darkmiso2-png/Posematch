/**
 * Построитель DOM для darkroom-этапа Pre-Crop одной позы (`v1.3`).
 * Чистый DOM API, только токены Lens Coating.
 */
import { createSquircleMascot } from "./squircleMascot.js";
import { createUiIcon } from "./uiIcons.js";

const RATIOS = /** @type {const} */ ([
  ["free", "Свободно"],
  ["3:4", "3:4"],
  ["4:3", "4:3"],
  ["1:1", "1:1"]
]);
const CORNERS = /** @type {const} */ ([
  ["tl", "Верхний левый угол"],
  ["tr", "Верхний правый угол"],
  ["bl", "Нижний левый угол"],
  ["br", "Нижний правый угол"]
]);

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag @param {string} [cls] @param {string} [text] @param {string} [id]
 * @returns {HTMLElementTagNameMap[K]}
 */
function mk(tag, cls = "", text = "", id = "") {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  if (id) el.id = id;
  if (tag === "button") /** @type {HTMLButtonElement} */ (el).type = "button";
  return el;
}

/** @param {HTMLElement} container */
export function buildPreCropDom(container) {
  const screen = mk("section", "precrop-screen", "", "precrop-screen");
  screen.hidden = true;
  screen.setAttribute("aria-label", "Выдели позу");

  const backBtn = mk("button", "calib-pill-nav clear-glass", "", "precrop-back-btn");
  backBtn.append(createUiIcon("back", 15, 2), mk("span", "", "Назад"));
  const titleEl = mk("b", "precrop-head-title", "Выдели позу", "precrop-title");
  const resetLabelEl = mk("span", "", "Сброс", "precrop-reset-label");
  const resetBtn = mk("button", "calib-pill-nav clear-glass", "", "precrop-reset-btn");
  resetBtn.disabled = true;
  resetBtn.appendChild(resetLabelEl);
  const head = mk("div", "precrop-head");
  head.append(backBtn, titleEl, resetBtn);

  const stage = mk("div", "precrop-stage", "", "precrop-stage");
  const cropView = mk("div", "precrop-media-box", "", "precrop-crop-view");
  const photoFrame = mk("div", "precrop-photo-frame", "", "precrop-photo-frame");
  const photoClip = mk("div", "precrop-photo-clip");
  const photoImg = mk("img", "precrop-photo", "", "precrop-photo");
  photoImg.alt = "Фото для обрезки";
  const rectEl = mk("div", "precrop-rect", "", "precrop-rect");
  for (const c of [
    "precrop-thirds-h1",
    "precrop-thirds-h2",
    "precrop-thirds-v1",
    "precrop-thirds-v2"
  ]) {
    rectEl.appendChild(mk("span", c));
  }
  const sizePill = mk("span", "precrop-size-pill tabnum", "100%", "precrop-size-pill");
  sizePill.hidden = true;
  rectEl.appendChild(sizePill);
  photoClip.append(photoImg, rectEl);

  const handlesWrap = mk("div", "precrop-rect-handles", "", "precrop-rect-handles");
  const handleButtons = CORNERS.map(([id, label]) => {
    const b = mk("button", `precrop-handle precrop-handle--${id}`);
    b.dataset.corner = id;
    b.setAttribute("aria-label", label);
    handlesWrap.appendChild(b);
    return b;
  });
  photoFrame.append(photoClip, handlesWrap);
  cropView.appendChild(photoFrame);

  const inlineErr = mk("div", "precrop-inline-err", "", "precrop-inline-err");
  inlineErr.hidden = true;
  inlineErr.setAttribute("role", "alert");
  const quotaSlot = mk("div", "precrop-quota-slot", "", "precrop-quota-slot");
  quotaSlot.hidden = true;
  stage.append(cropView, inlineErr, quotaSlot);

  const pozyWhisperBtn = mk("button", "precrop-pozy-whisper", "", "precrop-pozy-whisper");
  pozyWhisperBtn.setAttribute("aria-pressed", "false");
  const pozySlot = mk("span", "precrop-pozy-slot");
  pozySlot.setAttribute("aria-hidden", "true");
  const mascot = createSquircleMascot({
    size: "mini",
    interactive: false,
    active: false,
    fixedExpression: "happy"
  });
  pozySlot.appendChild(mascot.el);
  const pozyTextEl = mk(
    "span",
    "precrop-pozy-text",
    "Оставь в рамке одного человека — так я точнее найду все точки позы",
    "precrop-pozy-text"
  );
  pozyWhisperBtn.append(pozySlot, pozyTextEl);

  const ratioBar = mk("div", "precrop-chips", "", "precrop-ratio-bar");
  ratioBar.setAttribute("role", "group");
  ratioBar.setAttribute("aria-label", "Пропорции обрезки");
  const ratioButtons = RATIOS.map(([val, label], i) => {
    const b = mk("button", `precrop-chip${i === 0 ? " is-active" : ""}`, label);
    b.dataset.ratio = val;
    b.setAttribute("aria-pressed", String(i === 0));
    ratioBar.appendChild(b);
    return b;
  });

  const ctaBtn = mk(
    "button",
    "btn-pearl btn-pearl--pill precrop-cta tabnum",
    "Найти позу",
    "precrop-cta"
  );
  const dock = mk("div", "precrop-dock");
  dock.append(ratioBar, ctaBtn);

  screen.append(head, stage, pozyWhisperBtn, dock);
  container.replaceChildren(screen);

  return {
    screen,
    backBtn,
    titleEl,
    resetBtn,
    resetLabelEl,
    stage,
    cropView,
    photoFrame,
    photoImg,
    rectEl,
    sizePill,
    handlesWrap,
    handleButtons,
    inlineErr,
    quotaSlot,
    pozyWhisperBtn,
    pozyTextEl,
    mascot,
    destroyMascot: () => mascot.destroy(),
    ratioBar,
    ratioButtons,
    ctaBtn
  };
}

/** @typedef {ReturnType<typeof buildPreCropDom>} PreCropDom */
