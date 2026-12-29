/**
 * Построитель DOM для darkroom-этапа Pre-Crop одной позы (`v1.3`).
 * Чистый DOM API, только токены Lens Coating.
 */
import { t } from "../core/i18n.js";
import { markI18n } from "./i18nDom.js";
import { createSquircleMascot } from "./squircleMascot.js";
import { createUiIcon } from "./uiIcons.js";

const RATIOS = /** @type {const} */ ([
  ["free", "crop.free"],
  ["3:4", ""],
  ["4:3", ""],
  ["1:1", ""]
]);
const CORNERS = /** @type {const} */ ([
  ["tl", "crop.tl"],
  ["tr", "crop.tr"],
  ["bl", "crop.bl"],
  ["br", "crop.br"]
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
  markI18n(screen, "crop.title", "aria");

  const backBtn = mk("button", "calib-pill-nav clear-glass", "", "precrop-back-btn");
  backBtn.append(createUiIcon("back", 15, 2), markI18n(mk("span"), "common.back"));
  const titleEl = markI18n(mk("b", "precrop-head-title", "", "precrop-title"), "crop.title");
  const resetLabelEl = markI18n(mk("span", "", "", "precrop-reset-label"), "common.reset");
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
  photoImg.alt = t("crop.photoAlt", "RU");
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
  const handleButtons = CORNERS.map(([id, key]) => {
    const b = mk("button", `precrop-handle precrop-handle--${id}`);
    b.dataset.corner = id;
    markI18n(b, key, "aria");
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
  const pozyTextEl = mk("span", "precrop-pozy-text", t("crop.tipFree", "RU"), "precrop-pozy-text");
  pozyWhisperBtn.append(pozySlot, pozyTextEl);

  const ratioBar = mk("div", "precrop-chips", "", "precrop-ratio-bar");
  ratioBar.setAttribute("role", "group");
  markI18n(ratioBar, "crop.ratiosAria", "aria");
  const ratioButtons = RATIOS.map(([val, i18nKey], i) => {
    const b = mk("button", `precrop-chip${i === 0 ? " is-active" : ""}`, i18nKey ? "" : val);
    if (i18nKey) markI18n(b, i18nKey);
    b.dataset.ratio = val;
    b.setAttribute("aria-pressed", String(i === 0));
    ratioBar.appendChild(b);
    return b;
  });

  const ctaBtn = mk(
    "button",
    "btn-pearl btn-pearl--pill precrop-cta tabnum",
    t("crop.ctaFind", "RU"),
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
