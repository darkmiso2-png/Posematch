import { makePack, makePose as p } from "./ideaCatalogHelpers.js";

/** @type {readonly import("./ideaCatalogHelpers.js").StockIdeaPackSpec[]} */
export const IDEA_PACK_SPECS_B = [
  makePack(
    "pack-sig-zerog-flight|s05c-zerog-flight|Невесомость — полёт и пиджак|lilac|signature||all,signature,street|no_props,street,jump_burst,acrobatics",
    [
      "Шесть эффектных воздушных поз в пиджаке и строгом силуэте — скрутки, размах крыльев и вертикальный парус.",
      "Воздушные скрутки и парение в строгом силуэте",
      "Tailored mid-air twists, wide wings and vertical levitation",
      "Опусти камеру чуть ниже пояса и сними серию на открытой площади — разлетающийся пиджак усилит полёт",
      "Drop the phone slightly below waist height on an open square so a flowing jacket amplifies flight"
    ],
    [
      p(
        "sig-zg-sheet-06|full|silhouette|-10||no_props,street,low_angle,jump_burst,acrobatics|Невесомое кресло в пиджаке|Reclined Suit Levitation",
        "Откинь плечи чуть назад и согни колени в воздухе, будто сидишь в невидимом кресле — серия поймает идеальный кадр",
        "Lean back and tuck your knees mid-air as if resting in an invisible chair while burst catches the peak"
      ),
      p(
        "sig-zg-sheet-07|full|silhouette|-10|07-midair-twist.webp|no_props,street,low_angle,jump_burst,acrobatics|Воздушная скрутка и выпад|Mid-Air Dynamic Twist",
        "Сделай лёгкий разворот плеч в противоход ногам на прыжке — скрутка сразу добавит кинематографичной динамики",
        "Twist your shoulders gently opposite your legs mid-hop for crisp cinematic motion"
      ),
      p(
        "sig-zg-sheet-09|full|silhouette|-10|09-reclined-kick.webp|no_props,street,low_angle,jump_burst,acrobatics|Откинутый воздушный кик|Reclined Mid-Air Kick",
        "Выброси одну ногу вперёд в лёгком прыжке и держи взгляд спокойным — длинная линия ноги вытянет всю композицию",
        "Extend one leg cleanly forward mid-hop while keeping your face calm to stretch the whole frame"
      ),
      p(
        "sig-zg-sheet-10|full|silhouette|-10|10-wide-wings.webp|no_props,street,low_angle,jump_burst,acrobatics|Парение крыльями|Wide-Wings Float",
        "Разведи руки широко в стороны и поймай свободное пространство за спиной — чистый размах читается на обложке",
        "Open both arms wide against an uncluttered backdrop so your silhouette reads clean and expansive"
      ),
      p(
        "sig-zg-sheet-12|full|silhouette|-10|12-air-sprint-fan.webp|no_props,street,low_angle,jump_burst,acrobatics|Воздушный бег и веер пальцев|Air-Sprint Splayed Hands",
        "Изобрази широкий шаг в воздухе с раскрытыми ладонями — серия зафиксирует момент между землёй и небом",
        "Take a wide running stride mid-air with open palms so burst freezes the split second off the ground"
      ),
      p(
        "sig-zg-sheet-13|full|silhouette|-10|13-vertical-sail.webp|no_props,street,low_angle,jump_burst,acrobatics|Вертикальное зависание (Парус)|Vertical Sail Levitation",
        "Вытянись струной вверх с поднятыми руками — расстёгнутый пиджак сработает как парус на чистом фоне",
        "Stretch vertically upward with arms raised so an unbuttoned jacket catches air like a sail"
      )
    ]
  ),
  makePack(
    "pack-sig-runway90s|s06-runway90s|Иконы подиума 90-х|amber|signature||all,signature,street|no_props,street,back_view,high_angle",
    [
      "Культовый поворот со спины, «лезвия» рук, воротник стойкой, фламинго и ракурс +25° сверху.",
      "Поворот со спины, острые кисти и подиум 90-х",
      "Iconic back turns, blade arms and 90s runway silhouettes",
      "Веди движение от плеч и держи подбородок свободным — в подиумной классике решает уверенная пауза",
      "Lead every pose from your shoulders with a level chin — classic runway frames live in calm poise"
    ],
    [
      p(
        "sig-run-backview|waist|skeleton|0||no_props,street,back_view|Культовый поворот со спины|Iconic Back-View Turn",
        "Развернись спиной и плавно оглянись через ближнее плечо — держи шею длинной, не вжимай подбородок",
        "Turn away and glance smoothly over your near shoulder while keeping your neck tall and open",
        { isBackView: true }
      ),
      p(
        "sig-run-blades|waist|skeleton|0|02-blade-arms-profile.webp|no_props,street|Двойное лезвие|Geometric Blade Arms",
        "Вытяни ладони плоско как два лезвия вдоль профиля — жёсткая графика кистей сразу делает позу журнальной",
        "Keep both hands flat and crisp along your profile so clean geometric lines command the frame"
      ),
      p(
        "sig-run-fivefinger|full|skeleton|0|03-five-finger-runway-reveal.webp|no_props,street|Пять пальцев в S-шаге|Five-Finger Runway Reveal",
        "Перенеси вес в мягкий S-шаг и раскрой ладонь чуть вперёд — движение сразу выглядит живым и смелым",
        "Step into a subtle S-curve and open one hand toward the frame for instant runway attitude"
      ),
      p(
        "sig-run-collar|full|silhouette|-5|04-popped-collar.webp|no_props,street,silhouette|Воротник стойкой|Popped Collar Stalk",
        "Подними ворот пальто, опусти подбородок и сделай шаг на камеру — строгий силуэт соберёт взгляд без улыбки",
        "Pop your coat collar, lower your chin slightly and step toward the camera for pure 90s mystique"
      ),
      p(
        "sig-run-overhead|full|silhouette|25|05-talkin-loud-overhead.webp|no_props,street,high_angle,silhouette|Лёжа сверху (+25°)|Couture Overhead Lounge",
        "Снимай сверху под углом и вытяни ноги чуть по диагонали — верхний ракурс красиво раскладывает весь образ",
        "Angle the camera down from above and stretch your legs diagonally so the full silhouette opens up"
      ),
      p(
        "sig-run-flamingo|full|silhouette|-5|06-flamingo-hip-fan.webp|no_props,street,silhouette|Фламинго и веер у бедра|Flamingo Hip & Splayed Fan",
        "Приподними одну ногу на носок и раскрой кисть веером у бедра — асимметрия мгновенно добавит лёгкости",
        "Lift one heel into a light flamingo stance and fan your fingers at the hip for sculptural balance"
      ),
      p(
        "sig-run-temples|full|skeleton|-5|07-temples-fan-vstance.webp|no_props,street|Веер у висков и V-стойка|Temples Fan & Wide V-Stance",
        "Поставь ноги в широкую V-стойку и мягко коснись висков раскрытыми пальцами — силуэт станет монументальным",
        "Take a wide V-stance and frame your temples with open fingers for a commanding editorial silhouette"
      )
    ]
  ),
  makePack(
    "pack-sig-streetcinema|s07-streetcinema|Уличный нерв и экшн|dusk|signature||all,signature,street|no_props,street,low_angle,evening_flash",
    [
      "Кожа под неоном, ветер в плаще, высокий хват и дерзкий уличный характер.",
      "Ветер в плаще, ночной неон и уличный драйв",
      "Wind-swept coats, neon arches and gritty street cinema",
      "Лови фактуру города вокруг: поручень, влажный асфальт и вечерний фонарь сами задают киношный тон",
      "Use real city textures like railings, wet pavement and night signs to lock the cinematic mood"
    ],
    [
      p(
        "sig-str-arrow|waist|skeleton|-8||no_props,street,low_angle|Ветер и стрела|Wind-Swept Turn & Arrow",
        "Разверни плечи резко в сторону и вытяни ведущую руку по диагонали — плащ и волосы подхватят движение",
        "Pivot your shoulders sharply and extend one arm along a clean diagonal so your coat catches the wind"
      ),
      p(
        "sig-str-neonarch|waist|silhouette|-15|02-neon-rain-back-arch.webp|street,evening_flash,low_angle,silhouette|Ночной прогиб в коже|Neon Rain Leather Arch",
        "Встань рядом с вечерней вывеской, прогни грудную клетку и снимай снизу — блики на куртке сделают кадр киношным",
        "Catch neon reflections from below while arching gently back so night highlights sculpt the silhouette"
      ),
      p(
        "sig-str-highgrip|full|skeleton|-10|03-high-bar-grip-biker.webp|street,low_angle|Высокий хват и опора|High-Bar Grip Biker",
        "Перехватись рукой за высокий поручень или край арки и свободно расслабь вторую сторону — поза сразу обретёт вес",
        "Reach up to grip a railing or arch overhead and let your free side relax for natural street swagger"
      ),
      p(
        "sig-str-crouch|full|skeleton|0|04-crouched-chin-temple.webp|no_props,street|Присед мыслителя|Crouched Chin & Temple",
        "Присядь с опорой на колено и легко коснись виска пальцами — сдержанный взгляд работает сильнее широких жестов",
        "Crouch with one elbow braced on your knee and rest fingertips at your temple for focused cinema energy"
      ),
      p(
        "sig-str-flashtilt|full|skeleton|-10|05-flash-diagonal-tilt.webp|street,evening_flash,low_angle|Вспышка и наклон|Direct-Flash Hip Tilt",
        "Включи вспышку на задней камере и слегка уведи бедро в диагональ — прямой свет сделает уличный образ дерзким",
        "Fire rear flash and shift your hip into a crisp diagonal for raw late-night street attitude"
      )
    ]
  ),
  makePack(
    "pack-sig-alterego|s08-alterego|Альтер-эго и тень|pearl|signature|bare_wall|all,signature,duo,home|duo,bare_wall,home,silhouette",
    [
      "Двухслойные кинокадры с двойником за спиной — идеальны для режима Силуэт.",
      "Двухслойные кадры вдвоём и отражение в зеркале",
      "Two-layered shadow duos and monochrome mirror framing",
      "Становитесь по глубине кадра друг за другом, а не в линию — двойной силуэт сразу выглядит как киноафиша",
      "Stack your silhouettes front-to-back instead of side by side for instant arthouse poster depth"
    ],
    [
      p(
        "sig-alt-arch|full|silhouette|-8||duo,bare_wall,home,silhouette|Прогиб и тень|Back-Arch & Shadow",
        "Первый человек делает лёгкий прогиб, второй стоит на полшага позади в полутени — получится чистый двойной контур",
        "Have one person arch gently forward while the second stands half a pace behind in soft shadow"
      ),
      p(
        "sig-alt-collar|waist|silhouette|0|02-draped-shoulders-collar.webp|duo,bare_wall,home,silhouette|Руки-воротник сзади|Draped Shoulders Alter-Ego",
        "Положите кисти партнёра на плечи сзади как воротник и держите подбородок ровно — кадр выйдет спокойным и сильным",
        "Drape the second person's hands neatly across the collarbones from behind while keeping the chin steady"
      ),
      p(
        "sig-alt-phantom|waist|silhouette|0|04-hand-frame-phantom.webp|duo,bare_wall,home,silhouette|Рамка и двойник|Hand-Frame & Phantom",
        "Соберите ладони в рамку на переднем плане, а второго участника оставьте чуть в расфокусе — магия глубины",
        "Build a sharp hand frame up close while the second silhouette floats slightly behind in soft focus"
      ),
      p(
        "sig-alt-mirror|closeup|silhouette|0|05-mirror-frame-double.webp|duo,mirror,home,silhouette|Двойник в зеркале|Monochrome Mirror Double",
        "Подойдите ближе к зеркалу под небольшим углом, чтобы в кадре читались два профиля рядом — без перекрытия лица",
        "Step close to a mirror at a slight angle so both profiles read clearly side by side",
        { contexts: ["anywhere", "home", "duo"], homeProp: "mirror" }
      )
    ]
  ),
  makePack(
    "pack-sig-boldduos|s09-boldduos|Дерзкий дуэт|blush|signature||all,signature,duo,street|duo,street,low_angle,silhouette",
    [
      "Никаких приторных обнимашек — только глянец 90-х, ирония и уличное кино на двоих.",
      "Ирония, геометрия и глянец 90-х для двоих",
      "Bold 90s editorial geometry and street cinema for two",
      "Играйте на разнице уровней: один ниже, второй выше — парная композиция сразу станет живой и без неловкости",
      "Play with different height levels — one high, one low — so your duo frame feels sharp and natural"
    ],
    [
      p(
        "sig-duo-lift|full|silhouette|-8||duo,street,low_angle,silhouette|Поддержка в A-стойке|Couture A-Frame Lift",
        "Постройте общую треугольную опору и держите спины прямыми — графика двух фигур сразу читается как обложка",
        "Build a shared geometric triangle with tall spines so both figures lock into one bold silhouette"
      ),
      p(
        "sig-duo-back2back|waist|silhouette|0|02-back-to-back-attitude.webp|duo,street,silhouette|Спина к спине|Back-to-Back Attitude",
        "Встаньте спина к спине и разверните взгляды в разные стороны — лёгкое касание плеч даёт киношную химию",
        "Stand back to back and angle your gazes opposite ways — light shoulder contact creates instant chemistry"
      ),
      p(
        "sig-duo-upsidedown|full|silhouette|-10|03-upside-down-arch-frame.webp|duo,street,silhouette,acrobatics|Вверх ногами + друг в рамке|Upside-Down Foreground Arch",
        "Сначала разомните спину и проверьте опору, а второго участника поставьте точно в просвет арки — кадр-хит",
        "Warm up carefully on safe ground and position your partner inside the arch opening for a showstopper"
      ),
      p(
        "sig-duo-cheeks|closeup|silhouette|0|04-cheek-to-cheek-twins.webp|duo,portrait,silhouette|Щека к щеке|Editorial Twin Press",
        "Соприкоснитесь скулами и смотрите синхронно в одну точку — близкий дуэт выглядит очень стильно без лишних поз",
        "Rest cheekbones lightly together and match your gaze direction for a graphic twin-portrait look"
      ),
      p(
        "sig-duo-squat|full|silhouette|-8|05-squat-and-shoulder.webp|duo,street,low_angle,silhouette|Присед и плечо|Deep Squat & Shoulder",
        "Один приседает ниже, второй опирается рядом плечом — две разные высоты моментально собирают парный кадр",
        "Have one person drop into a crisp squat while the other anchors at shoulder height for balanced levels"
      )
    ]
  ),
  makePack(
    "pack-sig-sculpture|s10-sculpture|Мрамор и античность|slate|signature||all,signature,portrait|no_props,hard_light,back_view,portrait",
    [
      "Показ тела на уровне Герба Ритца и античной скульптуры — жёсткий ч/б свет и рельеф.",
      "Жёсткий боковой свет, профиль и рельеф",
      "Chiaroscuro lighting and classic marble silhouette lines",
      "Поймай жёсткий боковой луч под углом 90° к лицу или спине — тень сама вылепит скульптурный объём",
      "Catch hard side light at 90 degrees to your shoulders or profile so shadows sculpt every contour"
    ],
    [
      p(
        "sig-scu-back|waist|skeleton|0||no_props,hard_light,back_view|Рельеф спины со спины|Sculpted Back Twist",
        "Повернись спиной к свету под углом и мягко разверни плечи — боковая тень красиво подчеркнёт рельеф",
        "Angle your back to hard side light and twist your shoulders gently so shadow carves clean definition",
        { isBackView: true }
      ),
      p(
        "sig-scu-bust|closeup|face|-5|03-marble-bust-profile.webp|no_props,hard_light,portrait|Античный бюст|Marble Bust Profile",
        "Выведи чистый профиль, чуть подними подбородок и вытяни шею — в жёстком свете выйдет античная графика",
        "Turn into pure profile, lift your chin slightly and lengthen your neck for classic sculptural clarity"
      ),
      p(
        "sig-scu-thinker|full|silhouette|0|05-rodin-thinker-silhouette.webp|no_props,hard_light,silhouette|Силуэт «Мыслитель»|Modern Thinker Crouch",
        "Собранный присед в профиль с опорой подбородка на кисть — чистый монолитный контур без суеты",
        "Sit or crouch in clean profile with chin poised on your hand for a calm monolithic silhouette"
      )
    ]
  )
];
