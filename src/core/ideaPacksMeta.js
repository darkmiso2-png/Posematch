import { IDEA_PACK_SPECS_A } from "./ideaPacksCatalogA.js";
import { IDEA_PACK_SPECS_B } from "./ideaPacksCatalogB.js";
import { IDEA_PACK_SPECS_C } from "./ideaPacksCatalogC.js";
import { IDEA_PACK_SPECS_D } from "./ideaPacksCatalogD.js";

/**
 * @typedef {import("./ideasTypes.js").IdeaConditionId} IdeaConditionId
 * @typedef {import("./ideasTypes.js").IdeaPackMetaEntry} IdeaPackMetaEntry
 * @typedef {import("./ideasTypes.js").IdeaPoseMetaEntry} IdeaPoseMetaEntry
 * @typedef {import("./ideasTypes.js").SurpriseContext} SurpriseContext
 * @typedef {import("./ideaCatalogHelpers.js").StockIdeaPackSpec} StockIdeaPackSpec
 */

/** @param {StockIdeaPackSpec} pack @returns {SurpriseContext[]} */
function deriveContexts(pack) {
  if (Array.isArray(pack.contexts) && pack.contexts.length > 0) return [...pack.contexts];
  /** @type {SurpriseContext[]} */
  const out = ["anywhere"];
  if (pack.tags.includes("home")) out.push("home");
  if (pack.tags.includes("street")) out.push("street");
  if (pack.tags.includes("duo") || pack.tags.includes("couple")) out.push("duo");
  return out;
}

/**
 * Builds single-source-of-truth metadata indices from IDEA_PACK_SPECS_A..D.
 * @param {readonly StockIdeaPackSpec[]} specs
 */
function buildMetaMaps(specs) {
  /** @type {Record<string, IdeaPackMetaEntry>} */
  const packMap = {};
  /** @type {Record<string, IdeaPoseMetaEntry>} */
  const poseMap = {};
  for (const pack of specs) {
    const conds = pack.conditions?.length
      ? [...pack.conditions]
      : /** @type {IdeaConditionId[]} */ (["no_props"]);
    const ctxs = deriveContexts(pack);
    const homeProp = pack.homeProp ?? null;
    const tip = pack.coachTip || pack.description;
    const tipEn = pack.coachTipEn || tip;
    packMap[pack.id] = Object.freeze({
      tier: pack.tier || "base",
      shelves: pack.shelves ? [...pack.shelves] : [],
      conditions: conds,
      teaser: pack.teaser || pack.description,
      teaserEn: pack.teaserEn || pack.teaser || pack.description,
      coachTip: tip,
      coachTipEn: tipEn,
      contexts: ctxs,
      homeProp
    });
    for (const pose of pack.poses) {
      poseMap[pose.id] = Object.freeze({
        packId: pack.id,
        titleEn: pose.titleEn || pose.title,
        conditions: pose.conditions?.length ? [...pose.conditions] : [...conds],
        contexts: pose.contexts?.length ? [...pose.contexts] : [...ctxs],
        homeProp: pose.homeProp !== undefined ? pose.homeProp : homeProp,
        coachTip: pose.coachTip || tip,
        coachTipEn: pose.coachTipEn || tipEn
      });
    }
  }
  return { packMap: Object.freeze(packMap), poseMap: Object.freeze(poseMap) };
}

const { packMap: PACK_META_MAP, poseMap: POSE_META_MAP } = buildMetaMaps([
  ...IDEA_PACK_SPECS_A,
  ...IDEA_PACK_SPECS_B,
  ...IDEA_PACK_SPECS_C,
  ...IDEA_PACK_SPECS_D
]);

/**
 * Возвращает метаданные пака по его ID.
 * @param {string | null | undefined} packId
 * @returns {IdeaPackMetaEntry | null}
 */
export function getIdeaPackMeta(packId) {
  if (typeof packId !== "string") return null;
  return Object.prototype.hasOwnProperty.call(PACK_META_MAP, packId) ? PACK_META_MAP[packId] : null;
}

/**
 * Возвращает метаданные позы из каталога идей по её ID.
 * @param {string | null | undefined} poseId
 * @returns {IdeaPoseMetaEntry | null}
 */
export function getIdeaPoseMetaEntry(poseId) {
  if (typeof poseId !== "string") return null;
  return Object.prototype.hasOwnProperty.call(POSE_META_MAP, poseId) ? POSE_META_MAP[poseId] : null;
}
