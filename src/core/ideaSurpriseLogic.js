import { t } from "./i18n.js";
import { getIdeaPackMeta, getIdeaPoseMetaEntry } from "./ideaPacksMeta.js";

const SURPRISE_SWIPE_THRESHOLD_PX = 74;
export const SURPRISE_DRAG_THRESHOLD_PX = 54;
const SURPRISE_SWIPE_AXIS_LOCK_PX = 7;
export const SURPRISE_TAP_SLOP_PX = 8;
const SURPRISE_FLICK_VELOCITY_PX_MS = 0.45;
export const SURPRISE_DRAG_FLICK_VELOCITY_PX_MS = 0.32;
export const SURPRISE_HISTORY_LIMIT = 20;

/** @type {readonly [import("./ideasTypes.js").SurpriseContext, string][]} */
export const SURPRISE_CONTEXT_CHIPS = Object.freeze([
  ["anywhere", "Где угодно"],
  ["home", "Дома"],
  ["street", "Улица"],
  ["duo", "Вдвоём"]
]);

/** @type {readonly [import("./ideasTypes.js").SurpriseHomeProp, string][]} */
export const SURPRISE_HOME_PROP_CHIPS = Object.freeze([
  ["no_props", "Без всего"],
  ["chair", "Есть стул"],
  ["mirror", "Зеркало"],
  ["bare_wall", "Стена"]
]);

/**
 * Локализованные чипы контекста «Подкинь идею» (`RU | EN`).
 * @param {unknown} [lang]
 * @returns {Array<[import("./ideasTypes.js").SurpriseContext, string]>}
 */
export function getSurpriseContextChips(lang = "RU") {
  return [
    ["anywhere", t("ideas.ctxAnywhere", lang)],
    ["home", t("ideas.ctxHome", lang)],
    ["street", t("ideas.ctxStreet", lang)],
    ["duo", t("ideas.ctxDuo", lang)]
  ];
}

/**
 * Локализованные чипы домашнего реквизита «Подкинь идею» (`RU | EN`).
 * @param {unknown} [lang]
 * @returns {Array<[import("./ideasTypes.js").SurpriseHomeProp, string]>}
 */
export function getSurpriseHomePropChips(lang = "RU") {
  return [
    ["no_props", t("ideas.propNone", lang)],
    ["chair", t("ideas.propChair", lang)],
    ["mirror", t("ideas.propMirror", lang)],
    ["bare_wall", t("ideas.propWall", lang)]
  ];
}

/**
 * Вычисляет контексты пака из тегов, если явные метаданные не заданы.
 * @param {import("./ideasTypes.js").IdeaPack} pack
 * @returns {import("./ideasTypes.js").SurpriseContext[]}
 */
function inferContextsFromTags(pack) {
  /** @type {import("./ideasTypes.js").SurpriseContext[]} */
  const contexts = ["anywhere"];
  const tags = Array.isArray(pack.tags) ? pack.tags : [];
  if (tags.includes("home")) contexts.push("home");
  if (tags.includes("street")) contexts.push("street");
  if (tags.includes("duo") || tags.includes("couple")) contexts.push("duo");
  return contexts;
}

/**
 * Перемешивает позы разных паков по кругу (round-robin), чтобы подряд не шли позы одного пака.
 * @param {readonly import("./ideasTypes.js").SurprisePoolItem[]} items
 * @returns {import("./ideasTypes.js").SurprisePoolItem[]}
 */
function interleaveByPack(items) {
  /** @type {Map<string, import("./ideasTypes.js").SurprisePoolItem[]>} */
  const buckets = new Map();
  for (const item of items) {
    const key = item.pack.id;
    const list = buckets.get(key);
    if (list) list.push(item);
    else buckets.set(key, [item]);
  }
  const queues = [...buckets.values()];
  /** @type {import("./ideasTypes.js").SurprisePoolItem[]} */
  const out = [];
  let depth = 0;
  let remaining = true;
  while (remaining) {
    remaining = false;
    for (const q of queues) {
      if (depth < q.length) {
        out.push(q[depth]);
        if (depth + 1 < q.length) remaining = true;
      }
    }
    depth += 1;
  }
  return out;
}

