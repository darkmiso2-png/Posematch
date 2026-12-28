import { makePack, makePose as p } from "./ideaCatalogHelpers.js";

/** @type {readonly import("./ideaCatalogHelpers.js").StockIdeaPackSpec[]} */
export const IDEA_PACK_SPECS_D = [
  makePack(
    "pack-sig-curvy-editorial|s18-curvy|Уверенный силуэт (Ж)|blush|signature|bare_wall|all,signature,home,portrait|bare_wall,home,portrait,low_angle",
    [
      "Высокая мода и скульптурные линии для пышной фигуры — архитектура рук, S-изгиб и ноль стеснения.",
      "Скульптурные руки, S-изгиб и ноль стеснения",
      "High-fashion lines, sculpted arms and bold curvy silhouettes",
      "Оставляй небольшой просвет между локтями и талией — так сразу проявляется выразительный силуэт и лёгкость",
      "Leave clean breathing space between your elbows and waist so your silhouette reads sculpted and airy"
    ],
    [
      p(
        "sig-crv-crown|waist|skeleton|0||bare_wall,home,portrait|Корона рук над головой|Overhead Arm Crown",
        "Подними руки лёгкой короной над головой и слегка разверни плечи — линия шеи и талии сразу вытянется",
        "Raise your arms into a soft crown overhead and angle your shoulders to lengthen your neckline and waist"
      ),
      p(
        "sig-crv-hourglass|waist|silhouette|0|02-turtleneck-hourglass-back.webp|bare_wall,home,silhouette|Силуэт в водолазке|Turtleneck Hourglass Silhouette",
        "Повернись в полуоборот к светлой стене и раскрой грудь — чистая линия плеч и бедра сработает как скульптура",
        "Angle three-quarters against a plain wall and lift your posture so clean hourglass curves take center stage"
      ),
      p(
        "sig-crv-staggered|full|skeleton|-5|03-staggered-hip-hands.webp|bare_wall,home|Руки на бёдрах вразнобой|Staggered Hip Contrapposto",
        "Поставь кисти на разной высоте на талии и бедре — асимметрия всегда выглядит естественнее и изящнее",
        "Place your hands at staggered heights along waist and hip — asymmetry reads far more editorial than symmetry"
      ),
      p(
        "sig-crv-walldiag|full|skeleton|-5|04-wall-palm-diagonal.webp|bare_wall,home|Высокая опора в стену|Wall Palm Long Diagonal",
        "Обопрись высокой ладонью о стену и перенеси вес на дальнюю ногу — длинная диагональ мгновенно вытянет рост",
        "Rest one high palm against the wall and shift onto your far leg to draw one sleek lengthening diagonal"
      ),
      p(
        "sig-crv-runway|full|skeleton|-10|05-runway-double-triangle.webp|bare_wall,home,low_angle|Подиумный S-изгиб|Runway Double-Triangle Arch",
        "Сделай уверенный шаг вперёд, оставляя просветы в локтях, и снимай чуть снизу — настоящая подиумная подача",
        "Step boldly forward with open elbow triangles and shoot slightly low for effortless runway presence"
      )
    ]
  ),
  makePack(
    "pack-sig-big-guy|s19-big-guy|Тихая мощь (М)|slate|signature|bare_wall|all,signature,home,street|bare_wall,chair,home,low_angle",
    [
      "Журнальный мужской editorial для крупного и статного телосложения — ракурс, руки и тихая харизма.",
      "Уверенный мужской editorial: стул, стена и ракурс",
      "Commanding monochrome and street editorials for broad physiques",
      "Дай рукам спокойное дело — край пиджака, часы или спинка стула: осанка сразу станет собранной и сильной",
      "Give your hands a calm anchor like a jacket lapel, watch or chair for quiet commanding presence"
    ],
    [
      p(
        "sig-big-chair|full|skeleton|-5||chair,home|Монохром на стуле|Monochrome Chair Authority",
        "Сядь свободно чуть вперёд на стуле, локти разведите шире и держи взгляд спокойным — классика мужского глянца",
        "Lean slightly forward on a chair with broad relaxed arms and a steady gaze for classic authority",
        { homeProp: "chair" }
      ),
      p(
        "sig-big-wallclasp|waist|skeleton|0|02-wall-clasp.webp|bare_wall,home|У стены с часами|Quiet Wall Clasp",
        "Обопрись плечом о чистую стену и спокойно сложи кисти у запястья или часов — минимум движений, максимум харизмы",
        "Rest one shoulder against a plain wall and clasp your wrist calmly — stillness projects quiet confidence"
      ),
      p(
        "sig-big-monument|waist|silhouette|-18|03-monument-low-angle.webp|no_props,street,low_angle,silhouette|Снизу в небо|Low-Angle Sky Monument",
        "Снимай снизу на фоне чистого неба и слегка разверни плечи — низкий ракурс сразу делает силуэт монументальным",
        "Shoot low against open sky with angled shoulders so the frame gives effortless monumental scale"
      ),
      p(
        "sig-big-button|waist|skeleton|0|04-blazer-button-noir.webp|bare_wall,home,portrait|Жест на пуговице пиджака|Noir Blazer Button Fix",
        "Коснись пуговицы или манжеты пиджака в полуобороте — естественное действие сразу снимает скованность перед камерой",
        "Touch your blazer button or cuff in three-quarter turn — a natural micro-action erases camera tension"
      ),
      p(
        "sig-big-lapel|full|skeleton|-5|05-street-lapel-grip.webp|no_props,street,home|Карман и борт куртки|Streetwear Lapel Grip",
        "Одна рука в кармане, другая держит борт куртки, стопы устойчиво — собранный уличный образ без лишних усилий",
        "Keep one hand in a pocket, grip the jacket lapel lightly and plant your stance for grounded street style"
      )
    ]
  ),
  makePack(
    "pack-sig-avant-hands|s20-avant-hands|Авангард и кисти|lilac|signature|no_props|all,signature,home,portrait|no_props,home,portrait,silhouette",
    [
      "Культовая графика ладоней, взгляд сквозь пальцы в 0.5x и «надлом» запястья высокой моды.",
      "Высокомодная пластика ладоней и запястий",
      "Avant-garde palms, 0.5x finger peep and couture wrist angles",
      "Вытягивай пальцы как единую графичную линию и не сгибай их в кулак — даже дома у окна выйдет обложка",
      "Keep your fingers long as clean graphic planes instead of curling them — instant cover energy at home"
    ],
    [
      p(
        "sig-avh-parallel|waist|silhouette|0||no_props,home,portrait,silhouette|Параллельные ладони в профиль|Parallel Palms Profile",
        "Поверни голову в профиль и держи обе ладони параллельно перед собой — строгий ритм линий цепляет сразу",
        "Turn into crisp profile and hold both flat palms parallel so graphic rhythm leads the whole portrait"
      ),
      p(
        "sig-avh-peep|closeup|silhouette|-8|02-ultrawide-fingers-peep.webp|home,wide_05x,portrait,silhouette|Взгляд сквозь пальцы (0.5x)|0.5x Splayed Fingers Peep",
        "Включи 0.5x, поднеси раскрытые пальцы ближе к объективу и смотри ровно между ними — резкий фокус на глазах",
        "Switch to 0.5x, bring splayed fingers close to the lens and lock your eyes right through the gap",
        { homeProp: "no_props" }
      ),
      p(
        "sig-avh-vframe|closeup|face|-5|03-eye-vframe-clavicle-shelf.webp|no_props,home,portrait|V-рамка у глаза и полка|Eye V-Frame & Clavicle Shelf",
        "Одну кисть сложи полкой у ключицы, второй сделай лёгкую V-рамку у глаза — высокий арт-портрет дома без реквизита",
        "Rest one hand flat along your collarbone and build a light V-frame by your eye for zero-prop couture"
      ),
      p(
        "sig-avh-wrist|closeup|face|0|04-couture-wrist-drop.webp|no_props,home,portrait|Надлом запястья (Couture)|Couture Broken-Wrist Portrait",
        "Подними кисть рядом с щекой и мягко «сломай» запястье вниз с длинными пальцами — узнаваемый подиумный акцент",
        "Raise your hand near your cheek and let the wrist drop softly with long fingers for signature couture poise"
      ),
      p(
        "sig-avh-collar|waist|silhouette|-5|05-high-collar-brow-angle.webp|no_props,home,portrait,silhouette|Высокий ворот и острый локоть|High-Collar Sharp Elbow",
        "Прикрой подбородок высоким воротом и выведи острый угол локтя в сторону — чистый контрастный силуэт",
        "Frame your chin with a high collar and angle one sharp elbow out for sleek editorial contrast"
      )
    ]
  ),
  makePack(
    "pack-sig-neo-body|s21-neo-body|Нео-маньеризм и пластика|amber|signature||all,signature,street|no_props,street,back_view,low_angle",
    [
      "Пантеровый выпад, контрапост на коленях и архитектурные ростовые дуги высокой моды.",
      "Пантеровый выпад и выразительные дуги корпуса",
      "Panther lunges, kneeling S-arches and sculptural full-body lines",
      "Не бойся резких ломаных линий в плечах и коленях — чем смелее угол корпуса, тем чище читается пластика",
      "Lean into sharp angles across shoulders and knees — bold geometry makes full-body silhouettes pop"
    ],
    [
      p(
        "sig-nmb-panther|full|skeleton|5||no_props,street|Пантеровый выпад с руками назад|Panther Lunge Back-Hands",
        "Подай корпус вперёд в низкий выпад, а обе руки уведи длинной линией назад — поза дышит скоростью и контролем",
        "Drive forward into a sleek lunge while sweeping both arms back for poised panther-like momentum"
      ),
      p(
        "sig-nmb-kneel|full|skeleton|12|02-kneeling-s-peak.webp|no_props,street,high_angle|S-контрапост на коленях|Kneeling S-Peak Contrapposto",
        "Опустись на колени в плавный S-изгиб и подними одну руку выше — снимай слегка сверху, чтобы раскрыть дугу",
        "Kneel into a sculpted S-arch with one arm lifted and shoot slightly from above to highlight the curve"
      ),
      p(
        "sig-nmb-backsky|waist|skeleton|-12|03-sky-backview-turn.webp|no_props,street,low_angle,back_view|Разворот со спины в небо|Low-Angle Sky Back-View Turn",
        "Повернись спиной к камере на фоне неба и оглянись вверх через плечо — чистая вертикаль без лишних деталей",
        "Turn your back against open sky and glance upward over your shoulder for crisp airy geometry",
        { isBackView: true }
      ),
      p(
        "sig-nmb-pentagon|waist|skeleton|0|04-pentagon-crown-frame.webp|no_props,street|Пятиугольная корона рук|Pentagon Overhead Frame",
        "Соедини кисти над макушкой и разведите локти в ровный пятиугольник — геометрия сразу собирает взгляд в центр",
        "Meet your fingertips above your head with crisp wide elbows to build a clean geometric frame"
      ),
      p(
        "sig-nmb-elbowcut|full|skeleton|-5|05-broken-hip-elbow-cut.webp|no_props,street|Сломанная ось и локоть|Broken Axis & Blade Elbow",
        "Отведи бедро в одну сторону, а острый локоть в противоположную — контраст осей создаёт живую подиумную пластику",
        "Shift your hip one way and cut a sharp elbow the opposite way for classic high-fashion contrapposto"
      )
    ]
  ),
  makePack(
    "pack-sig-golden-era|s22-golden-era|Золотая эра позинга|dusk|signature||all,signature,street|no_props,hard_light,low_angle,street",
    [
      "Театральный позинг 70–80\u2011х в жёстком прожекторе: легендарные выпады, арки и пирамида трио.",
      "Классические выпады, арка Зейна и жёсткий свет",
      "Classic 70s–80s theatrical lunges, arches and hard spotlight",
      "Выводи грудную клетку вверх на вдохе и снимай чуть снизу — жёсткий свет подчеркнёт каждую линию",
      "Lift your ribcage on an inhale and shoot slightly from below so hard light carves every classic line"
    ],
    [
      p(
        "sig-gep-lungebi|full|skeleton|-12||no_props,street,hard_light,low_angle|Низкий выпад и бицепс|Deep Lunge Double Biceps",
        "Уйди в глубокий устойчивый выпад, подними локти чуть выше плеч и держи осанку раскрытой — чистая классика 70\u2011х",
        "Drop into a deep steady lunge, lift elbows just above shoulder line and open your chest for classic power"
      ),
      p(
        "sig-gep-archer|full|skeleton|-10|02-archer-lunge-profile.webp|no_props,street,hard_light,low_angle|Лучник на выпаде|Golden-Era Archer Lunge",
        "Разверни корпус в профиль, одну руку вытяни стрелой вперёд, вторую согни в натяжении — выразительная диагональ",
        "Turn sideways into an archer lunge with one arm stretched long and the other coiled for graphic tension"
      ),
      p(
        "sig-gep-zane|full|skeleton|-12|03-zane-asymmetric-arch.webp|no_props,street,hard_light,low_angle|Арка Зейна|Classic Asymmetric Arch",
        "Сделай лёгкий прогиб назад с асимметричным размахом рук и подними взгляд вверх — легендарная эстетика пропорций",
        "Lean into an open asymmetric arch with one arm lifted high and eyes skyward for timeless poise"
      ),
      p(
        "sig-gep-trio|full|silhouette|0|05-pyramid-trio-1983.webp|no_props,street,hard_light,silhouette|Пирамида 1983 (Трио)|1983 Pyramid Trio",
        "Постройте общую пирамиду из трёх уровней или повтори центральную стойку в жёстком свете — винтажный постер",
        "Build a three-level vintage pyramid with friends or anchor the center stance under crisp spotlight"
      )
    ]
  ),
  makePack(
    "pack-edit-city-angles|b02-city-angles|Город и ракурс|opal|base||all,street|no_props,street,low_angle,high_angle",
    [
      "Простые уличные позы на каждый день с выразительным ракурсом снизу и сверху — легко снять одному на обычный телефон.",
      "Лёгкие уличные ракурсы на каждый день",
      "Easy everyday city angles built for solo phone shoots",
      "Меняй высоту телефона между поясом и точкой выше глаз — даже простой шаг на ступеньках станет журнальным",
      "Vary phone height between waist and overhead — even a casual step on city stairs turns editorial"
    ],
    [
      p(
        "edit-city-toepoint|full|skeleton|-15||no_props,street,low_angle|Носок вперёд снизу|Low-Angle Toe Point",
        "Выставь одну ногу чуть вперёд на носок и снимай от пояса — ноги сразу станут визуально длиннее и легче",
        "Point one foot gently forward and shoot from waist height so your stance looks taller and effortless"
      ),
      p(
        "edit-city-heroarch|full|skeleton|-12|01-hero-arch.webp|no_props,street,low_angle|Прогиб в арке|Hero Arch",
        "Поймай просвет неба или арку за спиной и раскрой плечи — поза отлично работает на любой городской прогулке",
        "Catch an open arch or clear sky behind you and open your shoulders for a natural everyday city shot"
      ),
      p(
        "edit-city-lookup|full|skeleton|-10|01-look-up-standing.webp|no_props,street,low_angle|Взгляд вверх на улице|Look Up Standing",
        "Подними подбородок к небу и свободно опусти кисти — взгляд мимо камеры сразу снимает стеснение на улице",
        "Tilt your chin toward the sky and keep your hands loose — looking past the lens feels instantly natural"
      ),
      p(
        "edit-city-steps|full|skeleton|20|04-steps-overhead.webp|no_props,street,high_angle|На ступеньках сверху|Overhead Steps",
        "Сядь на ступеньку вполоборота, а камеру подними на пару ступеней выше — сверху силуэт читается очень графично",
        "Sit sideways on city steps and hold the phone two steps higher for crisp graphic everyday framing"
      )
    ]
  )
];
