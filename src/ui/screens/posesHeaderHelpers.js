/**
 * Строитель шапки экрана «Позы» и динамического фейда ленты фильтров
 * (pre-extract из `src/ui/screens/posesShelfHelpers.js` для соблюдения бюджета строк).
 */
import { t } from "../../core/i18n.js";
import { markI18n } from "../i18nDom.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * Создаёт компактную 1-строчную шапку экрана «Позы» (заголовок + счётчик | Собрать | ♡ | Из фото).
 * @param {() => void} onUploadPhoto
 * @param {() => void} onToggleFav
 * @param {() => void} onToggleSeries
 * @returns {{
 *   headerBlock: HTMLDivElement,
 *   countEl: HTMLSpanElement,
 *   seriesTriggerBtn: HTMLButtonElement,
 *   uploadBtn: HTMLButtonElement,
 *   favFilterBtn: HTMLButtonElement
 * }}
 */
export function buildPosesHeader(onUploadPhoto, onToggleFav, onToggleSeries) {
  const headerBlock = document.createElement("div");
  headerBlock.className = "hub-header-block";

  const head = document.createElement("div");
  head.className = "hub-head";

  const titleWrap = document.createElement("div");
  titleWrap.className = "hub-title-wrap";

  const titleEl = document.createElement("h1");
  titleEl.className = "hub-title";
  markI18n(titleEl, "tab.poses");

  const countEl = document.createElement("span");
  countEl.className = "hub-count tabnum";

  titleWrap.append(titleEl, countEl);

  const headActions = document.createElement("div");
  headActions.className = "hub-head-actions";

  const seriesTriggerBtn = document.createElement("button");
  seriesTriggerBtn.type = "button";
  seriesTriggerBtn.id = "poses-btn-series";
  seriesTriggerBtn.className = "series-trigger-btn";
  markI18n(seriesTriggerBtn, "poses.buildPack", "aria");
  const seriesTriggerTxt = document.createElement("span");
  markI18n(seriesTriggerTxt, "poses.buildShort");
  seriesTriggerBtn.append(createUiIcon("layers", 13, 1.9), seriesTriggerTxt);
  seriesTriggerBtn.addEventListener("click", onToggleSeries);

  const favFilterBtn = document.createElement("button");
  favFilterBtn.type = "button";
  favFilterBtn.id = "poses-btn-fav";
  favFilterBtn.className = "circle-btn fav-filter-btn opal";
  markI18n(favFilterBtn, "poses.favOnly", "aria");
  favFilterBtn.setAttribute("aria-pressed", "false");
  favFilterBtn.appendChild(createUiIcon("heart", 16, 1.65, "none"));
  favFilterBtn.addEventListener("click", onToggleFav);

  const uploadBtn = document.createElement("button");
  uploadBtn.type = "button";
  uploadBtn.id = "poses-btn-upload";
  uploadBtn.className = "btn-pearl upload-pill-btn";
  uploadBtn.appendChild(createUiIcon("plus", 14, 2.3));
  const uploadSpan = document.createElement("span");
  markI18n(uploadSpan, "poses.fromPhoto");
  uploadBtn.appendChild(uploadSpan);
  uploadBtn.addEventListener("click", onUploadPhoto);

  headActions.append(seriesTriggerBtn, favFilterBtn, uploadBtn);
  head.append(titleWrap, headActions);

  headerBlock.append(head);
  return { headerBlock, countEl, seriesTriggerBtn, uploadBtn, favFilterBtn };
}

/**
 * Создаёт липкую шапку режима сборки серии (`× Отмена | Выбрано: N`) — единственную «Отмену» на экране.
 * @param {() => void} onCancelSeries
 * @returns {{ seriesHeader: HTMLDivElement, seriesCountEl: HTMLSpanElement }}
 */
export function buildPosesSeriesHeader(onCancelSeries) {
  const seriesHeader = document.createElement("div");
  seriesHeader.id = "poses-series-header";
  seriesHeader.className = "poses-series-header";
  seriesHeader.hidden = true;

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "series-cancel-btn";
  const cancelLabel = document.createElement("span");
  markI18n(cancelLabel, "common.cancel");
  cancelBtn.append(createUiIcon("x", 13, 2.2), cancelLabel);
  cancelBtn.addEventListener("click", onCancelSeries);

  const seriesCountEl = document.createElement("span");
  seriesCountEl.className = "poses-series-count tabnum";
  seriesCountEl.textContent = t("poses.selectedN", "RU", { n: 0 });

  seriesHeader.append(cancelBtn, seriesCountEl);
  return { seriesHeader, seriesCountEl };
}

/**
 * Идемпотентно синхронизирует динамический mask-image фейд ленты фильтров «Поз».
 * Автоматически перепривязывает `scroll` и `ResizeObserver` при повторном входе (`sync()`).
 * @param {HTMLElement} filterRow
 * @returns {{ attach: () => void, sync: () => void, destroy: () => void }}
 */
export function bindPosesFilterFade(filterRow) {
  let attached = false;
  /** @type {ResizeObserver | null} */
  let ro = null;
  /** @type {number | null} */
  let rafId = null;

  function applyClasses() {
    const sw = filterRow.scrollWidth || 0;
    const cw = filterRow.clientWidth || 0;
    if (cw <= 0 && sw <= 0) {
      filterRow.classList.remove("is-fade-none", "is-fade-left", "is-fade-both");
      return;
    }
    const maxScroll = sw - cw;
    const sl = filterRow.scrollLeft || 0;
    const hasOverflow = maxScroll > 2;
    const atLeft = sl <= 2;
    const atRight = sl >= maxScroll - 2;
    filterRow.classList.toggle("is-fade-none", !hasOverflow);
    filterRow.classList.toggle("is-fade-left", hasOverflow && !atLeft && atRight);
    filterRow.classList.toggle("is-fade-both", hasOverflow && !atLeft && !atRight);
  }

  function attach() {
    if (attached) return;
    attached = true;
    filterRow.addEventListener("scroll", applyClasses, { passive: true });
    if (typeof ResizeObserver === "function") {
      ro = new ResizeObserver(applyClasses);
      ro.observe(filterRow);
    }
    const fontsReady = typeof document !== "undefined" ? document.fonts?.ready : null;
    if (fontsReady && typeof fontsReady.then === "function") {
      void fontsReady.then(() => {
        if (!attached) return;
        applyClasses();
      });
    }
  }

  function sync() {
    if (!attached) attach();
    applyClasses();
    if (rafId === null && typeof requestAnimationFrame === "function") {
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (!attached) return;
        applyClasses();
      });
    }
  }

  function destroy() {
    if (attached) {
      filterRow.removeEventListener("scroll", applyClasses);
      attached = false;
    }
    if (ro) {
      ro.disconnect();
      ro = null;
    }
    if (rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  attach();
  return { attach, sync, destroy };
}