/**
 * Собирает пул карточек для колоды «Подкинь идею» (Signature всегда первыми,
 * внутри каждого уровня паки чередуются round-robin).
 * При context !== "home" параметр homeProp игнорируется.
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} packs
 * @param {import("./ideasTypes.js").SurpriseContext} [context]
 * @param {import("./ideasTypes.js").SurpriseHomeProp | null} [homeProp]
 * @returns {import("./ideasTypes.js").SurprisePoolItem[]}
 */
export function buildSurprisePool(packs, context = "anywhere", homeProp = null) {
  if (!Array.isArray(packs) || packs.length === 0) return [];
  const activeProp = context === "home" ? homeProp : null;

  /** @type {import("./ideasTypes.js").SurprisePoolItem[]} */
  const signatureItems = [];
  /** @type {import("./ideasTypes.js").SurprisePoolItem[]} */
  const baseItems = [];

  for (const pack of packs) {
    if (!pack || !Array.isArray(pack.poses)) continue;
    const packMeta = getIdeaPackMeta(pack.id);
    const packContexts = packMeta?.contexts ? [...packMeta.contexts] : inferContextsFromTags(pack);
    const targetBucket = pack.tier === "signature" ? signatureItems : baseItems;

    for (const pose of pack.poses) {
      if (!pose) continue;
      const poseMeta = getIdeaPoseMetaEntry(pose.id);
      const contexts = poseMeta ? [...poseMeta.contexts] : [...packContexts];
      const itemHomeProp = poseMeta ? poseMeta.homeProp : (packMeta?.homeProp ?? null);
      if (context !== "anywhere" && !contexts.includes(context)) continue;
      if (activeProp && itemHomeProp !== activeProp) continue;

      const conditions = poseMeta
        ? [...poseMeta.conditions]
        : pack.conditions
          ? [...pack.conditions]
          : packMeta
            ? [...packMeta.conditions]
            : /** @type {import("./ideasTypes.js").IdeaConditionId[]} */ (["no_props"]);

      targetBucket.push({
        pack,
        pose,
        contexts,
        homeProp: itemHomeProp,
        conditions,
        coachTip: poseMeta?.coachTip || pack.coachTip || packMeta?.coachTip || pack.description,
        coachTipEn:
          poseMeta?.coachTipEn ||
          pack.coachTipEn ||
          packMeta?.coachTipEn ||
          "Keep your shoulders relaxed and trust the frame"
      });
    }
  }

  return [...interleaveByPack(signatureItems), ...interleaveByPack(baseItems)];
}

/**
 * Возвращает следующий индекс колоды без повтора текущей карточки при poolLength > 1.
 * @param {number} poolLength
 * @param {number} currentIndex
 * @returns {number}
 */
export function pickNextDeckIndex(poolLength, currentIndex) {
  if (!Number.isFinite(poolLength) || poolLength <= 0) return -1;
  const len = Math.floor(poolLength);
  if (len === 1) return 0;
  const safeCur = Number.isFinite(currentIndex) ? Math.trunc(currentIndex) : -1;
  if (safeCur < 0 || safeCur >= len) return 0;
  return (safeCur + 1) % len;
}

/**
 * Классифицирует отпускание жеста свайпа/тапа на верхней карточке колоды.
 * @param {number} dx
 * @param {number} vx
 * @param {boolean} [axisLocked]
 * @param {number} [thresholdPx]
 * @param {number} [flickVelocity]
 * @returns {"right" | "left" | "tap" | "snapback"}
 */
export function classifySurpriseSwipeRelease(
  dx,
  vx,
  axisLocked = true,
  thresholdPx = SURPRISE_SWIPE_THRESHOLD_PX,
  flickVelocity = SURPRISE_FLICK_VELOCITY_PX_MS
) {
  if (!Number.isFinite(dx) || !Number.isFinite(vx)) return "snapback";
  if (!axisLocked && Math.abs(dx) < SURPRISE_SWIPE_AXIS_LOCK_PX) return "tap";

  const safeThreshold =
    Number.isFinite(thresholdPx) && thresholdPx > 0 ? thresholdPx : SURPRISE_SWIPE_THRESHOLD_PX;
  const safeFlick =
    Number.isFinite(flickVelocity) && flickVelocity > 0
      ? flickVelocity
      : SURPRISE_FLICK_VELOCITY_PX_MS;

  if (Math.abs(dx) >= safeThreshold) return dx > 0 ? "right" : "left";
  if (Math.abs(vx) >= safeFlick) return vx > 0 ? "right" : "left";
  return "snapback";
}

