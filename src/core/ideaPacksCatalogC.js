import { makePack, makePose as p } from "./ideaCatalogHelpers.js";

/** @type {readonly import("./ideaCatalogHelpers.js").StockIdeaPackSpec[]} */
export const IDEA_PACK_SPECS_C = [
  makePack(
    "pack-sig-ultrawide|s11-ultrawide|0.5x Фишай и кроссовки|ice|signature||all,signature,street|wide_05x,street,low_angle",
    [
      "Подошва в объектив, шаг гиганта над камерой и скейт-оптика 14–16 мм.",
      "Скейт-оптика 0.5x с самого асфальта",
      "Sneaker soles at the lens and giant 0.5x low-angle steps",
      "Поставь телефон почти на землю на ширик 0.5x и наклони вверх — один шаг над камерой выйдет масштабным",
      "Rest the phone near ground level on 0.5x and tilt up — a single step over the lens feels monumental"
    ],
    [
      p(
        "sig-uw-sole|full|skeleton|-20||wide_05x,street,low_angle|Подошва в объектив|Sneaker Sole At Lens",
        "Выставь кроссовок прямо к объективу 0.5x, а корпус слегка отклони назад — гиперперспектива даст скейт-драйв",
        "Extend one sneaker right toward the 0.5x lens while leaning back for bold skate-mag perspective"
      ),
      p(
        "sig-uw-giant|full|silhouette|-22|02-giant-step-over-cam.webp|wide_05x,street,low_angle,silhouette|Шаг гиганта над камерой|Giant Step Overhead",
        "Положи телефон на асфальт камерой вверх и сделай широкий шаг прямо над ним — небо станет идеальным фоном",
        "Place the phone low angled skyward and take a wide step over the lens against open sky"
      ),
      p(
        "sig-uw-parapet|full|skeleton|-15|04-parapet-fisheye-crouch.webp|wide_05x,street,low_angle|Присед на парапете|Ultra-Wide Ledge Crouch",
        "Присядь на невысокий парапет и снимай снизу на 0.5x — линии бетона и широкая оптика соберут кадр",
        "Perch in a balanced crouch on a low concrete ledge and shoot up on 0.5x for crisp street lines"
      )
    ]
  ),
  makePack(
    "pack-sig-chair|s12-chair|Один стул — весь глянец|amber|signature|chair|all,signature,home|chair,home",
    [
      "Обычный стул и ломаные линии высокой моды 90-х — снимается в любой комнате за 2 минуты.",
      "Обычный домашний стул вместо фотостудии",
      "One minimalist chair for effortless 90s editorial geometry",
      "Отодвинь стул на шаг от стены и садись неглубоко на край — прямая спина и диагонали ног решают весь кадр",
      "Pull a simple chair one pace from the wall and perch near the edge so your legs draw clean diagonals"
    ],
    [
      p(
        "sig-chr-straddle|full|skeleton|0||chair,home|Верхом лицом к спинке|Reverse Chair Straddle",
        "Сядь на стул наоборот и свободно положи предплечья на спинку — сразу исчезает вопрос, куда деть руки",
        "Straddle the chair facing the backrest and rest your forearms casually — instant effortless poise"
      ),
      p(
        "sig-chr-diagonal|full|skeleton|0|05-side-chair-diagonal.webp|chair,home|Боковая диагональ на стуле|Chair Long Diagonal",
        "Сядь боком на край сиденья и вытяни одну ногу по длинной диагонали к полу — силуэт станет выше и легче",
        "Sit sideways on the front edge and extend one leg along a long diagonal to elongate your whole silhouette"
      )
    ]
  ),
  makePack(
    "pack-sig-victory|s13-victory|Экран победы и Rockstar|dusk|signature||all,signature,street|no_props,street,low_angle",
    [
      "Энергия экрана победы «Grade S» и рок-обложек — максимум уверенности в каждом жесте.",
      "Энергия главного героя и рок-обложки",
      "Main-character victory stances with rockstar confidence",
      "Не бойся занять больше места в кадре — широкая стойка и смелый жест плечами мгновенно убирают зажатость",
      "Take up generous space in the frame — a wide stance and bold shoulders erase stiffness immediately"
    ],
    [
      p(
        "sig-vic-jacket|full|skeleton|-12||no_props,street,low_angle|Куртка на одном пальце|Single-Finger Jacket Hook",
        "Закинь куртку за плечо на одном пальце и разверни корпус на три четверти — расслабленная поза главного героя",
        "Hook your jacket over one shoulder with a single finger and turn three-quarters for relaxed swagger"
      ),
      p(
        "sig-vic-bow|full|skeleton|-8|03-ironic-villain-bow.webp|no_props,street,low_angle|Ироничный поклон|Ironic Victory Bow",
        "Отведи одну руку широким жестом и слегка склони плечи с лёгкой ухмылкой — самоирония всегда цепляет взгляд",
        "Sweep one arm wide into a playful bow with a subtle smirk — confident humor wins every frame"
      ),
      p(
        "sig-vic-handshead|full|skeleton|-15|05-hands-behind-head-win.webp|no_props,street,low_angle|Победная стойка|Triumphant Wide Stance",
        "Убери кисти за голову, раскрой локти широко и снимай от пояса — поза сразу читается как победный финал",
        "Clasp hands behind your head with wide elbows and shoot from waist height for pure victory aura"
      )
    ]
  ),
  makePack(
    "pack-sig-cybernoir|s14-cybernoir|Кибер-нуар и дождь|ice|signature||all,signature,street,portrait|street,evening_flash,back_view,silhouette",
    [
      "Мокрое стекло, неон, чёрная кожа и свет фар — ночная киноэстетика вместо скучных кадров.",
      "Неоновый дождь, стекло и ночной силуэт",
      "Wet glass reflections, neon alleys and late-night cinema",
      "Встань рядом с витриной, вывеской или светом фар — цветные блики в темноте работают лучше студийных ламп",
      "Stand by a glowing shop sign or headlights — colored night reflections beat any studio light"
    ],
    [
      p(
        "sig-cyb-glass|waist|silhouette|0||street,evening_flash,silhouette|Ладонь на мокром стекле|Palm On Rainy Glass",
        "Приложи ладонь к стеклу витрины или остановки и поймай отражение огней рядом с лицом — чистый кинокадр",
        "Rest one palm lightly against rainy glass and catch colored street reflections beside your gaze"
      ),
      p(
        "sig-cyb-back|full|skeleton|-8|02-neon-coat-backview.webp|street,evening_flash,low_angle,back_view|Плащ под неоном со спины|Neon Alley Back-View",
        "Сделай шаг вглубь улицы и оглянись через плечо в свет вывески — длинный плащ выстроит силуэт сам",
        "Step into a glowing alley and glance back over your shoulder so your coat carries the night mood",
        { isBackView: true }
      ),
      p(
        "sig-cyb-shades|closeup|face|-5|03-narrow-shades-cyan.webp|street,evening_flash,portrait|Поверх узких очков|Cyber Shades Peer",
        "Чуть приспусти узкие очки и посмотри поверх оправы в холодный свет вывески — крупный план станет острым",
        "Drop narrow shades slightly and peer over the rim into cool neon glow for a sharp close-up"
      ),
      p(
        "sig-cyb-headlight|full|silhouette|-10|05-headlight-mist-stride.webp|street,evening_flash,low_angle,silhouette|Шаг в свете фар|Headlight Mist Stride",
        "Иди уверенным шагом на фоне контрового света — тёмный силуэт с яркой каёмкой выглядит как постер фильма",
        "Stride forward in strong backlight so a dark outline with a bright rim reads like a film poster"
      )
    ]
  ),
  makePack(
    "pack-sig-flash90s|s15-flash90s|Вспышка 90-х и папарацци|blush|signature||all,signature,street,portrait|evening_flash,street,high_angle,portrait",
    [
      "Сырая прямая вспышка, жест «без комментариев» и ракурс лифта — анти-глянец для вечера.",
      "Прямая вспышка задней камеры и живой анти-глянец",
      "Raw direct 35mm flash, paparazzi blocks and elevator angles",
      "Включи вспышку на задней камере и не позируй слишком идеально — живой полушаг и даёт магию 90-х",
      "Turn on rear camera flash and stay mid-motion — candid timing is the whole magic of 90s flash"
    ],
    [
      p(
        "sig-fls-nocomment|waist|silhouette|0||street,evening_flash,silhouette|«Без комментариев»|Paparazzi Hand Block",
        "Вытяни раскрытую ладонь к вспышке и слегка отвернись — ироничный кадр папарацци снимается за секунду",
        "Lift an open palm toward the flash while turning slightly away for an instant candid paparazzi frame"
      ),
      p(
        "sig-fls-elevator|full|skeleton|20|02-elevator-cctv-angle.webp|street,evening_flash,high_angle|Камера в лифте (+20°)|Elevator CCTV High Angle",
        "Подними телефон в угол выше головы и смотри вверх в объектив — ракурс камеры наблюдения сразу даёт стиль",
        "Hold the phone high in the corner and look up toward the lens for an edgy elevator CCTV look"
      ),
      p(
        "sig-fls-parking|full|skeleton|-12|04-parking-pillar-crouch.webp|street,evening_flash,low_angle|Присед на парковке|Parking Deck Flash Squat",
        "Присядь у бетонной колонны и включи прямую вспышку — жёсткие тени на бетоне создают фактуру 35mm плёнки",
        "Crouch beside a concrete pillar with direct flash so crisp shadows give raw 35mm texture"
      ),
      p(
        "sig-fls-collar|closeup|face|-8|05-flash-collar-tilt.webp|street,evening_flash,portrait|Блик вспышки и очки|Flash Shades Collar Tilt",
        "Приподними ворот, чуть наклони голову и поймай блик вспышки на очках — ночной портрет с характером",
        "Lift your collar, tilt your head slightly and let flash catch the rims for crisp late-night attitude"
      )
    ]
  ),
  makePack(
    "pack-sig-voguing|s16-voguing|Вогинг и фризы|lilac|signature|no_props|all,signature,home,street|no_props,home,silhouette,acrobatics",
    [
      "Жёсткая геометрия рук 90°, фэшн-прогибы и доступные уличные фризы — для Силуэта.",
      "Чёткие углы рук 90° и уличные фризы",
      "Sharp 90° hand framing and bold street dance freezes",
      "Фиксируй локти и кисти строго под прямым углом, а перед фризами разомни запястья и проверь ровный пол",
      "Lock elbows and wrists at sharp 90-degree angles, and warm up your wrists on clean ground before freezes"
    ],
    [
      p(
        "sig-vog-frame|waist|silhouette|0||no_props,home,silhouette|Рамка вогинга 90°|90° Hand Frame",
        "Выстрой предплечья строго под 90° вокруг лица и держи подбородок высоко — графика рук держит весь кадр",
        "Lock your forearms at crisp 90-degree angles around your face with a lifted chin for bold geometry"
      ),
      p(
        "sig-vog-freeze|full|silhouette|-10|03-baby-freeze-street.webp|no_props,street,low_angle,silhouette,acrobatics|Уличный брейк-фриз|Low Street Baby Freeze",
        "Сначала разомни кисти, упрись локтем уверенно в корпус и снимай снизу в режиме Силуэт — кадр выйдет дерзким",
        "Warm up wrists first, brace your elbow firmly and shoot low in Silhouette mode for a crisp freeze"
      ),
      p(
        "sig-vog-breakdance|full|silhouette|-10|02-breakdance-freeze.webp|no_props,street,low_angle,silhouette,acrobatics|Брейк-фриз на руке|Breakdance Freeze",
        "Найди ровную площадку, выведи свободную ногу по длинной диагонали и фиксируй паузу на секунду для резкости",
        "Pick flat ground, extend your top leg along a clean diagonal and hold for one beat so the silhouette pops"
      )
    ]
  ),
  makePack(
    "pack-sig-shadow|s17-shadow|Театр теней|pearl|signature|bare_wall|all,signature,home,portrait|bare_wall,home,hard_light,silhouette",
    [
      "Тень на голой стене становится твоим вторым персонажем — идеально для дома и Силуэта.",
      "Жёсткий солнечный луч и тень на стене",
      "Hard sunlight beams turning any bare wall into a gallery",
      "Поймай прямой луч из окна или проёма — тёмная стена рядом превратит домашний кадр в арт-постер",
      "Catch a direct sunbeam from a doorway or window so sharp shadows turn a plain wall into art"
    ],
    [
      p(
        "sig-shd-asphalt|full|silhouette|25||bare_wall,home,hard_light,high_angle,silhouette|Сверху с длинной тенью (+25°)|Overhead Street Shadow",
        "Встань на низком солнце так, чтобы твоя тень тянулась диагональю по полу, и снимай под углом сверху",
        "Stand in low direct sun so your long shadow stretches diagonally across the ground and shoot from above"
      ),
      p(
        "sig-shd-doorway|full|silhouette|0|04-doorway-s-silhouette.webp|bare_wall,home,hard_light,silhouette|Чёрный силуэт в проёме|Doorway S-Silhouette",
        "Встань в дверном проёме напротив светлой комнаты и сделай мягкий S-изгиб — контрастный контур сделает всё сам",
        "Frame yourself inside a doorway against bright light and add a gentle S-curve for an instant silhouette"
      ),
      p(
        "sig-shd-pinhole|closeup|face|0|05-pinhole-eyes-fingers.webp|bare_wall,home,hard_light,portrait|Луч на глазах и пальцах|Pinhole Light On Eyes",
        "Поймай узкую полосу солнца ровно на глаза и поднеси расслабленные пальцы к краю света — чистая магия",
        "Align a narrow beam of sunlight directly across your eyes and bring relaxed fingers to the light edge"
      )
    ]
  )
];
