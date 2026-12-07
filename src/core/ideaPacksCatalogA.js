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

/** @type {readonly import("./ideasTypes.js").IdeaPackSpec[]} */
export const IDEA_PACK_SPECS_A = [
  {
    id: "pack-cinema-90s",
    title: "Кино 90-х · Улица",
    framingSummary: "Полный рост и по пояс",
    description:
      "Кинематографичные уличные силуэты в духе плёнки 90-х: свободный шаг, поворот через плечо и мягкая опора.",
    author: "Редакция Pozy",
    priceRub: null,
    isHero: true,
    heroBadge: "Выбор недели · Бесплатно",
    tags: ["all", "street"],
    accentBg:
      "radial-gradient(circle at 82% 24%, var(--coat-ambient-1), transparent 48%), radial-gradient(circle at 26% 84%, var(--coat-ambient-2), transparent 54%), radial-gradient(circle at 68% 76%, rgba(199,210,254,0.14), transparent 48%), linear-gradient(148deg, #212636 0%, #141722 52%, #0E1016 100%)",
    coverPhotoUrl: IDEA_CINEMA,
    poses: [
      {
        id: "pack-90s-neon-step",
        title: "Неоновый шаг",
        framing: "full",
        photoUrl: IDEA_CINEMA,
        bg: "radial-gradient(circle at 72% 22%, rgba(199,210,254,0.22), transparent 46%), radial-gradient(circle at 24% 78%, rgba(253,230,138,0.12), transparent 52%), linear-gradient(158deg,#222738,#10131B)",
        coords: "48,13,36,26,62,28,27,40,71,39,33,52,75,49,42,52,57,52,34,72,65,70,27,92,73,90"
      },
      {
        id: "pack-90s-over-shoulder",
        title: "Через плечо",
        framing: "waist",
        photoUrl: SUB_CINEMA_COAT,
        bg: "radial-gradient(circle at 28% 20%, rgba(249,168,212,0.18), transparent 46%), radial-gradient(circle at 74% 78%, rgba(199,210,254,0.20), transparent 50%), linear-gradient(160deg,#232636,#10131A)",
        coords: "55,17,36,34,66,33,28,52,72,51,39,64,61,45,39,68,62,68,39,86,62,86,39,96,62,96"
      },
      {
        id: "pack-90s-arcade",
        title: "У витрины",
        framing: "full",
        photoUrl: PHOTO_WALL,
        bg: "radial-gradient(circle at 74% 24%, rgba(226,232,240,0.18), transparent 46%), radial-gradient(circle at 24% 76%, rgba(199,210,254,0.20), transparent 50%), linear-gradient(156deg,#1F2533,#10131A)",
        coords: "51,13.5,38,27,63,28,31,41,71,41,42,51,62,52,43,53,58,53,41,73,56,72,39,92,64,90"
      },
      {
        id: "pack-90s-coat",
        title: "Ворот пальто",
        framing: "waist",
        photoUrl: PHOTO_HALF,
        bg: "radial-gradient(circle at 30% 24%, rgba(253,230,138,0.16), transparent 46%), radial-gradient(circle at 74% 78%, rgba(199,210,254,0.18), transparent 50%), linear-gradient(162deg,#222734,#10131A)",
        coords: "48,17,33,35,66,34,25,53,73,50,42,36,63,64,38,69,62,69,38,86,62,86,38,96,62,96"
      }
    ]
  },
  {
    id: "pack-cafe-window",
    title: "У окна в кофейне",
    framingSummary: "По пояс",
    description:
      "Тёплые кадры за столиком у мягкого бокового света: чашка в руках, лёгкий наклон корпуса и расслабленные плечи.",
    author: "Редакция Pozy",
    priceRub: null,
    tags: ["all", "cafe"],
    accentBg:
      "radial-gradient(circle at 74% 22%, rgba(253,230,138,0.20), transparent 48%), radial-gradient(circle at 24% 80%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(160deg, #252632 0%, #13151D 100%)",
    coverPhotoUrl: IDEA_CAFE,
    poses: [
      {
        id: "pack-cafe-latte",
        title: "Утренний латте",
        framing: "waist",
        photoUrl: IDEA_CAFE,
        bg: "radial-gradient(circle at 76% 22%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 22% 78%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(158deg,#242632,#11131A)",
        coords: "51,17,34,34,66,35,26,53,74,53,43,56,57,56,39,69,61,69,39,86,61,86,39,96,61,96"
      },
      {
        id: "pack-cafe-light",
        title: "Свет из окна",
        framing: "waist",
        photoUrl: IDEA_ESPRESSO,
        bg: "radial-gradient(circle at 24% 22%, rgba(253,230,138,0.20), transparent 46%), radial-gradient(circle at 78% 76%, rgba(199,210,254,0.16), transparent 52%), linear-gradient(160deg,#242834,#10131A)",
        coords: "46,17,34,34,67,36,26,52,75,52,38,43,62,65,39,69,62,69,39,86,62,86,39,96,62,96"
      },
      {
        id: "pack-cafe-chin",
        title: "Мягкая опора",
        framing: "closeup",
        photoUrl: SUB_CAFE_SIP,
        bg: "radial-gradient(circle at 70% 24%, rgba(249,168,212,0.18), transparent 46%), radial-gradient(circle at 26% 78%, rgba(253,230,138,0.16), transparent 52%), linear-gradient(156deg,#252735,#11131B)",
        coords: "52,24,28,48,73,47,22,72,79,71,44,36,64,76,35,82,66,82,35,93,66,93,35,98,66,98"
      },
      {
        id: "pack-cafe-table",
        title: "За столиком",
        framing: "waist",
        photoUrl: PHOTO_CHAIR,
        bg: "radial-gradient(circle at 68% 24%, rgba(199,210,254,0.20), transparent 46%), radial-gradient(circle at 28% 80%, rgba(253,230,138,0.15), transparent 50%), linear-gradient(158deg,#212633,#101319)",
        coords: "50,18,33,36,67,35,24,54,76,53,40,62,60,61,39,70,61,70,39,86,61,86,39,96,61,96"
      }
    ]
  },
  {
    id: "pack-business-portrait",
    title: "Деловой портрет",
    framingSummary: "Крупный план",
    description:
      "Собранные ракурсы для личного бренда, интервью и профиля: чёткая линия плеч, лёгкий разворот 3/4 и спокойный взгляд.",
    author: "от @m.sokolov",
    authorHandle: "@m.sokolov",
    authorStyle: "Личный бренд",
    priceRub: 199,
    tags: ["all", "portrait"],
    accentBg:
      "radial-gradient(circle at 28% 22%, rgba(199,210,254,0.24), transparent 46%), radial-gradient(circle at 76% 80%, rgba(186,230,253,0.18), transparent 52%), linear-gradient(156deg, #202737 0%, #10131B 100%)",
    coverPhotoUrl: IDEA_BIZ,
    poses: [
      {
        id: "pack-biz-confident",
        title: "Уверенный взгляд",
        framing: "closeup",
        photoUrl: IDEA_BIZ,
        bg: "radial-gradient(circle at 30% 24%, rgba(199,210,254,0.24), transparent 46%), radial-gradient(circle at 74% 80%, rgba(186,230,253,0.16), transparent 50%), linear-gradient(156deg,#212838,#10131B)",
        coords: "50,23,26,47,74,47,20,72,80,72,34,79,66,79,34,82,66,82,34,93,66,93,34,98,66,98"
      },
      {
        id: "pack-biz-three-quarter",
        title: "Плечи 3/4",
        framing: "closeup",
        photoUrl: PHOTO_HALF,
        bg: "radial-gradient(circle at 72% 24%, rgba(199,210,254,0.22), transparent 46%), radial-gradient(circle at 26% 78%, rgba(186,230,253,0.16), transparent 50%), linear-gradient(156deg,#222938,#10131B)",
        coords: "52,23,30,46,72,49,24,71,77,73,38,78,64,79,36,82,65,82,36,93,65,93,36,98,65,98"
      },
      {
        id: "pack-biz-crossed",
        title: "Собранный жест",
        framing: "waist",
        photoUrl: PHOTO_CHAIR,
        bg: "radial-gradient(circle at 30% 22%, rgba(226,232,240,0.18), transparent 46%), radial-gradient(circle at 76% 78%, rgba(199,210,254,0.20), transparent 50%), linear-gradient(160deg,#1F2635,#10131A)",
        coords: "50,16,33,33,67,33,26,52,74,52,58,53,42,53,39,68,61,68,39,86,61,86,39,96,61,96"
      },
      {
        id: "pack-biz-glasses",
        title: "Акцент у лица",
        framing: "closeup",
        photoUrl: PHOTO_CLOSEUP,
        bg: "radial-gradient(circle at 68% 22%, rgba(199,210,254,0.24), transparent 46%), radial-gradient(circle at 24% 80%, rgba(253,230,138,0.14), transparent 50%), linear-gradient(156deg,#232939,#11131B)",
        coords: "48,24,28,48,73,47,22,72,78,70,38,77,57,36,35,82,66,82,35,93,66,93,35,98,66,98"
      }
    ]
  },
  {
    id: "pack-street-style",
    title: "Уличный стиль",
    framingSummary: "Полный рост",
    description:
      "Авторская подборка для городских прогулок: свободная осанка, акцент на силуэт верхней одежды и естественное движение.",
    author: "от @anna.ph",
    authorHandle: "@anna.ph",
    authorStyle: "Плёночный стрит",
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
        photoUrl: IDEA_STREET,
        bg: "radial-gradient(circle at 70% 20%, rgba(186,230,253,0.18), transparent 46%), radial-gradient(circle at 26% 78%, rgba(199,210,254,0.20), transparent 52%), linear-gradient(160deg,#1F2735,#10131A)",
        coords: "50,13,36,27,63,27,27,41,72,40,24,54,74,51,42,52,57,52,35,72,65,71,28,92,72,90"
      },
      {
        id: "pack-street-arch",
        title: "У каменной арки",
        framing: "full",
        photoUrl: PHOTO_WALL,
        bg: "radial-gradient(circle at 26% 24%, rgba(249,168,212,0.18), transparent 46%), radial-gradient(circle at 76% 76%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(156deg,#222635,#10131A)",
        coords: "52,13.5,38,27,64,29,30,41,72,41,42,48,62,52,44,53,59,53,42,73,56,72,41,92,64,89"
      },
      {
        id: "pack-street-jacket",
        title: "Накинутый пиджак",
        framing: "full",
        photoUrl: PHOTO_STAND,
        bg: "radial-gradient(circle at 74% 24%, rgba(199,210,254,0.22), transparent 46%), radial-gradient(circle at 24% 78%, rgba(251,207,232,0.16), transparent 52%), linear-gradient(158deg,#212735,#10131A)",
        coords: "49,13,37,26,62,27,28,39,70,41,38,26,66,54,43,52,57,52,42,72,59,72,40,92,62,91"
      },
      {
        id: "pack-street-crosswalk",
        title: "На переходе",
        framing: "waist",
        photoUrl: PHOTO_MOTION,
        bg: "radial-gradient(circle at 28% 22%, rgba(186,230,253,0.18), transparent 46%), radial-gradient(circle at 76% 78%, rgba(249,168,212,0.16), transparent 50%), linear-gradient(160deg,#202634,#10131A)",
        coords: "53,17,34,34,66,35,25,52,74,51,36,65,62,43,39,68,62,68,39,86,62,86,39,96,62,96"
      }
    ]
  },
  {
    id: "pack-couple-frames",
    title: "Парные кадры",
    framingSummary: "Полный рост",
    description:
      "Живые композиции для съёмки вдвоём без скованности: синхронный шаг, полуоборот плечом к плечу и мягкая дистанция.",
    author: "Редакция Pozy",
    priceRub: 199,
    tags: ["all", "couple", "street"],
    accentBg:
      "radial-gradient(circle at 30% 22%, rgba(249,168,212,0.20), transparent 46%), radial-gradient(circle at 76% 78%, rgba(199,210,254,0.22), transparent 52%), linear-gradient(156deg, #242535 0%, #10131B 100%)",
    coverPhotoUrl: IDEA_COUPLE_FRAMES,
    poses: [
      {
        id: "pack-couple-sync",
        title: "Шаг в такт",
        framing: "full",
        photoUrl: IDEA_COUPLE_FRAMES,
        bg: "radial-gradient(circle at 28% 22%, rgba(249,168,212,0.20), transparent 46%), radial-gradient(circle at 74% 78%, rgba(199,210,254,0.22), transparent 52%), linear-gradient(158deg,#242636,#10131A)",
        coords: "48,13.5,36,27,62,27,27,41,72,41,33,53,78,53,42,52,57,52,36,72,64,71,30,92,70,90"
      },
      {
        id: "pack-couple-wall",
        title: "Рядом у стены",
        framing: "full",
        photoUrl: SUB_COUPLE_HUG,
        bg: "radial-gradient(circle at 72% 24%, rgba(249,168,212,0.18), transparent 46%), radial-gradient(circle at 26% 78%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(156deg,#232635,#10131A)",
        coords: "52,13.5,38,27,64,28,30,41,72,40,42,51,62,49,43,53,58,53,42,72,57,72,40,92,62,90"
      },
      {
        id: "pack-couple-turn",
        title: "Полоборота вдвоём",
        framing: "waist",
        photoUrl: SUB_COUPLE_WALK,
        bg: "radial-gradient(circle at 30% 24%, rgba(199,210,254,0.22), transparent 46%), radial-gradient(circle at 74% 80%, rgba(249,168,212,0.18), transparent 50%), linear-gradient(158deg,#232736,#10131B)",
        coords: "53,17,35,34,66,35,26,52,74,51,42,50,60,62,39,68,62,68,39,86,62,86,39,96,62,96"
      },
      {
        id: "pack-couple-evening",
        title: "Вечерний силуэт",
        framing: "full",
        photoUrl: IDEA_COUPLE_CAFE,
        bg: "radial-gradient(circle at 70% 22%, rgba(253,230,138,0.16), transparent 46%), radial-gradient(circle at 24% 78%, rgba(249,168,212,0.18), transparent 52%), linear-gradient(160deg,#242636,#10131A)",
        coords: "50,13,38,26,62,26,30,40,70,40,43,47,58,47,44,52,56,52,43,72,58,72,41,91,59,91"
      }
    ]
  },
  {
    id: "pack-home-morning",
    title: "Утренний свет дома",
    framingSummary: "По пояс и крупный",
    description:
      "Спокойные домашние ракурсы у мягкого света из окна: уютный силуэт в кресле, на подоконнике и с любимой книгой.",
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
        photoUrl: IDEA_HOME_MORNING,
        bg: "radial-gradient(circle at 74% 22%, rgba(253,230,138,0.20), transparent 48%), radial-gradient(circle at 22% 80%, rgba(251,207,232,0.15), transparent 52%), linear-gradient(158deg,#242632,#10131A)",
        coords: "47,17,35,34,65,35,28,52,72,50,44,59,58,57,40,69,61,69,34,83,58,84,38,96,62,96"
      },
      {
        id: "pack-home-armchair",
        title: "В мягком кресле",
        framing: "waist",
        photoUrl: SUB_HOME_BOOK,
        bg: "radial-gradient(circle at 26% 22%, rgba(251,207,232,0.18), transparent 48%), radial-gradient(circle at 76% 78%, rgba(199,210,254,0.18), transparent 52%), linear-gradient(158deg,#232534,#10131A)",
        coords: "53,18,35,35,67,36,26,53,76,54,37,63,65,45,40,70,62,70,40,86,62,86,40,96,62,96"
      },
      {
        id: "pack-home-plaid",
        title: "Утро с чашкой",
        framing: "closeup",
        photoUrl: SUB_CAFE_SIP,
        bg: "radial-gradient(circle at 72% 24%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 28% 76%, rgba(199,210,254,0.16), transparent 50%), linear-gradient(156deg,#242735,#11131B)",
        coords: "50,23,28,47,72,47,23,70,77,70,43,62,57,62,35,82,65,82,35,93,65,93,35,98,65,98"
      },
      {
        id: "pack-home-book",
        title: "Страница у света",
        framing: "waist",
        photoUrl: IDEA_HOME_MIRROR,
        bg: "radial-gradient(circle at 28% 24%, rgba(199,210,254,0.20), transparent 46%), radial-gradient(circle at 72% 80%, rgba(253,230,138,0.14), transparent 52%), linear-gradient(160deg,#222534,#10131A)",
        coords: "48,19,34,35,66,35,27,54,73,54,41,61,59,61,39,70,61,70,39,86,61,86,39,96,61,96"
      }
    ]
  }
];