/**
 * Рассчитывает визуальные параметры перетаскивания верхней и следующей карточек.
 * @param {number} dx
 * @param {number} [thresholdPx]
 * @returns {{
 *   rotateDeg: number,
 *   progress01: number,
 *   dir: "left" | "right" | "none",
 *   armed: boolean,
 *   nextScale: number,
 *   nextOpacity: number,
 *   nextRotateDeg: number,
 *   nextOffsetX: number
 * }}
 */
export function computeSwipeVisuals(dx, thresholdPx = SURPRISE_SWIPE_THRESHOLD_PX) {
  const safeDx = Number.isFinite(dx) ? dx : 0;
  const safeThreshold =
    Number.isFinite(thresholdPx) && thresholdPx > 0 ? thresholdPx : SURPRISE_SWIPE_THRESHOLD_PX;
  const absDx = Math.abs(safeDx);
  const progress01 = Math.max(0, Math.min(1, absDx / safeThreshold));
  const rotateDeg = Math.max(-16, Math.min(16, (safeDx / safeThreshold) * 12));
  const dir = absDx <= 16 ? "none" : safeDx > 0 ? "right" : "left";
  const armed = absDx >= safeThreshold;
  const nextScale = 0.935 + (1 - 0.935) * progress01;
  const nextOpacity = 0.44 + (1 - 0.44) * progress01;
  const nextRotateDeg = 2.5 * (1 - progress01);
  const nextOffsetX = 18 * (1 - progress01);
  return { rotateDeg, progress01, dir, armed, nextScale, nextOpacity, nextRotateDeg, nextOffsetX };
}

/**
 * Вычисляет мгновенную горизонтальную скорость флика (px/ms) за последнее окно времени.
 * Если палец замер дольше `staleMs` перед отпусканием, возвращает `0` (срабатывает только дистанция).
 * @param {readonly { x: number, t: number }[]} samples
 * @param {number} nowTs
 * @param {number} [windowMs]
 * @param {number} [staleMs]
 * @returns {number}
 */
export function computeRecentFlickVelocity(samples, nowTs, windowMs = 85, staleMs = 120) {
  if (!Array.isArray(samples) || samples.length < 2 || !Number.isFinite(nowTs)) return 0;
  const last = samples[samples.length - 1];
  if (!Number.isFinite(last?.x) || !Number.isFinite(last?.t)) return 0;
  if (nowTs - last.t > staleMs) return 0;

  /** @type {{ x: number, t: number } | null} */
  let ref = null;
  const cutoff = last.t - windowMs;
  for (let i = samples.length - 2; i >= 0; i -= 1) {
    const pt = samples[i];
    if (!Number.isFinite(pt?.x) || !Number.isFinite(pt?.t)) continue;
    if (pt.t < cutoff) {
      if (!ref) ref = pt;
      break;
    }
    ref = pt;
  }
  if (!ref) return 0;
  const dt = Math.max(8, last.t - ref.t);
  return (last.x - ref.x) / dt;
}

/**
 * Иммутабельно добавляет запись в историю свайпов с ограничением глубины.
 * @param {readonly import("./ideasTypes.js").SurpriseHistoryEntry[]} history
 * @param {import("./ideasTypes.js").SurpriseHistoryEntry} entry
 * @param {number} [limit]
 * @returns {import("./ideasTypes.js").SurpriseHistoryEntry[]}
 */
export function pushSurpriseHistory(history, entry, limit = SURPRISE_HISTORY_LIMIT) {
  const base = Array.isArray(history) ? history : [];
  const safeLimit =
    Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : SURPRISE_HISTORY_LIMIT;
  return [...base, entry].slice(-safeLimit);
}
