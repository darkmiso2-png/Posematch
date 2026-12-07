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

/** @type {readonly import("./ideasTypes.js").IdeaPackSpec[]} */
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
        photoUrl: IDEA_GOLDEN,
        bg: "radial-gradient(circle at 76% 20%, rgba(253,230,138,0.24), transparent 48%), radial-gradient(circle at 26% 80%, rgba(249,168,212,0.16), transparent 52%), linear-gradient(158deg,#272534,#10131A)",
        coords: "55,17,36,34,65,35,28,51,73,50,38,63,58,36,40,69,62,69,40,86,62,86,40,96,62,96"
      },
      {
        id: "pack-gold-riverwalk",
        title: "Вдоль набережной",
        framing: "full",
        photoUrl: PHOTO_MOTION,
        bg: "radial-gradient(circle at 26% 22%, rgba(253,230,138,0.20), transparent 46%), radial-gradient(circle at 76% 78%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(158deg,#242636,#10131A)",
        coords: "48,13,37,26,63,28,28,41,72,42,32,54,75,54,42,52,58,52,36,72,63,71,30,92,70,90"
      },
      {
        id: "pack-gold-railing",
        title: "Опора на перила",
        framing: "full",
        photoUrl: PHOTO_WALL,
        bg: "radial-gradient(circle at 70% 24%, rgba(249,168,212,0.20), transparent 46%), radial-gradient(circle at 24% 78%, rgba(253,230,138,0.16), transparent 52%), linear-gradient(156deg,#252635,#10131A)",
        coords: "51,14,37,27,64,28,27,42,74,41,34,49,68,48,43,53,58,53,42,73,56,72,40,92,63,90"
      },
      {
        id: "pack-gold-wind",
        title: "Волосы на ветру",
        framing: "closeup",
        photoUrl: SUB_GOLDEN_WIND,
        bg: "radial-gradient(circle at 74% 22%, rgba(253,230,138,0.22), transparent 46%), radial-gradient(circle at 26% 78%, rgba(199,210,254,0.16), transparent 50%), linear-gradient(156deg,#252736,#11131B)",
        coords: "48,23,28,47,73,46,21,70,78,66,36,76,61,29,35,82,66,82,35,93,66,93,35,98,66,98"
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
        photoUrl: IDEA_ESPRESSO,
        bg: "radial-gradient(circle at 28% 22%, rgba(226,232,240,0.18), transparent 46%), radial-gradient(circle at 74% 78%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(158deg,#212532,#101219)",
        coords: "50,17,34,34,66,35,25,53,74,52,38,60,62,58,39,69,61,69,39,86,61,86,39,96,61,96"
      },
      {
        id: "pack-esp-sip",
        title: "Глоток эспрессо",
        framing: "closeup",
        photoUrl: SUB_CAFE_SIP,
        bg: "radial-gradient(circle at 72% 24%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 26% 78%, rgba(226,232,240,0.16), transparent 52%), linear-gradient(156deg,#222532,#101219)",
        coords: "48,23,28,47,72,48,23,71,77,68,38,76,54,35,35,82,65,82,35,93,65,93,35,98,65,98"
      },
      {
        id: "pack-esp-side",
        title: "Чистый профиль",
        framing: "closeup",
        photoUrl: IDEA_EDITORIAL,
        bg: "radial-gradient(circle at 30% 24%, rgba(199,210,254,0.20), transparent 46%), radial-gradient(circle at 76% 78%, rgba(251,207,232,0.14), transparent 50%), linear-gradient(156deg,#212533,#10121A)",
        coords: "55,23,30,47,72,47,25,71,77,71,39,77,62,77,36,82,64,82,36,93,64,93,36,98,64,98"
      },
      {
        id: "pack-esp-notes",
        title: "Заметки за столом",
        framing: "waist",
        photoUrl: IDEA_CAFE,
        bg: "radial-gradient(circle at 70% 22%, rgba(226,232,240,0.18), transparent 46%), radial-gradient(circle at 24% 80%, rgba(253,230,138,0.14), transparent 52%), linear-gradient(158deg,#222633,#101319)",
        coords: "49,19,34,35,66,36,24,54,75,53,42,64,58,63,39,70,61,70,39,86,61,86,39,96,61,96"
      }
    ]
  },
  {
    id: "pack-editorial-closeup",
    title: "Кинопортрет",
    framingSummary: "Крупный план",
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
        photoUrl: IDEA_EDITORIAL,
        bg: "radial-gradient(circle at 72% 24%, rgba(251,207,232,0.22), transparent 46%), radial-gradient(circle at 26% 78%, rgba(199,210,254,0.20), transparent 50%), linear-gradient(156deg,#242536,#10131B)",
        coords: "51,23,28,47,72,48,22,71,78,70,44,48,64,76,35,82,65,82,35,93,65,93,35,98,65,98"
      },
      {
        id: "pack-cine-tilt",
        title: "Мягкий наклон",
        framing: "closeup",
        photoUrl: PHOTO_CLOSEUP,
        bg: "radial-gradient(circle at 28% 24%, rgba(199,210,254,0.22), transparent 46%), radial-gradient(circle at 74% 78%, rgba(251,207,232,0.18), transparent 50%), linear-gradient(156deg,#232636,#10131B)",
        coords: "46,24,29,47,73,46,23,71,78,71,37,78,63,78,35,82,65,82,35,93,65,93,35,98,65,98"
      },
      {
        id: "pack-cine-gaze",
        title: "Прямой взгляд",
        framing: "closeup",
        photoUrl: IDEA_BIZ,
        bg: "radial-gradient(circle at 70% 22%, rgba(186,230,253,0.18), transparent 46%), radial-gradient(circle at 26% 78%, rgba(199,210,254,0.20), transparent 50%), linear-gradient(156deg,#212736,#10131B)",
        coords: "50,22,27,46,73,46,21,71,79,71,35,78,65,78,34,82,66,82,34,93,66,93,34,98,66,98"
      },
      {
        id: "pack-cine-shadow",
        title: "Профиль в тени",
        framing: "closeup",
        photoUrl: SUB_GOLDEN_WIND,
        bg: "radial-gradient(circle at 26% 24%, rgba(251,207,232,0.18), transparent 46%), radial-gradient(circle at 74% 80%, rgba(253,230,138,0.14), transparent 50%), linear-gradient(158deg,#242634,#10131A)",
        coords: "54,24,30,48,71,46,24,71,77,70,42,42,63,76,36,82,65,82,36,93,65,93,36,98,65,98"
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
        photoUrl: IDEA_HOME_MIRROR,
        bg: "radial-gradient(circle at 28% 22%, rgba(251,207,232,0.20), transparent 46%), radial-gradient(circle at 74% 78%, rgba(199,210,254,0.20), transparent 52%), linear-gradient(158deg,#242535,#10131A)",
        coords: "51,13,37,27,63,27,28,40,72,39,38,49,61,31,42,52,58,52,40,72,58,72,38,92,63,90"
      },
      {
        id: "pack-mirror-doorway",
        title: "В проёме двери",
        framing: "full",
        photoUrl: PHOTO_STAND,
        bg: "radial-gradient(circle at 74% 24%, rgba(199,210,254,0.22), transparent 46%), radial-gradient(circle at 26% 78%, rgba(253,230,138,0.14), transparent 52%), linear-gradient(158deg,#222635,#10131A)",
        coords: "49,13.5,37,27,63,28,28,39,72,41,30,24,66,54,43,53,58,53,41,73,57,72,39,92,62,90"
      },
      {
        id: "pack-mirror-floor",
        title: "На ковре у дивана",
        framing: "waist",
        photoUrl: SUB_HOME_BOOK,
        bg: "radial-gradient(circle at 26% 24%, rgba(253,230,138,0.16), transparent 46%), radial-gradient(circle at 74% 78%, rgba(251,207,232,0.18), transparent 52%), linear-gradient(158deg,#242634,#10131A)",
        coords: "52,18,34,35,66,36,26,54,74,53,35,66,60,62,39,70,62,70,35,84,60,85,41,96,63,96"
      },
      {
        id: "pack-mirror-morning",
        title: "Силуэт у шторы",
        framing: "waist",
        photoUrl: IDEA_HOME_MORNING,
        bg: "radial-gradient(circle at 70% 22%, rgba(226,232,240,0.18), transparent 46%), radial-gradient(circle at 24% 80%, rgba(251,207,232,0.18), transparent 52%), linear-gradient(158deg,#232635,#10131A)",
        coords: "47,17,34,34,66,35,26,51,74,50,39,41,65,62,39,69,61,69,39,86,61,86,39,96,61,96"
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
        photoUrl: IDEA_COUPLE_CAFE,
        bg: "radial-gradient(circle at 74% 22%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 24% 78%, rgba(249,168,212,0.18), transparent 52%), linear-gradient(158deg,#252534,#10131A)",
        coords: "53,17,35,34,66,35,27,52,74,52,44,57,58,57,39,69,62,69,39,86,62,86,39,96,62,96"
      },
      {
        id: "pack-date-shoulder",
        title: "Плечом к плечу",
        framing: "waist",
        photoUrl: SUB_COUPLE_HUG,
        bg: "radial-gradient(circle at 28% 22%, rgba(249,168,212,0.18), transparent 46%), radial-gradient(circle at 74% 78%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(158deg,#242635,#10131A)",
        coords: "48,17,36,34,65,35,28,52,73,52,42,61,60,51,40,69,61,69,40,86,61,86,40,96,61,96"
      },
      {
        id: "pack-date-coffee-walk",
        title: "Кофе на вынос",
        framing: "full",
        photoUrl: SUB_COUPLE_WALK,
        bg: "radial-gradient(circle at 70% 24%, rgba(199,210,254,0.20), transparent 46%), radial-gradient(circle at 26% 78%, rgba(253,230,138,0.15), transparent 52%), linear-gradient(158deg,#222635,#10131A)",
        coords: "50,13.5,37,27,63,27,28,41,72,41,42,46,74,52,42,52,58,52,37,72,63,71,32,92,68,90"
      },
      {
        id: "pack-date-laugh",
        title: "Смех в кадре",
        framing: "closeup",
        photoUrl: IDEA_COUPLE_FRAMES,
        bg: "radial-gradient(circle at 28% 24%, rgba(251,207,232,0.20), transparent 46%), radial-gradient(circle at 76% 78%, rgba(253,230,138,0.15), transparent 50%), linear-gradient(156deg,#252635,#11131B)",
        coords: "53,23,28,47,72,47,22,70,78,70,42,56,62,74,35,82,65,82,35,93,65,93,35,98,65,98"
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
        photoUrl: IDEA_COUPLE_HOME,
        bg: "radial-gradient(circle at 28% 22%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 74% 78%, rgba(251,207,232,0.18), transparent 52%), linear-gradient(158deg,#252434,#10121A)",
        coords: "48,18,35,35,66,36,27,53,74,53,43,60,60,58,40,70,62,70,37,85,61,85,40,96,62,96"
      },
      {
        id: "pack-cozy-hug",
        title: "Тихие объятия",
        framing: "full",
        photoUrl: SUB_COUPLE_HUG,
        bg: "radial-gradient(circle at 74% 24%, rgba(251,207,232,0.20), transparent 46%), radial-gradient(circle at 26% 78%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(158deg,#242535,#10131A)",
        coords: "51,13.5,38,27,62,27,30,40,70,40,44,46,57,46,43,52,57,52,42,72,58,72,40,92,60,91"
      },
      {
        id: "pack-cozy-kitchen",
        title: "Утро на кухне",
        framing: "waist",
        photoUrl: IDEA_COUPLE_CAFE,
        bg: "radial-gradient(circle at 72% 22%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 24% 80%, rgba(199,210,254,0.16), transparent 52%), linear-gradient(158deg,#242634,#10131A)",
        coords: "52,17,34,34,66,34,25,52,75,51,38,56,62,46,39,69,61,69,39,86,61,86,39,96,61,96"
      },
      {
        id: "pack-cozy-lamp",
        title: "У тёплой лампы",
        framing: "closeup",
        photoUrl: SUB_COUPLE_WALK,
        bg: "radial-gradient(circle at 28% 24%, rgba(253,230,138,0.20), transparent 46%), radial-gradient(circle at 74% 78%, rgba(251,207,232,0.18), transparent 50%), linear-gradient(156deg,#252535,#11131B)",
        coords: "49,23,28,47,72,47,22,70,78,70,41,60,59,60,35,82,65,82,35,93,65,93,35,98,65,98"
      }
    ]
  }
];
