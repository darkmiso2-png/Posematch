/**
 * DOM-free контент, метаданные поз, анатомические якоря головы и тексты 4 шагов старта
 * (`[WELCOME-V13-COMPACT]`), 3 шагов добровольного тура и 4 одноразовых подсказок Слоя 2.
 */

import { normalizeUiLang, t } from "./i18n.js";
import { IDEA_PACKS } from "./ideaPacksData.js";
import { formatWelcomeCatalogCount } from "./welcomeLogic.js";

const TOTAL_IDEA_POSES = IDEA_PACKS.reduce((sum, pack) => sum + pack.poses.length, 0);
export const WELCOME_CATALOG_COUNT_LABEL = formatWelcomeCatalogCount(TOTAL_IDEA_POSES);

export const WELCOME_SCENES = /** @type {const} */ ({
  "hero-fan": ["0.22", "blur(22px) brightness(0.55)", "scale(1.1)", "1", ""],
  obsidian: ["0.22", "blur(22px) brightness(0.55)", "scale(1.1)", "1", ""],
  silhouette: ["1", "brightness(0.45) contrast(1.2) saturate(0.25)", "none", "1", ""],
  viewfinder: ["1", "brightness(0.86) contrast(1.06)", "none", "1", ""],
  "audio-radar": ["0", "none", "none", "1", ""],
  offline: ["0", "none", "none", "1", ""]
});

export const WELCOME_FAN_COVERS = /** @type {const} */ ([
  "./assets/images/pack-b01-silhouette.webp",
  "./assets/images/pack-s06-runway90s.webp",
  "./assets/images/pack-s12-chair.webp"
]);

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
  profileLabels: /** @type {const} */ ({
    kalimba: "Калимба",
    studio: "Студия",
    mute: "Тихо"
  }),
  profileMetas: /** @type {const} */ ({
    kalimba: "Калимба",
    studio: "Студия",
    mute: "Тихо"
  }),
  shutterNames: /** @type {const} */ ({
    crystal: "Кристалл",
    leica: "Leica M",
    silk: "Шёлк",
    drop: "Капля"
  }),
  shutterMetas: /** @type {const} */ ({
    crystal: "Кристалл",
    leica: "Leica M",
    silk: "Шёлк",
    drop: "Капля"
  })
});

export const WELCOME_HELLO_QUOTES = /** @type {const} */ ([
  { title: "Привет! Я Пози", sub: "Подскажу руки, угол камеры и сниму сам" },
  { title: "Позировать — не стыдно", sub: "Даже в одиночку на обычный телефон" },
  { title: "Всё работает локально", sub: "Фото никуда не отправляются" }
]);

export const WELCOME_STEP_COPY = /** @type {const} */ ({
  s1Kicker: "Твой фото-наставник на телефоне",
  s1Title: "Позируй легко — даже в одиночку",
  s1Sub: `Выбери позу из ${WELCOME_CATALOG_COUNT_LABEL} идей или загрузи своё фото. Пози наложит контур поверх камеры и поможет снять кадр.`,
  s1Cta: "Попробовать в деле →",
  s2Title: "Поймай 85% — Пози снимет сам",
  s2Cta: "Дальше →",
  s2CtaLock: "Круто, дальше →",
  s2Search: "Подвинь ползунок — совмести силуэт с контуром без запуска камеры",
  s2Aim: "Уже близко! Доведи ползунок до метки 85%",
  s2Hold: "Есть 85%! Держи 0.8с — включаю автозатвор",
  s2Lock: "Снято! При 85% Пози сам нажимает затвор — даже без кнопок",
  s2Offline: "Фото без сети не открылось, но контур и ползунок работают!",
  s3Kicker: "Твой стиль",
  s3Title: "Оттенок и звук под себя",
  s3Hint: "Можно поменять позже в Настройках",
  s3Cta: "Продолжить →",
  s4Title: "Погнали снимать!",
  s4Sub: "Выбери, с чего удобно начать прямо сейчас",
  s4Privacy: "Всё остаётся на твоём телефоне",
  s4SurpriseTitle: "Подобрать позу для меня",
  s4SurpriseSub: "Быстрые свайпы идей под твоё место",
  s4IdeasTitle: "Открыть «Идеи»",
  s4IdeasSub: `${WELCOME_CATALOG_COUNT_LABEL} готовых поз и подборок`,
  s4UploadTitle: "Загрузить своё фото",
  s4UploadSub: "Сделаем контур из любого референса",
  s4CameraTitle: "Сразу в камеру",
  s4CameraSub: "Съёмка без выбора позы",
  s4ReplayTitle: "Куда вернёмся?",
  s4ReplaySub: "Камера не запустится без твоего выбора",
  s4ReplayPrimaryTitle: "Вернуться в Настройки",
  s4ReplayPrimarySub: "Закрыть знакомство и остаться здесь",
  s4TourNote:
    "Советы по свету, разбор X-Ray и тренировка по голосу появятся по делу в приложении — и всегда доступны в Настройках.",
  tourTipsKicker: "Совет Пози — как опция",
  tourTipsTitle: "Не настаиваем, но так кадры выйдут ещё круче",
  tourTipsSub: "Можно снимать и просто с рук — но эти мелочи делают сольную съёмку в разы проще:",
  tourTipsCta: "Попробовать по голосу →",
  tourAudioTitle: "Снимай без экрана — по звуку и голосу",
  tourAudioCta: "Дальше: Разбор кадра →",
  tourXrayTitle: "Сканер в Галерее подскажет, что улучшить",
  tourXrayCta: "Готово, в Настройки"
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
  },
  cameraSoloTips: {
    ru: "Совет Пози: упри телефон, встань лицом к свету и включи голос на задней камере",
    en: "Pozy tip: prop your phone, face soft light, and use voice cues on the rear camera"
  }
});

