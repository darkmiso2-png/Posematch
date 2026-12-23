import { makePack, makePose as p } from "./ideaCatalogHelpers.js";

/** @type {readonly import("./ideaCatalogHelpers.js").StockIdeaPackSpec[]} */
export const IDEA_PACK_SPECS_A = [
  makePack(
    "pack-edit-silhouette|b01-silhouette|Архитектура силуэта|opal|signature|bare_wall|all,signature,home,street,portrait|silhouette,bare_wall,home,low_angle",
    [
      "Чистый журнальный силуэт с первой попытки — от графичного пальто до спокойного портрета.",
      "Чистый журнальный силуэт с первого дубля",
      "Clean editorial silhouettes from the very first take",
      "Встань на полшага от спокойного фона и раскрой линию плеч — силуэт сразу сложится как на обложке",
      "Step half a pace from a calm backdrop and open your shoulders so the silhouette reads like a cover"
    ],
    [
      p(
        "edit-sil-coat|full|silhouette|-8||bare_wall,home,low_angle,silhouette|Силуэт в пальто|Coat Silhouette",
        "Вытяни спину и дай пальто свободно лечь по плечам — чистый контрастный контур сделает кадр журнальным",
        "Lengthen your spine and let the coat drape cleanly so a crisp outline sells the cover look"
      ),
      p(
        "edit-sil-back|full|skeleton|-5|04-back-silhouette.webp|bare_wall,home,back_view,silhouette|Силуэт со спины|Back Silhouette",
        "Развернись спиной и мягко отведи подбородок в сторону — линия шеи и плеч прочитается идеально",
        "Turn away and angle your chin gently to the side so your neckline and shoulders stay crisp",
        { isBackView: true }
      ),
      p(
        "edit-sil-shoulder|waist|skeleton|0|01-shoulder-architecture.webp|bare_wall,home,portrait|Архитектура плеч|Shoulder Architecture",
        "Поверни корпус в три четверти и опусти дальнее плечо — геометрия сразу добавит кадру уверенности",
        "Angle your torso three-quarters and drop the far shoulder for crisp editorial geometry"
      ),
      p(
        "edit-sil-lookdown|closeup|face|0|05-look-down-cool.webp|no_props,home,portrait|Спокойный взгляд вниз|Cool Look Down",
        "Опусти взгляд чуть ниже камеры и расслабь губы — спокойный крупный план выглядит дороже натянутой улыбки",
        "Lower your gaze just below the lens and soften your lips for an effortless editorial close-up"
      )
    ],
    { isHero: true, heroBadge: "Выбор Pozy", photoPosition: "50% 18%" }
  ),
  makePack(
    "pack-sig-contrapposto|s01-contrapposto|Подиум и маньеризм|lilac|signature||all,signature,street|no_props,street,low_angle",
    [
      "Сломанные оси, S-изгибы и подиумная пластика высокой моды 90-х.",
      "S-изгибы и подиумная графика в полный рост",
      "Broken diagonals and dramatic 90s runway S-curves",
      "Перенеси вес на одну ногу и уведи бедро чуть в сторону — простая стойка сразу станет подиумной",
      "Shift your weight onto one leg and pop the hip slightly to turn a simple stance runway-ready"
    ],
    [
      p(
        "sig-con-skyward|full|skeleton|-10||no_props,street,low_angle|Стрела в небо|Skyward Arch",
        "Вытяни руку высоко вверх и перенеси вес на опорную ногу — диагональ мгновенно вытянет силуэт",
        "Reach one arm skyward and settle onto your anchor leg so the diagonal lengthens your stance"
      ),
      p(
        "sig-con-aframe|full|skeleton|-12|02-wide-power-aframe.webp|no_props,street,low_angle|Широкая A-стойка|Wide Power A-Frame",
        "Поставь стопы шире плеч и опусти камеру к поясу — устойчивая A-геометрия добавит кадру масштаба",
        "Plant your feet wider than shoulders and drop the lens to waist height for iconic presence"
      ),
      p(
        "sig-con-crown|waist|skeleton|0|03-overhead-crown-frame.webp|no_props,street|Арка над головой|Over-Head Crown Frame",
        "Подними руки аркой над макушкой и слегка разверни локти наружу — лицо окажется в чистой рамке",
        "Lift your arms into a clean arch overhead and open your elbows so your face sits framed inside"
      ),
      p(
        "sig-con-windclasp|full|silhouette|-8|04-couture-wind-clasp.webp|no_props,street,low_angle,silhouette|Руки за спиной на ветру|Couture Wind Clasp",
        "Убери кисти за спину и раскрой грудь навстречу ветру — длинная линия пальто сработает сама",
        "Clasp your hands behind your back and lean gently into the breeze so your coat creates drama"
      ),
      p(
        "sig-con-skylean|full|skeleton|-20|05-low-angle-sky-lean.webp|no_props,street,low_angle|Диагональ в небо|Low-Angle Sky Lean",
        "Снимай максимально снизу на фоне чистого неба и подай плечи чуть назад — выйдет журнальный постер",
        "Shoot low against an open sky and lean your shoulders slightly back for a poster-grade frame"
      )
    ]
  ),
  makePack(
    "pack-sig-hands|s02-hands|Архитектура рук|blush|signature|no_props|all,signature,home,portrait|no_props,home,portrait,silhouette",
    [
      "Крупные планы, где пальцы строят геометрию прямо вокруг лица и глаз.",
      "Графика кистей и пальцев прямо у лица",
      "Sculptural fingers building clean frames around your eyes",
      "Не прижимай ладони к щекам — держи пальцы чуть на весу, чтобы в кадре оставался воздух и чистая геометрия",
      "Keep your palms hovering slightly off your cheeks so air and crisp finger geometry lead the shot"
    ],
    [
      p(
        "sig-hnd-window|closeup|silhouette|0||no_props,home,portrait,silhouette|Рамка пальцами|Finger Window Frame",
        "Сложи пальцы ровной рамкой перед глазами и оставь запястья лёгкими — взгляд станет главным акцентом",
        "Build a crisp finger frame in front of your eyes with light wrists so your gaze locks the shot"
      ),
      p(
        "sig-hnd-visor|closeup|silhouette|0|02-double-blade-visor.webp|no_props,home,portrait,silhouette|Двойной козырёк|Double Blade Visor",
        "Проведи две ровные ладони параллельно линии бровей и подбородка — глаза окажутся в узком кинокадре",
        "Hold both flat hands parallel above and below your eyes to create a widescreen cinema crop"
      ),
      p(
        "sig-hnd-axis|closeup|silhouette|0|03-cross-forearm-axis.webp|no_props,home,portrait,silhouette|Симметрия и ось|Cross-Forearm Axis",
        "Скрести предплечья ровно по центру и выпрями шею — строгая симметрия делает портрет собранным",
        "Cross your forearms along the center line and lengthen your neck for calm graphic symmetry"
      ),
      p(
        "sig-hnd-neonseal|closeup|face|0|04-neon-finger-seal.webp|no_props,home,portrait|Неоновый замок|Neon Finger Seal",
        "Коснись кончиками пальцев у губ или подбородка и смотри прямо в объектив — мягкий жест снимет зажим",
        "Rest extended fingertips softly near your lips and look straight into the lens with calm eyes"
      ),
      p(
        "sig-hnd-monocle|waist|silhouette|0|05-monocle-finger-ring.webp|no_props,home,portrait,silhouette|Кольцо у глаза («Монокль»)|Monocle Finger Ring",
        "Собери пальцы в лёгкое кольцо на расстоянии ладони от глаза — ироничный жест мгновенно оживляет кадр",
        "Form a relaxed ring a palm away from your eye for a witty editorial frame without trying hard"
      )
    ]
  ),
  makePack(
    "pack-sig-wideangle|s03-wideangle|Ширик и напор|ice|signature||all,signature,street|wide_05x,street,low_angle,silhouette",
    [
      "Агрессивная оптика 16–24 мм, форшортинг рук в объектив и глубокие приседы.",
      "Ультраширик 0.5x, руки в объектив и приседы",
      "Bold 0.5x wide distortion, hands at the lens and deep squats",
      "Переключи камеру на 0.5x и смело тяни ладони или колено ближе к объективу — оптика сама сделает драйв",
      "Switch to 0.5x ultra-wide and push a palm or knee close to the glass — perspective builds the energy"
    ],
    [
      p(
        "sig-wid-palms|waist|silhouette|10||wide_05x,street,silhouette|Две ладони в линзу|Wide-Angle Double Palms",
        "Подай обе ладони к объективу на 0.5x, а корпус чуть откинь назад — перспектива сразу усилит объём",
        "Reach both palms toward the 0.5x lens while leaning back slightly for dramatic wide perspective"
      ),
      p(
        "sig-wid-dutch|full|skeleton|-15|02-dutch-angle-lunge.webp|wide_05x,street,low_angle|Выпад под завал 30°|Dutch-Angle Lunge",
        "Сделай широкий выпад в сторону и слегка завали горизонт камеры — кадр сразу получит энергию клипа",
        "Drop into a wide side lunge and tilt the phone slightly for instant music-video momentum"
      ),
      p(
        "sig-wid-kneel|full|silhouette|-18|03-low-angle-wide-kneel.webp|wide_05x,street,low_angle,silhouette|На коленях снизу вверх|Low-Angle Wide Kneel",
        "Опустись на одно колено и держи телефон почти у земли на 0.5x — взгляд сверху вниз выйдет мощным",
        "Drop onto one knee with the 0.5x lens near ground level so your gaze commands the frame"
      ),
      p(
        "sig-wid-predator|full|silhouette|-20|04-predator-crouch.webp|wide_05x,street,low_angle,silhouette|Хищный присед|Worm's-Eye Predator Crouch",
        "Сядь в низкий присед, колено выведи вперёд к линзе и наклони подбородок — оптика усилит динамику",
        "Crouch low with one knee aimed at the lens and drop your chin slightly for sharp wide-angle power"
      ),
      p(
        "sig-wid-squat|full|silhouette|-8|05-couture-deep-squat.webp|wide_05x,street,low_angle,silhouette|Широкий присед 90-х|90s Couture Deep Squat",
        "Расставь колени широко, спину держи ровно, а кисти свободно опусти по центру — классика глянца 90-х",
        "Open your knees wide with a tall spine and let your wrists rest calmly at center for 90s poise"
      )
    ]
  ),
  makePack(
    "pack-sig-noir|s04-noir|Тёмный глянец и нуар|pearl|signature|bare_wall|all,signature,home,portrait|bare_wall,home,hard_light,portrait",
    [
      "Зернистая 35mm ч/б плёнка и киношный характер — без единой стоковой улыбки.",
      "Киношный нуар у стены и контрастный свет",
      "Grainy 35mm monochrome character with zero stock smiles",
      "Выключи лишние лампы и оставь один боковой источник света у стены — полутень сразу добавит глубины",
      "Switch off overhead bulbs and keep one side light near a plain wall so shadows style the frame"
    ],
    [
      p(
        "sig-noi-lapel|waist|silhouette|0||bare_wall,home,hard_light,silhouette|Кожа и кисти на лацкане|Monochrome Lapel Tension",
        "Возьмись пальцами за край лацкана и поверни голову в полупрофиль — спокойное напряжение держит кадр",
        "Hook your fingers gently on your lapel and turn into half-profile for quiet film-noir tension"
      ),
      p(
        "sig-noi-wetplate|closeup|face|0|02-wetplate-hand-fan.webp|bare_wall,home,hard_light,portrait|Веер у скулы|Wet-Plate Hand Fan",
        "Раскрой пальцы веером вдоль скулы без нажима и поймай боковой свет — портрет выйдет как на старой плёнке",
        "Fan your fingers gently beside your cheekbone in side light for a timeless monochrome close-up"
      ),
      p(
        "sig-noi-tiepull|waist|skeleton|-8|03-tie-pull-hairsweep.webp|bare_wall,home,low_angle,portrait|Ослабить галстук|Tie Pull & Hair Sweep",
        "Поймай живое движение у воротника или волос — не замирай заранее, снимай прямо в момент жеста",
        "Shoot mid-gesture as you adjust your collar or brush your hair so the frame stays alive"
      ),
      p(
        "sig-noi-hempinch|waist|silhouette|0|04-90s-bw-hem-pinch.webp|bare_wall,home,hard_light,silhouette|Ч/б минимализм у талии|90s B&W Hem Pinch",
        "Слегка прихвати край ткани у талии и освободи плечи — чистая линия рук соберёт весь силуэт",
        "Pinch the hem lightly at waist height and drop your shoulders for minimalist 90s geometry"
      ),
      p(
        "sig-noi-glass|closeup|face|0|05-noir-glass-gaze.webp|bare_wall,home,hard_light,portrait|Бокал у губ|Noir Glass Gaze",
        "Поднеси бокал чуть ниже линии глаз и смотри поверх него — блик на стекле сделает взгляд глубже",
        "Raise a glass just below eye level and look past the rim so subtle reflections deepen your gaze"
      )
    ]
  ),
  makePack(
    "pack-sig-zerog|s05-zerog|Без гравитации|slate|signature||all,signature,street|no_props,street,jump_burst,acrobatics",
    [
      "Стойки на руках, парение в прыжке и перевёрнутые прогибы — для Силуэта и Smart Burst. Перед трюками разомнись и проверь опору.",
      "Стойки на руках и полёт в прыжке для Smart Burst",
      "Handstands and mid-air arches built for Silhouette & Smart Burst",
      "Сначала разомни кисти и спину на ровной опоре, а прыжки снимай серией — лучший момент выберем вместе",
      "Warm up your wrists and back on safe ground first, then shoot jumps in burst mode to nail the peak"
    ],
    [
      p(
        "sig-zg-handstand|full|silhouette|0||no_props,street,silhouette,acrobatics|Обложка вниз головой|Editorial Handstand Z-Legs",
        "Разомни кисти и пробуй у стены: согни колени в чёткую Z-линию — перевёрнутый силуэт читается мгновенно",
        "Warm up wrists near a wall first and bend your knees into a clean Z-shape for an instant cover line"
      ),
      p(
        "sig-zg-split|full|silhouette|0|02-terrace-split-handstand.webp|no_props,street,silhouette,acrobatics|Шпагат на руках на террасе|Terrace Split Handstand",
        "Проверь нескользящую опору, вытяни носки и держи корпус ровно — широкий размах ног даст эффект полёта",
        "Check your grip on non-slip ground, point your toes and hold steady so the split reads weightless"
      ),
      p(
        "sig-zg-drift|full|silhouette|-12|03-zerog-diagonal-drift.webp|no_props,street,low_angle,jump_burst,acrobatics|Невесомый прыжок|Zero-G Diagonal Drift",
        "Сделай короткий лёгкий прыжок в серии и расслабь лицо — диагональ рук и ног создаст иллюзию невесомости",
        "Use a light burst hop with a calm face — diagonal limbs create the illusion of floating mid-air"
      ),
      p(
        "sig-zg-arch|full|silhouette|-10|04-weightless-midair-arch.webp|no_props,street,low_angle,jump_burst,acrobatics|Полёт с прогибом|Weightless Mid-Air Arch",
        "Раскрой грудь в верхней точке прыжка и уведи кисти чуть назад — серия поймает чистый воздушный изгиб",
        "Open your chest at the apex of a small jump and sweep hands back so burst captures the arch"
      ),
      p(
        "sig-zg-bridge|full|silhouette|0|05-upside-down-deep-arch.webp|no_props,street,silhouette,acrobatics|Перевёрнутый мост|Upside-Down Deep Arch",
        "Обязательно разогрей спину и плечи заранее, ставь стопы плотно и снимай в профиль для чистой дуги",
        "Warm up your back and shoulders well, plant both feet firmly and shoot sideways for a crisp arch"
      )
    ]
  ),
  makePack(
    "pack-sig-zerog-drift|s05b-zerog-drift|Невесомость — уличный дрифт|ice|signature||all,signature,street|no_props,street,jump_burst,acrobatics",
    [
      "Шесть живых уличных прыжков в оверсайзе — свободное парение, завалы корпуса и диагональный дрифт у земли.",
      "Шесть лёгких уличных прыжков в оверсайзе",
      "Six weightless street-style mid-air drifts in oversized layers",
      "Не прыгай слишком высоко — важнее расслабленное лицо и чёткий жест рук в верхней точке серии",
      "Height matters less than a calm expression and crisp arm geometry at the top of your burst"
    ],
    [
      p(
        "sig-zg-sheet-01|full|silhouette|-10||no_props,street,low_angle,jump_burst,acrobatics|Звезда в невесомости|Star Zero-G Drift",
        "Раскрой руки и ноги звездой на лёгком подскоке, снимай снизу в серии — силуэт сразу зависнет в воздухе",
        "Spread arms and legs into a loose star on a small burst hop from below to look truly suspended"
      ),
      p(
        "sig-zg-sheet-02|full|silhouette|-10|02-tucked-peace.webp|no_props,street,low_angle,jump_burst,acrobatics|Свёрнутый прыжок с V-жестом|Tucked Mid-Air Peace",
        "Подтяни колени чуть вверх и покажи спокойный V-жест рукой — контраст спокойствия и полёта работает безотказно",
        "Tuck your knees gently and flash a relaxed peace sign — calm attitude mid-air steals the shot"
      ),
      p(
        "sig-zg-sheet-03|full|silhouette|-10|03-collar-float.webp|no_props,street,low_angle,jump_burst,acrobatics|Парящий шаг с рукой у ворота|Collar-Touch Float",
        "Коснись ворота одной рукой на лёгком шаге-прыжке — поза выглядит так, будто гравитацию просто выключили",
        "Touch your collar mid-hop as if walking through air — subtle styling makes the jump look effortless"
      ),
      p(
        "sig-zg-sheet-04|full|silhouette|-10|04-crossed-drift.webp|no_props,street,low_angle,jump_burst,acrobatics|Диагональный дрифт со скрестом|Crossed-Leg Zero-G Drift",
        "Скрести лодыжки в воздухе и слегка наклони корпус по диагонали — свободный оверсайз красиво подхватит движение",
        "Cross your ankles mid-air and tilt slightly along the diagonal so loose clothing amplifies the drift"
      ),
      p(
        "sig-zg-sheet-05|full|silhouette|-10|05-pockets-tilt45.webp|no_props,street,low_angle,jump_burst,acrobatics|Завал 45° руки в карманах|45° Hands-In-Pockets Drift",
        "Оставь руки в карманах на коротком подскоке и наклонись чуть вбок — получится дерзкий эффект зависания",
        "Keep hands in pockets on a light hop with a subtle lean — effortless mid-air gravity trick"
      ),
      p(
        "sig-zg-sheet-08|full|silhouette|-10|08-loose-float.webp|no_props,street,low_angle,jump_burst,acrobatics|Свободный дрифт в оверсайзе|Loose Oversized Drift",
        "Отпусти плечи и кисти на выдохе в верхней точке — чем меньше напряжения в теле, тем чище ощущение парения",
        "Let shoulders and hands go totally loose at the peak — zero tension sells the floating feeling"
      )
    ]
  )
];
