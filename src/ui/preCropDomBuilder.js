/**
 * Построитель и синхронизатор DOM для darkroom-этапа `[0.12]` Pre-Crop + сплиттер коллажей `AI-35`.
 * Чистый DOM API, только токены Lens Coating.
 */
import {
  computeContainedFrameSize,
  formatCollageHeaderTitle,
  formatPreCropCtaText
} from "../core/preCropLogic.js";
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

/** @param {PreCropDom} dom @param {number} aspect */
export function syncPreCropFrames(dom, aspect) {
  for (const [box, frame, padX] of /** @type {const} */ ([
    [dom.cropView, dom.photoFrame, 32],
    [dom.splitterWrap, dom.splitterFrame, 24]
  ])) {
    const sz = computeContainedFrameSize(
      (box.clientWidth || 360) - padX,
      (box.clientHeight || 520) - 88,
      aspect
    );
    frame.style.width = `${sz.width}px`;
    frame.style.height = `${sz.height}px`;
  }
}

/**
 * @param {PreCropDom} dom
 * @param {{ rect: import("../core/preCropLogic.js").NormCropRect, ratioId: import("../core/preCropLogic.js").PreCropRatioId, dragging: boolean, tooSmall: boolean, resetDisabled: boolean, busy: boolean, errMsg: string }} v
 */
export function syncPreCropCropDom(dom, v) {
  dom.titleEl.textContent = "Обрезка";
  dom.subtitleEl.textContent = "Оставь в рамке нужную позу";
  dom.resetLabelEl.textContent = "Сброс";
  dom.resetBtn.disabled = v.resetDisabled;
  for (const el of [dom.rectEl, dom.handlesWrap]) {
    el.style.left = `${(v.rect.x * 100).toFixed(2)}%`;
    el.style.top = `${(v.rect.y * 100).toFixed(2)}%`;
    el.style.width = `${(v.rect.w * 100).toFixed(2)}%`;
    el.style.height = `${(v.rect.h * 100).toFixed(2)}%`;
  }
  dom.sizePill.hidden = !v.dragging;
  if (v.dragging) {
    dom.sizePill.textContent = `${v.ratioId === "free" ? "Свободно" : v.ratioId} (${Math.round(v.rect.w * 100)}%)`;
  }
  dom.ratioButtons.forEach((b) => b.classList.toggle("is-active", b.dataset.ratio === v.ratioId));
  const err = v.tooSmall ? "Рамка слишком маленькая — раздвинь уголки" : v.errMsg;
  dom.inlineErr.hidden = !err;
  if (err) dom.inlineErr.textContent = err;
  dom.hintEl.className = "precrop-hint";
  dom.hintEl.textContent = "Потяни за уголки, чтобы обрезать лишнее";
  dom.ctaBtn.disabled = v.busy || v.tooSmall;
  dom.ctaBtn.textContent = formatPreCropCtaText("crop", 1, v.tooSmall);
}

/**
 * @param {PreCropDom} dom
 * @param {{ photoSrc: string, layout: import("../core/preCropLogic.js").CollageLayoutId, cells: readonly import("../core/preCropLogic.js").CollageCellRect[], excluded: ReadonlySet<number>, seamX: number, seamY: number, resetDisabled: boolean, busy: boolean, errMsg: string, onToggleCell: (num: number) => void }} v
 */
export function syncPreCropSplitterDom(dom, v) {
  const active = v.cells.filter((c) => !v.excluded.has(c.num)).length;
  dom.titleEl.textContent = formatCollageHeaderTitle(active, v.cells.length);
  dom.subtitleEl.textContent = "Нажми на лишний, чтобы убрать";
  dom.resetLabelEl.textContent = active === 0 ? "Выбрать все" : "Сброс";
  dom.resetBtn.disabled = v.resetDisabled;
  dom.gridButtons.forEach((b) => b.classList.toggle("is-active", b.dataset.grid === v.layout));
  dom.splitterGrid.className = `precrop-collage-grid layout-${v.layout}`;
  dom.splitterGrid.style.gridTemplateColumns =
    v.layout === "2x1"
      ? "1fr"
      : `${(v.seamX * 100).toFixed(2)}% ${(100 - v.seamX * 100).toFixed(2)}%`;
  dom.splitterGrid.style.gridTemplateRows =
    v.layout === "1x2"
      ? "1fr"
      : `${(v.seamY * 100).toFixed(2)}% ${(100 - v.seamY * 100).toFixed(2)}%`;
  const sig = `${v.layout}|${v.seamX.toFixed(3)}|${v.seamY.toFixed(3)}|${v.photoSrc.length}|${v.photoSrc.slice(-48)}`;
  const rebuild =
    dom.splitterGrid.dataset.cellsSig !== sig ||
    dom.splitterGrid.children.length !== v.cells.length;
  if (rebuild) {
    dom.splitterGrid.dataset.cellsSig = sig;
    dom.splitterGrid.replaceChildren();
  }
  v.cells.forEach((cell, i) => {
    const excl = v.excluded.has(cell.num);
    let btn = /** @type {HTMLButtonElement | undefined} */ (
      rebuild ? undefined : dom.splitterGrid.children[i]
    );
    if (!btn) {
      btn = mk("button", "precrop-cell");
      btn.dataset.cellNum = String(cell.num);
      const img = mk("img", "precrop-cell-img");
      img.src = v.photoSrc;
      img.alt = `Кадр коллажа ${cell.num}`;
      img.style.width = `${(100 / cell.w).toFixed(3)}%`;
      img.style.height = `${(100 / cell.h).toFixed(3)}%`;
      img.style.left = `${((-cell.x / cell.w) * 100).toFixed(3)}%`;
      img.style.top = `${((-cell.y / cell.h) * 100).toFixed(3)}%`;
      const skip = mk("span", "precrop-cell-skip", "Убран");
      skip.hidden = true;
      btn.append(img, mk("span", "precrop-cell-num tabnum", String(cell.num)), skip);
      btn.addEventListener("click", () => v.onToggleCell(cell.num));
      dom.splitterGrid.appendChild(btn);
    }
    btn.classList.toggle("is-excluded", excl);
    btn.setAttribute("aria-pressed", String(!excl));
    btn.setAttribute(
      "aria-label",
      `Кадр ${cell.num}: ${excl ? "убран, нажми чтобы вернуть" : "выбран, нажми чтобы убрать"}`
    );
    const skipEl = /** @type {HTMLElement | null} */ (btn.querySelector(".precrop-cell-skip"));
    if (skipEl) skipEl.hidden = !excl;
  });
  dom.inlineErr.hidden = !v.errMsg;
  if (v.errMsg) dom.inlineErr.textContent = v.errMsg;
  dom.hintEl.className = active === 0 ? "precrop-hint is-warn" : "precrop-hint";
  dom.hintEl.textContent =
    active === 0 ? "Выбери хотя бы один кадр" : "Выбранные кадры станут отдельными позами";
  dom.ctaBtn.disabled = v.busy || active === 0;
  dom.ctaBtn.textContent = formatPreCropCtaText("splitter", active, false);
}

/** @param {HTMLElement | null} el @param {number | null} pointerId @param {boolean} acquire */
export function togglePreCropPointerCapture(el, pointerId, acquire) {
  if (!el || pointerId === null) return;
  try {
    if (acquire) {
      if (typeof el.setPointerCapture === "function") el.setPointerCapture(pointerId);
    } else if (
      typeof el.releasePointerCapture === "function" &&
      (typeof el.hasPointerCapture !== "function" || el.hasPointerCapture(pointerId))
    ) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    // mock fallback
  }
}
