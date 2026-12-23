import { IDEA_POSE_META_A } from "./ideaPosesMetaA.js";
import { IDEA_POSE_META_B } from "./ideaPosesMetaB.js";

/**
 * @typedef {import("./ideasTypes.js").IdeaPackMetaEntry} IdeaPackMetaEntry
 * @typedef {import("./ideasTypes.js").IdeaPoseMetaEntry} IdeaPoseMetaEntry
 */

/** @type {Readonly<Record<string, IdeaPackMetaEntry>>} */
const IDEA_PACK_META = {
  "pack-cinema-90s": {
    tier: "base",
    shelves: [],
    conditions: ["no_props", "street", "low_angle"],
    teaser: "Неоновый шаг, плечо и длинный силуэт",
    teaserEn: "Neon stride, over-shoulder glance, tall stance",
    coachTip:
      "Опусти телефон чуть ниже пояса и сними на лёгком шаге — получится кадр как из плёночного кино",
    coachTipEn:
      "Drop the phone slightly below waist level and shoot mid-step for a classic 90s film feel",
    contexts: ["anywhere", "street"],
    homeProp: null
  },
  "pack-cafe-window": {
    tier: "base",
    shelves: [],
    conditions: ["chair", "hard_light", "portrait"],
    teaser: "Мягкий свет из окна и уютные руки",
    teaserEn: "Soft side daylight and relaxed hands",
    coachTip:
      "Сядь боком к окну и расслабь плечи — мягкий свет красиво обведёт профиль без лишних ламп",
    coachTipEn:
      "Sit sideways to the daylight and relax your shoulders so soft light shapes your profile",
    contexts: ["anywhere"],
    homeProp: null
  },
  "pack-business-portrait": {
    tier: "base",
    shelves: [],
    conditions: ["no_props", "bare_wall", "portrait"],
    teaser: "Чистые линии плеч для профиля и блога",
    teaserEn: "Clean shoulder lines for profile and brand shots",
    coachTip:
      "Разверни корпус на три четверти и вытяни макушку вверх — взгляд сразу станет собранным и тёплым",
    coachTipEn:
      "Angle your torso three-quarters and lengthen your neck for a calm, confident portrait",
    contexts: ["anywhere"],
    homeProp: null
  },
  "pack-street-style": {
    tier: "base",
    shelves: [],
    conditions: ["no_props", "street", "low_angle"],
    teaser: "Свободный шаг и архитектура города",
    teaserEn: "Easy stride paired with clean city lines",
    coachTip:
      "Сделай несколько шагов на камеру и лови момент между опорой — одежда красиво раскроется в движении",
    coachTipEn:
      "Take a few easy steps toward the lens so your coat and posture catch natural movement",
    contexts: ["anywhere", "street"],
    homeProp: null
  },
  "pack-couple-frames": {
    tier: "base",
    shelves: ["duo"],
    conditions: ["duo", "street", "low_angle"],
    teaser: "Живые кадры вдвоём в городе",
    teaserEn: "Natural duo frames on city walks",
    coachTip:
      "Идите рядом и иногда переглядывайтесь — лучший кадр вдвоём рождается в паузе между смехом",
    coachTipEn:
      "Walk side by side and glance at each other — the warmest duo shot happens between laughs",
    contexts: ["anywhere", "duo", "street"],
    homeProp: null
  },
  "pack-home-morning": {
    tier: "base",
    shelves: ["home"],
    conditions: ["no_props", "home", "high_angle"],
    teaser: "Утренний свет и тихий домашний ритм",
    teaserEn: "Morning light and slow home framing",
    coachTip:
      "Выключи верхний свет и подойди ближе к шторе — дневной свет сделает домашний кадр журнальным",
    coachTipEn:
      "Turn off overhead lights and move near the curtain so soft daylight carries the whole frame",
    contexts: ["anywhere", "home"],
    homeProp: "no_props"
  },
  "pack-golden-hour": {
    tier: "base",
    shelves: [],
    conditions: ["no_props", "street", "hard_light", "silhouette"],
    teaser: "Тёплый контровой свет и живой ветер",
    teaserEn: "Warm backlight and gentle wind motion",
    coachTip:
      "Поймай низкое солнце чуть за плечом — светлая каёмка на волосах сделает кадр объёмным без ретуши",
    coachTipEn:
      "Place low sun just behind your shoulder for a clean rim light around your silhouette",
    contexts: ["anywhere", "street"],
    homeProp: null
  },
  "pack-espresso-minimal": {
    tier: "base",
    shelves: [],
    conditions: ["chair", "bare_wall", "portrait"],
    teaser: "Графичный минимализм и чистый профиль",
    teaserEn: "Graphic minimalism and crisp profiles",
    coachTip:
      "Оставь вокруг себя больше пустого воздуха и держи чашку ниже подбородка — так линия шеи будет длиннее",
    coachTipEn:
      "Leave clean breathing room in the frame and keep your cup below your chin for crisp lines",
    contexts: ["anywhere"],
    homeProp: null
  },
  "pack-editorial-closeup": {
    tier: "base",
    shelves: [],
    conditions: ["no_props", "bare_wall", "portrait"],
    teaser: "Выразительные крупные планы для аватара",
    teaserEn: "Expressive close-ups for editorial avatars",
    coachTip:
      "Коснись ключицы только кончиками пальцев и держи запястье свободным — крупные планы любят лёгкость",
    coachTipEn:
      "Touch your collarbone lightly with relaxed fingertips — close-ups always reward soft hands",
    contexts: ["anywhere"],
    homeProp: null
  },
  "pack-home-mirror": {
    tier: "base",
    shelves: ["home"],
    conditions: ["mirror", "home", "portrait"],
    teaser: "Домашние кадры у зеркала и в проёме",
    teaserEn: "Calm home portraits by mirror and doorway",
    coachTip:
      "Держи телефон чуть ниже уровня глаз и перенеси вес на заднюю ногу — силуэт сразу станет выше",
    coachTipEn:
      "Hold the phone slightly below eye level and shift weight back for taller proportions",
    contexts: ["anywhere", "home"],
    homeProp: "mirror"
  },
  "pack-couple-cafe": {
    tier: "base",
    shelves: ["duo"],
    conditions: ["duo", "chair", "high_angle"],
    teaser: "Уютное свидание за столиком и после прогулки",
    teaserEn: "Warm table dates and relaxed strolls",
    coachTip:
      "Склонитесь чуть ближе к центру стола и ловите живую реакцию друг на друга без взгляда в камеру",
    coachTipEn:
      "Lean gently toward the center and react to each other instead of staring straight at the lens",
    contexts: ["anywhere", "duo"],
    homeProp: null
  },
  "pack-couple-home": {
    tier: "base",
    shelves: ["home", "duo"],
    conditions: ["duo", "home", "hard_light"],
    teaser: "Камерный свет и тёплые объятия дома",
    teaserEn: "Intimate lamp light and cozy duo frames",
    coachTip:
      "Оставьте одну тёплую лампу сбоку и не торопитесь — тихие домашние кадры любят паузу и дыхание",
    coachTipEn:
      "Keep a single warm lamp to the side and slow down — intimate home frames live in stillness",
    contexts: ["anywhere", "home", "duo"],
    homeProp: "no_props"
  }
};

/** @type {Readonly<Record<string, IdeaPoseMetaEntry>>} */
const IDEA_POSE_META = {
  ...IDEA_POSE_META_A,
  ...IDEA_POSE_META_B
};

/**
 * Возвращает метаданные пака по его ID.
 * @param {string | null | undefined} packId
 * @returns {IdeaPackMetaEntry | null}
 */
export function getIdeaPackMeta(packId) {
  if (typeof packId !== "string") return null;
  return Object.prototype.hasOwnProperty.call(IDEA_PACK_META, packId)
    ? IDEA_PACK_META[packId]
    : null;
}

/**
 * Возвращает метаданные позы из каталога идей по её ID.
 * @param {string | null | undefined} poseId
 * @returns {IdeaPoseMetaEntry | null}
 */
export function getIdeaPoseMetaEntry(poseId) {
  if (typeof poseId !== "string") return null;
  return Object.prototype.hasOwnProperty.call(IDEA_POSE_META, poseId)
    ? IDEA_POSE_META[poseId]
    : null;
}
