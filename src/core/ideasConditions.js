export const IDEA_CONDITION_COUNT = 17;
export const IDEA_WARMUP_TAG_RU = "Разминка";
export const IDEA_WARMUP_TAG_EN = "Warm-up";
export const IDEA_WARMUP_NOTE_RU =
  "Разомни запястья и спину перед дублем — так поза дастся легче и безопаснее";
export const IDEA_WARMUP_NOTE_EN =
  "Warm up your wrists and back first — the pose will feel easier and safer";

/**
 * @param {import("./ideasTypes.js").IdeaConditionId} id
 * @param {[1 | 2 | 3 | 4, string, string, string, string, string, boolean, number, boolean, string | null]} row
 * @param {string} coachRu
 * @param {string} coachEn
 * @returns {Readonly<import("./ideasTypes.js").IdeaConditionMeta>}
 */
function def(id, row, coachRu, coachEn) {
  const [groupOrder, ru, en, shortRu, shortEn, icon, showOnCard, cardPriority, warn, cameraHint] =
    row;
  return Object.freeze({
    id,
    groupOrder,
    ru,
    en,
    shortRu,
    shortEn,
    icon,
    showOnCard,
    cardPriority,
    warn,
    coachRu,
    coachEn,
    cameraHint
  });
}

/** @type {Readonly<Record<import("./ideasTypes.js").IdeaConditionId, import("./ideasTypes.js").IdeaConditionMeta>>} */
export const IDEA_CONDITIONS = Object.freeze({
  no_props: def(
    "no_props",
    [1, "Без реквизита", "No props", "", "", "handOpen", false, 99, false, null],
    "Ничего лишнего не понадобится — вся выразительность строится только на линиях рук, плеч и повороте корпуса",
    "No gear needed — all the drama comes straight from your hands, shoulders, and stance"
  ),
  chair: def(
    "chair",
    [1, "Нужен стул", "Chair needed", "Стул", "Chair", "chair", true, 2, false, "chair"],
    "Подойдёт обычный стул или кресло: садись чуть ближе к краю, чтобы спина была ровной, а ноги вытянулись по диагонали",
    "Any regular chair works: perch slightly forward so your posture stays tall and legs extend diagonally"
  ),
  mirror: def(
    "mirror",
    [1, "У зеркала", "Mirror", "Зеркало", "Mirror", "mirror", true, 3, false, "mirror"],
    "Отступи на полшага от зеркала и держи телефон чуть ниже лица — так не перекроешь образ и вытянешь силуэт",
    "Step half a pace from the mirror and hold the phone slightly below eye level to elongate your silhouette"
  ),
  bare_wall: def(
    "bare_wall",
    [1, "Голая стена", "Bare wall", "Стена", "Wall", "wallFrame", false, 99, false, "bare_wall"],
    "Любая однотонная стена работает как студия: встань на шаг от неё, чтобы за спиной осталась мягкая тень",
    "Any plain wall works like a studio backdrop: stand one step away so soft depth stays behind you"
  ),
  duo: def(
    "duo",
    [1, "Вдвоём", "For two", "Вдвоём", "Duo", "usersDuo", true, 1, false, "silhouette"],
    "Я включу режим Силуэт сразу для двоих — встаньте в лёгкий полуоборот друг к другу, так кадр выйдет живым",
    "I will enable Silhouette mode for both of you — angle slightly toward each other for natural chemistry"
  ),
  home: def(
    "home",
    [2, "Дома", "At home", "Дома", "Home", "home", true, 5, false, null],
    "Подойди к окну и выключи верхний жёлтый свет — мягкий дневной свет сделает кадр чистым без всякой студии",
    "Move near a window and switch off harsh overhead bulbs — soft daylight makes skin look studio-clean"
  ),
  street: def(
    "street",
    [2, "Улица", "Street", "Улица", "Street", "building", false, 99, false, null],
    "Ищи спокойный фон за спиной: бетон, светлый фасад или арку, чтобы твой силуэт сразу выделялся в кадре",
    "Pick a calm background like concrete, a clean facade, or an arch so your silhouette reads instantly"
  ),
  evening_flash: def(
    "evening_flash",
    [2, "Вечер и вспышка", "Night flash", "Вспышка", "Flash", "flash", true, 4, false, "flash"],
    "Включи вспышку на задней камере и снимай с 1.5–2 метров — получится модный эффект плёночной вечерней съёмки",
    "Turn on the rear camera flash from 1.5–2 meters away for a crisp editorial film-flash look"
  ),
  hard_light: def(
    "hard_light",
    [
      2,
      "Жёсткий свет",
      "Hard light",
      "Тени",
      "Shadows",
      "sunContrast",
      true,
      4,
      false,
      "hard_light"
    ],
    "Поймай прямой солнечный луч или узкую полосу из окна ровно на глаза — остальной фон красиво уйдёт в тень",
    "Catch a direct beam of sunlight across your eyes while the rest of the room drops into rich shadow"
  ),
  wide_05x: def(
    "wide_05x",
    [3, "Ширик 0.5x", "0.5x wide", "0.5x", "0.5x", "wideLens", true, 2, false, "wide_05x"],
    "Переключи камеру на ультраширик 0.5x и подойди на шаг ближе — перспектива сразу добавит журнальной динамики",
    "Switch to the 0.5x ultra-wide lens and step closer — perspective immediately adds editorial energy"
  ),
  low_angle: def(
    "low_angle",
    [3, "Снизу", "Low angle", "Снизу", "Low", "angleUp", true, 4, false, "low_angle"],
    "Опусти телефон примерно до уровня пояса и слегка наклони вверх — ноги станут длиннее, а силуэт увереннее",
    "Drop the phone to waist height and tilt slightly up — legs look longer and your stance feels iconic"
  ),
  high_angle: def(
    "high_angle",
    [3, "Сверху", "High angle", "Сверху", "High", "angleDown", true, 4, false, "high_angle"],
    "Подними камеру чуть выше линии глаз и наклони вниз — ракурс мягко подчёркивает скулы и открытый взгляд",
    "Hold the camera slightly above eye level and angle down to accentuate cheekbones and an open gaze"
  ),
  back_view: def(
    "back_view",
    [3, "Со спины", "Back view", "Со спины", "Back", "backTurn", true, 3, false, "back_view"],
    "Повернись спиной и мягко оглянись через плечо — держи подбородок на уровне плеча, не прячь профиль",
    "Turn away and glance smoothly over your shoulder — keep your chin level so your profile stays sharp"
  ),
  jump_burst: def(
    "jump_burst",
    [4, "В прыжке", "Mid-air", "Прыжок", "Jump", "burst", true, 2, false, "burst"],
    "Я включу быструю серию кадров: просто подпрыгни легко и расслабь лицо — лучший момент в воздухе выберем из серии",
    "I will shoot a fast burst: make an easy hop with a relaxed face and we will pick the sharpest mid-air frame"
  ),
  silhouette: def(
    "silhouette",
    [4, "Силуэт", "Silhouette", "Силуэт", "Silhouette", "opacity", true, 4, false, "silhouette"],
    "Встань напротив светлого неба или окна: чистый контрастный контур превратит позу в графичный журнальный постер",
    "Stand in front of a bright sky or window so your clean outline reads like a graphic magazine poster"
  ),
  portrait: def(
    "portrait",
    [4, "Портрет", "Portrait", "Портрет", "Portrait", "portraitFrame", false, 99, false, "face"],
    "Снимай крупно по грудь или плечи: здесь главное — лёгкое положение пальцев у лица, линия шеи и спокойный взгляд",
    "Frame closely from chest or shoulders up — let relaxed fingertips, neck line, and calm eyes lead the shot"
  ),
  acrobatics: def(
    "acrobatics",
    [4, "Акробатика", "Acrobatics", "Акробатика", "Acro", "warmUp", true, 1, true, "warmup"],
    "Сложная поза на баланс: сначала мягко разомни запястья и спину, а первые дубли делай рядом со стеной или другом",
    "Demanding balance pose: warm up your wrists and back first, and try your first takes next to a wall or friend"
  )
});

