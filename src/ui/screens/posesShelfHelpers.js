import { resolvePosePhotoSrc } from "../poseRefMedia.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * @typedef {Object} ResolvedPackCover
 * @property {import("../../core/ideasTypes.js").UserPack} pack
 * @property {import("../../core/types.js").PoseReference | undefined} coverPose
 * @property {import("../../core/types.js").PoseReference | undefined} fallbackPose
 * @property {string} coverUrl
 */

/**
 * @typedef {Object} MyPacksShelfCacheEntry
 * @property {string} sig
 * @property {boolean} populated
 * @property {(packId: string) => void} onOpenMyPack
 */

/** @type {WeakMap<HTMLElement, MyPacksShelfCacheEntry>} */
const myPacksShelfCache = new WeakMap();

/**
 * Возвращает кэшированное состояние полки «Мои подборки» для контейнера.
 * @param {HTMLElement} host
 * @returns {MyPacksShelfCacheEntry | undefined}
 */
export function getMyPacksShelfCache(host) {
  return myPacksShelfCache.get(host);
}

/**
 * Сохраняет состояние полки «Мои подборки» для контейнера.
 * @param {HTMLElement} host
 * @param {MyPacksShelfCacheEntry} entry
 */
export function setMyPacksShelfCache(host, entry) {
  myPacksShelfCache.set(host, entry);
}

/**
 * Выбирает лучшую обложку для карточки подборки «Мои подборки».
 * @param {import("../../core/ideasTypes.js").UserPack} pack
 * @returns {{
 *   coverPose: import("../../core/types.js").PoseReference | undefined,
 *   fallbackPose: import("../../core/types.js").PoseReference | undefined,
 *   coverUrl: string
 * }}
 */
export function resolvePackCover(pack) {
  const primary = pack.poses[0];
  const fallbackPose =
    (primary && resolvePosePhotoSrc(primary)
      ? primary
      : pack.poses.find((p) => Boolean(resolvePosePhotoSrc(p)))) || primary;
  const coverUrl = pack.coverPhotoUrl || (fallbackPose ? resolvePosePhotoSrc(fallbackPose) : "");
  return { coverPose: primary, fallbackPose, coverUrl };
}

/**
 * Строит детерминированную сигнатуру видимости и состава полки «Мои подборки».
 * @param {boolean} visible
 * @param {readonly ResolvedPackCover[]} resolved
 * @returns {string}
 */
export function buildMyPacksSignature(visible, resolved) {
  const items = resolved.map(
    ({ pack, coverUrl }) =>
      `${pack.id}|${pack.title}|${pack.poses.length}|${coverUrl}|${pack.source}`
  );
  return `${visible ? "1" : "0"}::${items.join(";")}`;
}

/**
 * Очищает все активные таймеры в Map.
 * @param {Map<string, number>} timers
 */
export function clearTimerMap(timers) {
  for (const timerId of timers.values()) clearTimeout(timerId);
  timers.clear();
}

/**
 * Создаёт шапку экрана «Позы» (заголовок, кнопка загрузки фото, фильтр избранного).
 * @param {() => void} onUploadPhoto
 * @param {() => void} onToggleFav
 * @returns {{
 *   headerBlock: HTMLDivElement,
 *   uploadBtn: HTMLButtonElement,
 *   favFilterBtn: HTMLButtonElement
 * }}
 */
export function buildPosesHeader(onUploadPhoto, onToggleFav) {
  const headerBlock = document.createElement("div");
  headerBlock.className = "hub-header-block";

  const head = document.createElement("div");
  head.className = "hub-head";

  const titleEl = document.createElement("h1");
  titleEl.className = "hub-title";
  titleEl.textContent = "Позы";

  const headActions = document.createElement("div");
  headActions.className = "hub-head-actions";

  const uploadBtn = document.createElement("button");
  uploadBtn.type = "button";
  uploadBtn.id = "poses-btn-upload";
  uploadBtn.className = "btn-pearl upload-pill-btn";
  uploadBtn.appendChild(createUiIcon("plus", 14, 2.3));
  const uploadSpan = document.createElement("span");
  uploadSpan.textContent = "Загрузить фото";
  uploadBtn.appendChild(uploadSpan);
  uploadBtn.addEventListener("click", onUploadPhoto);

  const favFilterBtn = document.createElement("button");
  favFilterBtn.type = "button";
  favFilterBtn.id = "poses-btn-fav";
  favFilterBtn.className = "circle-btn fav-filter-btn glass opal";
  favFilterBtn.setAttribute("aria-label", "Только избранное");
  favFilterBtn.setAttribute("aria-pressed", "false");
  favFilterBtn.appendChild(createUiIcon("heart", 16, 1.65, "none"));
  favFilterBtn.addEventListener("click", onToggleFav);

  headActions.append(uploadBtn, favFilterBtn);
  head.append(titleEl, headActions);

  const subtitle = document.createElement("p");
  subtitle.className = "hub-subtitle";
  subtitle.textContent = "Твоя коллекция · хранится только у тебя";

  headerBlock.append(head, subtitle);
  return { headerBlock, uploadBtn, favFilterBtn };
}

