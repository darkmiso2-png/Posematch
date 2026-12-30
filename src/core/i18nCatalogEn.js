/**
 * Чистый ID-справочник EN-переводов каталога (6 пресетов, 26 паков, 3 демо-позы,
 * 8 framing summaries, фильтры Идей) без мутации `PRESET_DEFINITIONS`, `IDEA_PACKS`,
 * `DEMO_REFERENCE_POSES` или `localStorage`.
 */
import { FRAMING_LABELS } from "./constants.js";
import { normalizeUiLang } from "./i18n.js";
import { getIdeaPackMeta, getIdeaPoseMetaEntry } from "./ideaPacksMeta.js";

/** @type {Readonly<Record<string, readonly string[]>>} */
const PRESET_EN = Object.freeze({
  "stand-straight": Object.freeze(["Standing Straight", "Preset 1", "Стоя прямо"]),
  "half-turn": Object.freeze(["Half Turn", "Preset 2", "Полоборота"]),
  "wall-lean": Object.freeze(["Wall Lean", "Preset 3", "Опора на стену"]),
  "chair-sit": Object.freeze(["Chair Sit", "Preset 4", "Сидя на стуле"]),
  "in-motion": Object.freeze(["In Motion", "Preset 5", "В движении"]),
  "closeup-portrait": Object.freeze(["Close-Up Portrait", "Preset 6", "Крупный портрет"])
});

/** @type {Readonly<Record<string, readonly string[]>>} */
const DEMO_POSE_EN = Object.freeze({
  "demo-window": Object.freeze(["By the Window", "У окна"]),
  "demo-soft-tilt": Object.freeze(["Soft Tilt", "Мягкий наклон"]),
  "demo-light-step": Object.freeze(["Light Step", "Лёгкий шаг"])
});

const PACK_EN_ROWS = Object.freeze([
  "pack-edit-silhouette|Silhouette Architecture|Clean editorial silhouettes from the very first take — from graphic coats to calm portraits.",
  "pack-sig-contrapposto|Runway & Mannerism|Broken axes, S-curves and high-fashion 90s runway movement.",
  "pack-sig-hands|Hand Architecture|Close-ups where your fingers build clean geometry right around your face and eyes.",
  "pack-sig-wideangle|0.5x Wide & Power|Bold 16-24mm perspective, hands reaching toward the lens and deep squats.",
  "pack-sig-noir|Dark Gloss & Noir|Grainy 35mm monochrome character with zero stock smiles.",
  "pack-sig-zerog|Zero Gravity|Handstands, mid-air arches and upside-down lines built for Silhouette & Smart Burst. Warm up and check your footing first.",
  "pack-sig-zerog-drift|Zero-G Street Drift|Six lively street jumps in oversized layers — weightless floats, tilted lines and low diagonal drifts.",
  "pack-sig-zerog-flight|Zero-G Flight & Suit|Six striking mid-air poses in tailored jackets — twists, wide wings and vertical levitation.",
  "pack-sig-runway90s|90s Runway Icons|The iconic back-view turn, blade arms, popped collar, flamingo stance and overhead angle.",
  "pack-sig-streetcinema|Street Nerve & Action|Leather under neon, wind-swept coats, high bar grips and gritty street cinema attitude.",
  "pack-sig-alterego|Alter Ego & Shadow|Two-layer cinematic frames with a double behind you — built for Silhouette mode.",
  "pack-sig-boldduos|Bold Duo|Zero cheesy hugs — pure 90s editorial geometry, wit and street cinema for two.",
  "pack-sig-sculpture|Marble & Antiquity|Sculptural form inspired by classic monochrome photography — hard side light and clean relief.",
  "pack-sig-ultrawide|0.5x Fisheye & Sneakers|Sneaker soles at the lens, giant overhead steps and 14-16mm skate-mag optics.",
  "pack-sig-chair|One Chair, Full Editorial|One regular chair and crisp 90s fashion lines — shootable in any room in 2 minutes.",
  "pack-sig-victory|Victory Screen & Rockstar|Grade S victory screen energy and rock-cover confidence in every gesture.",
  "pack-sig-cybernoir|Cyber Noir & Rain|Wet glass, neon reflections, black leather and headlights — late-night cinema instead of dull shots.",
  "pack-sig-flash90s|90s Flash & Paparazzi|Raw direct flash, no-comment hand blocks and elevator angles — candid night anti-gloss.",
  "pack-sig-voguing|Voguing & Freezes|Sharp 90-degree hand geometry, fashion arches and street dance freezes built for Silhouette.",
  "pack-sig-shadow|Shadow Theater|Your shadow on a bare wall becomes a second character — ideal for home shoots and Silhouette mode.",
  "pack-sig-curvy-editorial|Confident Silhouette (W)|High-fashion sculptural lines for curvy figures — arm architecture, S-curves and zero hesitation.",
  "pack-sig-big-guy|Quiet Power (M)|Editorial menswear posing for broad and tall builds — angles, hand anchors and calm charisma.",
  "pack-sig-avant-hands|Avant-Garde Hands|Iconic palm graphics, 0.5x finger peep and couture broken-wrist accents.",
  "pack-sig-neo-body|Neo-Mannerism & Form|Panther lunges, kneeling contrapposto and architectural full-body curves.",
  "pack-sig-golden-era|Golden Era Posing|Theatrical 70s-80s posing under hard spotlight: classic lunges, arches and a trio pyramid.",
  "pack-edit-city-angles|City & Angles|Easy everyday street poses with expressive low and high angles — simple to shoot solo on any phone."
]);