/**
 * Проверяет, что переданная строка является ключом IDEA_CONDITIONS.
 * @param {unknown} id
 * @returns {id is import("./ideasTypes.js").IdeaConditionId}
 */
function isValidConditionId(id) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(IDEA_CONDITIONS, id);
}

/**
 * Убирает дубли и неизвестные ID, сортирует по groupOrder и сохраняет "acrobatics", если был во входе.
 * @param {readonly import("./ideasTypes.js").IdeaConditionId[]} condIds
 * @param {number} [max]
 * @returns {import("./ideasTypes.js").IdeaConditionId[]}
 */
export function sortAndSelectConditionChips(condIds, max = 4) {
  if (!Array.isArray(condIds)) return [];
  const safeMax = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 4;
  if (safeMax === 0) return [];

  /** @type {import("./ideasTypes.js").IdeaConditionId[]} */
  const unique = [];
  /** @type {Set<import("./ideasTypes.js").IdeaConditionId>} */
  const seen = new Set();
  for (const raw of condIds) {
    if (!isValidConditionId(raw) || seen.has(raw)) continue;
    seen.add(raw);
    unique.push(raw);
  }

  const sorted = unique
    .map((id, index) => ({ id, index, order: IDEA_CONDITIONS[id].groupOrder }))
    .sort((a, b) => a.order - b.order || a.index - b.index)
    .map((entry) => entry.id);

  const selected = sorted.slice(0, safeMax);
  if (seen.has("acrobatics") && !selected.includes("acrobatics")) {
    selected[selected.length - 1] = "acrobatics";
  }
  return selected;
}

