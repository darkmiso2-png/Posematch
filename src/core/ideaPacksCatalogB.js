const PHOTO_STAND = "./assets/images/pose-stand-straight.webp";
const PHOTO_WALL = "./assets/images/pose-wall-lean.webp";
const PHOTO_MOTION = "./assets/images/pose-in-motion.webp";
const PHOTO_CLOSEUP = "./assets/images/pose-closeup-portrait.webp";
const IDEA_GOLDEN = "./assets/images/pose-idea-golden-hour.webp";
const IDEA_ESPRESSO = "./assets/images/pose-idea-espresso-minimal.webp";
const IDEA_CAFE = "./assets/images/pose-idea-cafe-daylight.webp";
const IDEA_EDITORIAL = "./assets/images/pose-idea-editorial-closeup.webp";
const IDEA_BIZ = "./assets/images/pose-idea-business-portrait.webp";
const IDEA_HOME_MIRROR = "./assets/images/pose-idea-home-mirror.webp";
const IDEA_HOME_MORNING = "./assets/images/pose-idea-home-morning.webp";
const IDEA_COUPLE_CAFE = "./assets/images/pose-idea-couple-cafe.webp";
const IDEA_COUPLE_FRAMES = "./assets/images/pose-idea-couple-frames.webp";
const IDEA_COUPLE_HOME = "./assets/images/pose-idea-couple-home.webp";
const SUB_CAFE_SIP = "./assets/images/pose-idea-sub-cafe-sip.webp";
const SUB_HOME_BOOK = "./assets/images/pose-idea-sub-home-book.webp";
const SUB_GOLDEN_WIND = "./assets/images/pose-idea-sub-golden-wind.webp";
const SUB_COUPLE_HUG = "./assets/images/pose-idea-sub-couple-hug.webp";
const SUB_COUPLE_WALK = "./assets/images/pose-idea-sub-couple-walk.webp";

