/**
 * Синхронизаторы DOM и захват pointer для darkroom-этапа `[0.12]` Pre-Crop + сплиттер коллажей.
 * Выделено из `preCropDomBuilder.js` для соблюдения бюджета строк.
 */
import {
  computeContainedFrameSize,
  formatCollageHeaderTitle,
  formatPreCropCtaText
} from "../core/preCropLogic.js";

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag @param {string} [cls] @param {string} [text]
 * @returns {HTMLElementTagNameMap[K]}
 */
function mk(tag, cls = "", text = "") {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  if (tag === "button") /** @type {HTMLButtonElement} */ (el).type = "button";
  return el;
}

/** @param {import("./preCropDomBuilder.js").PreCropDom} dom @param {number} aspect */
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
 * @param {import("./preCropDomBuilder.js").PreCropDom} dom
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
 * @param {import("./preCropDomBuilder.js").PreCropDom} dom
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
