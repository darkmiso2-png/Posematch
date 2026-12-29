import { normalizeUiLang, t } from "../../core/i18n.js";
import { markI18n } from "../i18nDom.js";
import { resolvePosePhotoSrc } from "../poseRefMedia.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";

export {
  bindPosesFilterFade,
  buildPosesHeader,
  buildPosesSeriesHeader
} from "./posesHeaderHelpers.js";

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
 * @param {unknown} [lang]
 * @returns {string}
 */
export function buildMyPacksSignature(visible, resolved, lang = "RU") {
  const items = resolved.map(
    ({ pack, coverUrl }) =>
      `${pack.id}|${pack.title}|${pack.poses.length}|${coverUrl}|${pack.source}`
  );
  return `${visible ? "1" : "0"}::${normalizeUiLang(lang)}::${items.join(";")}`;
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
  markI18n(filterRow, "poses.filterAria", "aria");

  /** @type {Map<import("../../core/types.js").HubFilter, HTMLButtonElement>} */
  const filterBtns = new Map();
  for (const [key, labelKey] of filterTabs) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill-chip tabnum";
    btn.dataset.filter = key;
    const span = document.createElement("span");
    markI18n(span, labelKey);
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
 * @param {unknown} [lang]
 * @returns {{ el: HTMLElement, destroy: () => void }}
 */
export function buildEmptyMineState(onUploadPhoto, lang = "RU") {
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
  title.textContent = t("poses.emptyMineTitle", lang);

  const sub = document.createElement("p");
  sub.className = "mine-empty-sub";
  sub.textContent = t("poses.emptyMineDesc", lang);

  const cta = document.createElement("button");
  cta.type = "button";
  cta.className = "btn-pearl mine-empty-cta";
  cta.appendChild(createUiIcon("plus", 15, 2.3));
  const label = document.createElement("span");
  label.textContent = t("poses.uploadBtn", lang);
  cta.appendChild(label);
  cta.addEventListener("click", onUploadPhoto);

  box.append(mascot.el, title, sub, cta);
  return { el: box, destroy: () => mascot.destroy() };
}

/**
 * Пустое состояние для фильтра или «Избранного» со сквирклом Pozy.
 * @param {boolean} favOnly
 * @param {() => void} onResetFilters
 * @param {unknown} [lang]
 * @returns {{ el: HTMLElement, destroy: () => void }}
 */
export function buildEmptyFilterState(favOnly, onResetFilters, lang = "RU") {
  const box = document.createElement("div");
  box.className = "empty-box glass";

  const mascot = createSquircleMascot({
    size: "sm",
    active: true,
    enableMicroEmotions: false,
    fixedExpression: "puzzled"
  });

  const text = document.createElement("span");
  text.textContent = t(favOnly ? "poses.emptyFavTitle" : "poses.emptyFilterTitle", lang);

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "empty-reset-btn";
  resetBtn.textContent = t("poses.resetFilters", lang);
  resetBtn.addEventListener("click", onResetFilters);

  box.append(mascot.el, text, resetBtn);
  return { el: box, destroy: () => mascot.destroy() };
}