/** @type {readonly import("./ideaPacksData.js").StockIdeaPackSpec[]} */
export const IDEA_PACK_SPECS_B = [
  {
    id: "pack-golden-hour",
    title: "Золотой час",
    framingSummary: "Полный рост и по пояс",
    description:
      "Тёплые закатные силуэты в контровом свете: плавные линии плеч, лёгкий ветер и свободное движение вдоль набережной.",
    author: "от @d.orlov",
    authorHandle: "@d.orlov",
    authorStyle: "Тёплый контровой",
    priceRub: null,
    tags: ["all", "street", "portrait"],
    accentBg:
      "radial-gradient(circle at 78% 22%, rgba(253,230,138,0.24), transparent 48%), radial-gradient(circle at 24% 80%, rgba(249,168,212,0.18), transparent 52%), linear-gradient(156deg, #272534 0%, #11131B 100%)",
    coverPhotoUrl: IDEA_GOLDEN,
    poses: [
      {
        id: "pack-gold-backlight",
        title: "Контровой профиль",
        framing: "waist",
        targetPitchDeg: 0,
        photoUrl: IDEA_GOLDEN,
        bg: "radial-gradient(circle at 76% 20%, rgba(253,230,138,0.24), transparent 48%), radial-gradient(circle at 26% 80%, rgba(249,168,212,0.16), transparent 52%), linear-gradient(158deg,#272534,#10131A)"
      },
      {
        id: "pack-gold-riverwalk",
        title: "Вдоль набережной",
        framing: "full",
        targetPitchDeg: -15,
        photoUrl: PHOTO_MOTION,
        bg: "radial-gradient(circle at 26% 22%, rgba(253,230,138,0.20), transparent 46%), radial-gradient(circle at 76% 78%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(158deg,#242636,#10131A)"
      },
      {
        id: "pack-gold-railing",
        title: "Опора на перила",
        framing: "full",
        targetPitchDeg: -15,
        photoUrl: PHOTO_WALL,
        bg: "radial-gradient(circle at 70% 24%, rgba(249,168,212,0.20), transparent 46%), radial-gradient(circle at 24% 78%, rgba(253,230,138,0.16), transparent 52%), linear-gradient(156deg,#252635,#10131A)"
      },
      {
        id: "pack-gold-wind",
        title: "Волосы на ветру",
        framing: "closeup",
        targetPitchDeg: 15,
        photoUrl: SUB_GOLDEN_WIND,
        bg: "radial-gradient(circle at 74% 22%, rgba(253,230,138,0.22), transparent 46%), radial-gradient(circle at 26% 78%, rgba(199,210,254,0.16), transparent 50%), linear-gradient(156deg,#252736,#11131B)"
      }
    ]
  },
  {
    id: "pack-espresso-minimal",
    title: "Эспрессо и минимал",
    framingSummary: "По пояс",
    description:
      "Графичные кадры в кофейнях с чистой архитектурой: ровная осанка у барной стойки, спокойные руки и акцент на профиль.",
    author: "от @lisa.film",
    authorHandle: "@lisa.film",
    authorStyle: "Редакционный свет",
    priceRub: 199,
    tags: ["all", "cafe", "portrait"],
    accentBg:
      "radial-gradient(circle at 26% 24%, rgba(226,232,240,0.20), transparent 46%), radial-gradient(circle at 76% 78%, rgba(253,230,138,0.16), transparent 52%), linear-gradient(156deg, #212531 0%, #101219 100%)",
    coverPhotoUrl: IDEA_ESPRESSO,
    poses: [
      {
        id: "pack-esp-bar",
        title: "У барной стойки",
        framing: "waist",
        targetPitchDeg: 0,
        photoUrl: IDEA_ESPRESSO,
        bg: "radial-gradient(circle at 28% 22%, rgba(226,232,240,0.18), transparent 46%), radial-gradient(circle at 74% 78%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(158deg,#212532,#101219)"
      },
      {
        id: "pack-esp-sip",
        title: "Глоток эспрессо",
        framing: "closeup",
        targetPitchDeg: 15,
        photoUrl: SUB_CAFE_SIP,
        bg: "radial-gradient(circle at 72% 24%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 26% 78%, rgba(226,232,240,0.16), transparent 52%), linear-gradient(156deg,#222532,#101219)"
      },
      {
        id: "pack-esp-side",
        title: "Чистый профиль",
        framing: "closeup",
        targetPitchDeg: 0,
        photoUrl: IDEA_EDITORIAL,
        bg: "radial-gradient(circle at 30% 24%, rgba(199,210,254,0.20), transparent 46%), radial-gradient(circle at 76% 78%, rgba(251,207,232,0.14), transparent 50%), linear-gradient(156deg,#212533,#10121A)"
      },
      {
        id: "pack-esp-notes",
        title: "Заметки за столом",
        framing: "waist",
        targetPitchDeg: 15,
        photoUrl: IDEA_CAFE,
        bg: "radial-gradient(circle at 70% 22%, rgba(226,232,240,0.18), transparent 46%), radial-gradient(circle at 24% 80%, rgba(253,230,138,0.14), transparent 52%), linear-gradient(158deg,#222633,#101319)"
      }
    ]
  },
  {
    id: "pack-editorial-closeup",
    title: "Кинопортрет",
    framingSummary: "Портрет",
    description:
      "Выразительные крупные планы для аватара и портретной серии: мягкая пластика кистей, наклон головы и чистые линии шеи.",
    author: "Редакция Pozy",
    priceRub: null,
    tags: ["all", "portrait"],
    accentBg:
      "radial-gradient(circle at 74% 24%, rgba(251,207,232,0.22), transparent 46%), radial-gradient(circle at 26% 78%, rgba(199,210,254,0.20), transparent 52%), linear-gradient(156deg, #242536 0%, #10131B 100%)",
    coverPhotoUrl: IDEA_EDITORIAL,
    poses: [
      {
        id: "pack-cine-collar",
        title: "Кисть у ключицы",
        framing: "closeup",
        targetPitchDeg: 0,
        photoUrl: IDEA_EDITORIAL,
        bg: "radial-gradient(circle at 72% 24%, rgba(251,207,232,0.22), transparent 46%), radial-gradient(circle at 26% 78%, rgba(199,210,254,0.20), transparent 50%), linear-gradient(156deg,#242536,#10131B)"
      },
      {
        id: "pack-cine-tilt",
        title: "Мягкий наклон",
        framing: "closeup",
        targetPitchDeg: 15,
        photoUrl: PHOTO_CLOSEUP,
        bg: "radial-gradient(circle at 28% 24%, rgba(199,210,254,0.22), transparent 46%), radial-gradient(circle at 74% 78%, rgba(251,207,232,0.18), transparent 50%), linear-gradient(156deg,#232636,#10131B)"
      },
      {
        id: "pack-cine-gaze",
        title: "Прямой взгляд",
        framing: "closeup",
        targetPitchDeg: 0,
        photoUrl: IDEA_BIZ,
        bg: "radial-gradient(circle at 70% 22%, rgba(186,230,253,0.18), transparent 46%), radial-gradient(circle at 26% 78%, rgba(199,210,254,0.20), transparent 50%), linear-gradient(156deg,#212736,#10131B)"
      },
      {
        id: "pack-cine-shadow",
        title: "Профиль в тени",
        framing: "closeup",
        targetPitchDeg: 0,
        photoUrl: SUB_GOLDEN_WIND,
        bg: "radial-gradient(circle at 26% 24%, rgba(251,207,232,0.18), transparent 46%), radial-gradient(circle at 74% 80%, rgba(253,230,138,0.14), transparent 50%), linear-gradient(158deg,#242634,#10131A)"
      }
    ]
  },
  {
    id: "pack-home-mirror",
    title: "Зеркало и силуэт",
    framingSummary: "Полный рост и по пояс",
    description:
      "Эстетичные домашние кадры у высокого зеркала и в дверном проёме — чистые вертикали и расслабленная пластика.",
    author: "от @k.volkova",
    authorHandle: "@k.volkova",
    authorStyle: "Домашний уют",
    priceRub: 199,
    tags: ["all", "home", "portrait"],
    accentBg:
      "radial-gradient(circle at 28% 22%, rgba(251,207,232,0.20), transparent 46%), radial-gradient(circle at 76% 80%, rgba(199,210,254,0.20), transparent 52%), linear-gradient(156deg, #242535 0%, #10131B 100%)",
    coverPhotoUrl: IDEA_HOME_MIRROR,
    poses: [
      {
        id: "pack-mirror-tall",
        title: "У высокого зеркала",
        framing: "full",
        targetPitchDeg: 0,
        photoUrl: IDEA_HOME_MIRROR,
        bg: "radial-gradient(circle at 28% 22%, rgba(251,207,232,0.20), transparent 46%), radial-gradient(circle at 74% 78%, rgba(199,210,254,0.20), transparent 52%), linear-gradient(158deg,#242535,#10131A)"
      },
      {
        id: "pack-mirror-doorway",
        title: "В проёме двери",
        framing: "full",
        targetPitchDeg: -15,
        photoUrl: PHOTO_STAND,
        bg: "radial-gradient(circle at 74% 24%, rgba(199,210,254,0.22), transparent 46%), radial-gradient(circle at 26% 78%, rgba(253,230,138,0.14), transparent 52%), linear-gradient(158deg,#222635,#10131A)"
      },
      {
        id: "pack-mirror-floor",
        title: "На ковре у дивана",
        framing: "waist",
        targetPitchDeg: 15,
        photoUrl: SUB_HOME_BOOK,
        bg: "radial-gradient(circle at 26% 24%, rgba(253,230,138,0.16), transparent 46%), radial-gradient(circle at 74% 78%, rgba(251,207,232,0.18), transparent 52%), linear-gradient(158deg,#242634,#10131A)"
      },
      {
        id: "pack-mirror-morning",
        title: "Силуэт у шторы",
        framing: "waist",
        targetPitchDeg: 0,
        photoUrl: IDEA_HOME_MORNING,
        bg: "radial-gradient(circle at 70% 22%, rgba(226,232,240,0.18), transparent 46%), radial-gradient(circle at 24% 80%, rgba(251,207,232,0.18), transparent 52%), linear-gradient(158deg,#232635,#10131A)"
      }
    ]
  },
  {
    id: "pack-couple-cafe",
    title: "Свидание в городе",
    framingSummary: "По пояс",
    description:
      "Живые кадры вдвоём за столиком и на прогулке после кофе: естественные жесты, смех и лёгкий контакт плечом к плечу.",
    author: "Редакция Pozy",
    priceRub: null,
    tags: ["all", "couple", "cafe"],
    accentBg:
      "radial-gradient(circle at 74% 22%, rgba(253,230,138,0.18), transparent 48%), radial-gradient(circle at 24% 80%, rgba(249,168,212,0.18), transparent 52%), linear-gradient(158deg, #252534 0%, #10131A 100%)",
    coverPhotoUrl: IDEA_COUPLE_CAFE,
    poses: [
      {
        id: "pack-date-table",
        title: "За одним столиком",
        framing: "waist",
        targetPitchDeg: 15,
        photoUrl: IDEA_COUPLE_CAFE,
        bg: "radial-gradient(circle at 74% 22%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 24% 78%, rgba(249,168,212,0.18), transparent 52%), linear-gradient(158deg,#252534,#10131A)"
      },
      {
        id: "pack-date-shoulder",
        title: "Плечом к плечу",
        framing: "waist",
        targetPitchDeg: 0,
        photoUrl: SUB_COUPLE_HUG,
        bg: "radial-gradient(circle at 28% 22%, rgba(249,168,212,0.18), transparent 46%), radial-gradient(circle at 74% 78%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(158deg,#242635,#10131A)"
      },
      {
        id: "pack-date-coffee-walk",
        title: "Кофе на вынос",
        framing: "full",
        targetPitchDeg: -15,
        photoUrl: SUB_COUPLE_WALK,
        bg: "radial-gradient(circle at 70% 24%, rgba(199,210,254,0.20), transparent 46%), radial-gradient(circle at 26% 78%, rgba(253,230,138,0.15), transparent 52%), linear-gradient(158deg,#222635,#10131A)"
      },
      {
        id: "pack-date-laugh",
        title: "Смех в кадре",
        framing: "closeup",
        targetPitchDeg: 0,
        photoUrl: IDEA_COUPLE_FRAMES,
        bg: "radial-gradient(circle at 28% 24%, rgba(251,207,232,0.20), transparent 46%), radial-gradient(circle at 76% 78%, rgba(253,230,138,0.15), transparent 50%), linear-gradient(156deg,#252635,#11131B)"
      }
    ]
  },
  {
    id: "pack-couple-home",
    title: "Тёплый вечер вдвоём",
    framingSummary: "По пояс и полный",
    description:
      "Камерные домашние кадры вдвоём без постановочной натянутости: на диване, у вечерней лампы и в мягких объятиях.",
    author: "от @roma.lens",
    authorHandle: "@roma.lens",
    authorStyle: "Камерное кино",
    priceRub: 199,
    tags: ["all", "couple", "home"],
    accentBg:
      "radial-gradient(circle at 28% 22%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 76% 78%, rgba(251,207,232,0.20), transparent 52%), linear-gradient(156deg, #252434 0%, #10121A 100%)",
    coverPhotoUrl: IDEA_COUPLE_HOME,
    poses: [
      {
        id: "pack-cozy-sofa",
        title: "Рядом на диване",
        framing: "waist",
        targetPitchDeg: 15,
        photoUrl: IDEA_COUPLE_HOME,
        bg: "radial-gradient(circle at 28% 22%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 74% 78%, rgba(251,207,232,0.18), transparent 52%), linear-gradient(158deg,#252434,#10121A)"
      },
      {
        id: "pack-cozy-hug",
        title: "Тихие объятия",
        framing: "full",
        targetPitchDeg: 0,
        photoUrl: SUB_COUPLE_HUG,
        bg: "radial-gradient(circle at 74% 24%, rgba(251,207,232,0.20), transparent 46%), radial-gradient(circle at 26% 78%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(158deg,#242535,#10131A)"
      },
      {
        id: "pack-cozy-kitchen",
        title: "Утро на кухне",
        framing: "waist",
        targetPitchDeg: 0,
        photoUrl: IDEA_COUPLE_CAFE,
        bg: "radial-gradient(circle at 72% 22%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 24% 80%, rgba(199,210,254,0.16), transparent 52%), linear-gradient(158deg,#242634,#10131A)"
      },
      {
        id: "pack-cozy-lamp",
        title: "У тёплой лампы",
        framing: "closeup",
        targetPitchDeg: 15,
        photoUrl: SUB_COUPLE_WALK,
        bg: "radial-gradient(circle at 28% 24%, rgba(253,230,138,0.20), transparent 46%), radial-gradient(circle at 74% 78%, rgba(251,207,232,0.18), transparent 50%), linear-gradient(156deg,#252535,#11131B)"
      }
    ]
  }
];