/**
 * Выбирает максимум один приоритетный бейдж для карточки витрины.
 * @param {readonly import("./ideasTypes.js").IdeaConditionId[]} condIds
 * @param {{ insideHomeShelf?: boolean }} [opts]
 * @returns {import("./ideasTypes.js").IdeaConditionId | null}
 */
export function pickCardConditionBadge(condIds, opts = { insideHomeShelf: false }) {
  if (!Array.isArray(condIds)) return null;
  const hideHome = Boolean(opts?.insideHomeShelf);
  /** @type {import("./ideasTypes.js").IdeaConditionId | null} */
  let bestId = null;
  let bestPriority = Infinity;

  for (const raw of condIds) {
    if (!isValidConditionId(raw)) continue;
    if (hideHome && raw === "home") continue;
    const meta = IDEA_CONDITIONS[raw];
    if (!meta.showOnCard) continue;
    if (meta.cardPriority < bestPriority) {
      bestPriority = meta.cardPriority;
      bestId = raw;
    }
  }
  return bestId;
}

/**
 * Возвращает локализованную подпись условия (полную или короткую для карточки).
 * @param {string | null | undefined} id
 * @param {unknown} [lang]
 * @param {boolean} [short]
 * @returns {string}
 */
export function getConditionLabel(id, lang = "RU", short = false) {
  if (!isValidConditionId(id)) return "";
  const meta = IDEA_CONDITIONS[id];
  const isEn = typeof lang === "string" && lang.trim().toUpperCase() === "EN";
  if (short) return isEn ? meta.shortEn || meta.en : meta.shortRu || meta.ru;
  return isEn ? meta.en : meta.ru;
}

/**
 * Возвращает текст наставника Пози для выбранного условия в нужном языке.
 * @param {string | null | undefined} id
 * @param {"RU" | "EN" | unknown} [lang]
 * @returns {{ topic: string, text: string, warn: boolean } | null}
 */
export function getConditionCoachCopy(id, lang = "RU") {
  if (!isValidConditionId(id)) return null;
  const meta = IDEA_CONDITIONS[id];
  if (typeof lang === "string" && lang.trim().toUpperCase() === "EN") {
    return { topic: meta.en, text: meta.coachEn, warn: meta.warn };
  }
  return { topic: meta.ru, text: meta.coachRu, warn: meta.warn };
}
