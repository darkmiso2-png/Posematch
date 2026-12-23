const PHOTO_STAND = "./assets/images/pose-stand-straight.webp";
const PHOTO_HALF = "./assets/images/pose-half-turn.webp";
const PHOTO_WALL = "./assets/images/pose-wall-lean.webp";
const PHOTO_CHAIR = "./assets/images/pose-chair-sit.webp";
const PHOTO_MOTION = "./assets/images/pose-in-motion.webp";
const PHOTO_CLOSEUP = "./assets/images/pose-closeup-portrait.webp";
const IDEA_CINEMA = "./assets/images/pose-idea-cinema-90s.webp";
const IDEA_CAFE = "./assets/images/pose-idea-cafe-daylight.webp";
const IDEA_ESPRESSO = "./assets/images/pose-idea-espresso-minimal.webp";
const IDEA_BIZ = "./assets/images/pose-idea-business-portrait.webp";
const IDEA_STREET = "./assets/images/pose-idea-street-style.webp";
const IDEA_COUPLE_FRAMES = "./assets/images/pose-idea-couple-frames.webp";
const IDEA_COUPLE_CAFE = "./assets/images/pose-idea-couple-cafe.webp";
const IDEA_HOME_MORNING = "./assets/images/pose-idea-home-morning.webp";
const IDEA_HOME_MIRROR = "./assets/images/pose-idea-home-mirror.webp";
const SUB_CINEMA_COAT = "./assets/images/pose-idea-sub-cinema-coat.webp";
const SUB_CAFE_SIP = "./assets/images/pose-idea-sub-cafe-sip.webp";
const SUB_HOME_BOOK = "./assets/images/pose-idea-sub-home-book.webp";
const SUB_COUPLE_HUG = "./assets/images/pose-idea-sub-couple-hug.webp";
const SUB_COUPLE_WALK = "./assets/images/pose-idea-sub-couple-walk.webp";

