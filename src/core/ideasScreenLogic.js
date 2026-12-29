import { formatCount, t } from "./i18n.js";
import { IDEA_PACKS } from "./ideaPacksData.js";

export const FEED_BATCH_SIZE = 4;
const SIGNATURE_PREVIEW_LIMIT = 8;

/** @type {readonly import("./ideasTypes.js").IdeaShelfId[]} */
const SHELF_ORDER = ["signature", "home", "duo"];

/** @type {readonly string[]} */
const ALL_COLLECTION_PACK_ORDER = [
  "pack-sig-contrapposto",
  "pack-sig-hands",
  "pack-sig-noir",
  "pack-sig-wideangle",
  "pack-sig-runway90s",
  "pack-sig-streetcinema",
  "pack-sig-alterego",
  "pack-sig-boldduos",
  "pack-sig-cybernoir",
  "pack-sig-flash90s",
  "pack-sig-chair",
  "pack-sig-shadow",
  "pack-sig-avant-hands",
  "pack-sig-curvy-editorial",
  "pack-sig-big-guy",
  "pack-sig-neo-body",
  "pack-sig-zerog",
  "pack-sig-zerog-drift",
  "pack-sig-zerog-flight",
  "pack-sig-voguing",
  "pack-sig-ultrawide",
  "pack-sig-victory",
  "pack-sig-sculpture",
  "pack-sig-golden-era",
  "pack-edit-city-angles",
  "pack-edit-silhouette"
];

/**
 * Склонение слова «подборка» / «collection» для счётчиков на экране «Идеи».
 * @param {number} count
 * @param {unknown} [lang]
 * @returns {string}
 */
export function pluralCollections(count, lang = "RU") {
  const n = Math.max(0, Math.floor(count));
  return formatCount(n, "подборка", "подборки", "подборок", "collection", "collections", lang);
}

/**
 * Возвращает Hero-подборку («Выбор Pozy»).
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} [packs]
 * @returns {import("./ideasTypes.js").IdeaPack}
 */
export function getHeroPack(packs = IDEA_PACKS) {
  return packs.find((p) => Boolean(p.isHero)) || packs[0];
}

/**
 * Сортирует подборки по заданному порядку ID.
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} packs
 * @param {readonly string[]} order
 * @returns {import("./ideasTypes.js").IdeaPack[]}
 */
function sortPacksByOrder(packs, order) {
  const rank = new Map(order.map((id, idx) => [id, idx]));
  return [...packs].sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99));
}

/**
 * Подборки уровня Signature для полки «Золотой стандарт».
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} [packs]
 * @returns {import("./ideasTypes.js").IdeaPack[]}
 */
export function getSignaturePacks(packs = IDEA_PACKS) {
  return sortPacksByOrder(
    packs.filter((p) => p.tier === "signature"),
    ALL_COLLECTION_PACK_ORDER
  );
}

/**
 * Подборки для полки «Дома без студии».
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} [packs]
 * @returns {import("./ideasTypes.js").IdeaPack[]}
 */
export function getHomeShelfPacks(packs = IDEA_PACKS) {
  return sortPacksByOrder(
    packs.filter(
      (p) => (Array.isArray(p.shelves) && p.shelves.includes("home")) || p.tags.includes("home")
    ),
    ALL_COLLECTION_PACK_ORDER
  );
}

/**
 * Подборки для полки «Снимаем вдвоём».
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} [packs]
 * @returns {import("./ideasTypes.js").IdeaPack[]}
 */
export function getDuoShelfPacks(packs = IDEA_PACKS) {
  return sortPacksByOrder(
    packs.filter(
      (p) =>
        (Array.isArray(p.shelves) && p.shelves.includes("duo")) ||
        p.tags.includes("duo") ||
        p.tags.includes("couple")
    ),
    ALL_COLLECTION_PACK_ORDER
  );
}

/**
 * Заголовок и подзаголовок полки / подэкрана (`signature` | `home` | `duo`).
 * @param {import("./ideasTypes.js").IdeaShelfId} shelf
 * @param {number} count
 * @param {unknown} [lang]
 * @returns {{ title: string, subtitle: string }}
 */
export function getShelfMeta(shelf, count, lang = "RU") {
  const countLabel = pluralCollections(count, lang);
  if (shelf === "signature") {
    return {
      title: t("ideas.shelfSigTitle", lang),
      subtitle: t("ideas.shelfSigSub", lang, { count: countLabel })
    };
  }
  if (shelf === "home") {
    return {
      title: t("ideas.shelfHomeTitle", lang),
      subtitle: t("ideas.shelfHomeSub", lang, { count: countLabel })
    };
  }
  return {
    title: t("ideas.shelfDuoTitle", lang),
    subtitle: t("ideas.shelfDuoSub", lang, { count: countLabel })
  };
}

/**
 * Переносит элементы из `deprioritizeIds` в конец списка с сохранением порядка остальных.
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} packs
 * @param {ReadonlySet<string>} deprioritizeIds
 * @returns {import("./ideasTypes.js").IdeaPack[]}
 */