/** @param {unknown} [lang] */
export function getWelcomeAudioLimbs(lang = "RU") {
  if (normalizeUiLang(lang) !== "EN") return WELCOME_AUDIO_POSE.limbs;
  /** @param {"armR" | "armL" | "legL" | "legR"} id */
  const limb = (id) => ({
    ...WELCOME_AUDIO_POSE.limbs[id],
    tag: t(`wb.au.${id}.tag`, "EN"),
    stepLabel: t(`wb.au.${id}.step`, "EN")
  });
  return { armR: limb("armR"), armL: limb("armL"), legL: limb("legL"), legR: limb("legR") };
}

/** @param {unknown} [lang] */
export function getWelcomeXrayData(lang = "RU") {
  if (normalizeUiLang(lang) !== "EN") return WELCOME_XRAY_DATA;
  const keys = /** @type {const} */ (["sh", "el", "kn"]);
  return {
    ...WELCOME_XRAY_DATA,
    badgeLabel: t("gal.breakdown", "EN"),
    points: WELCOME_XRAY_DATA.points.map((pt, i) => ({
      ...pt,
      chip: t(`wb.xr.${keys[i]}.c`, "EN"),
      topic: t(`wb.xr.${keys[i]}.k`, "EN"),
      text: t(`wb.xr.${keys[i]}.x`, "EN")
    }))
  };
}

/** @param {unknown} [lang] */
export function getWelcomeSetupTips(lang = "RU") {
  if (normalizeUiLang(lang) !== "EN") return WELCOME_SETUP_TIPS;
  const keys = /** @type {const} */ (["tripod", "light", "rear", "bg"]);
  return WELCOME_SETUP_TIPS.map((item, i) => ({
    id: item.id,
    title: t(`wb.tip.${keys[i]}.t`, "EN"),
    sub: t(`wb.tip.${keys[i]}.s`, "EN"),
    topic: t(`wb.tip.${keys[i]}.k`, "EN"),
    text: t(`wb.tip.${keys[i]}.x`, "EN")
  }));
}

/** @param {unknown} [lang] */
export function getWelcomeStyleMeta(lang = "RU") {
  if (normalizeUiLang(lang) !== "EN") return WELCOME_STYLE_META;
  const coats = {
    opal: t("coating.opal", "EN"),
    sakura: t("coating.sakura", "EN"),
    champagne: t("coating.champagne", "EN"),
    mint: t("coating.mint", "EN")
  };
  const profiles = {
    kalimba: t("sound.kalimba", "EN"),
    studio: t("sound.studio", "EN"),
    mute: t("sound.mute", "EN")
  };
  const shutters = {
    crystal: t("sound.crystal", "EN"),
    leica: t("sound.leica", "EN"),
    silk: t("sound.silk", "EN"),
    drop: t("sound.drop", "EN")
  };
  return {
    coatOrder: WELCOME_STYLE_META.coatOrder,
    coatLabels: coats,
    coatShort: { ...coats, mint: t("coating.mintShort", "EN") },
    profileLabels: profiles,
    profileMetas: profiles,
    shutterNames: shutters,
    shutterMetas: shutters
  };
}

/** @param {unknown} [lang] */
export function getWelcomeHelloQuotes(lang = "RU") {
  if (normalizeUiLang(lang) !== "EN") return WELCOME_HELLO_QUOTES;
  return [0, 1, 2].map((i) => ({ title: t(`wb.hq.${i}.t`, "EN"), sub: t(`wb.hq.${i}.s`, "EN") }));
}

/** @param {unknown} [lang] @returns {Record<keyof typeof WELCOME_STEP_COPY, string>} */
export function getWelcomeStepCopy(lang = "RU") {
  if (normalizeUiLang(lang) !== "EN") return WELCOME_STEP_COPY;
  const params = { count: WELCOME_CATALOG_COUNT_LABEL };
  /** @type {Record<string, string>} */
  const out = {};
  for (const prop of Object.keys(WELCOME_STEP_COPY)) out[prop] = t(`wb.${prop}`, "EN", params);
  return /** @type {Record<keyof typeof WELCOME_STEP_COPY, string>} */ (out);
}
