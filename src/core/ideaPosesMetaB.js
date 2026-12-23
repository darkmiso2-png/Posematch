/**
 * @typedef {import("./ideasTypes.js").IdeaConditionId} IdeaConditionId
 * @typedef {import("./ideasTypes.js").IdeaPoseMetaEntry} IdeaPoseMetaEntry
 * @typedef {import("./ideasTypes.js").SurpriseContext} SurpriseContext
 * @typedef {import("./ideasTypes.js").SurpriseHomeProp} SurpriseHomeProp
 */

/**
 * @param {string} packId
 * @param {IdeaConditionId[]} conditions
 * @param {SurpriseContext[]} contexts
 * @param {SurpriseHomeProp | null} homeProp
 * @param {string} coachTip
 * @param {string} coachTipEn
 * @returns {IdeaPoseMetaEntry}
 */
function pm(packId, conditions, contexts, homeProp, coachTip, coachTipEn) {
  return { packId, conditions, contexts, homeProp, coachTip, coachTipEn };
}

/** @type {Readonly<Record<string, IdeaPoseMetaEntry>>} */
export const IDEA_POSE_META_B = {
  "pack-gold-backlight": pm(
    "pack-golden-hour",
    ["no_props", "street", "silhouette", "hard_light"],
    ["anywhere", "street"],
    null,
    "Встань так, чтобы солнце осталось за контуром плеча",
    "Place the sun right behind your shoulder line for a crisp halo"
  ),
  "pack-gold-riverwalk": pm(
    "pack-golden-hour",
    ["no_props", "street", "low_angle"],
    ["anywhere", "street"],
    null,
    "Двигайся вдоль линии света и оставь взгляд расслабленным",
    "Move along the light line and keep your expression unhurried"
  ),
  "pack-gold-railing": pm(
    "pack-golden-hour",
    ["bare_wall", "street", "low_angle"],
    ["anywhere", "street"],
    null,
    "Обопрись одной рукой и оставь лёгкий разворот корпуса",
    "Rest one hand lightly and let your torso open three-quarters"
  ),
  "pack-gold-wind": pm(
    "pack-golden-hour",
    ["no_props", "hard_light", "high_angle", "portrait"],
    ["anywhere", "street"],
    null,
    "Лови ветер лицом к закату и не щурься — можно чуть прикрыть глаза",
    "Turn gently into the sunset breeze and soften your eyes"
  ),
  "pack-esp-bar": pm(
    "pack-espresso-minimal",
    ["chair", "bare_wall", "portrait"],
    ["anywhere"],
    null,
    "Выпрями спину и дай локтям мягко опереться на край стола",
    "Keep your back tall and rest your forearms lightly on the edge"
  ),
  "pack-esp-sip": pm(
    "pack-espresso-minimal",
    ["chair", "high_angle", "portrait"],
    ["anywhere"],
    null,
    "Поднеси чашку к губам без спешки — профиль сам выстроится",
    "Raise the cup slowly so your profile stays calm and graceful"
  ),
  "pack-esp-side": pm(
    "pack-espresso-minimal",
    ["bare_wall", "portrait"],
    ["anywhere"],
    null,
    "Поверни голову в чистый профиль на фоне спокойной стены",
    "Turn into a clean side profile against an uncluttered backdrop"
  ),
  "pack-esp-notes": pm(
    "pack-espresso-minimal",
    ["chair", "hard_light", "portrait"],
    ["anywhere"],
    null,
    "Опусти взгляд на руки и поймай тёплый блик на волосах",
    "Look softly toward your hands while catching side light on your hair"
  ),
  "pack-cine-collar": pm(
    "pack-editorial-closeup",
    ["no_props", "bare_wall", "portrait"],
    ["anywhere"],
    null,
    "Лёгкое касание ключицы сразу делает крупный план кинематографичным",
    "A light touch at your collarbone adds instant editorial tension"
  ),
  "pack-cine-tilt": pm(
    "pack-editorial-closeup",
    ["no_props", "high_angle", "portrait"],
    ["anywhere"],
    null,
    "Слегка наклони голову и сними чуть выше уровня глаз",
    "Tilt your head gently and shoot slightly above eye level"
  ),
  "pack-cine-gaze": pm(
    "pack-editorial-closeup",
    ["no_props", "bare_wall", "portrait"],
    ["anywhere"],
    null,
    "Сделай спокойный выдох и удержи прямой тёплый взгляд",
    "Exhale slowly and hold a calm, direct gaze into the lens"
  ),
  "pack-cine-shadow": pm(
    "pack-editorial-closeup",
    ["no_props", "hard_light", "portrait"],
    ["anywhere"],
    null,
    "Повернись так, чтобы одна сторона лица мягко ушла в тень",
    "Angle half of your face softly into shadow for sculpted contrast"
  ),
  "pack-mirror-tall": pm(
    "pack-home-mirror",
    ["mirror", "home"],
    ["anywhere", "home"],
    "mirror",
    "Отступи на полшага и держи телефон ниже подбородка",
    "Step half a pace back and keep the phone below chin height"
  ),
  "pack-mirror-doorway": pm(
    "pack-home-mirror",
    ["bare_wall", "home", "low_angle"],
    ["anywhere", "home"],
    "bare_wall",
    "Используй вертикаль дверного проёма, чтобы вытянуть рост",
    "Let the doorway verticals frame and lengthen your silhouette"
  ),
  "pack-mirror-floor": pm(
    "pack-home-mirror",
    ["no_props", "home", "high_angle"],
    ["anywhere", "home"],
    "no_props",
    "Сядь свободно на пол у дивана и расправь линию плеч",
    "Sit casually by the sofa and keep your shoulder line open"
  ),
  "pack-mirror-morning": pm(
    "pack-home-mirror",
    ["bare_wall", "home", "silhouette"],
    ["anywhere", "home"],
    "bare_wall",
    "Встань у светлой шторы ради чистого утреннего контура",
    "Stand near a bright curtain for a clean morning silhouette"
  ),
  "pack-date-table": pm(
    "pack-couple-cafe",
    ["duo", "chair", "high_angle"],
    ["anywhere", "duo"],
    null,
    "Сядьте ближе друг к другу и оставьте руки в кадре на столе",
    "Sit close together and let your relaxed hands stay in frame"
  ),
  "pack-date-shoulder": pm(
    "pack-couple-cafe",
    ["duo", "portrait"],
    ["anywhere", "duo"],
    null,
    "Коснитесь плечами и мягко наклоните головы в одну сторону",
    "Touch shoulders lightly and angle your heads softly together"
  ),
  "pack-date-coffee-walk": pm(
    "pack-couple-cafe",
    ["duo", "street", "low_angle"],
    ["anywhere", "duo", "street"],
    null,
    "Пройдитесь чуть медленнее, чтобы поймать живой момент шага",
    "Walk slightly slower so the camera catches natural stride"
  ),
  "pack-date-laugh": pm(
    "pack-couple-cafe",
    ["duo", "portrait"],
    ["anywhere", "duo"],
    null,
    "Скажите друг другу короткую шутку прямо перед спуском",
    "Share a quick joke right before capture for real laughter"
  ),
  "pack-cozy-sofa": pm(
    "pack-couple-home",
    ["duo", "home", "high_angle"],
    ["anywhere", "home", "duo"],
    "no_props",
    "Устройтесь плечом к плечу без лишней дистанции",
    "Settle in shoulder to shoulder with relaxed posture"
  ),
  "pack-cozy-hug": pm(
    "pack-couple-home",
    ["duo", "home"],
    ["anywhere", "home", "duo"],
    "no_props",
    "Обнимите свободно и не напрягайте кисти — пауза решит всё",
    "Keep the hug loose with relaxed hands and hold for a breath"
  ),
  "pack-cozy-kitchen": pm(
    "pack-couple-home",
    ["duo", "chair", "home"],
    ["anywhere", "home", "duo"],
    "chair",
    "Присядьте рядом у стола в мягком дневном свете",
    "Sit side by side by the table in soft daylight"
  ),
  "pack-cozy-lamp": pm(
    "pack-couple-home",
    ["duo", "home", "hard_light"],
    ["anywhere", "home", "duo"],
    "bare_wall",
    "Оставьте одну тёплую лампу сбоку и тёмную стену за спиной",
    "Keep a single warm lamp to the side against a calm wall"
  )
};
