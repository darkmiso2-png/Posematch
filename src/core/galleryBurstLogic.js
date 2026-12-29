import { computeBestTakeShotIds } from "./galleryV2Logic.js";
import { t } from "./i18n.js";
import { clamp } from "./poseMath.js";

/**
 * @typedef {{ kind: "burstGroup", groupId: string, shots: import("./types.js").CapturedShot[] }} GalleryStripBurstGroupItem
 * @typedef {{ kind: "single", shot: import("./types.js").CapturedShot }} GalleryStripSingleItem
 * @typedef {GalleryStripBurstGroupItem | GalleryStripSingleItem} GalleryStripItem
 * @typedef {{ inGroup: boolean, isBest: boolean, displayIndex: number, displayCount: number, labelText: string, wasCollapsedSingle: boolean }} ShotBurstMeta
 */

/** @param {import("./types.js").CapturedShot | null | undefined} shot */
const getGroupId = (shot) =>
  typeof shot?.burstGroupId === "string" ? shot.burstGroupId.trim() : "";

/** @param {import("./types.js").CapturedShot} s */
const qualityOf = (s) => {
  const raw = Number.isFinite(s.burstQualityScore) ? s.burstQualityScore : s.score;
  return Number.isFinite(raw) ? clamp(Math.round(/** @type {number} */ (raw)), 0, 100) : 0;
};

/**
 * Сортирует выжившие дубли серии по 1-based `burstIndex` (фоллбэк `createdAt`).
 * @param {readonly import("./types.js").CapturedShot[]} list
 * @returns {import("./types.js").CapturedShot[]}
 */
function sortBurstSiblings(list) {
  return list
    .map((shot, order) => ({ shot, order }))
    .sort((a, b) => {
      const iA = Number.isFinite(a.shot.burstIndex)
        ? /** @type {number} */ (a.shot.burstIndex)
        : 1e9;
      const iB = Number.isFinite(b.shot.burstIndex)
        ? /** @type {number} */ (b.shot.burstIndex)
        : 1e9;
      if (iA !== iB) return iA - iB;
      const tA = Number.isFinite(a.shot.createdAt) ? a.shot.createdAt : 0;
      const tB = Number.isFinite(b.shot.createdAt) ? b.shot.createdAt : 0;
      return tA !== tB ? tA - tB : a.order - b.order;
    })
    .map((item) => item.shot);
}

/**
 * @param {readonly import("./types.js").CapturedShot[]} shots
 * @returns {Map<string, import("./types.js").CapturedShot[]>}
 */
function collectGroups(shots) {
  /** @type {Map<string, import("./types.js").CapturedShot[]>} */
  const map = new Map();
  for (const s of shots) {
    const gid = getGroupId(s);
    if (!gid) continue;
    const arr = map.get(gid);
    if (arr) arr.push(s);
    else map.set(gid, [s]);
  }
  return map;
}

/**
 * Выбирает победителя активной серии (>= 2 дублей), динамически переизбирая лучший
 * по `burstQualityScore ?? score` (tie-break новейший) при удалении исходного победителя.
 * @param {readonly import("./types.js").CapturedShot[]} sorted
 * @returns {string | null}
 */
function pickBurstWinnerId(sorted) {
  if (sorted.length < 2) return null;
  const explicit = sorted.filter((s) => s.isBurstBest === true);
  const pool = explicit.length > 0 ? explicit : sorted;
  let best = pool[0];
  let bestQ = qualityOf(best);
  let bestTs = Number.isFinite(best.createdAt) ? best.createdAt : 0;
  let bestIdx = Number.isFinite(best.burstIndex) ? /** @type {number} */ (best.burstIndex) : 0;
  for (let i = 1; i < pool.length; i += 1) {
    const c = pool[i];
    const q = qualityOf(c);
    const ts = Number.isFinite(c.createdAt) ? c.createdAt : 0;
    const idx = Number.isFinite(c.burstIndex) ? /** @type {number} */ (c.burstIndex) : 0;
    if (q > bestQ || (q === bestQ && (ts > bestTs || (ts === bestTs && idx > bestIdx)))) {
      best = c;
      bestQ = q;
      bestTs = ts;
      bestIdx = idx;
    }
  }
  return explicit.length === 0 && bestQ <= 0 ? null : best.id;
}

