/**
 * Построитель DOM для darkroom-этапа `[0.12]` Pre-Crop + сплиттер коллажей `AI-35`.
 * Чистый DOM API, только токены Lens Coating.
 */
import { createUiIcon } from "./uiIcons.js";

const RATIOS = /** @type {const} */ ([
  ["free", "Свободно"],
  ["3:4", "3:4"],
  ["4:3", "4:3"],
  ["1:1", "1:1"]
]);
const GRIDS = /** @type {const} */ ([
  ["2x2", "2×2"],
  ["1x2", "1×2"],
  ["2x1", "2×1"],
  ["3", "3"]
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

/**
 * @param {string} id @param {string} aria @param {readonly (readonly [string, string])[]} items
 * @param {"ratio" | "grid"} key @param {boolean} hidden
 */
function buildChipBar(id, aria, items, key, hidden) {
  const bar = mk("div", "precrop-top-bar clear-glass", "", id);
  bar.hidden = hidden;
  bar.setAttribute("role", "tablist");
  bar.setAttribute("aria-label", aria);
  const buttons = items.map(([val, label], i) => {
    const b = mk("button", `precrop-chip${i === 0 ? " is-active" : ""}`, label);
    b.dataset[key] = val;
    bar.appendChild(b);
    return b;
  });
  return { bar, buttons };
}

/** @param {HTMLElement} container */
export function buildPreCropDom(container) {
  const screen = mk("section", "precrop-screen", "", "precrop-screen");
  screen.hidden = true;
  screen.setAttribute("aria-label", "Обрезка и коллаж");

  const backBtn = mk("button", "calib-pill-nav clear-glass", "", "precrop-back-btn");
  backBtn.append(createUiIcon("back", 15, 2), mk("span", "", "Назад"));
  const titleEl = mk("b", "", "Обрезка", "precrop-title");
  const subtitleEl = mk("span", "", "Оставь в рамке нужную позу", "precrop-subtitle");
  const titles = mk("div", "calib-titles");
  titles.append(titleEl, subtitleEl);
  const resetLabelEl = mk("span", "", "Сброс", "precrop-reset-label");
  const resetBtn = mk("button", "calib-pill-nav clear-glass", "", "precrop-reset-btn");
  resetBtn.disabled = true;
  resetBtn.appendChild(resetLabelEl);
  const head = mk("div", "precrop-head");
  head.append(backBtn, titles, resetBtn);

  const stage = mk("div", "precrop-stage", "", "precrop-stage");
  const { bar: ratioBar, buttons: ratioButtons } = buildChipBar(
    "precrop-ratio-bar",
    "Пропорции обрезки",
    RATIOS,
    "ratio",
    false
  );
  const { bar: gridBar, buttons: gridButtons } = buildChipBar(
    "precrop-grid-bar",
    "Сетка коллажа",
    GRIDS,
    "grid",
    true
  );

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

  const splitterWrap = mk(
    "div",
    "precrop-media-box precrop-media-box--split",
    "",
    "precrop-splitter-wrap"
  );
  splitterWrap.hidden = true;
  const splitterFrame = mk(
    "div",
    "precrop-photo-frame precrop-photo-frame--split",
    "",
    "precrop-splitter-frame"
  );
  const splitterGrid = mk("div", "precrop-collage-grid layout-2x2", "", "precrop-splitter-view");
  splitterFrame.appendChild(splitterGrid);
  splitterWrap.appendChild(splitterFrame);

  const inlineErr = mk("div", "precrop-inline-err", "", "precrop-inline-err");
  inlineErr.hidden = true;
  inlineErr.setAttribute("role", "alert");
  const quotaSlot = mk("div", "precrop-quota-slot", "", "precrop-quota-slot");
  quotaSlot.hidden = true;
  const hintEl = mk("p", "precrop-hint", "Потяни за уголки, чтобы обрезать лишнее", "precrop-hint");
  stage.append(ratioBar, gridBar, cropView, splitterWrap, inlineErr, quotaSlot, hintEl);

  const modeTrack = mk("div", "seg-track seg-track--2 glass opal", "", "precrop-mode-track");
  modeTrack.setAttribute("role", "tablist");
  modeTrack.setAttribute("aria-label", "Режим подготовки фото");
  modeTrack.style.setProperty("--seg-count", "2");
  modeTrack.style.setProperty("--seg-index", "0");
  const thumb = mk("span", "seg-sliding-thumb");
  thumb.setAttribute("aria-hidden", "true");
  const modeTabs = [
    ["crop", "Обрезка", true],
    ["splitter", "Коллаж", false]
  ].map(([mode, label, active]) => {
    const t = mk("button", `seg-item${active ? " is-active" : ""}`, String(label));
    t.dataset.precropMode = String(mode);
    t.setAttribute("role", "tab");
    t.setAttribute("aria-selected", String(active));
    return t;
  });
  modeTrack.append(thumb, ...modeTabs);

  const ctaBtn = mk(
    "button",
    "btn-pearl btn-pearl--pill precrop-cta tabnum",
    "Найти позу",
    "precrop-cta"
  );
  const dock = mk("div", "precrop-dock");
  dock.append(modeTrack, ctaBtn);
  screen.append(head, stage, dock);
  container.replaceChildren(screen);

  return {
    screen,
    backBtn,
    titleEl,
    subtitleEl,
    resetBtn,
    resetLabelEl,
    stage,
    ratioBar,
    ratioButtons,
    gridBar,
    gridButtons,
    cropView,
    photoFrame,
    photoImg,
    rectEl,
    sizePill,
    handlesWrap,
    handleButtons,
    splitterWrap,
    splitterFrame,
    splitterGrid,
    inlineErr,
    quotaSlot,
    hintEl,
    modeTrack,
    modeTabs,
    ctaBtn
  };
}

/** @typedef {ReturnType<typeof buildPreCropDom>} PreCropDom */