/** @type {Readonly<Record<string, Readonly<{ title: string, description: string }>>>} */
const PACK_EN = (() => {
  /** @type {Record<string, Readonly<{ title: string, description: string }>>} */
  const map = Object.create(null);
  for (const row of PACK_EN_ROWS) {
    const [id, title, description] = row.split("|");
    map[id] = Object.freeze({ title, description });
  }
  return Object.freeze(map);
})();

/** @type {Readonly<Record<import("./types.js").PoseFraming, string>>} */
const FRAMING_LABELS_EN = Object.freeze({
  full: "Full Body",
  waist: "Waist Up",
  closeup: "Portrait"
});

/** @type {Readonly<Record<string, string>>} */
const FRAMING_SUMMARY_EN = Object.freeze({
  "Полный рост": "Full body",
  Портрет: "Portrait",
  "По пояс": "Waist up",
  "По пояс и портрет": "Waist up and portrait",
  "Полный рост и портрет": "Full body and portrait",
  "Полный рост и по пояс": "Full body and waist up",
  "Полный рост, по пояс и портрет": "Full body, waist up and portrait",
  "Своя подборка": "Custom collection"
});

/** @type {Readonly<Record<string, string>>} */
const FRAMING_SUMMARY_RU_LOWER = Object.freeze(
  Object.fromEntries(Object.entries(FRAMING_SUMMARY_EN).map(([ru, en]) => [en.toLowerCase(), ru]))
);

/** @type {Readonly<Record<import("./ideasTypes.js").IdeaFilter, string>>} */
const IDEA_FILTERS_EN = Object.freeze({
  all: "All",
  signature: "Pozy Picks",
  home: "At Home",
  street: "Street",
  portrait: "Portrait",
  duo: "Duo"
});

/** @type {Readonly<Record<import("./ideasTypes.js").IdeaFilter, string>>} */
const IDEA_FILTERS_RU = Object.freeze({
  all: "Все",
  signature: "Выбор Pozy",
  home: "Дома",
  street: "Улица",
  portrait: "Портрет",
  duo: "Вдвоём"
});

/** @param {string | undefined} id @returns {Readonly<{ title: string, description: string }> | null} */
const lookupPackEn = (id) =>
  typeof id === "string" && Object.prototype.hasOwnProperty.call(PACK_EN, id) ? PACK_EN[id] : null;

/** @param {{ id?: string, name?: string, title?: string, titleEn?: string, isCustom?: boolean, source?: string } | null | undefined} pose @param {unknown} [lang] @returns {string} */
export function getLocalizedPoseName(pose, lang = "RU") {
  if (!pose) return "";
  const fallback =
    typeof pose.name === "string" && pose.name
      ? pose.name
      : typeof pose.title === "string"
        ? pose.title
        : "";
  if (normalizeUiLang(lang) !== "EN") return fallback;
  if (pose.isCustom || pose.source === "custom" || pose.source === "upload") return fallback;
  if (typeof pose.titleEn === "string" && pose.titleEn.trim()) return pose.titleEn.trim();
  const id = typeof pose.id === "string" ? pose.id : "";
  const metaEn = id ? getIdeaPoseMetaEntry(id)?.titleEn : "";
  if (metaEn) return metaEn;
  if (id && Object.prototype.hasOwnProperty.call(PRESET_EN, id)) {
    const [enTitle, , ruTitle] = PRESET_EN[id];
    return !fallback || fallback === ruTitle || fallback === enTitle ? enTitle : fallback;
  }
  if (id && Object.prototype.hasOwnProperty.call(DEMO_POSE_EN, id)) {
    const [enTitle, ruTitle] = DEMO_POSE_EN[id];
    return !fallback || fallback === ruTitle || fallback === enTitle ? enTitle : fallback;
  }
  return fallback;
}