/** @type {readonly import("./ideaPacksData.js").StockIdeaPackSpec[]} */
export const IDEA_PACK_SPECS_A = [
  {
    id: "pack-cinema-90s",
    title: "Кино 90\u2011х Улица",
    framingSummary: "Полный рост и по пояс",
    description:
      "Кинематографичные уличные силуэты в духе плёнки 90\u2011х: свободный шаг, поворот через плечо и мягкая опора.",
    tier: "base",
    author: "Редакция Pozy",
    priceRub: null,
    isHero: true,
    heroBadge: "Выбор Pozy",
    tags: ["all", "street"],
    accentBg:
      "radial-gradient(circle at 82% 24%, var(--coat-ambient-1), transparent 48%), radial-gradient(circle at 26% 84%, var(--coat-ambient-2), transparent 54%), radial-gradient(circle at 68% 76%, rgba(199,210,254,0.14), transparent 48%), linear-gradient(148deg, #212636 0%, #141722 52%, #0E1016 100%)",
    coverPhotoUrl: IDEA_CINEMA,
    photoPosition: "71% 24%",
    poses: [
      {
        id: "pack-90s-neon-step",
        title: "Неоновый шаг",
        framing: "full",
        targetPitchDeg: -15,
        photoUrl: IDEA_CINEMA,
        photoPosition: "71% 24%",
        bg: "radial-gradient(circle at 72% 22%, rgba(199,210,254,0.22), transparent 46%), radial-gradient(circle at 24% 78%, rgba(253,230,138,0.12), transparent 52%), linear-gradient(158deg,#222738,#10131B)"
      },
      {
        id: "pack-90s-over-shoulder",
        title: "Через плечо",
        framing: "waist",
        targetPitchDeg: 0,
        photoUrl: SUB_CINEMA_COAT,
        bg: "radial-gradient(circle at 28% 20%, rgba(249,168,212,0.18), transparent 46%), radial-gradient(circle at 74% 78%, rgba(199,210,254,0.20), transparent 50%), linear-gradient(160deg,#232636,#10131A)"
      },
      {
        id: "pack-90s-arcade",
        title: "У витрины",
        framing: "full",
        targetPitchDeg: -15,
        photoUrl: PHOTO_WALL,
        bg: "radial-gradient(circle at 74% 24%, rgba(226,232,240,0.18), transparent 46%), radial-gradient(circle at 24% 76%, rgba(199,210,254,0.20), transparent 50%), linear-gradient(156deg,#1F2533,#10131A)"
      },
      {
        id: "pack-90s-coat",
        title: "Ворот пальто",
        framing: "waist",
        targetPitchDeg: 0,
        photoUrl: PHOTO_HALF,
        bg: "radial-gradient(circle at 30% 24%, rgba(253,230,138,0.16), transparent 46%), radial-gradient(circle at 74% 78%, rgba(199,210,254,0.18), transparent 50%), linear-gradient(162deg,#222734,#10131A)"
      }
    ]
  },
  {
    id: "pack-cafe-window",
    title: "У окна в кофейне",
    framingSummary: "По пояс",
    description:
      "Тёплые кадры за столиком у мягкого бокового света: чашка в руках, лёгкий наклон корпуса и расслабленные плечи.",
    tier: "base",
    author: "Редакция Pozy",
    priceRub: null,
    tags: ["all", "portrait"],
    accentBg:
      "radial-gradient(circle at 74% 22%, rgba(253,230,138,0.20), transparent 48%), radial-gradient(circle at 24% 80%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(160deg, #252632 0%, #13151D 100%)",
    coverPhotoUrl: IDEA_CAFE,
    poses: [
      {
        id: "pack-cafe-latte",
        title: "Утренний латте",
        framing: "waist",
        targetPitchDeg: 15,
        photoUrl: IDEA_CAFE,
        bg: "radial-gradient(circle at 76% 22%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 22% 78%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(158deg,#242632,#11131A)"
      },
      {
        id: "pack-cafe-light",
        title: "Свет из окна",
        framing: "waist",
        targetPitchDeg: 0,
        photoUrl: IDEA_ESPRESSO,
        bg: "radial-gradient(circle at 24% 22%, rgba(253,230,138,0.20), transparent 46%), radial-gradient(circle at 78% 76%, rgba(199,210,254,0.16), transparent 52%), linear-gradient(160deg,#242834,#10131A)"
      },
      {
        id: "pack-cafe-chin",
        title: "Мягкая опора",
        framing: "closeup",
        targetPitchDeg: 15,
        photoUrl: SUB_CAFE_SIP,
        bg: "radial-gradient(circle at 70% 24%, rgba(249,168,212,0.18), transparent 46%), radial-gradient(circle at 26% 78%, rgba(253,230,138,0.16), transparent 52%), linear-gradient(156deg,#252735,#11131B)"
      },
      {
        id: "pack-cafe-table",
        title: "За столиком",
        framing: "waist",
        targetPitchDeg: 15,
        photoUrl: PHOTO_CHAIR,
        bg: "radial-gradient(circle at 68% 24%, rgba(199,210,254,0.20), transparent 46%), radial-gradient(circle at 28% 80%, rgba(253,230,138,0.15), transparent 50%), linear-gradient(158deg,#212633,#101319)"
      }
    ]
  },
  {
    id: "pack-business-portrait",
    title: "Деловой портрет",
    framingSummary: "Портрет",
    description:
      "Собранные ракурсы для личного бренда, интервью и профиля: чёткая линия плеч, лёгкий разворот 3/4 и спокойный взгляд.",
    tier: "base",
    author: "Редакция Pozy",
    priceRub: null,
    tags: ["all", "portrait"],
    accentBg:
      "radial-gradient(circle at 28% 22%, rgba(199,210,254,0.24), transparent 46%), radial-gradient(circle at 76% 80%, rgba(186,230,253,0.18), transparent 52%), linear-gradient(156deg, #202737 0%, #10131B 100%)",
    coverPhotoUrl: IDEA_BIZ,
    poses: [
      {
        id: "pack-biz-confident",
        title: "Уверенный взгляд",
        framing: "closeup",
        targetPitchDeg: 0,
        photoUrl: IDEA_BIZ,
        bg: "radial-gradient(circle at 30% 24%, rgba(199,210,254,0.24), transparent 46%), radial-gradient(circle at 74% 80%, rgba(186,230,253,0.16), transparent 50%), linear-gradient(156deg,#212838,#10131B)"
      },
      {
        id: "pack-biz-three-quarter",
        title: "Плечи 3/4",
        framing: "closeup",
        targetPitchDeg: 0,
        photoUrl: PHOTO_HALF,
        bg: "radial-gradient(circle at 72% 24%, rgba(199,210,254,0.22), transparent 46%), radial-gradient(circle at 26% 78%, rgba(186,230,253,0.16), transparent 50%), linear-gradient(156deg,#222938,#10131B)"
      },
      {
        id: "pack-biz-crossed",
        title: "Собранный жест",
        framing: "waist",
        targetPitchDeg: 0,
        photoUrl: PHOTO_CHAIR,
        bg: "radial-gradient(circle at 30% 22%, rgba(226,232,240,0.18), transparent 46%), radial-gradient(circle at 76% 78%, rgba(199,210,254,0.20), transparent 50%), linear-gradient(160deg,#1F2635,#10131A)"
      },
      {
        id: "pack-biz-glasses",
        title: "Акцент у лица",
        framing: "closeup",
        targetPitchDeg: 0,
        photoUrl: PHOTO_CLOSEUP,
        bg: "radial-gradient(circle at 68% 22%, rgba(199,210,254,0.24), transparent 46%), radial-gradient(circle at 24% 80%, rgba(253,230,138,0.14), transparent 50%), linear-gradient(156deg,#232939,#11131B)"
      }
    ]
  },
  {
    id: "pack-street-style",
    title: "Уличный стиль",
    framingSummary: "Полный рост",
    description:
      "Авторская подборка для городских прогулок: свободная осанка, акцент на силуэт верхней одежды и естественное движение.",
    tier: "base",
    author: "Редакция Pozy",
    priceRub: null,
    tags: ["all", "street"],
    accentBg:
      "radial-gradient(circle at 72% 24%, rgba(199,210,254,0.22), transparent 46%), radial-gradient(circle at 22% 78%, rgba(249,168,212,0.16), transparent 52%), linear-gradient(158deg, #1E2733 0%, #10131A 100%)",
    coverPhotoUrl: IDEA_STREET,
    poses: [
      {
        id: "pack-street-stride",
        title: "Свободный шаг",
        framing: "full",
        targetPitchDeg: -15,
        photoUrl: IDEA_STREET,
        bg: "radial-gradient(circle at 70% 20%, rgba(186,230,253,0.18), transparent 46%), radial-gradient(circle at 26% 78%, rgba(199,210,254,0.20), transparent 52%), linear-gradient(160deg,#1F2735,#10131A)"
      },
      {
        id: "pack-street-arch",
        title: "У каменной арки",
        framing: "full",
        targetPitchDeg: -15,
        photoUrl: PHOTO_WALL,
        bg: "radial-gradient(circle at 26% 24%, rgba(249,168,212,0.18), transparent 46%), radial-gradient(circle at 76% 76%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(156deg,#222635,#10131A)"
      },
      {
        id: "pack-street-jacket",
        title: "Накинутый пиджак",
        framing: "full",
        targetPitchDeg: -15,
        photoUrl: PHOTO_STAND,
        bg: "radial-gradient(circle at 74% 24%, rgba(199,210,254,0.22), transparent 46%), radial-gradient(circle at 24% 78%, rgba(251,207,232,0.16), transparent 52%), linear-gradient(158deg,#212735,#10131A)"
      },
      {
        id: "pack-street-crosswalk",
        title: "На переходе",
        framing: "waist",
        targetPitchDeg: 0,
        photoUrl: PHOTO_MOTION,
        bg: "radial-gradient(circle at 28% 22%, rgba(186,230,253,0.18), transparent 46%), radial-gradient(circle at 76% 78%, rgba(249,168,212,0.16), transparent 50%), linear-gradient(160deg,#202634,#10131A)"
      }
    ]
  },
  {
    id: "pack-couple-frames",
    title: "Парные кадры",
    framingSummary: "Полный рост",
    description:
      "Живые композиции для съёмки вдвоём без скованности: синхронный шаг, полуоборот плечом к плечу и мягкая дистанция.",
    tier: "base",
    author: "Редакция Pozy",
    priceRub: null,
    tags: ["all", "duo", "street"],
    accentBg:
      "radial-gradient(circle at 30% 22%, rgba(249,168,212,0.20), transparent 46%), radial-gradient(circle at 76% 78%, rgba(199,210,254,0.22), transparent 52%), linear-gradient(156deg, #242535 0%, #10131B 100%)",
    coverPhotoUrl: IDEA_COUPLE_FRAMES,
    poses: [
      {
        id: "pack-couple-sync",
        title: "Шаг в такт",
        framing: "full",
        targetPitchDeg: -15,
        photoUrl: IDEA_COUPLE_FRAMES,
        bg: "radial-gradient(circle at 28% 22%, rgba(249,168,212,0.20), transparent 46%), radial-gradient(circle at 74% 78%, rgba(199,210,254,0.22), transparent 52%), linear-gradient(158deg,#242636,#10131A)"
      },
      {
        id: "pack-couple-wall",
        title: "Рядом у стены",
        framing: "full",
        targetPitchDeg: -15,
        photoUrl: SUB_COUPLE_HUG,
        bg: "radial-gradient(circle at 72% 24%, rgba(249,168,212,0.18), transparent 46%), radial-gradient(circle at 26% 78%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(156deg,#232635,#10131A)"
      },
      {
        id: "pack-couple-turn",
        title: "Полоборота вдвоём",
        framing: "waist",
        targetPitchDeg: 0,
        photoUrl: SUB_COUPLE_WALK,
        bg: "radial-gradient(circle at 30% 24%, rgba(199,210,254,0.22), transparent 46%), radial-gradient(circle at 74% 80%, rgba(249,168,212,0.18), transparent 50%), linear-gradient(158deg,#232736,#10131B)"
      },
      {
        id: "pack-couple-evening",
        title: "Вечерний силуэт",
        framing: "full",
        targetPitchDeg: -15,
        photoUrl: IDEA_COUPLE_CAFE,
        bg: "radial-gradient(circle at 70% 22%, rgba(253,230,138,0.16), transparent 46%), radial-gradient(circle at 24% 78%, rgba(249,168,212,0.18), transparent 52%), linear-gradient(160deg,#242636,#10131A)"
      }
    ]
  },
  {
    id: "pack-home-morning",
    title: "Утренний свет дома",
    framingSummary: "По пояс и крупный",
    description:
      "Спокойные домашние ракурсы у мягкого света из окна: уютный силуэт в кресле, на подоконнике и с любимой книгой.",
    tier: "base",
    author: "Редакция Pozy",
    priceRub: null,
    tags: ["all", "home"],
    accentBg:
      "radial-gradient(circle at 76% 24%, rgba(253,230,138,0.20), transparent 48%), radial-gradient(circle at 24% 78%, rgba(251,207,232,0.16), transparent 54%), linear-gradient(158deg, #252532 0%, #11131B 100%)",
    coverPhotoUrl: IDEA_HOME_MORNING,
    poses: [
      {
        id: "pack-home-window-sill",
        title: "На подоконнике",
        framing: "waist",
        targetPitchDeg: 0,
        photoUrl: IDEA_HOME_MORNING,
        bg: "radial-gradient(circle at 74% 22%, rgba(253,230,138,0.20), transparent 48%), radial-gradient(circle at 22% 80%, rgba(251,207,232,0.15), transparent 52%), linear-gradient(158deg,#242632,#10131A)"
      },
      {
        id: "pack-home-armchair",
        title: "В мягком кресле",
        framing: "waist",
        targetPitchDeg: 15,
        photoUrl: SUB_HOME_BOOK,
        bg: "radial-gradient(circle at 26% 22%, rgba(251,207,232,0.18), transparent 48%), radial-gradient(circle at 76% 78%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(158deg,#232534,#10131A)"
      },
      {
        id: "pack-home-plaid",
        title: "Утро с чашкой",
        framing: "closeup",
        targetPitchDeg: 15,
        photoUrl: SUB_CAFE_SIP,
        bg: "radial-gradient(circle at 72% 24%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 28% 76%, rgba(199,210,254,0.16), transparent 50%), linear-gradient(156deg,#242735,#11131B)"
      },
      {
        id: "pack-home-book",
        title: "Страница у света",
        framing: "waist",
        targetPitchDeg: 0,
        photoUrl: IDEA_HOME_MIRROR,
        bg: "radial-gradient(circle at 28% 24%, rgba(199,210,254,0.20), transparent 46%), radial-gradient(circle at 72% 80%, rgba(253,230,138,0.14), transparent 52%), linear-gradient(160deg,#222534,#10131A)"
      }
    ]
  }
];