/**
 * Создаёт горизонтальную строку чипов фильтрации поз.
 * @param {readonly [import("../../core/types.js").HubFilter, string][]} filterTabs
 * @param {(filter: import("../../core/types.js").HubFilter) => void} onSelectFilter
 * @returns {{
 *   filterRow: HTMLDivElement,
 *   filterBtns: Map<import("../../core/types.js").HubFilter, HTMLButtonElement>
 * }}
 */
export function buildPosesFilterRow(filterTabs, onSelectFilter) {
  const filterRow = document.createElement("div");
  filterRow.className = "filter-row";
  filterRow.setAttribute("role", "group");
  filterRow.setAttribute("aria-label", "Фильтр поз");

  /** @type {Map<import("../../core/types.js").HubFilter, HTMLButtonElement>} */
  const filterBtns = new Map();
  for (const [key, label] of filterTabs) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill-chip tabnum";
    btn.dataset.filter = key;
    const span = document.createElement("span");
    span.textContent = label;
    btn.appendChild(span);
    btn.addEventListener("click", () => onSelectFilter(key));
    filterBtns.set(key, btn);
    filterRow.appendChild(btn);
  }

  return { filterRow, filterBtns };
}

/**
 * Пустое состояние для «Мои (0)» со сквирклом Pozy.
 * @param {() => void} onUploadPhoto
 * @returns {{ el: HTMLElement, destroy: () => void }}
 */
export function buildEmptyMineState(onUploadPhoto) {
  const box = document.createElement("div");
  box.className = "mine-empty";

  const mascot = createSquircleMascot({
    size: "sm",
    active: true,
    enableMicroEmotions: true,
    fixedExpression: "idle"
  });

  const title = document.createElement("h2");
  title.className = "mine-empty-title";
  title.textContent = "Своих поз пока нет";

  const sub = document.createElement("p");
  sub.className = "mine-empty-sub";
  sub.textContent = "Загрузи любой кадр для вдохновения — повторим вместе";

  const cta = document.createElement("button");
  cta.type = "button";
  cta.className = "btn-pearl mine-empty-cta";
  cta.appendChild(createUiIcon("plus", 15, 2.3));
  const label = document.createElement("span");
  label.textContent = "Загрузить фото";
  cta.appendChild(label);
  cta.addEventListener("click", onUploadPhoto);

  box.append(mascot.el, title, sub, cta);
  return { el: box, destroy: () => mascot.destroy() };
}

/**
 * Пустое состояние для фильтра или «Избранного» со сквирклом Pozy.
 * @param {boolean} favOnly
 * @param {() => void} onResetFilters
 * @returns {{ el: HTMLElement, destroy: () => void }}
 */
export function buildEmptyFilterState(favOnly, onResetFilters) {
  const box = document.createElement("div");
  box.className = "empty-box glass";

  const mascot = createSquircleMascot({
    size: "sm",
    active: true,
    enableMicroEmotions: false,
    fixedExpression: "puzzled"
  });

  const text = document.createElement("span");
  text.textContent = favOnly ? "В избранном пока нет поз" : "По выбранному фильтру поз нет";

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "empty-reset-btn clear-glass";
  resetBtn.textContent = "Сбросить фильтры";
  resetBtn.addEventListener("click", onResetFilters);

  box.append(mascot.el, text, resetBtn);
  return { el: box, destroy: () => mascot.destroy() };
}
