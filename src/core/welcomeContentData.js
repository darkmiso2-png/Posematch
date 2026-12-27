/**
 * DOM-free контент, метаданные поз, анатомические якоря головы и тексты 9 шагов Арки А
 * + 3 одноразовых микро-подсказок Слоя 2 (`[WELCOME-V13]`).
 */

import { IDEA_PACKS } from "./ideaPacksData.js";
import { formatWelcomeCatalogCount } from "./welcomeLogic.js";

const TOTAL_IDEA_POSES = IDEA_PACKS.reduce((sum, pack) => sum + pack.poses.length, 0);
export const WELCOME_CATALOG_COUNT_LABEL = formatWelcomeCatalogCount(TOTAL_IDEA_POSES);

export const WELCOME_SCENES = /** @type {const} */ ({
  "hero-fan": ["0.24", "blur(22px) brightness(0.62)", "scale(1.1)", "1", ""],
  "pozy-intro": ["0.08", "grayscale(1) blur(16px) brightness(0.5)", "none", "0", ""],
  obsidian: ["0.08", "grayscale(1) blur(16px) brightness(0.5)", "none", "0", ""],
  silhouette: ["1", "brightness(0.36) contrast(1.22) saturate(0.2)", "none", "1", ""],
  photo: ["1", "none", "none", "1", ""],
  viewfinder: ["1", "brightness(0.86) contrast(1.06)", "none", "1", ""],
  "audio-radar": ["0", "none", "none", "1", ""],
  offline: ["0", "none", "none", "1", ""]
});

export const WELCOME_FAN_COVERS = /** @type {const} */ ([
  "./assets/images/pack-b01-silhouette.webp",
  "./assets/images/pack-s06-runway90s.webp",
  "./assets/images/pack-s02-hands.webp",
  "./assets/images/pack-s12-chair.webp",
  "./assets/images/pack-s09-boldduos.webp",
  "./assets/images/pack-s01-contrapposto.webp"
]);

export const WELCOME_IDEAS_POSE = /** @type {const} */ ({
  photoUrl: "./assets/packs/b02-city-angles/01-hero-arch.webp",
  head: { cx: 0.495, cy: 0.191, rxN: 0.056, ryN: 0.056, rollDeg: -20 },
  conditionIds: /** @type {const} */ (["low_angle", "bare_wall", "street"])
});

export const WELCOME_TRAINER_POSE = /** @type {const} */ ({
  photoUrl: "./assets/packs/s07-streetcinema/05-flash-diagonal-tilt.webp",
  head: { cx: 0.422, cy: 0.16, rxN: 0.053, ryN: 0.057, rollDeg: 11 },
  targetPitchDeg: -10
});

export const WELCOME_AUDIO_POSE = /** @type {const} */ ({
  photoUrl: "./assets/images/pack-s12-chair.webp",
  headShiftRatio: { dx: 0, dy: -0.12, rollDeg: 0 },
  cropBox: { wFrac: 0.84, hFrac: 0.92, cx: 0.5, cy: 0.56 },
  limbs: /** @type {const} */ ({
    armR: { pivot: 12, mid: 14, end: 16, tag: "Пр. рука", stepLabel: "1 / 4 Пр. рука" },
    armL: { pivot: 11, mid: 13, end: 15, tag: "Лев. рука", stepLabel: "2 / 4 Лев. рука" },
    legL: { pivot: 23, mid: 25, end: 27, tag: "Лев. нога", stepLabel: "3 / 4 Лев. нога" },
    legR: { pivot: 24, mid: 26, end: 28, tag: "Пр. нога", stepLabel: "4 / 4 Пр. нога" }
  })
});

export const WELCOME_XRAY_DATA = /** @type {const} */ ({
  photoUrl: "./assets/images/pack-b02-city-angles.webp",
  anchorY: 0.28,
  scoreLabel: "81%",
  badgeLabel: "Разбор",
  points: /** @type {const} */ ([
    {
      id: "shoulder",
      jointIdx: 11,
      chip: "Плечо",
      topic: "Левое плечо",
      text: "Опусти левое плечо чуть ниже — шея сразу откроется, и линия пиджака станет мягче"
    },
    {
      id: "elbow",
      jointIdx: 14,
      chip: "Локоть",
      topic: "Правый локоть",
      text: "Согни правый локоть мягче — лёгкий угол уберёт скованность, и рука в кадре станет живой"
    },
    {
      id: "knee",
      jointIdx: 25,
      chip: "Колено",
      topic: "Левое колено",
      text: "Смягчи угол левого колена — чуть перенеси вес на переднюю ногу для журнального силуэта"
    }
  ])
});

export const WELCOME_SETUP_TIPS = /** @type {const} */ ([
  {
    id: "tripod",
    title: "Штатив или упор",
    sub: "Книги или мини-штатив",
    topic: "Штатив",
    text: "Подойдёт даже стопка книг, кружка или простой мини-штатив — зато руки полностью свободны для позы!"
  },
  {
    id: "light",
    title: "Свет от окна",
    sub: "Без студийных ламп",
    topic: "Свет",
    text: "Встань лицом или полубоком к окну днём — мягкий свет сразу делает кожу и силуэт журнальными"
  },
  {
    id: "rear_cam",
    title: "Задняя камера",
    sub: "Чётче, веду голосом",
    topic: "Задняя камера",
    text: "Она снимает чётче передней — просто включи мои голосовые подсказки, и я вслух доведу тебя до кадра!"
  },
  {
    id: "clean_bg",
    title: "Спокойный фон",
    sub: "Стена, штора или небо",
    topic: "Фон",
    text: "Однотонная стена, штора или чистое небо за спиной убирают шум и превращают кадр в постер"
  }
]);

