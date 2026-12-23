import { FRAMING_LABELS } from "./constants.js";
import { IDEA_PACK_SPECS_A } from "./ideaPacksCatalogA.js";
import { IDEA_PACK_SPECS_B } from "./ideaPacksCatalogB.js";
import { getIdeaPackMeta, getIdeaPoseMetaEntry } from "./ideaPacksMeta.js";
import { cloneLandmarks } from "./poseMath.js";
import { decodeStockPhotoLandmarks, getStockPhotoAspect } from "./stockPhotoCatalog.js";

/**
 * @typedef {Omit<import("./ideasTypes.js").IdeaPoseSpec, "coords">} StockIdeaPoseSpec
 * @typedef {Omit<import("./ideasTypes.js").IdeaPackSpec, "poses"> & { poses: StockIdeaPoseSpec[] }} StockIdeaPackSpec
 */

/** @type {readonly [import("./ideasTypes.js").IdeaFilter, string][]} */
export const IDEA_FILTERS = [
  ["all", "Все"],
  ["signature", "Signature"],
  ["home", "Дома"],
  ["street", "Улица"],
  ["portrait", "Портрет"],
  ["duo", "Вдвоём"]
];

/**
 * Собирает объект PoseReference из спецификации идеи/демо-позы, читая точные
 * Heavy+FlipTTA координаты и пропорции из `stockPhotoCatalog.js`.
 * @param {StockIdeaPoseSpec} spec
 * @returns {import("./types.js").PoseReference}
 */
function buildIdeaPose(spec) {
  const landmarks = decodeStockPhotoLandmarks(spec.photoUrl, spec.framing);
  const category =
    spec.framing === "closeup" ? "portrait" : spec.framing === "waist" ? "portrait" : "fullbody";
  return {
    id: spec.id,
    name: spec.title,
    source: "preset",
    category,
    framing: spec.framing,
    framingLabel: FRAMING_LABELS[spec.framing] || FRAMING_LABELS.full,
    favorite: false,
    isCustom: false,
    imageDataUrl: "",
    ...(spec.photoUrl ? { photoUrl: spec.photoUrl } : {}),
    ...(spec.photoPosition ? { photoPosition: spec.photoPosition } : {}),
    bg: spec.bg,
    aspect: getStockPhotoAspect(spec.photoUrl),
    landmarks,
    autoLandmarks: cloneLandmarks(landmarks),
    autoDetected: true,
    trackingMode: /** @type {const} */ ("skeleton"),
    ...(typeof spec.targetPitchDeg === "number" ? { targetPitchDeg: spec.targetPitchDeg } : {}),
    createdAt: 0
  };
}

/**
 * Собирает подборку IdeaPack и синхронизирует `poseCount` с реальным числом превью в `poses`.
 * @param {StockIdeaPackSpec} spec
 * @returns {import("./ideasTypes.js").IdeaPack}
 */
function buildIdeaPack(spec) {
  const poses = spec.poses.map(buildIdeaPose);
  const meta = getIdeaPackMeta(spec.id);
  const tier = spec.tier || meta?.tier || "base";
  const shelves = spec.shelves ? [...spec.shelves] : meta ? [...meta.shelves] : [];
  const conditions = spec.conditions ? [...spec.conditions] : meta ? [...meta.conditions] : [];
  const teaser = spec.teaser || meta?.teaser;
  const teaserEn = spec.teaserEn || meta?.teaserEn;
  const coachTip = spec.coachTip || meta?.coachTip;
  const coachTipEn = spec.coachTipEn || meta?.coachTipEn;
  return {
    id: spec.id,
    title: spec.title,
    poseCount: poses.length,
    framingSummary: spec.framingSummary,
    description: spec.description,
    author: spec.author,
    priceRub: spec.priceRub ?? null,
    tier,
    shelves,
    conditions,
    ...(teaser ? { teaser } : {}),
    ...(teaserEn ? { teaserEn } : {}),
    ...(coachTip ? { coachTip } : {}),
    ...(coachTipEn ? { coachTipEn } : {}),
    ...(spec.isHero ? { isHero: spec.isHero } : {}),
    ...(spec.heroBadge ? { heroBadge: spec.heroBadge } : {}),
    tags: [...spec.tags],
    accentBg: spec.accentBg,
    ...(spec.coverPhotoUrl ? { coverPhotoUrl: spec.coverPhotoUrl } : {}),
    ...(spec.photoPosition ? { photoPosition: spec.photoPosition } : {}),
    poses
  };
}