/**
 * Группирует >= 2 выживших дубля с общим `burstGroupId` в `{ kind: "burstGroup" }`;
 * одиночные или схлопнувшиеся (< 2) кадры отдаёт как `{ kind: "single" }`.
 * @param {readonly import("./types.js").CapturedShot[]} shots
 * @returns {GalleryStripItem[]}
 */
export function buildGalleryStripItems(shots) {
  if (!Array.isArray(shots) || shots.length === 0) return [];
  const groups = collectGroups(shots);
  /** @type {Set<string>} */
  const emitted = new Set();
  /** @type {GalleryStripItem[]} */
  const items = [];
  for (const shot of shots) {
    const gid = getGroupId(shot);
    const siblings = gid ? groups.get(gid) : null;
    if (gid && siblings && siblings.length >= 2) {
      if (emitted.has(gid)) continue;
      emitted.add(gid);
      items.push({ kind: "burstGroup", groupId: gid, shots: sortBurstSiblings(siblings) });
    } else {
      items.push({ kind: "single", shot });
    }
  }
  return items;
}

/**
 * Разворачивает `buildGalleryStripItems(shots)` в плоский визуальный порядок плёнки
 * (серии по возрастанию `burstIndex`, одиночные — на своих позициях) без мутации входа.
 * @param {readonly import("./types.js").CapturedShot[]} shots
 * @returns {import("./types.js").CapturedShot[]}
 */
export function flattenGalleryStripShots(shots) {
  const items = buildGalleryStripItems(shots);
  /** @type {import("./types.js").CapturedShot[]} */
  const flat = [];
  for (const item of items) {
    if (item.kind === "burstGroup") flat.push(...item.shots);
    else flat.push(item.shot);
  }
  return flat;
}

/**
 * Возвращает серийные метаданные выбранного кадра (для `.gal-meta-subrow` и `#gal-best-inline`).
 * @param {import("./types.js").CapturedShot | null | undefined} shot
 * @param {readonly import("./types.js").CapturedShot[]} allShots
 * @param {unknown} [lang]
 * @returns {ShotBurstMeta}
 */
export function resolveShotBurstMeta(shot, allShots, lang = "RU") {
  const gid = getGroupId(shot);
  const empty = { inGroup: false, isBest: false, displayIndex: 1, displayCount: 1 };
  if (!shot || !gid) return { ...empty, labelText: "", wasCollapsedSingle: false };
  const siblings = sortBurstSiblings(allShots.filter((s) => getGroupId(s) === gid));
  if (siblings.length < 2) {
    return { ...empty, labelText: t("gal.singleShot", lang), wasCollapsedSingle: true };
  }
  const pos = siblings.findIndex((s) => s.id === shot.id);
  const displayIndex = pos >= 0 ? pos + 1 : 1;
  return {
    inGroup: true,
    isBest: pickBurstWinnerId(siblings) === shot.id,
    displayIndex,
    displayCount: siblings.length,
    labelText: t("gal.takeLabel", lang, { n: displayIndex, total: siblings.length }),
    wasCollapsedSingle: false
  };
}

/**
 * Объединяет победителей серий `[2.2]` и «Лучшие дубли» среди не-серийных кадров.
 * @param {readonly import("./types.js").CapturedShot[]} shots
 * @returns {Set<string>}
 */
export function computeEffectiveBestShotIds(shots) {
  if (!Array.isArray(shots) || shots.length === 0) return new Set();
  const groups = collectGroups(shots);
  /** @type {Set<string>} */
  const active = new Set();
  /** @type {Set<string>} */
  const winners = new Set();
  for (const [gid, siblings] of groups.entries()) {
    if (siblings.length < 2) continue;
    active.add(gid);
    const id = pickBurstWinnerId(sortBurstSiblings(siblings));
    if (id) winners.add(id);
  }
  const standalone = shots.filter((s) => !active.has(getGroupId(s)));
  for (const id of computeBestTakeShotIds(standalone)) winners.add(id);
  return winners;
}