export const WELCOME_STYLE_META = /** @type {const} */ ({
  coatOrder: /** @type {const} */ (["opal", "sakura", "champagne", "mint"]),
  coatLabels: /** @type {const} */ ({
    opal: "Опал",
    sakura: "Сакура",
    champagne: "Шампань",
    mint: "Лунный лёд"
  }),
  coatShort: /** @type {const} */ ({
    opal: "Опал",
    sakura: "Сакура",
    champagne: "Шампань",
    mint: "Лёд"
  }),
  profileMetas: /** @type {const} */ ({
    kalimba: "Тёплая пентатоника",
    studio: "Чистый студийный отклик",
    mute: "Без звуков интерфейса"
  }),
  shutterNames: /** @type {const} */ ({
    crystal: "Кристалл",
    leica: "Leica M",
    silk: "Шёлк",
    drop: "Капля"
  }),
  shutterMetas: /** @type {const} */ ({
    crystal: "Чистый кристальный щелчок",
    leica: "Механика дальномерной камеры",
    silk: "Мягкий плёночный спуск",
    drop: "Лёгкая оптическая капля"
  })
});

export const WELCOME_FINISH_FAN = /** @type {const} */ ([
  "./assets/images/pack-s06-runway90s.webp",
  "./assets/images/pack-b01-silhouette.webp",
  "./assets/images/pack-b02-city-angles.webp"
]);

export const WELCOME_HELLO_QUOTES = /** @type {const} */ ([
  { title: "Привет! Я Пози", sub: "Твой личный наставник по кадру" },
  { title: "Позировать — не стыдно", sub: "Даже в одиночку на обычный телефон" },
  { title: "Я объясню всё простым языком", sub: "Жми на любой термин — сразу подскажу" }
]);

export const WELCOME_SENDOFF_QUOTES = /** @type {const} */ ([
  { title: "Не знаешь, с чего начать?", sub: "Сам подкину идею под твоё место" },
  { title: "Сниматься в одиночку — легко", sub: "Подскажу угол, руки и сам нажму затвор" },
  {
    title: "Начнём с любой позы",
    sub: `В «Идеях» уже ${WELCOME_CATALOG_COUNT_LABEL} образов и список растёт — или загрузи своё фото`
  }
]);

export const WELCOME_STEP_COPY = /** @type {const} */ ({
  s1Kicker: "AI-помощник для фото на твой телефон",
  s1Title: "Добро пожаловать в Pozy",
  s1Sub: `В коллекции «Идеи» уже ${WELCOME_CATALOG_COUNT_LABEL} поз, и она постоянно растёт — или загрузи своё фото. Pozy наложит контур поверх камеры и поможет снять журнальный кадр даже в одиночку`,
  s1Cta: "Познакомиться с Пози →",
  s2Title: "Я буду помогать тебе в каждой позе",
  s2Sub:
    "Подскажу, куда деть руки и как повернуть плечи, простыми словами объясню приёмы съёмки и помогу сниматься в одиночку без стеснения",
  s2Cta: "Настроить Пози →",
  s3Kicker: "Твой Pozy",
  s3Title: "Настрой цвет и звук под себя",
  s3Cta: "Что я умею →",
  s4Kicker: `Коллекция «Идеи» — уже ${WELCOME_CATALOG_COUNT_LABEL} поз и растёт`,
  s4Title: "Готовые позы и подсказки Пози в 1 тап",
  s4Cta: "Дальше →",
  s5Title: "Поймай 85% — Пози снимет сам",
  s5Cta: "Понятно, дальше →",
  s5Search: "Подвинь ползунок — введи человека в контур и выровняй горизонт 0°",
  s5Aim: "Стало жёлтым — уже близко! Доведи кадр до 85% для автозатвора",
  s5Hold: "Поймал 88%! Держи 0.8с — включаю автозатвор без кнопки",
  s5Lock: "Снято 88%! Так Пози сам ловит кадр — детали покажу в «Разборе»",
  s5Offline: "Фото без сети не открылось, но контур и ползунок работают!",
  s6Kicker: "Совет Пози — как опция",
  s6Title: "Не настаиваем, но так кадры выйдут ещё круче",
  s6Sub: "Можно снимать и просто с рук — но эти мелочи делают сольную съёмку в разы проще:",
  s6Cta: "Попробовать по голосу →",
  s7Title: "Снимай без экрана — по звуку и голосу",
  s7Cta: "Понятно, дальше →",
  s8Title: "Сканер в Галерее подскажет, что улучшить",
  s8Cta: "Готово, к старту →",
  s9Title: "Погнали снимать!",
  s9Privacy: "Всё остаётся на твоём телефоне",
  s9IdeasTitle: "Открыть коллекцию «Идеи»",
  s9IdeasSub: `Уже ${WELCOME_CATALOG_COUNT_LABEL} поз — коллекция пополняется`,
  s9ReplayTitle: "Куда вернёмся?",
  s9ReplaySub: "Камера не запустится без твоего выбора",
  s9ReplayIdeasPill: `Идеи (${WELCOME_CATALOG_COUNT_LABEL})`
});

export const WELCOME_COACH_HINT_COPY = /** @type {const} */ ({
  posePills: {
    ru: "Нажми на любой тег выше — Пози простыми словами объяснит этот приём",
    en: "Tap any tag above — Pozy will explain this shooting tip simply"
  },
  surpriseSwipe: {
    ru: "Смахни влево за новой идеей или вправо, чтобы добавить в подборку",
    en: "Swipe left for a new idea or right to add to your collection"
  },
  galleryXray: {
    ru: "Нажми «Разбор» — Пози подскажет, что поправить в следующем дубле",
    en: "Tap Breakdown — Pozy will show what to tweak on your next take"
  }
});
