/**
 * @typedef {import("./ideasTypes.js").IdeaConditionId} IdeaConditionId
 * @typedef {import("./ideasTypes.js").IdeaPackTag} IdeaPackTag
 * @typedef {import("./ideasTypes.js").IdeaShelfId} IdeaShelfId
 * @typedef {import("./ideasTypes.js").SurpriseContext} SurpriseContext
 * @typedef {import("./ideasTypes.js").SurpriseHomeProp} SurpriseHomeProp
 * @typedef {Omit<import("./ideasTypes.js").IdeaPoseSpec, "coords">} StockIdeaPoseSpec
 * @typedef {Omit<import("./ideasTypes.js").IdeaPackSpec, "poses"> & { poses: StockIdeaPoseSpec[] }} StockIdeaPackSpec
 * @typedef {"opal" | "lilac" | "blush" | "amber" | "ice" | "pearl" | "dusk" | "slate"} PackBgKey
 * @typedef {{ isBackView?: boolean, photoPosition?: string, contexts?: SurpriseContext[], homeProp?: SurpriseHomeProp | null, bg?: PackBgKey }} PoseOpts
 * @typedef {{ isHero?: boolean, heroBadge?: string, photoPosition?: string, shelves?: IdeaShelfId[], contexts?: SurpriseContext[], framingSummary?: string }} PackOpts
 */

const BG_ROWS = [
  "lilac|72% 22%,rgba(199,210,254,0.22)|24% 78%,rgba(249,168,212,0.16)|158deg,#222738,#10131B",
  "blush|28% 22%,rgba(249,168,212,0.20)|74% 78%,rgba(199,210,254,0.20)|158deg,#242536,#10131A",
  "amber|76% 22%,rgba(253,230,138,0.20)|24% 78%,rgba(199,210,254,0.18)|158deg,#252634,#10131A",
  "ice|28% 22%,rgba(186,230,253,0.22)|74% 78%,rgba(199,210,254,0.20)|156deg,#1F2736,#10131B",
  "pearl|74% 24%,rgba(226,232,240,0.18)|24% 76%,rgba(199,210,254,0.20)|156deg,#1F2533,#10131A",
  "dusk|74% 22%,rgba(253,230,138,0.18)|26% 78%,rgba(249,168,212,0.18)|158deg,#262435,#10121A",
  "slate|30% 24%,rgba(199,210,254,0.20)|74% 80%,rgba(186,230,253,0.16)|160deg,#202533,#10131A"
];
const BG_CYCLE = /** @type {const} */ ([
  "lilac",
  "blush",
  "ice",
  "amber",
  "pearl",
  "dusk",
  "slate"
]);
const FRAMINGS =
  "Полный рост|Портрет|По пояс|По пояс и портрет|Полный рост|Полный рост и портрет|Полный рост и по пояс|Полный рост, по пояс и портрет".split(
    "|"
  );

/** @type {Record<string, string>} */
const bgMap = {
  opal: "radial-gradient(circle at 82% 24%, var(--coat-ambient-1), transparent 48%), radial-gradient(circle at 26% 84%, var(--coat-ambient-2), transparent 54%), linear-gradient(148deg, #212636 0%, #141722 52%, #0E1016 100%)"
};
for (const r of BG_ROWS) {
  const [k, a, b, g] = r.split("|");
  bgMap[k] =
    `radial-gradient(circle at ${a}, transparent 46%), radial-gradient(circle at ${b}, transparent 52%), linear-gradient(${g})`;
}
/** @type {Readonly<Record<PackBgKey, string>>} */
export const PACK_BGS = Object.freeze(/** @type {Record<PackBgKey, string>} */ (bgMap));

/** @param {string} spec @param {string} coachTip @param {string} coachTipEn @param {PoseOpts} [opts] @returns {StockIdeaPoseSpec} */
export function makePose(spec, coachTip, coachTipEn, opts) {
  const [id, fr, mode, pitch, file, conds, title, titleEn] = spec.split("|");
  return {
    id,
    title,
    titleEn,
    framing: /** @type {import("./types.js").PoseFraming} */ (fr),
    trackingMode: /** @type {import("./types.js").TrackingMode} */ (mode),
    targetPitchDeg: pitch === "" ? null : Number(pitch),
    photoUrl: file || "",
    conditions: /** @type {IdeaConditionId[]} */ (conds ? conds.split(",") : []),
    coachTip,
    coachTipEn,
    ...opts,
    bg: opts?.bg ? PACK_BGS[opts.bg] : ""
  };
}

/** @param {string} header @param {readonly [string, string, string, string, string]} copy @param {readonly StockIdeaPoseSpec[]} rawPoses @param {PackOpts} [opts] @returns {StockIdeaPackSpec} */
export function makePack(header, copy, rawPoses, opts) {
  const [id, slug, title, bgRaw, tierRaw, propRaw, tagsCsv, condsCsv] = header.split("|");
  const bg = /** @type {PackBgKey} */ (bgRaw || "lilac");
  const tier = /** @type {import("./ideasTypes.js").IdeaPackTier} */ (tierRaw || "signature");
  const tags = /** @type {IdeaPackTag[]} */ (tagsCsv.split(","));
  const [description, teaser, teaserEn, coachTip, coachTipEn] = copy;
  const coverPhotoUrl = `./assets/images/pack-${slug}.webp`;
  const start = Math.max(0, BG_CYCLE.indexOf(/** @type {any} */ (bg)));
  const poses = rawPoses.map((pose, idx) => {
    const photoUrl = !pose.photoUrl ? coverPhotoUrl : `./assets/packs/${slug}/${pose.photoUrl}`;
    const pos = pose.photoPosition || (idx === 0 ? opts?.photoPosition : undefined);
    const pBg = pose.bg || PACK_BGS[BG_CYCLE[(start + idx) % BG_CYCLE.length]];
    return { ...pose, photoUrl, bg: pBg, ...(pos ? { photoPosition: pos } : {}) };
  });
  const has = (/** @type {string} */ k) => poses.some((p) => p.framing === k);
  const mask = (has("full") ? 4 : 0) | (has("waist") ? 2 : 0) | (has("closeup") ? 1 : 0);
  const shelves = /** @type {IdeaShelfId[]} */ (
    ["signature", "duo", "home"].filter((k) =>
      k === "signature" ? tier === "signature" : tags.includes(/** @type {IdeaPackTag} */ (k))
    )
  );
  const contexts = /** @type {SurpriseContext[]} */ ([
    "anywhere",
    ...["home", "street", "duo"].filter((k) => tags.includes(/** @type {IdeaPackTag} */ (k)))
  ]);
  return {
    id,
    title,
    framingSummary: FRAMINGS[mask],
    description,
    author: "Редакция Pozy",
    priceRub: null,
    tier,
    shelves,
    conditions: /** @type {IdeaConditionId[]} */ (condsCsv.split(",")),
    contexts,
    homeProp: /** @type {SurpriseHomeProp | null} */ (propRaw || null),
    teaser,
    teaserEn,
    coachTip,
    coachTipEn,
    tags,
    accentBg: PACK_BGS[bg],
    coverPhotoUrl,
    ...opts,
    poses
  };
}
