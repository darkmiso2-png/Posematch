import { IDEA_PACKS } from "./ideaPacksData.js";

export const FEED_BATCH_SIZE = 4;

/** @type {readonly string[]} */
const CREATOR_PACK_ORDER = [
  "pack-business-portrait",
  "pack-espresso-minimal",
  "pack-golden-hour",
  "pack-home-mirror",
  "pack-couple-home",
  "pack-street-style"
];

/** @type {readonly string[]} */
const FREE_START_PACK_ORDER = [
  "pack-cafe-window",
  "pack-editorial-closeup",
  "pack-couple-cafe",
  "pack-home-morning",
  "pack-street-style",
  "pack-golden-hour"
];

/** @type {readonly string[]} */
const ALL_COLLECTION_PACK_ORDER = [
  "pack-home-morning",
  "pack-couple-frames",
  "pack-home-mirror",
  "pack-couple-home",
  "pack-street-style",
  "pack-couple-cafe",
  "pack-golden-hour",
  "pack-editorial-closeup",
  "pack-cafe-window",
  "pack-business-portrait",
  "pack-espresso-minimal"
];

/**
 * Склонение слова «подборка» для счётчиков на экране «Идеи».
 * @param {number} count
 * @returns {string}
 */
export function pluralCollections(count) {
  const n = Math.max(0, Math.floor(count));
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} подборка`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} подборки`;
  return `${n} подборок`;
}

/**
 * Первая буква никнейма фотографа для аватара полки «От фотографов».
 * @param {string | undefined} handle
 * @returns {string}
 */
export function getHandleInitial(handle) {
  if (typeof handle !== "string") return "P";
  const clean = handle.replace(/^@/, "").trim();
  return clean ? clean[0].toUpperCase() : "P";
}

/**
 * Возвращает Hero-подборку («Выбор недели»).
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
 * Подборки для полки «От фотографов».
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} [packs]
 * @returns {import("./ideasTypes.js").IdeaPack[]}
 */
export function getCreatorPacks(packs = IDEA_PACKS) {
  return sortPacksByOrder(
    packs.filter((p) => Boolean(p.authorHandle)),
    CREATOR_PACK_ORDER
  );
}

/**
 * Подборки для полки «Бесплатный старт».
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} [packs]
 * @returns {import("./ideasTypes.js").IdeaPack[]}
 */
export function getFreeStartPacks(packs = IDEA_PACKS) {
  return sortPacksByOrder(
    packs.filter((p) => p.priceRub === null && !p.isHero),
    FREE_START_PACK_ORDER
  );
}

/**
 * Список всех подборок (кроме Hero) для 2-колоночной сетки режима «Все».
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} [packs]
 * @returns {import("./ideasTypes.js").IdeaPack[]}
 */
export function getAllCollectionPacks(packs = IDEA_PACKS) {
  return sortPacksByOrder(
    packs.filter((p) => !p.isHero),
    ALL_COLLECTION_PACK_ORDER
  );
}

/**
 * Подборки по выбранному сценарию-фильтру.
 * @param {import("./ideasTypes.js").IdeaFilter} filter
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} [packs]
 * @returns {import("./ideasTypes.js").IdeaPack[]}
 */
export function getFilteredIdeaPacks(filter, packs = IDEA_PACKS) {
  if (filter === "all") return getAllCollectionPacks(packs);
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
 * Заголовок и подзаголовок подэкрана полки (`creators` | `free`).
 * @param {import("./ideasTypes.js").IdeaShelfId} shelf
 * @param {number} creatorCount
 * @returns {{ title: string, subtitle: string }}
 */
export function getShelfMeta(shelf, creatorCount) {
  if (shelf === "creators") {
    return {
      title: "От фотографов",
      subtitle: `Авторские подборки · ${pluralCollections(creatorCount)}`
    };
  }
  return {
    title: "Бесплатный старт",
    subtitle: "Бесплатные подборки · работают офлайн"
  };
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
