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
export const IDEA_POSE_META_A = {
  "pack-90s-neon-step": pm(
    "pack-cinema-90s",
    ["no_props", "street", "low_angle"],
    ["anywhere", "street"],
    null,
    "Сделай уверенный шаг чуть по диагонали и не зажимай кисти",
    "Take a diagonal stride and keep your hands loose"
  ),
  "pack-90s-over-shoulder": pm(
    "pack-cinema-90s",
    ["no_props", "street", "back_view"],
    ["anywhere", "street"],
    null,
    "Повернись корпусом в сторону и мягко оглянись через плечо",
    "Turn away slightly and glance softly over your shoulder"
  ),
  "pack-90s-arcade": pm(
    "pack-cinema-90s",
    ["bare_wall", "street", "low_angle"],
    ["anywhere", "street"],
    null,
    "Коснись стены одним плечом, а свободную ногу выставь вперёд",
    "Rest one shoulder near the wall and step the opposite foot forward"
  ),
  "pack-90s-coat": pm(
    "pack-cinema-90s",
    ["no_props", "street", "portrait"],
    ["anywhere", "street"],
    null,
    "Слегка приподними ворот и смотри чуть мимо камеры",
    "Lift your collar lightly and gaze just past the lens"
  ),
  "pack-cafe-latte": pm(
    "pack-cafe-window",
    ["chair", "hard_light", "portrait"],
    ["anywhere"],
    null,
    "Держи чашку двумя руками ближе к центру и расслабь плечи",
    "Hold the cup gently at center and drop your shoulders"
  ),
  "pack-cafe-light": pm(
    "pack-cafe-window",
    ["chair", "hard_light", "portrait"],
    ["anywhere"],
    null,
    "Поверни лицо к светлой полосе из окна — глаза сразу засияют",
    "Turn your face toward the bright side light so your eyes catch it"
  ),
  "pack-cafe-chin": pm(
    "pack-cafe-window",
    ["chair", "high_angle", "portrait"],
    ["anywhere"],
    null,
    "Едва коснись подбородка пальцами, не прижимай щёку",
    "Brush your chin lightly with fingertips without pressing your cheek"
  ),
  "pack-cafe-table": pm(
    "pack-cafe-window",
    ["chair", "high_angle", "portrait"],
    ["anywhere"],
    null,
    "Перенеси вес на край стула и оставь мягкий изгиб в запястьях",
    "Sit near the front edge of the chair with soft wrists"
  ),
  "pack-biz-confident": pm(
    "pack-business-portrait",
    ["no_props", "bare_wall", "portrait"],
    ["anywhere"],
    null,
    "Вытяни макушку вверх и слегка подай подбородок вперёд",
    "Lengthen upward and gently extend your chin toward the camera"
  ),
  "pack-biz-three-quarter": pm(
    "pack-business-portrait",
    ["no_props", "bare_wall", "portrait"],
    ["anywhere"],
    null,
    "Разверни плечи под углом к фону — кадр сразу станет живее",
    "Angle your shoulders three-quarters to add instant depth"
  ),
  "pack-biz-crossed": pm(
    "pack-business-portrait",
    ["chair", "bare_wall", "portrait"],
    ["anywhere"],
    null,
    "Опусти локти ниже груди, чтобы осанка оставалась открытой",
    "Keep elbows relaxed below chest height for an open stance"
  ),
  "pack-biz-glasses": pm(
    "pack-business-portrait",
    ["no_props", "bare_wall", "portrait"],
    ["anywhere"],
    null,
    "Задержи руку на секунду у дужки или виска и дыши спокойно",
    "Pause lightly by your temple or frame and breathe softly"
  ),
  "pack-street-stride": pm(
    "pack-street-style",
    ["no_props", "street", "low_angle"],
    ["anywhere", "street"],
    null,
    "Иди легко, будто спешишь на встречу — камера любит ритм шага",
    "Walk lightly as if heading somewhere — movement makes the shot"
  ),
  "pack-street-arch": pm(
    "pack-street-style",
    ["bare_wall", "street", "low_angle"],
    ["anywhere", "street"],
    null,
    "Встань в рамку арки, чтобы линии фасада повели взгляд к тебе",
    "Frame yourself inside the arch so clean lines lead to you"
  ),
  "pack-street-jacket": pm(
    "pack-street-style",
    ["no_props", "street", "low_angle"],
    ["anywhere", "street"],
    null,
    "Накинь верхний слой свободно на плечи и держи голову ровно",
    "Drape your jacket loosely on your shoulders with a steady chin"
  ),
  "pack-street-crosswalk": pm(
    "pack-street-style",
    ["street", "wide_05x", "low_angle"],
    ["anywhere", "street"],
    null,
    "Подойди ближе с режимом 0.5x — перспектива вытянет шаг",
    "Step closer on 0.5x wide lens so perspective amplifies the stride"
  ),
  "pack-couple-sync": pm(
    "pack-couple-frames",
    ["duo", "street", "low_angle"],
    ["anywhere", "duo", "street"],
    null,
    "Начните шаг с одной ноги — ритм сразу соберёт парный кадр",
    "Step forward in sync to lock natural energy between you"
  ),
  "pack-couple-wall": pm(
    "pack-couple-frames",
    ["duo", "bare_wall", "street"],
    ["anywhere", "duo", "street"],
    null,
    "Один у стены, второй на полшага ближе — так появится глубина",
    "Place one person near the wall and one slightly forward for depth"
  ),
  "pack-couple-turn": pm(
    "pack-couple-frames",
    ["duo", "street", "back_view"],
    ["anywhere", "duo", "street"],
    null,
    "Разверните плечи навстречу друг другу и улыбнитесь в профиль",
    "Turn shoulders toward each other and share a quick side smile"
  ),
  "pack-couple-evening": pm(
    "pack-couple-frames",
    ["duo", "evening_flash", "silhouette"],
    ["anywhere", "duo", "street"],
    null,
    "Поймайте контровой фонарь или включите вспышку на задней камере",
    "Catch a warm backlight or turn on rear camera flash for drama"
  ),
  "pack-home-window-sill": pm(
    "pack-home-morning",
    ["bare_wall", "home", "hard_light"],
    ["anywhere", "home"],
    "bare_wall",
    "Встань у светлой стены сбоку от окна и поймай косой луч",
    "Stand by a plain wall beside the window to catch diagonal light"
  ),
  "pack-home-armchair": pm(
    "pack-home-morning",
    ["chair", "home", "high_angle"],
    ["anywhere", "home"],
    "chair",
    "Сядь вполоборота в кресло и подтяни плечи чуть назад",
    "Angle yourself in the armchair and let your shoulders relax back"
  ),
  "pack-home-plaid": pm(
    "pack-home-morning",
    ["no_props", "home", "high_angle", "portrait"],
    ["anywhere", "home"],
    "no_props",
    "Держи кружку свободно у груди, смотри мягко вниз или в сторону",
    "Hold your mug lightly at chest level and glance down or away"
  ),
  "pack-home-book": pm(
    "pack-home-morning",
    ["mirror", "home"],
    ["anywhere", "home"],
    "mirror",
    "Используй мягкое отражение в зеркале и не перекрывай лицо",
    "Use a calm mirror reflection and keep the lens clear of your face"
  )
};