/** @type {readonly import("./ideasTypes.js").IdeaPack[]} */
export const IDEA_PACKS = [...IDEA_PACK_SPECS_A, ...IDEA_PACK_SPECS_B].map(buildIdeaPack);

/** @type {readonly StockIdeaPoseSpec[]} */
const DEMO_REFERENCE_SPECS = [
  {
    id: "demo-window",
    title: "У окна",
    framing: "waist",
    targetPitchDeg: 0,
    photoUrl: "./assets/images/pose-chair-sit.webp",
    bg: "radial-gradient(circle at 78% 20%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 20% 78%, rgba(199,210,254,0.20), transparent 52%), linear-gradient(158deg,#222836,#10131A)"
  },
  {
    id: "demo-soft-tilt",
    title: "Мягкий наклон",
    framing: "closeup",
    targetPitchDeg: 15,
    photoUrl: "./assets/images/pose-closeup-portrait.webp",
    bg: "radial-gradient(circle at 30% 22%, rgba(199,210,254,0.24), transparent 46%), radial-gradient(circle at 76% 78%, rgba(153,246,228,0.18), transparent 50%), linear-gradient(156deg,#242A39,#10131B)"
  },
  {
    id: "demo-light-step",
    title: "Лёгкий шаг",
    framing: "full",
    targetPitchDeg: -15,
    photoUrl: "./assets/images/pose-in-motion.webp",
    bg: "radial-gradient(circle at 70% 22%, rgba(153,246,228,0.20), transparent 46%), radial-gradient(circle at 26% 76%, rgba(199,210,254,0.22), transparent 52%), linear-gradient(162deg,#212736,#10131A)"
  }
];

/** @type {readonly import("./types.js").PoseReference[]} */
export const DEMO_REFERENCE_POSES = DEMO_REFERENCE_SPECS.map(buildIdeaPose);

/**
 * Определяет корзину кэша для ассета подборки идей.
 * @param {string | null | undefined} photoUrl
 * @returns {"shell" | "packs"}
 */
export function resolveIdeaAssetCacheBucket(photoUrl) {
  if (typeof photoUrl !== "string") return "shell";
  const clean = photoUrl.trim();
  return /^\.?\/assets\/packs\//i.test(clean) ? "packs" : "shell";
}

/**
 * Возвращает подборку из каталога идей по её ID.
 * @param {string | null | undefined} packId
 * @returns {import("./ideasTypes.js").IdeaPack | null}
 */
export function getIdeaPackById(packId) {
  if (typeof packId !== "string" || !packId.trim()) return null;
  return IDEA_PACKS.find((p) => p.id === packId) || null;
}

/**
 * Возвращает метаданные условий и советов для позы из каталога идей.
 * @param {string | null | undefined} poseId
 * @returns {import("./ideasTypes.js").IdeaPoseMetaEntry | null}
 */
export function getIdeaPoseMeta(poseId) {
  return getIdeaPoseMetaEntry(poseId);
}

/**
 * Находит подборку и позу по идентификатору позы внутри каталога идей.
 * @param {string | null | undefined} poseId
 * @returns {{ pack: import("./ideasTypes.js").IdeaPack, pose: import("./types.js").PoseReference } | null}
 */
export function findIdeaPoseLocation(poseId) {
  const target = typeof poseId === "string" ? poseId.trim() : "";
  if (!target) return null;
  for (const pack of IDEA_PACKS) {
    const pose = pack.poses.find((p) => p.id === target);
    if (pose) return { pack, pose };
  }
  return null;
}