function moveIdsToEnd(packs, deprioritizeIds) {
  if (deprioritizeIds.size === 0) return [...packs];
  /** @type {import("./ideasTypes.js").IdeaPack[]} */
  const primary = [];
  /** @type {import("./ideasTypes.js").IdeaPack[]} */
  const deferred = [];
  for (const pack of packs) {
    if (deprioritizeIds.has(pack.id)) deferred.push(pack);
    else primary.push(pack);
  }
  return [...primary, ...deferred];
}

/**
 * Собирает непустые полки витрины в порядке ["signature", "home", "duo"] с дедупликацией
 * превью-лент (`previewPacks`) при сохранении полного списка `packs` для подэкранов.
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} [packs]
 * @param {unknown} [lang]
 * @returns {Array<{
 *   id: import("./ideasTypes.js").IdeaShelfId,
 *   title: string,
 *   packs: import("./ideasTypes.js").IdeaPack[],
 *   previewPacks: import("./ideasTypes.js").IdeaPack[]
 * }>}
 */
export function buildIdeasShelves(packs = IDEA_PACKS, lang = "RU") {
  if (!Array.isArray(packs) || packs.length === 0) return [];
  const heroId = getHeroPack(packs)?.id || "";
  const sigPacks = getSignaturePacks(packs);
  const homePacks = getHomeShelfPacks(packs);
  const duoPacks = getDuoShelfPacks(packs);

  const duoPreview = [...duoPacks];
  const duoTop2 = new Set(duoPreview.slice(0, 2).map((p) => p.id));
  const homeDeprioritized = new Set(duoTop2);
  if (heroId) homeDeprioritized.add(heroId);
  const homePreview = moveIdsToEnd(homePacks, homeDeprioritized);

  const sigExcluded = new Set([
    ...homePreview.slice(0, 3).map((p) => p.id),
    ...duoTop2,
    ...(heroId ? [heroId] : [])
  ]);
  const sigPreview = moveIdsToEnd(sigPacks, sigExcluded).slice(0, SIGNATURE_PREVIEW_LIMIT);

  /** @type {Record<import("./ideasTypes.js").IdeaShelfId, { packs: import("./ideasTypes.js").IdeaPack[], previewPacks: import("./ideasTypes.js").IdeaPack[] }>} */
  const grouped = {
    signature: { packs: sigPacks, previewPacks: sigPreview },
    home: { packs: homePacks, previewPacks: homePreview },
    duo: { packs: duoPacks, previewPacks: duoPreview }
  };
  /** @type {Array<{ id: import("./ideasTypes.js").IdeaShelfId, title: string, packs: import("./ideasTypes.js").IdeaPack[], previewPacks: import("./ideasTypes.js").IdeaPack[] }>} */
  const shelves = [];
  for (const id of SHELF_ORDER) {
    const entry = grouped[id];
    if (entry.packs.length === 0) continue;
    shelves.push({
      id,
      title: getShelfMeta(id, entry.packs.length, lang).title,
      packs: entry.packs,
      previewPacks: entry.previewPacks
    });
  }
  return shelves;
}

/**
 * Список всех подборок витрины (включая Hero в конце) для чётной 2-колоночной сетки режима «Все».
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} [packs]
 * @returns {import("./ideasTypes.js").IdeaPack[]}
 */
export function getAllCollectionPacks(packs = IDEA_PACKS) {
  return sortPacksByOrder(packs, ALL_COLLECTION_PACK_ORDER);
}

/**
 * Подборки по выбранному сценарию-фильтру.
 * @param {import("./ideasTypes.js").IdeaFilter} filter
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} [packs]
 * @returns {import("./ideasTypes.js").IdeaPack[]}
 */
export function getFilteredIdeaPacks(filter, packs = IDEA_PACKS) {
  if (filter === "all") return getAllCollectionPacks(packs);
  if (filter === "signature") return packs.filter((p) => p.tier === "signature");
  if (filter === "duo") {
    return packs.filter((p) => p.tags.includes("duo") || p.tags.includes("couple"));
  }
  return packs.filter((p) => p.tags.includes(filter));
}

/**
 * Множество ID подборок из «Идей», уже добавленных в `state.myPacks`.
 * @param {readonly import("./ideasTypes.js").UserPack[]} myPacks
 * @returns {Set<string>}
 */
export function getAddedIdeaPackIds(myPacks) {
  /** @type {Set<string>} */
  const ids = new Set();
  for (const item of myPacks) {
    if (item.source === "idea") {
      ids.add(item.ideaPackId || item.id);
    }
  }
  return ids;
}

/**
 * Следующее число видимых карточек для батчевой догрузки по 4.
 * @param {number} current
 * @param {number} total
 * @param {number} [batchSize]
 * @returns {number}
 */
export function computeNextVisibleCount(current, total, batchSize = FEED_BATCH_SIZE) {
  if (total <= 0) return 0;
  return Math.min(total, Math.max(0, current) + Math.max(1, batchSize));
}