/** @param {{ id?: string, ideaPackId?: string, title?: string, source?: string } | null | undefined} pack @param {unknown} [lang] @returns {string} */
export function getLocalizedPackTitle(pack, lang = "RU") {
  if (!pack) return "";
  const fallback = typeof pack.title === "string" ? pack.title : "";
  if (normalizeUiLang(lang) !== "EN") return fallback;
  if (pack.source === "custom") return fallback;
  return lookupPackEn(pack.id)?.title || lookupPackEn(pack.ideaPackId)?.title || fallback;
}

/** @param {{ id?: string, ideaPackId?: string, description?: string } | null | undefined} pack @param {unknown} [lang] @returns {string} */
export function getLocalizedPackDescription(pack, lang = "RU") {
  if (!pack) return "";
  const fallback = typeof pack.description === "string" ? pack.description : "";
  if (normalizeUiLang(lang) !== "EN") return fallback;
  return (
    lookupPackEn(pack.id)?.description || lookupPackEn(pack.ideaPackId)?.description || fallback
  );
}

/** @param {{ id?: string, ideaPackId?: string, teaser?: string, teaserEn?: string, description?: string } | null | undefined} pack @param {unknown} [lang] @returns {string} */
export function getLocalizedPackTeaser(pack, lang = "RU") {
  if (!pack) return "";
  const meta = getIdeaPackMeta(pack.id || pack.ideaPackId);
  if (normalizeUiLang(lang) === "EN") {
    return pack.teaserEn || meta?.teaserEn || getLocalizedPackDescription(pack, "EN");
  }
  return pack.teaser || meta?.teaser || pack.description || "";
}

/** @param {{ id?: string, ideaPackId?: string, coachTip?: string, coachTipEn?: string, description?: string } | null | undefined} item @param {unknown} [lang] @returns {string} */
export function getLocalizedPackCoachTip(item, lang = "RU") {
  if (!item) return "";
  const packMeta = getIdeaPackMeta(item.id || item.ideaPackId);
  const poseMeta = getIdeaPoseMetaEntry(item.id);
  if (normalizeUiLang(lang) === "EN") {
    return (
      item.coachTipEn ||
      poseMeta?.coachTipEn ||
      packMeta?.coachTipEn ||
      getLocalizedPackDescription(item, "EN")
    );
  }
  return item.coachTip || poseMeta?.coachTip || packMeta?.coachTip || item.description || "";
}

/** @param {{ framingSummary?: string } | string | null | undefined} packOrSummary @param {unknown} [lang] @returns {string} */
export function getLocalizedPackFramingSummary(packOrSummary, lang = "RU") {
  const raw =
    typeof packOrSummary === "string"
      ? packOrSummary
      : typeof packOrSummary?.framingSummary === "string"
        ? packOrSummary.framingSummary
        : "";
  if (!raw) return raw;
  if (normalizeUiLang(lang) === "EN") {
    return Object.prototype.hasOwnProperty.call(FRAMING_SUMMARY_EN, raw)
      ? FRAMING_SUMMARY_EN[raw]
      : raw;
  }
  const key = raw.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(FRAMING_SUMMARY_RU_LOWER, key)
    ? FRAMING_SUMMARY_RU_LOWER[key]
    : raw;
}

/** @param {{ isHero?: boolean, heroBadge?: string } | null | undefined} pack @param {unknown} [lang] @returns {string} */
export function getLocalizedHeroBadge(pack, lang = "RU") {
  if (!pack) return "";
  if (normalizeUiLang(lang) === "EN") {
    if (pack.heroBadge === "Выбор Pozy" || (!pack.heroBadge && pack.isHero)) return "Pozy Pick";
    return pack.heroBadge || "";
  }
  return pack.heroBadge || (pack.isHero ? "Выбор Pozy" : "");
}

/** @param {import("./types.js").PoseFraming | string | null | undefined} framing @param {unknown} [lang] @returns {string} */
export function getLocalizedFramingLabel(framing, lang = "RU") {
  const key = framing === "waist" || framing === "closeup" ? framing : "full";
  return normalizeUiLang(lang) === "EN" ? FRAMING_LABELS_EN[key] : FRAMING_LABELS[key];
}

/** @param {import("./ideasTypes.js").IdeaFilter | string} filterId @param {unknown} [lang] @returns {string} */
export function getLocalizedIdeaFilterLabel(filterId, lang = "RU") {
  const map = normalizeUiLang(lang) === "EN" ? IDEA_FILTERS_EN : IDEA_FILTERS_RU;
  return Object.prototype.hasOwnProperty.call(map, filterId)
    ? map[/** @type {import("./ideasTypes.js").IdeaFilter} */ (filterId)]
    : String(filterId || "");
}
