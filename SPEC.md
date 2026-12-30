# SPEC.md — Функциональные требования и контракты данных PoseMatch

## 1. Пользовательский поток (Mobile-First UI)

Интерфейс строится в мобильной колонке `max-width: 480px`, центрированной на десктопе:

- **Слой 0: Приветственная инструкция («Добро пожаловать в Pozy», `[WELCOME-V13-COMPACT]`):** компактный полноэкранный 4-шаговый кино-оверлей (`z-index: 61`, `localStorage["pozy_welcome_seen_v1"] !== "1"`, запускается на холодном старте строго **до** запроса `getUserMedia`, если нет входящего QR/Share/#idea deep-link): `01 Знакомство` (веер 3 кадров + кликабельный Пози + прогрев фото Шага 2 в `posematch-packs-v1`) → `02 Тренажёр 85%` (`05-flash-diagonal-tilt.webp`, ручной ползунок без гироскопа, `Контур | Силуэт`, `0.8с` автозатвор `AUTO_SHUTTER_HOLD_MS = 800`, `#34D399` lock строго внутри `.is-locked`, офлайн-деградация `setOffline`) → `03 Пози в студийных наушниках + 4 темы + звук` (`welcomeHeadphonesSvg.js`, 11-полосная волна, 4 линзы тем в 1 ряд + отклик/затвор с живым сохранением в `AppSettings` и `#wb-style-err`) → `04 Чистый старт` (`0 ✦`, щит приватности, 4 чистых входа + `replay` из Настроек), с единой кнопкой `#wb-top-back` (`‹ Назад`, `>= 44×44px`) на шагах `2–4`. Вторичное обучение вынесено в 4-ю одноразовую подсказку Слоя 2 (`cameraSoloTips`, `pozy_hint_camera_solo_v1` в дополнение к `posePills`/`surpriseSwipe`/`galleryXray`) и добровольный 3-шаговый тур из Настроек (`mode: "tour"`: `v13-tour-tips` 2×2 советы, `v13-tour-audio` 4-суставная аудио-игра через единый `audioVoiceService`, `v13-tour-xray` сканер Разбор `81%`).
- **Экран 1: Главный хаб / Библиотека поз (`hub`)** — загрузка фото-референса (файл, drag-and-drop, тихий `paste`), фильтры шаблонов (`all`, `mine`, `full`, `waist`, `closeup`), список пользовательских калибровок, переход в галерею. (Продуктовое решение **Camera-First v2**: старт приложения переносится на Экран Камеры, переход в «Библиотеку поз» выполняется полноэкранно с паузой камеры `1A`.)
- **Экран «Идеи» (`ideas`, `[IDEAS-V13]` + `[PACKS-V13]` — финальный каталог 26 паков / 115 фото):** контейнер `<section id="screen-ideas">` со слоями `.ideas-main-layer` и `.ideas-subscreen`: заголовок «Идеи», кнопка Tinder-колоды «Подкинь идею» (`ideaSurprise`, также открывается из `#btn-nopose-ideas`), 6 фильтров `Все | Signature | Дома | Улица | Портрет | Вдвоём` со скользящим ползунком; в режиме «Все» — обсидиановая Hero-карточка «Выбор Pozy» (`pack-edit-silhouette` «Архитектура силуэта», `coverPhotoUrl: "./assets/images/pack-b01-silhouette.webp"`, `50% 18%`), горизонтальные полки «Золотой стандарт», «Дома без студии» и «Снимаем вдвоём» с переходом `Все N ›`, нижняя 2-колоночная сетка «Все подборки» (`25` остальных паков) с батч-подгрузкой по 4 через `IntersectionObserver`; подэкран полки (`activeShelf: "signature" | "home" | "duo"`) с возвратом `‹ Идеи`. Шторки `BottomSheet`: `ideaPack` (2..7 поз в сетке `2×2` / `2+3` / `3+3` / `2+2+3`, 17 живых `<button aria-pressed>` пилюль Пози-наставника, «Добавить подборку (N)» без дублей → «В Позах» + «Снимать подборку»), `ideaPoseDetail` (крупный просмотр 3:4, «В мой сет» / «Снимать сейчас»), `ideaSurprise` (воздушная Tinder-колода `228×304px`, `✓ В сете N`, `↩ Undo`, фильтры контекста и домашнего реквизита) и `userPack`. Раздельное кэширование: `26` обложек `assets/images/pack-*.webp` в `posematch-shell-v4`, `89` внутренних фото `assets/packs/<slug>/*.webp` в ленивом `posematch-packs-v1`. Строго 0 `#34D399`, 0 средних точек `·`, 0 брендовых названий.
- **Экран 2: Калибровка позы (`calibration`)** — редактор позы v1.2 в эстетике Lens Coating Liquid Glass: рендер в чистый контейнер `<section id="screen-calibration">` (без `.topbar` и `floatingTabBar`), реальный снимок позы на фоне холста (из `photoUrl`/`imageDataUrl` с безопасным fallback на силуэт), ручная доводка 13 редактируемых суставов на `<canvas>` в цветах активного покрытия `--coat-c1`/`--coat-c2` и строго `#FFFFFF` для перетаскиваемой точки (без `#34D399` и без текстовых подписей суставов), круглая оптическая лупа `112px` с увеличенным фрагментом фото + скелета, прицелом и умным позиционированием у краёв при перетаскивании (скрывается на `pointerup`/`pointercancel`), капсула выбора кадрирования (`Полный` / `По пояс` / `Портрет`, сохраняется в `framing`/`framingLabel`), единый двойной тап/ПКМ для скрытия точки и чипсы «Скрытые точки», Undo (`Отменить`), синхронное отзеркаливание (L/R swap), сброс, ввод имени, защита от сохранения пустого скелета (`< 2` активных сегментов) и 0 тостов на переключении капсулы, drag и Undo. Решение **2A**: кнопка «Сохранить» (`.btn-pearl`, 1 строка) сохраняет эталон в `localStorage` (с обработкой `QuotaExceededError`), делает его `activeReference` и переводит на `camera`; кнопка «Назад» сбрасывает `draftCalibration` и возвращает на предыдущий экран (`hub` или `camera`).
- **Экран 3: Съемка по позе (`camera`)** — полноэкранный видоискатель (без позы открыт сразу, без центральной блокирующей карточки и `backdrop-filter` поверх `<video>`, с компактной Clear Glass панелью 3 действий `#cam-freepose-wrap` «Подкинь идею | Позы | Из фото» над строкой затвора и синхронным скрытием на время таймера `FT-15`/`FT-21`), однострочная шапка (`⊞ · ◯ % · [⏱|⚡|⚙]`) с оптическим HUD `%` (0–100% + белая риска порога и 1-тап шёпот Пози), парящая подсказка, правая шкала целевого наклона (`[2.7]`), морфинг-док `Вид` (`Стиль | Подгонка`, стили зависят от `trackingMode`) и `Режим съёмки` (`Вручную | Авто | Серия` с `AUTO_SHUTTER_HOLD_MS = 800` ms), переключение камер «Передняя / Задняя» (настройка «Честная передняя камера» в Настройках, на задней не применяется) и «Метка на полу» (`[AI-24]`). Порог автозатвора задаётся в Настройках (`70–95%`, шаг `5%`; `settings.threshold` сохраняет обратную совместимость `60–95%` для legacy-записей).
- **Экран 4: Галерея (`gallery`)** — экран просмотра и сравнения v1.2 в эстетике Lens Coating Liquid Glass: программный рендер в чистый `<section id="screen-gallery">` (без `.topbar`, без телеметрии и дублирующей навигации), полноразмерный просмотр активного кадра со свайпом влево/вправо, нижняя плёнка миниатюр (`.gal-strip`, `56×68px`) с тонким градиентом `%` точности (`score > 0`) и мини-меткой «Лучший дубль» для групп `2+` кадров одной позы с `score > 0` (при равенстве — самый свежий), панель действий (`↺ Переснять`, `↓ Скачать`, компактная `🗑`), пустое состояние со сквирклом Pozy на «ты» (с очисткой таймеров при уходе), безопасная зона тостов `bottom: 270px` при наличии кадров. Системные статусы кадров: `Свободный кадр` (без позы), `Поза удалена` (позы нет в каталоге), `Поза не распознана` (`score <= 0` при выбранной позе — отключает Hold-to-X-Ray и «Скелет», оставляя «Эталон», выводит приглушённый `0%` и подзаголовок `Поза в кадре не распознана — сравни с эталоном`). Цикл сравнения «Эталон ↔ Твой кадр»: 1-й тап по Clear Glass кнопке «Эталон» → PiP-карточка (`86px`, `3:4`) через единый `PoseRefMedia` со сдвигом пилюли точности X-Ray вправо; тап по PiP → сплит 50/50 («Эталон | Твой кадр» со скелетом X-Ray на половине пользователя); повторный тап по «Эталон» из `pip` или `split` → `off`. Оптический X-Ray: Hold-to-X-Ray со скан-линией и закрепление кнопкой «Скелет» (активное состояние на `--coat-*`, без `#34D399`); автосброс X-Ray и сравнения при смене кадра на свободный/удалённый/нераспознанный и при уходе с экрана; 0 тостов на переключениях «Эталон», PiP, 50/50 и «Скелет». Пороги цвета точности (`tabular-nums`): `>= 85%` — `#34D399`, `45–84%` — `#FCD34D`, `< 45%` — нейтральный жемчуг.
- **Экран 5: Настройки (`settings`)** — управление помощником позы (парктроник, порог автозатвора 70–95% шаг 5%, голосовые подсказки и язык подсказок), параметрами съёмки (формат кадра с вариантом «Полный», таймер, камера по умолчанию), видоискателем и качеством (сетка 3×3, уровень горизонта, зеркалирование передней камеры, HD-качество, звук затвора и отклика с профилями `Калимба`/`Студия` и 4 затворами), языком интерфейса, экспортом/импортом коллекции поз (JSON `"Pozy"`/`"PoseMatch"`), оттенком интерфейса (`Сакура`/`Опал`/`Лунная мята`), приватностью («100% локально»), блоком **«Диагностика»** (копирование отчёта с буфером последних 5 ошибок, принудительный сброс кэша Service Worker и безопасная ссылка «Сообщить о проблеме») и карточкой `Pozy v1.3`.

## 2. Жесткие контракты данных (Data Schema First)

### `JointPoint`

```js
/**
 * @typedef {Object} JointPoint
 * @property {number} x - Нормализованная координата X [0..1]
 * @property {number} y - Нормализованная координата Y [0..1]
 * @property {number} [z] - Глубина относительно бедер (опционально из MediaPipe)
 * @property {number} [visibility] - Активность/видимость точки [0..1]; < 0.35 считается выключенной
 */
```

Порог активности: `JOINT_VISIBILITY_THRESHOLD = 0.35`. При выключении точки в калибровке ставится `visibility: 0`, при включении — `visibility: 1`.

### `PoseReference`

```js
/**
 * @typedef {"preset" | "photo" | "upload" | "recorded" | "custom"} ReferenceSource
 * @typedef {"all" | "portrait" | "fullbody" | "dynamic" | "saved"} PresetCategory
 * @typedef {"full" | "waist" | "closeup"} PoseFraming
 * @typedef {"all" | "mine" | "full" | "waist" | "closeup"} HubFilter
 *
 * @typedef {Object} PoseReference
 * @property {string} id - Уникальный идентификатор (UUID или slug пресета)
 * @property {string} name - Отображаемое название позы
 * @property {ReferenceSource} source - Источник создания эталона
 * @property {PresetCategory} category - Категория для фильтра (обратная совместимость)
 * @property {PoseFraming} [framing] - Крупность плана ("full" | "waist" | "closeup")
 * @property {string} [framingLabel] - Локализованная подпись крупности плана
 * @property {boolean} [favorite] - Флаг «Избранное» в каталоге поз
 * @property {boolean} [isCustom] - Пользовательская поза (переименование/удаление)
 * @property {string} imageDataUrl - Data URL изображения эталона (или пустая строка при photoUrl)
 * @property {string} [photoUrl] - URL/путь фото-референса (например `./assets/images/pose-stand-straight.jpg`)
 * @property {string} [photoPosition] - CSS object-position фото-референса (сохраняется при импорте)
 * @property {string} [bg] - CSS-фон карточки позы
 * @property {number} aspect - Соотношение сторон width / height исходного кадра
 * @property {JointPoint[]} landmarks - Массив из 33 точек скелета (текущая калибровка)
 * @property {JointPoint[]} autoLandmarks - Исходные точки от MediaPipe (для кнопки «Сброс»)
 * @property {JointPoint[] | null} [worldLandmarks] - 3D-точки MediaPipe в метрах относительно таза (опционально)
 * @property {boolean} autoDetected - true, если поза найдена нейросетью; false при fallback-скелете
 * @property {"skeleton" | "silhouette" | "face"} [trackingMode] - Режим трекинга референса ("skeleton" по умолчанию | "silhouette" | "face")
 * @property {boolean} [isBackView] - Честный ракурс со спины (допускает анатомическое 11.x < 12.x без ложной L/R-инверсии)
 * @property {"face"} [recommendedTrackingMode] - Опциональная метка стоковой позы под портретный режим [AI-40] (lossless)
 * @property {FaceReferencePose | null} [faceData] - Компактный портретный эталон головы (~220B JSON, опционально для [AI-40])
 * @property {"oval" | "axes"} [faceGuideStyle] - Стиль портретной направляющей ("oval" по умолчанию | "axes")
 * @property {number | null} [targetPitchDeg] - Целевой наклон камеры в градусах ([-45..45] или null = любой, [2.7])
 * @property {boolean} [noHumanDetected] - Эфемерный флаг черновика Калибровки при 0 найденных людей (никогда не сохраняется в localStorage)
 * @property {number} createdAt - Unix timestamp (ms)
 */
```

### `ImportPosesJsonResult` (`[0.15]`, `src/state/store.js`, `src/ui/bottomSheetViews.js`)

```js
/**
 * @typedef {{ ok: true, importedCount: number } | { ok: false, error: string, quotaExceeded?: boolean }} ImportPosesJsonResult
 */
```

### `CapturedShot`

```js
/**
 * @typedef {Object} CapturedShot
 * @property {string} id - Уникальный идентификатор снимка
 * @property {string} referenceId - ID эталона PoseReference, по которому сделан кадр
 * @property {string} [referenceName] - Название эталона на момент съемки (опционально)
 * @property {string} [referenceImageDataUrl] - Data URL эталона на момент съемки (опционально)
 * @property {boolean} [refMirrored] - Состояние mirrorRef на момент съемки (опционально)
 * @property {boolean} [cameraMirrored] - Было ли применено зеркалирование камеры при захвате кадра (опционально)
 * @property {Blob | null} [imageBlob] - Чистый JPEG Blob кадра в памяти (основное хранилище сессии)
 * @property {string} [imageUrl] - Временный Object URL (`blob:...`), созданный из imageBlob (отзывается через URL.revokeObjectURL)
 * @property {string} [imageDataUrl] - Опциональный fallback Data URL (обратная совместимость для сред без toBlob и моков)
 * @property {number} score - Итоговый процент совпадения (0..100)
 * @property {JointPoint[] | null} userLandmarks - Скелет пользователя в момент спуска
 * @property {JointPoint[] | null} refLandmarks - Эффективный скелет эталона (с учетом mirrorRef)
 * @property {"skeleton" | "silhouette" | "face"} [trackingMode] - Режим трекинга эталона на момент съёмки (опционально)
 * @property {string} [burstGroupId] - Общий ID серии из 2–3 кадров (`[2.2]`, отсутствует на одиночных кадрах)
 * @property {number} [burstIndex] - 1-based индекс дубля в серии (`1..burstCount`) в хронологическом порядке съёмки
 * @property {number} [burstCount] - Фактическое число сохранённых кадров в серии (`2..3`)
 * @property {boolean} [isBurstBest] - true строго у лучшего кадра серии, false у соседних дублей
 * @property {number} [burstQualityScore] - Итоговый пост-скор дубля (0..100) для детерминированного переизбрания при удалении
 * @property {ShotBreakdown | null} [breakdown] - Снэпшот топ 1–3 причин потери точности при score < 96% (`[2.10]`, опционально)
 * @property {number} createdAt - Unix timestamp (ms)
 */
```

### `AppState`

```js
/**
 * @typedef {"hub" | "ideas" | "calibration" | "camera" | "gallery" | "settings"} ScreenId
 * @typedef {"opal" | "sakura" | "champagne" | "mint"} CoatingTheme
 * @typedef {"solo" | "friend"} ShootingRole
 * @typedef {"kalimba" | "studio"} SoundProfile
 * @typedef {"crystal" | "leica" | "silk" | "drop"} ShutterSoundId
 * @typedef {"auto" | "RU" | "EN"} HintLang
 * @typedef {"RU" | "EN"} UiLang
 * @typedef {"4:3" | "16:9" | "1:1" | "full"} AspectRatio
 * @typedef {0 | 3 | 5 | 10} TimerSeconds
 * @typedef {"rear" | "front"} DefaultCameraFacing
 * @typedef {"manual" | "auto" | "burst"} CaptureMode
 * @typedef {"skeleton" | "ghost" | "photo" | "outline"} OverlayStyle
 *
 * @typedef {Object} AppSettings
 * @property {boolean} attachToBody - Режим «К телу» (привязка масштаба и позиции к торсу)
 * @property {boolean} mirrorRef - Отзеркаливание эталонного скелета
 * @property {boolean} mirrorFrontCamera - Зеркалирование передней камеры (true — «как в зеркале», false — «честный кадр»)
 * @property {boolean} parktronic - Звуковой «Парктроник» (Web Audio API)
 * @property {boolean} voice - Голосовые подсказки (совместимость с существующим кодом, синхронизируется с voiceHints)
 * @property {boolean} voiceHints - Голосовые подсказки (контракт Настроек v1.2)
 * @property {HintLang} hintLang - Язык голосовых подсказок ("auto" | "RU" | "EN")
 * @property {CaptureMode} captureMode - Режим съёмки ("manual" | "auto" | "burst")
 * @property {ShootingRole} shootingRole - Роль съёмки ("solo" по умолчанию | "friend")
 * @property {OverlayStyle} overlayStyle - Стиль наложения позы ("skeleton" | "ghost" | "photo" | "outline")
 * @property {boolean} showRefPip - Независимый тумблер «Образец в углу» (по умолчанию false)
 * @property {number} overlayOpacity - Прозрачность оверлея позы (0..100, по умолчанию 62)
 * @property {number} threshold - Порог автоспуска в процентах (60..95, синхронизируется с autoThreshold)
 * @property {number} autoThreshold - Порог автозатвора в Настройках (70..95, шаг 5)
 * @property {UiLang} lang - Язык интерфейса ("RU" | "EN")
 * @property {AspectRatio} aspectRatio - Формат кадра ("4:3" | "16:9" | "1:1" | "full")
 * @property {TimerSeconds} timer - Таймер съёмки в секундах (0 | 3 | 5 | 10)
 * @property {DefaultCameraFacing} defaultCamera - Камера по умолчанию ("rear" | "front")
 * @property {boolean} grid - Сетка 3×3 в видоискателе
 * @property {boolean} horizonLevel - Уровень горизонта в видоискателе
 * @property {boolean} hdQuality - HD-качество при сохранении
 * @property {string} activeDeviceId - ID выбранной камеры
 * @property {CoatingTheme} coating - Оттенок просветления интерфейса ("opal" по умолчанию | "sakura" | "champagne" | "mint")
 * @property {SoundProfile} soundProfile - Профиль звуковых эффектов ("kalimba" | "studio")
 * @property {ShutterSoundId} shutterSoundId - Звук затвора ("crystal" | "leica" | "silk" | "drop")
 * @property {boolean} audioFxEnabled - Включены ли звуковые эффекты интерфейса и затвора
 * @property {"basic" | "advanced"} engineProfile - Профиль движка ИИ ("basic" по умолчанию | "advanced")
 *
 * @typedef {Object} RuntimeStatus
 * @property {"loading" | "gpu" | "cpu" | "error"} mpStatus - Состояние движка MediaPipe
 * @property {string} mpMessage - Текст статуса нейросети для UI
 * @property {boolean} cameraReady - Активен ли видеопоток
 * @property {string | null} cameraError - Сообщение об ошибке доступа к камере
 * @property {number} holdMs - Время удержания позы >= threshold (ms, цель AUTO_SHUTTER_HOLD_MS = 800)
 * @property {number} shutterCooldownMs - Кулдаун после автоспуска (ms)
 *
 * @typedef {Object} AppState
 * @property {ScreenId} currentScreen - Активный маршрут из 6 экранов (`hub`/`ideas`/`calibration`/`camera`/`gallery`/`settings`; Слой 0 Welcome живёт поверх как оверлей `z-index: 61`, итого 7 целей Visual QA)
 * @property {PresetCategory} activeFilter - Выбранный фильтр шаблонов (legacy)
 * @property {HubFilter} hubFilter - Активный фильтр каталога «Позы» ("all" | "mine" | "full" | "waist" | "closeup")
 * @property {boolean} hubFavOnly - Показывать только избранные позы в каталоге
 * @property {boolean} seriesMode - Включён ли режим выбора серии поз
 * @property {string[]} seriesIds - Упорядоченный список ID поз выбранной серии
 * @property {string[]} poseQueue - Активная очередь съёмки по серии
 * @property {number} poseQueueIndex - Текущий индекс позы в очереди `poseQueue`
 * @property {PoseReference[]} presets - Встроенные пресеты
 * @property {PoseReference[]} savedCalibrations - Пользовательские калибровки (localStorage)
 * @property {UserPack[]} myPacks - Сохранённые подборки пользователя (`localStorage`, ключ `pozy_my_packs_v1`)
 * @property {string[]} [ideaSetIds] - Эфемерный сессионный список ID поз «Мой сет» (`[IDEAS-V13]`, не пишется в `localStorage`)
 * @property {PoseReference | null} activeReference - Текущий выбранный эталон для съемки
 * @property {PoseReference | null} draftCalibration - Черновик позы на Экране 2 (до подтверждения)
 * @property {CapturedShot[]} shots - Лента снятых фото текущей сессии (Экран 4)
 * @property {string | null} selectedShotId - ID снимка для Side-by-Side сравнения
 * @property {boolean} showSkeletonOverlay - Переключатель скелета поверх фото на Экране 4
 * @property {AppSettings} settings - Пользовательские настройки съемки
 * @property {"oval" | "axes" | null} [cameraFaceGuideStyle] - Эфемерный стиль портретной направляющей в Камере (сбрасывается при смене activeReference)
 * @property {RuntimeStatus} runtime - Эфемерное состояние камеры, MediaPipe и таймеров
 */
```

### Подборки «Идеи» и `pozy_my_packs_v1` (`src/core/ideasTypes.js`, `src/core/ideaPacksData.js`, `src/core/myPacksLogic.js`)

```js
/**
 * @typedef {"all" | "signature" | "home" | "street" | "portrait" | "duo"} IdeaFilter
 * @typedef {IdeaFilter | "couple"} IdeaPackTag
 * @typedef {"signature" | "home" | "duo"} IdeaShelfId
 * @typedef {"signature" | "base"} IdeaPackTier
 * @typedef {"anywhere" | "home" | "street" | "duo"} SurpriseContext
 * @typedef {"no_props" | "chair" | "mirror" | "bare_wall"} SurpriseHomeProp
 * @typedef {
 *   | "no_props" | "chair" | "mirror" | "bare_wall" | "duo"
 *   | "home" | "street" | "evening_flash" | "hard_light"
 *   | "wide_05x" | "low_angle" | "high_angle" | "back_view"
 *   | "jump_burst" | "silhouette" | "portrait" | "acrobatics"
 * } IdeaConditionId
 * @typedef {"idea" | "custom"} UserPackSource
 *
 * @typedef {Object} IdeaPack
 * @property {string} id
 * @property {string} title
 * @property {number} poseCount - Синхронизировано с реальным числом элементов в poses
 * @property {string} framingSummary
 * @property {string} description
 * @property {string} [teaser]
 * @property {string} [teaserEn]
 * @property {string} author - Кураторская подпись (по умолчанию «Редакция Pozy», 0 @handles)
 * @property {string} [authorHandle] - Deprecated (legacy-совместимость, в UI не рендерится)
 * @property {string} [authorStyle] - Deprecated (legacy-совместимость, в UI не рендерится)
 * @property {number | null} priceRub - Всегда null в библиотеке v1.3 (0 pay-gate заглушек)
 * @property {IdeaPackTier} [tier] - "signature" | "base" (дефолт "base")
 * @property {IdeaShelfId[]} [shelves]
 * @property {IdeaConditionId[]} [conditions]
 * @property {string} [coachTip]
 * @property {string} [coachTipEn]
 * @property {boolean} [isHero]
 * @property {string} [heroBadge]
 * @property {IdeaPackTag[]} tags
 * @property {string} accentBg
 * @property {string} [coverPhotoUrl]
 * @property {string} [photoPosition]
 * @property {PoseReference[]} poses
 *
 * @typedef {Object} IdeaPoseSpec
 * @property {string} id
 * @property {string} title
 * @property {string} [titleEn]
 * @property {PoseFraming} framing
 * @property {string} bg
 * @property {string} photoUrl
 * @property {string} [photoPosition]
 * @property {"skeleton" | "silhouette" | "face"} [trackingMode]
 * @property {boolean} [isBackView]
 * @property {number | null} [targetPitchDeg]
 *
 * @typedef {Object} UserPack
 * @property {string} id
 * @property {UserPackSource} source
 * @property {string} [ideaPackId]
 * @property {string} title
 * @property {string} [author]
 * @property {string} framingSummary
 * @property {string} accentBg
 * @property {string} [coverPhotoUrl]
 * @property {string} [photoPosition]
 * @property {PoseReference[]} poses
 * @property {number} createdAt
 */
```

- **Хранилище `pozy_my_packs_v1` (`src/services/myPacksService.js`):** при загрузке записи `source === "idea"` резолвятся через lossless-таблицу `LEGACY_IDEA_PACK_ID_MAP` (`resolveLegacyIdeaPackId`) и гидратируются актуальными данными и позами из `IDEA_PACKS`, записи `source === "custom"` валидируются по 33 точкам и восстанавливают `photoUrl` из каталога; битый JSON и невалидные элементы отбрасываются с fallback `[]`; повторное добавление подборки идей блокируется по `id` / `ideaPackId`; запись перехватывает `QuotaExceededError`.
- **Единый поиск позы `findPoseById` (`src/core/poseCatalogLogic.js`):** строгий приоритет `poses (savedCalibrations + presets) → myPacks[].poses → IDEA_PACKS[].poses → customPhotoPose → DEMO_REFERENCE_POSES`.

### `QR-поза` (URL-payload v1, без фото)

- **Формат ссылки:** `#pose=v1.<base64url>` (также поддерживается извлечение из `?pose=v1.<base64url>`).
- **Бинарный формат `v1` (DOM-free `Uint8Array` → `base64url`):**
  - `Byte 0`: версия `0x01`.
  - `Byte 1`: флаги (`bits 0..1` — кадрирование `0=full`, `1=waist`, `2=closeup`; `bit 2` — флаг зеркала `mirrored`; `bits 3..7` — резерв `0`).
  - `Byte 2`: длина UTF-8 имени в байтах (`nameByteLen <= 255`).
  - `Bytes 3..3+nameByteLen-1`: UTF-8 имя позы (обрезается до `CUSTOM_POSE_TITLE_MAX_LENGTH = 32` символов).
  - `165` байт (`33 × 5`): 33 квантизированные точки скелета (`x: Uint16 BE`, `y: Uint16 BE`, `visibility: Uint8`, точность `< 0.002`).
  - **Без фото:** `imageDataUrl` / `photoUrl` никогда не включаются в payload.

### `VisibilityMask` (`src/core/engineTypes.js`, `src/core/visibilityMasking.js`)

```js
/**
 * @typedef {"full" | "waist" | "closeup" | "partial" | "none"} VisibilityZone
 * @typedef {Object} VisibilityMaskOptions
 * @property {PoseFraming | null} [framing] - Крупность плана эталона (опционально)
 * @property {number} [visibilityThreshold] - Порог видимости [0..1] (по умолчанию 0.35)
 * @property {number} [boundsMargin] - Допуск выхода x/y за [0..1] (0..0.25, по умолчанию 0)
 * @property {number} [minActiveSegments] - Минимум активных сегментов (по умолчанию 2)
 *
 * @typedef {Object} VisibilityMask
 * @property {ReadonlySet<number>} activeJoints - Индексы видимых суставов эталона
 * @property {ReadonlySet<string>} activeSegments - ID сегментов (кости + "head_neck", "torso_spine")
 * @property {Readonly<Record<string, number>>} segmentWeights - Равные веса, сумма 1 при isValid, иначе {}
 * @property {Readonly<Record<SegmentGroup, boolean>>} activeGroups - Активность групп сегментов
 * @property {VisibilityZone} detectedZone - Автоопределённая видимая зона
 * @property {PoseFraming} effectiveFraming - Крупность плана для подсказок и 3D-анализа
 * @property {number} activeJointCount
 * @property {number} activeSegmentCount
 * @property {boolean} isValid - activeSegmentCount >= minActiveSegments
 */
```

### `BorderCropRect`, `PoseAutoTagResult`, `AspectFramingAdaptation` (`src/core/engineTypes.js`, `src/core/imageBorderCropLogic.js`, `src/core/poseAutoTagger.js`)

```js
/**
 * @typedef {Object} BorderCropRect
 * @property {boolean} hasBorders
 * @property {number} sx
 * @property {number} sy
 * @property {number} sw
 * @property {number} sh
 * @property {number} normX
 * @property {number} normY
 * @property {number} normW
 * @property {number} normH
 *
 * @typedef {"full" | "waist" | "portrait"} PoseFramingTag
 * @typedef {"standing" | "sitting" | "unknown"} PoseStanceTag
 * @typedef {"front" | "profile" | "back" | "unknown"} PoseViewAngleTag
 *
 * @typedef {Object} PoseAutoTagResult
 * @property {PoseFraming} framing
 * @property {PoseFramingTag} framingTag
 * @property {string} framingLabel
 * @property {PoseStanceTag} stance
 * @property {PoseViewAngleTag} viewAngle
 * @property {string[]} tags
 * @property {number} activeJointCount
 * @property {number} verticalSpan
 * @property {boolean} isValid
 *
 * @typedef {Object} AspectFramingAdaptation
 * @property {boolean} applied
 * @property {number} refAspect
 * @property {number} targetAspect
 * @property {number} effectiveAspect
 * @property {number} fitScale
 * @property {number} anchorX
 * @property {number} anchorY
 * @property {string} photoPosition
 * @property {OverlayTransform} recommendedTransform
 * @property {number[]} clippedJoints
 * @property {JointPoint[]} landmarks
 */
```

### `BodyRatioRetargeting` (`src/core/engineTypes.js`, `src/core/bodyRatioRetargeting.js`)

```js
/**
 * @typedef {"hips" | "shoulders" | "none"} RetargetAnchor
 * @typedef {Object} BodySegmentRatios
 * @property {number} shoulders
 * @property {number} hips
 * @property {number} torso
 * @property {number} headNeck
 * @property {number} upperArm
 * @property {number} forearm
 * @property {number} thigh
 * @property {number} shin
 *
 * @typedef {Object} RetargetOptions
 * @property {number} [emaAlpha] - EMA-сглаживание (0.01..1, по умолчанию 0.2)
 * @property {number} [minRatio] - Минимум коэффициента сегмента (по умолчанию 0.65)
 * @property {number} [maxRatio] - Максимум коэффициента сегмента (по умолчанию 1.55)
 * @property {number} [minBoneLength] - Порог ненулевой кости (по умолчанию 1e-4)
 * @property {number} [visibilityThreshold] - Порог видимости пользователя (по умолчанию 0.35)
 * @property {number} [boundsMargin] - Допуск выхода координат пользователя за [0..1] (0.05)
 *
 * @typedef {Object} BodyRatioState
 * @property {boolean} initialized
 * @property {string | null} refId
 * @property {RetargetAnchor} anchor
 * @property {BodySegmentRatios} ratios
 */
```

### `VideoPreRotate` (`src/core/engineTypes.js`, `src/core/videoPreRotateLogic.js`, `src/services/videoPreRotateService.js`)

```js
/**
 * @typedef {Object} VideoPreRotateOptions
 * @property {number} [hysteresisDeg] - Запас гистерезиса на границах 45°/135° (0..30, по умолчанию 10°)
 * @property {boolean} [invertRoll] - Инвертировать знак угла крена (для передней камеры)
 *
 * @typedef {Object} PreparedVideoFrame
 * @property {HTMLVideoElement | HTMLCanvasElement} source - Исходный video (при 0°) или переиспользуемый canvas
 * @property {SweepAngleDeg} angleDeg - Дискретный угол пре-ротации (0 | 90 | 180 | 270)
 * @property {boolean} rotated - true при активном повороте на offscreen canvas
 *
 * @typedef {Object} UnrotatedVideoPosesResult
 * @property {JointPoint[][]} poses - Позы, возвращённые в координаты [0..1] исходного видеопотока
 * @property {(JointPoint[] | null)[]} worldLandmarksList - Связанные 3D-точки в исходной системе
 * @property {(pose: JointPoint[] | null) => JointPoint[] | null} resolveWorldLandmarks - Резолвер 3D-точек
 */
```

### `FrameLightAnalysis` (`src/core/engineTypes.js`, `src/core/frameLightAnalyzer.js`, `src/services/frameLightSamplerService.js`)

```js
/**
 * @typedef {"ok" | "too_dark" | "too_bright" | "backlight" | "face_clipping" | "low_contrast"} FrameLightStatus
 * @typedef {"light_too_dark" | "light_too_bright" | "light_backlight" | "light_face_clipping" | "light_low_contrast"} LightHintId
 *
 * @typedef {Object} FrameLightMetrics
 * @property {number} globalLuma - Средняя яркость мини-кадра [0..255]
 * @property {number | null} faceLuma - Средняя яркость bbox лица или null
 * @property {number | null} torsoLuma - Средняя яркость bbox торса или null
 * @property {number | null} backgroundLuma - Средняя яркость фона вокруг субъекта или null
 * @property {number} faceClipRatio - Доля пикселей лица с яркостью >= 245 [0..1]
 * @property {number | null} figureBgContrast - Модуль разности яркости торса и фона или null
 * @property {boolean} hasFace
 * @property {boolean} hasTorso
 *
 * @typedef {Object} FrameLightAnalysisResult
 * @property {FrameLightStatus} status - Стабильный статус (с гистерезисом)
 * @property {FrameLightStatus} rawStatus - Мгновенный статус сэмпла
 * @property {LightHintId | null} hintId - Ключ световой подсказки или null при норме
 * @property {boolean} valid
 * @property {FrameLightMetrics} metrics
 */
```

### `FaceExpression` (`src/core/engineTypes.js`, `src/core/faceExpressionAnalyzer.js`, `src/services/faceLandmarkerService.js`)

```js
/**
 * @typedef {"ok" | "tense_brows" | "tense_jaw" | "closed_eyes" | "missing_smile"} FaceExpressionStatus
 * @typedef {"face_relax_brows" | "face_relax_jaw" | "face_soft_smile" | "face_open_eyes"} FaceHintId
 * @typedef {"neutral" | "serious" | "dramatic" | "smile"} FaceReferenceMood
 *
 * @typedef {Object} FaceExpressionResult
 * @property {FaceExpressionStatus} status - Стабильный статус (с гистерезисом)
 * @property {FaceExpressionStatus} rawStatus - Мгновенный статус сэмпла
 * @property {FaceHintId | null} hintId - Ключ подсказки мимики или null
 * @property {string} hint - Текст подсказки или ""
 * @property {boolean} valid
 */
```

### `BlinkBlurGate` (`src/core/blinkBlurGateLogic.js`, `src/services/shutterQualityGateService.js`, `AI-04`)

```js
/**
 * @typedef {"none" | "blink" | "blur" | "both"} BlinkBlurReason
 * @typedef {"shutter_hold_still" | "face_open_eyes"} BlinkBlurHintId
 *
 * @typedef {Object} LaplacianSharpnessResult
 * @property {boolean} valid
 * @property {number} variance - Дисперсия 4-соседнего Лапласиана по мини-кадру 96×96
 * @property {number} sampleCount
 * @property {boolean} usedRoi - Использовался ли фокус на области лица/торса
 *
 * @typedef {Object} BlinkBlurGateResult
 * @property {boolean} blocked - Пауза автозатвора (ручной спуск и таймер не блокируются)
 * @property {boolean} yielded - Уступка по таймауту (1800 мс)
 * @property {boolean} isBlurry
 * @property {boolean} isBlinking
 * @property {boolean} hasSharpnessData
 * @property {boolean} hasFaceData
 * @property {BlinkBlurReason} reason
 * @property {number} sharpnessVariance
 * @property {number} maxBlink
 * @property {BlinkBlurHintId | null} hintId
 * @property {string} hint
 */
```

## 3. Константы таймингов и порогов

- `AUTO_SHUTTER_HOLD_MS = 800` (удержание позы `>= threshold` 0.8 сек до автоспуска).
- `SHUTTER_COOLDOWN_MS = 2200` (пауза после автоспуска).
- `BURST_SHOT_COUNT = 3` (количество кадров в серии режима `burst`).
- `BURST_INTERVAL_MS = 125` (интервал между кадрами серии `burst` в мс).
- `VOICE_COOLDOWN_MS = 3200` (минимальный интервал между голосовыми подсказками).
- `VOICE_MIN_PRESENCE_MS = 400` (дебаунс стабильного присутствия позы в кадре перед любой репликой TTS; сбрасывается при пропадании человека).
- `JOINT_VISIBILITY_THRESHOLD = 0.35`.
- `GALLERY_MAX_SHOTS = 30` (максимум кадров в ленте сессии, вытеснение старых по LRU).
- `VIDEO_MAX_POSES = 3` (максимум одновременно детектируемых субъектов в VIDEO-режиме для профиля `"advanced"` / `Subject Lock`; в `"basic"` используется `numPoses: 1`).
- `FACE_READY_SCORE_THRESHOLD = 85` (порог готовности позы в `%` для ленивой активации `FaceLandmarker` в профиле `"advanced"`).
- `FACE_INFERENCE_INTERVAL_MS = 180` (интервал троттлинга инференса `FaceLandmarker` в мс).

### Профили движка (`EngineProfile`, `src/core/engineProfileLogic.js`, `BUG-68`)

- `engineProfile: "basic" | "advanced"` (дефолт `"basic"`): переключатель «Базовый / Продвинутый» в Настройках с подписью «Контроль прохожих, света и мимики — выше нагрузка на телефон» без авто-даунгрейда FPS (`ms/frame` остаётся только в Диагностике).
- **`"basic"` (по умолчанию):** `numPoses: 1` в MediaPipe VIDEO, `AI-34` (анатомический валидатор), `0.11` (VisibilityMask), `AI-01` (Body-Ratio Retargeting), `Back-View` (без 3D-штрафа `scorePenalty` и 3D-подсказок глубины), мгновенный автозатвор без `FaceLandmarker`, без пиксельного сэмплинга `getImageData` (`frameLightSamplerService` и `shutterQualityGateService` не запускаются/не сэмплируют) и без блокировки гейтом прохожих `AI-25`.
- **`"advanced"`:** `numPoses: 3` + `Subject Lock` (`0.14`) + `AI-25` (photobomber gate), `2.1 + AI-08` (свет), `2.3 + AI-11` (`FaceLandmarker` / мимика), пред-спусковой гейт `AI-04` (`blinkBlurGateLogic.js` — Вариант А), строгий 3D-скор `AI-02` (`scorePenalty` и 3D-подсказки глубины).
- Статический импорт фото (`AI-33`, `AI-35`, `AI-37`, `AI-03`) работает одинаково в обоих профилях. При смене `engineProfile` обновляется `numPoses` в `mediapipeService.js` и сбрасываются кэши/ресурсы гейтов.
- Камера по умолчанию при инициализации потока без выбранного `activeDeviceId` читает `settings.defaultCamera` (`"front"` → `"user"`, `"rear"` → `"environment"`, по умолчанию `"front"`). При открытии любой панели Камеры («Вид», «Режим съёмки») или уходе/остановке экрана Камеры `speechSynthesis.cancel()` вызывается мгновенно, а TTS ставится на паузу до возврата/закрытия панели.

## 4. Edge Cases (обязательная обработка)

1. **MediaPipe GPU -> CPU fallback и ошибка CDN:** при сбое `delegate: "GPU"` автоматический повтор с `delegate: "CPU"`. При полном отказе — `mpStatus: "error"`, уведомление без падения приложения, ручная калибровка остается доступной.
2. **Человек не найден на загруженном фото:** авто-каскад `Pose (anatomyValid) → Face → no_human_detected`; при 0 найденных людей в черновике выставляется `noHumanDetected: true`, на Экране 2 показывается честный Empty-state с `puzzled`-Пози без шаблонного скелета, сохранение/QR заблокированы до явного opt-in «Расставить вручную».
3. **Обратная совместимость `source: "recorded"`:** «Запись позы 3с» удалена из UI (YAGNI), но ранее сохранённые в `localStorage` позы с `source: "recorded"` продолжают корректно читаться через `poseSanitizer.js`.
4. **Выключено слишком много суставов в калибровке:** если активно `< 2` сегментов, `evaluatePose` возвращает `score: 0` и подсказку вместо `NaN` или ложных `100%`.
5. **Отказ/смена камеры:** корректный `track.stop()` предыдущего `MediaStream` перед новым `getUserMedia`, отображение `cameraError` и кнопки повторного запроса доступа.
6. **Переполнение `localStorage`:** при сохранении калибровок перехват `QuotaExceededError` (и сжатие превью-изображения при загрузке фото), чтобы приложение не падало.
7. **Ограничения Web Audio / SpeechSynthesis в браузерах:** разблокировка `AudioContext` только после первого пользовательского жеста; предотвращение наложения реплик через `VOICE_COOLDOWN_MS`.
8. **Зеркалирование передней и задней камеры («Честная передняя камера»):** на задней камере (`facingMode === "environment"`) зеркалирование камеры никогда не применяется (превью и кадр прямые, тумблер в UI `disabled`), при этом пользовательское предпочтение `settings.mirrorFrontCamera` сохраняется при переключении «Передняя → Задняя → Передняя». При неопределённом `facingMode` (десктоп/вебкамера без `label` и явных маркеров задней камеры) камера детерминированно трактуется как передняя (управляемая `mirrorFrontCamera`) со строгой синхронизацией `<video>`, `<canvas>` и `takeShot`.
9. **Память Галереи (`Blob` + `ObjectURL` + LRU):** кадры в `state.shots` хранятся как JPEG `Blob` + `ObjectURL` с ограничением ленты `GALLERY_MAX_SHOTS = 30` (самые старые вытесняются по LRU). При удалении кадра, вытеснении по LRU, полной очистке Галереи и выгрузке вкладки (`beforeunload`, `pagehide` без `persisted`) для `blob:`-URL гарантированно вызывается `URL.revokeObjectURL(...)` после отвязки от DOM. Скачивание JPG использует изолированный временный `ObjectURL`, чтобы не конфликтовать с отображением в ленте.
10. **Subject Lock в людных местах (`src/core/subjectLock.js`):** в `VIDEO`-режиме MediaPipe детектирует до `VIDEO_MAX_POSES = 3` человек; чистый DOM-free модуль `createSubjectLock` выбирает основного субъекта по площади bounding box, близости к центру и видимости торса (с каскадным fallback масштаба для крупного плана `closeup`), удерживает цель по IoU/дистанции центроидов/масштабу в сырых координатах до зеркалирования и при кратковременном перекрытии (`<= 1000 мс`) возвращает `null` без перескока на прохожего. Сброс лока выполняется при деактивации камеры, смене/выборе камеры и обрыве потока, но сохраняется при переключении поз в серии.
11. **Направляющие видоискателя, сенсор горизонта и экранная вспышка (`0.9b`):** маска формата кадра (`4:3`, `16:9`, `1:1`, скрыта при `full`) и сетка `3×3` (вписанная строго внутрь активного кропа `computeAspectCrop`) лежат под шапкой/доком и имеют `pointer-events: none` (не мешают Focus Mode и свайпам серий). Датчик горизонта (`orientationService.js`) учитывает `screen.orientation?.angle`, устойчив к вертикальному удержанию (`beta ≈ 90°`), использует циклическое EMA-сглаживание, гистерезис `0°` (`<= 1.5°` вход / `> 2.2°` выход, `#34D399` строго на `.is-level` + одиночный `Haptics.tick()`), безопасный iOS `requestPermission()` и тихий fallback на десктопе. Крупный отсчёт таймера (`3 · 2 · 1`) и экранная вспышка передней камеры (`needsScreenFlash`) гарантированно сбрасываются при отмене/`deactivate()`/`cleanup()`, а все направляющие скрываются поверх экрана «Нет доступа к камере».
12. **Cut-out сегментация и кэш для режима «Призрак» (`0.5b`):** живой `VIDEO`-детектор MediaPipe обязан работать с `outputSegmentationMasks: false` (без просадки FPS); сегментация статичных фото выполняется отдельным ленивым `IMAGE`-инстансом (`outputSegmentationMasks: true`, переиспользующим `FilesetResolver`) с обязательным `mask.close()` в `finally` и отсечением мусорных масок (`coverage < 2%`). Прозрачные вырезки (`Blob` `image/webp` с fallback `image/png`, `<= 960px`) кэшируются двухуровнево (`cutoutCacheService.js`: Memory LRU до 16 `ObjectURL` с `URL.revokeObjectURL()` + изолированная IndexedDB `pozy-cutout-cache-v1` с тихим fallback на memory-only), дедуплицируются через `inFlight` и инвалидируются при удалении/перезаписи позы и выгрузке вкладки. В `cameraPhotoOverlay.js` режим `ghost` мгновенно показывает мягкий `0.5a`-фоллбек и плавно переключается на `.is-ghost-cutout` с защитой от гонок (`requestToken`), анти-мерцанием и раздельным `onerror` для вырезки и исходного фото.
13. **Подгонка оверлея (`0.6a` — `Вид → Подгонка`):** эфемерное состояние `state.overlayTransform` (`{ offsetX, offsetY, scale: 0.6..1.5, flipX }`) не сохраняется в `localStorage` и сбрасывается при смене/очистке позы. Перетаскивание (1 палец) и pinch-to-zoom (2 пальца) активны строго при открытой вкладке `Подгонка` (без конфликта со свайпами серий и Focus Mode), ограничены формулой `computeDragOffsetBounds` (верх `11%`, низ `100%`, удержание `>= 40%` силуэта) и прогоняют re-clamp при изменении масштаба кнопками `−`/`+` или ползунком (0 тостов на всех действиях подгонки). `flipX` комбинируется с `mirrorRef` через XOR, выполняет анатомический L/R swap для инверсии подсказок `evaluatePose` и применяется синхронно ко всем 4 стилям без двойного `scaleX(-1)`, а `+offsetX` компенсирует зеркало `#overlay-canvas` так, чтобы жест вправо двигал все слои строго вправо.
14. **Обмен позой через `QR-поза` (`4.1`):** передаются только имя, кадрирование (`full`/`waist`/`closeup`), флаг зеркала и 33 квантизированные точки скелета (`x`, `y`, `visibility`) в компактном бинарном формате `v1.<base64url>` — строго без `imageDataUrl`/`photoUrl`. При старте приложения входящий URL-payload проходит жёсткую валидацию (префикс `v1.`, алфавит `base64url`, точная длина буфера, допустимые флаги/кадрирование, UTF-8 декодирование с обрезкой имени, clamp координат `[0..1]`). Политика очистки `#pose=` через `history.replaceState` строго разделена по исходу (см. `.agents/invariants.md`, Срез 3): **(а)** валидная поза и `saved.ok === true` → очистить `#pose=`, чтобы перезагрузка не создавала дубликаты; **(б)** валидная поза, но ошибка сохранения (`QuotaExceededError` / `!saved.ok`) → **не** удалять `#pose=`, чтобы пользователь не потерял источник импорта; **(в)** невалидная/битая ссылка → показать ошибку и очистить битый `#pose=`. Офлайн-генератор QR работает без CDN/внешних зависимостей (byte-mode, EC `L`/`M`, версии `1..18` с 18-битной Version Info и многогрупповым чередованием Reed-Solomon, `quietZone = 4`).
15. **Анатомический валидатор скелета (`AI-34`, `src/core/anatomyValidator.js`):** перед `evaluatePose` и отрисовкой оверлея в `cameraFrameProcessor.js` результат `subjectLock.select(...)` проходит DOM-free валидацию (`AnatomyValidationResult` / `AnatomyValidatorOptions` в `src/core/types.js`): маскируются «призрачные» звенья разорванных/низкодостоверных конечностей (на клоне без мутации входа), отсекаются неполные/неконечные массивы, нулевой масштаб, невозможные статические пропорции/углы (только по видимым костям, чтобы портрет и план по пояс без ног не браковались), а также межкадровые скачки длин костей, L/R перебросы и телепортация суставов. Память валидатора `O(1)` (без истории кадров); защита от вечной блокировки обеспечивается сбросом по `maxTemporalGapMs` (`600 мс`), явным `reset()` (при смене камеры/потере сессии) и восстановлением после серии устойчивых кадров (`recoveryStreak = 3`).
16. **Deep Evening Ambient Mist Loader (`0.10`, `src/ui/mistLoader.js`, `src/core/mistLoaderLogic.js`, `src/services/mistLoaderAudio.js`):** единый оверлей загрузки (`z-index: 62`) для живой камеры (подключение, повтор, переключение «Передняя» / «Задняя») и анализа пользовательского фото (`uploadPhoto`). Использует монотонный токен сессии `sessionId`: любой устаревший асинхронный исход игнорируется (`isCurrentToken`), а отказ камеры/разрешений (`!res.ok`, `res.aborted`), ошибка чтения фото, `mpStatus === "loading"`, быстрое переключение вкладки/экрана, `visibilitychange (hidden)`, `pagehide` и `beforeunload` вызывают `hideImmediate()` с мгновенной отменой всех `setTimeout` и `requestAnimationFrame` без фазы `ready` и звука. Во время показа системные тосты подавляются (`0` тостов на лоадер); звуки калимбы (`playMistAppearChime`/`playMistReadyChord`) воспроизводятся только при `audioFxEnabled` и уже активном `AudioContext.state === "running"` без вызовов `unlock()`/`resume()` до первого жеста пользователя.
17. **3D-анализ (`AI-02`) и детекция `Back-View` (`1.6`, `src/core/pose3dAnalyzer.js`):** по `poseWorldLandmarks` (ось Z в метрах относительно таза, пробрасывается через `WeakMap` из `mediapipeService.js` и опционально сохраняется в `PoseReference.worldLandmarks`) выявляются: разворот плеч/бёдер по глубине, вынос локтей/коленей по глубине (с фильтрацией по `framing`: локти скрыты на `closeup`, колени активны только на `full`) и сутулость / вынос головы вперёд (`straighten_posture`, работает даже без `refWorldLandmarks`). Детекция `Back-View` объединяет 2D-инверсию плеч/таза, низкую видимость лица и 3D-сигналы (инвариантно к зеркалу превью `mirrorCamera` и переключению «Передняя»/«Задняя» камера), автоматически перемаппирует экранные горизонтальные команды (`move_left↔move_right`, `turn_left↔turn_right`, `tilt_head_left↔tilt_head_right`), сохраняя анатомические команды конечностей, и защищена гистерезисом кадров (сброс при смене позы, сбросе камеры и потере/смене субъекта). В `voiceHintsCatalog.js` добавлены 13 коротких 3D-реплик на «ты» с приоритетом `5` (`almost`/`hold` перенесены на `6`), поэтому базовое попадание в 2D-контур (`1..4`) всегда имеет приоритет выше 3D-доводки (`5`), а 3D-подсказки полируют позу вместо общего «Почти». При отсутствии `worldLandmarks` (встроенные, старые и QR-позы или пропуск MediaPipe) 2D-оценка, `Back-View` по 2D и подсказки работают без ошибок.
18. **Авто-ядро Visibility Masking (`0.11`, `src/core/visibilityMasking.js`):** чистый DOM-free модуль по эталонным `refLandmarks` автоматически строит `VisibilityMask`: сустав активен, если `visibility >= 0.35` и `x, y` в `[0..1]` (точки MediaPipe за кадром, например бёдра/колени при `y > 1.0`, исключаются), а `framing` дополнительно исключает ноги (`waist`) или ноги, таз и руки (`closeup`). `poseEvaluator.evaluatePose` перенормирует веса только по активным сегментам (полный рост эквивалентен базовому расчёту, верх портрета при идеальном совпадении даёт `>= 90%`), `poseHints` не выдаёт подсказки и 3D-штраф (`AI-02`) по замаскированным частям тела, а `cameraFramePipeline` передаёт `effectiveFraming` в оценку и `pose3dAnalyzer` (инвариантно к зеркалу передней камеры и `mirrorRef`, так как маска считается по уже трансформированному эталону). При `< 2` активных сегментов или вырожденных/`NaN`/пустых входах `evaluatePose` возвращает `score: 0`, `hintId: "enter_frame"` без `NaN` и деления на `0`.
19. **Body-Ratio Retargeting (`AI-01`, `src/core/bodyRatioRetargeting.js`):** чистый DOM-free кинематический ретаргетер пропорций тела без правок UI и без мутации `refLandmarks`. В `cameraFramePipeline.js` вычисляет `VisibilityMask` до ретаргетинга, измеряет изотропные пропорции сегментов пользователя (`shoulders`, `hips`, `torso`, `headNeck`, `upperArm`, `forearm`, `thigh`, `shin`) с ограничением `[0.65..1.55]` и EMA-сглаживанием (`emaAlpha = 0.2`), строит `retargetedRefLandmarks` от корневого якоря (`hips` на полном/поясном кадре, `shoulders` на портрете/при скрытии таза) с сохранением углов костей эталона, инвариантен к `mirrorRef`/`mirrorCamera`, сбрасывается при смене `refId`/типа якоря/потере субъекта и безопасно откатывается к исходному `refLandmarks` на вырожденных или нулевых костях.
20. **Orientation Sweep + Shadow Boost (`AI-33`, `src/core/orientationSweepLogic.js`, `src/services/imagePreprocessService.js`):** ленивый fallback в `detectPoseOnImage` (`mediapipeService.js`) строго без новых UI-контролов. Если базовый `IMAGE`-каскад (`Lite -> Heavy -> Heavy Padded`) уже нашёл анатомически валидный скелет (`isPoseValidForStaticImage`), `Orientation Sweep` и `Shadow Boost` не вызываются (быстрый путь). При отсутствии валидного скелета на тёмных/контражурных или повёрнутых фото каскад проверяет: `0° + Shadow Boost` (LUT гамма-подъём теней с защитой светов, без `NaN`, с сохранением альфа-канала и зажимом RGB в `[0..255]`) -> повороты `90° / 270° / 180°` -> те же повороты с `Shadow Boost`; обратные преобразования `unrotateLandmarks` / `unrotateWorldLandmarks` строго возвращают координаты в `[0..1]` оригинала без потери `z` и `visibility`, `selectBestSweepCandidate` отдаёт приоритет валидному скелету с максимальным покрытием и `visibility`, все временные `<canvas>` освобождаются в `finally`, а при полном отсутствии человека возвращается `null`.
21. **Умный импорт, авто-кроп чёрных полей и автотегирование (`AI-35 + AI-03 + AI-37`, `src/core/imageBorderCropLogic.js`, `src/core/poseAutoTagger.js`):** строго движковое ядро без правок UI-макета. В `detectPoseOnImage` `prepareBorderCroppedSource` на уменьшенной пробе (`<= 160px`, с освобождением `<canvas>` в `finally` и безопасным fallback на tainted/малых/полностью чёрных кадрах) выявляет letterbox/pillarbox-поля, обрезает только при наличии значимой рамки (`>= 4%`) и возвращает найденные `landmarks` в `[0..1]` оригинала через `remapCroppedLandmarks`. `autoTagPose` определяет `framing` (`full`/`waist`/`closeup`, теги `full`/`waist`/`portrait`), `stance` (`standing`/`sitting`) и `viewAngle` (`front`/`profile`/`back`), автоматически заполняя крупность плана и `photoPosition` при импорте/калибровке без перезаписи ручных настроек. `adaptLandmarksToAspect` изотропно адаптирует нестандартные пропорции (`16:9`, `1:1` -> `9:16`) без растяжения скелета и без зажима обрезанных периферийных точек, чтобы `VisibilityMask` (`0.11`) корректно исключал их в `cameraFramePipeline.js`, а `computeTargetPointsPx` защищал широкий оверлей от выхода за экран.
22. **Пре-ротация кадра VIDEO (`2.6`, `src/core/videoPreRotateLogic.js`, `src/services/videoPreRotateService.js`):** строго движковое ядро без новых UI-контролов для компенсации сильного наклона/горизонтальной ориентации смартфона в портретно-заблокированном PWA. По данным `orientationService` выбирается дискретный угол `0° | 90° | 180° | 270°` с гистерезисом (`DEFAULT_PREROTATE_HYSTERESIS_DEG = 10°`, защита от дребезга на границах `±45°`/`±135°`, учёт `invertRoll` для передней камеры и безопасный fallback `0°` при `null`/`NaN`/отказе сенсора). При `angle === 0°` действует быстрый путь с нулевым оверхедом: offscreen `<canvas>` не создаётся и не рисуется, исходный `video` подаётся напрямую в `detectPosesOnVideo`, а `unrotateVideoPoses` возвращает исходные ссылки без аллокаций. При `angle !== 0°` используется один переиспользуемый offscreen `<canvas>`, а найденные `poses` (`numPoses = 3`) и `worldLandmarks` пересчитываются обратно в `[0..1]` исходного потока до `Subject Lock`, `anatomyValidator` и `mirrorFrontCamera`. При `dispose()` / `resetForSession()` слушатель ориентации останавливается, а размеры canvas обнуляются (`0×0`).
23. **Локальный контроль освещённости, контрового света, клиппинга лица и контраста «фигура — фон» (`2.1 + AI-08`, `src/core/frameLightAnalyzer.js`, `src/services/frameLightSamplerService.js`):** строго движковое ядро без новых UI-контролов и правок макета. `createFrameLightSamplerService` сэмплирует видеопоток на едином лениво выделяемом мини-canvas `64×64` (`willReadFrequently: true`) с жёстким троттлингом (`DEFAULT_LIGHT_SAMPLE_INTERVAL_MS = 450` мс), возвращая кэш без `getImageData` внутри окна и обнуляя `width = 0; height = 0` в `dispose()`. Чистый DOM-free модуль `analyzeFrameLight` за один проход `O(W×H)` оценивает общую яркость (`too_dark` / `too_bright`), контровой свет (`backlight`), долю выбитых пикселей `>= 245` в bbox лица (`face_clipping`, `AI-08`) и контраст торса с фоном (`low_contrast`, `AI-08`). При отсутствии `userLandmarks` или скрытом лице оценивается только общая яркость без `NaN` и без ложного клиппинга; на вырожденных буферах возвращается `INVALID_LIGHT_RESULT`. Гистерезис (`enterSamples = 2`, `exitSamples = 2`, сброс при паузе `> 3000 мс`) предотвращает мигание подсказок, а `resolveEffectiveFrameHint` в `cameraFrameProcessor.js` гарантирует, что критичные ошибки позы (приоритеты `1..5`), состояние `free` и период `cooldownMs > 0` никогда не перебиваются световыми подсказками.
24. **Гейт «Чистый фон / Нет прохожих» (`AI-25`, `src/core/photobomberGateLogic.js`):** строго движковое ядро поверх `Subject Lock` и `VIDEO` (`numPoses = 3`) без новых UI-контролов и правок макета. Оценивает посторонние фигуры в кадре, отсекая слабые/мелкие ложные срабатывания (`minVisibleJoints = 5`, `minMeanVisibility = 0.45`, `minBoxArea = 0.012`, `minBoxHeight = 0.12`). Активируется только при готовности автозатвора (`autoEnabled && score >= threshold`), никогда не блокирует ручной спуск и таймер, удерживает стабильный `hintId: "photobomber_wait"` («Подожди, сзади идут») без мигания (`exitGraceMs = 200 мс`) и имеет жёсткий таймаут уступки (`yieldTimeoutMs = 2800 мс`), после которого автоматически отпускает автозатвор, чтобы съёмка не зависала в людных местах.
25. **Ленивый Face Landmarker и контроль мимики по 52 blendshapes (`2.3 + AI-11`, `src/core/faceExpressionAnalyzer.js`, `src/services/faceLandmarkerService.js`):** строго движковое ядро без новых UI-контролов и правок макета. Сервис `createFaceLandmarkerService` переиспользует `FilesetResolver` (`@mediapipe/tasks-vision@0.10.14`), настроен в режиме `VIDEO` (`outputFaceBlendshapes: true`, `numFaces: 1`, GPU -> CPU fallback) и инициализируется лениво только при первом достижении порога `score >= 85%` без блокировок (никогда на старте или при `score < 85%`). Инференс в `cameraFrameProcessor.js` жёстко троттлится (`FACE_INFERENCE_INTERVAL_MS = 180 мс`). DOM-free анализатор с гистерезисом (`enterSamples = 2`, `exitSamples = 2`) выявляет нахмуренность (`face_relax_brows`), зажатость губ/челюсти (`face_relax_jaw`), закрытые оба глаза (`face_open_eyes`) и нехватку улыбки только при улыбающемся референсе (`face_soft_smile`); на нейтральном кадре без референса или при серьёзном/драматичном референсе (`refMood` / `refBlendshapes`) мимические подсказки подавляются (`null`). Пустые/`NaN` `blendshapes` и ошибки/недоступность модели обрабатываются безопасным fallback без исключений, ошибки позы (`priority <= 5`), `photobomber_wait` и свет `2.1 + AI-08` не перебиваются, а `dispose()` вызывает `.close()` инстанса, отменяет гонки инициализации и сбрасывает статус в `"idle"`.
26. **Гейт «Анти-моргание и анти-смаз» (`AI-04`, `src/core/blinkBlurGateLogic.js`, `src/services/shutterQualityGateService.js`):** финальный движковый гейт волны v1.3 строго без новых UI-контролов и правок макета. Активируется **только** при `score >= max(85%, threshold)` и **только** для автозатвора (ручной спуск и таймер не блокирует). Сервис лениво выделяет один переиспользуемый мини-canvas `96×96` (0 аллокаций и 0 `getImageData` при `score < 85%` или в ручном режиме), троттлит расчёт резкости (`130 мс`), считает дисперсию 4-соседнего Лапласиана по luma с опциональным фокусом на ROI лица/торса и проверяет `eyeBlinkLeft` / `eyeBlinkRight` из готового результата `FaceLandmarker` (`2.3`) без повторных вызовов ML-модели. При отсутствии данных лица (`Back-View` / модель не загружена) моргание пропускается без блокировки и без `NaN`; при вырожденных буферах резкость безопасно пропускается. При смазе показывается `shutter_hold_still` («Не двигайся, снимаю»), при длительном закрытии глаз (`>= 350 мс`) — `face_open_eyes` («Открой глаза»), при открытии глаз или восстановлении резкости автозатвор отпускается немедленно, а при непрерывной блокировке `>= 1800 мс` гейт уступает (`yielded: true`), не допуская зависания съёмки в темноте или на слабой камере. В `dispose()` размеры мини-canvas обнуляются (`0×0`).
27. **Вспышка задней камеры (`torch`), экранный fallback и диагностика (`src/services/cameraFlashService.js`):** при съёмке в `cameraShotCapture.js` режим `"off"` не запускает вспышку и задержку; `"auto"` оценивает темноту кадра по `lightSampler` (`2.1`, `< 46` luma) с fallback-замером `16×16` `<canvas>` (очищается `0×0` в `finally`). На задней камере (`facingMode !== "user"`) при `capabilities.torch === true` включается `{ advanced: [{ torch: true }] }`, выдерживается пауза `FLASH_STABILIZE_DELAY_MS = 180` мс на подстройку автоэкспозиции, выполняется захват кадра и в `finally` гарантированно вызывается `turnOffTorchSafe(track, true)` (`torch: false` даже при ошибке захвата, с защитой от остановленного трека `readyState === "ended"`). На передней камере (`user`), при `capabilities.torch !== true` (iOS Safari / десктоп / вспомогательный модуль) или при отклонении `applyConstraints` (`OverconstrainedError` / `NotSupportedError`) выполняется мягкий fallback на программную экранную вспышку (`setScreenFlash(true)` -> `180` мс -> захват -> `setScreenFlash(false)` в `finally`). На многокамерных Android `resolveNextCameraTarget` приоритизирует основной задний модуль (`camera2 0` / `main`) перед `ultra-wide`/`macro`/`depth`/`tele`, а Диагностика (`0.17b`) включает `torchSupported`, `facingMode` («Передняя»/«Задняя»), `lastFlashMode` и `lastFlashMethod`.
28. **Режимы трекинга референса `trackingMode: "skeleton" | "silhouette" | "face"` (`0.13` + `AI-40`, `src/core/trackingModeLogic.js`):** поле `PoseReference.trackingMode` (и `CapturedShot.trackingMode`) имеет lossless-дефолт `"skeleton"` для всех legacy-записей `localStorage`, пресетов, `myPacks`, JSON-импорта и `QR-поза v1` (QR-кодек отклоняет `silhouette`/`face`-позы без скелета). На входе выбора фото действует строгий белый список MIME (`image/jpeg`, `image/png`, `image/webp`) с явным отказом `image/svg+xml` и `.svg`/`.svgz` (до `URL.createObjectURL`, 0 тостов). В Калибровке доступны **3 вкладки `Скелет | Силуэт | Портрет`** (третья добавлена в `[AI-40]`, см. Edge Case #34; при свежем импорте с `autoDetected === false` и без лица срабатывает Empty-state `noHumanDetected` из Корзины 2); сохранение в `Силуэт` разрешено даже при `< 2` активных сегментах и синхронизирует `overlayStyle: "ghost"` + `overlayOpacity`. В слое «Призрак» и режиме «Силуэт» Калибровка и Камера используют растровый силуэт из `cutoutCacheService.js` / `cutoutIdbStore.js` (готовый вырез рисуется с `computeGhostLayerAlpha(op, 1)` без двойного ослабления и без live CSS `blur` поверх `<video>`, органический fallback — с `GHOST_PEAK_ALPHA = 0.54`, Zero-CLS высота нижней панели `88px`, 0 `#34D399`). В Камере при `trackingMode === "silhouette"` пропускаются `detectPosesOnVideo`, скелетный скоринг, `#hud-pill`/«Встань в кадр», парктроник, голос и автозатвор; в доке `Вид → Стиль` отключаются `Скелет`/`Контур`, в `Режим съёмки` скрывается `Авто`. В Галерее снимок по `silhouette`-позе получает статус `"silhouette"` (доступно сравнение с эталоном `PiP`/`50/50`, без X-Ray и без ложного `0%` / «Поза не распознана»).
29. **Pre-Crop одной позы и защита загрузки фото (`0.12` + Корзина 2, `src/core/preCropLogic.js`, `src/services/imageFileService.js`, `src/ui/preCropOverlay.js`):** на входе загрузки проверяются MIME (`jpeg`/`png`/`webp`, отказ SVG), размер файла `<= 20 МБ` (`typeof file.size === "number"`) до `URL.createObjectURL`, таймаут декодирования `10000 мс` и защита от декомпрессионных бомб `naturalWidth * naturalHeight <= 24_000_000` до выделения `<canvas>`; во всех временных `<canvas>` (`loadImageFile`, `captureVideoFrame`, рендер кропа) обнуляется `width = 0; height = 0` в `finally`, а `toDataURL` обёрнут в `try/catch`. Перед детекцией открывается полноэкранный darkroom Pre-Crop одной позы (`z-index: 54`, 4 опаловых уголка, pan внутри рамки, чипы `Свободно | 3:4 | 4:3 | 1:1`, строка Пози; `< 96px` кроп блокируется встроенным предупреждением; *исторический UI-сплиттер коллажей `AI-35` удалён в Корзине 2*). После кропа запускается честный каскад `Pose (anatomyValid) → Face → no_human_detected` (`importPoseCascadeService.js`) с переходом в Калибровку; для пачки `2..4` расшаренных фото (Share Target) выполняется последовательный анализ с проверкой токена отмены после каждого `await` и атомарным сохранением `saveImportedPoseBatch`.
30. **Clipboard `paste`, Web Share Target и лимиты JSON-импорта (`0.15`, `src/core/shareTargetLogic.js`, `src/services/shareTargetService.js`, `sw.js`, `manifest.webmanifest`, `src/ui/shareTargetSheetView.js`):** в открытой шторке загрузки фото тихо принимается событие `paste` с гарантированным снятием слушателя в `bottomSheet.registerCleanup` (`close()`, начало `open()`, `destroy()`). Маршрут PWA `share_target` (`POST ./?share-target=1`, строгий `accept` без SVG) перехватывается в `sw.js` в отдельный кэш `posematch-share-target-v1` (без затрагивания `posematch-shell-v4`) и перенаправляет `303` через `new URL(..., self.registration.scope).href` с явным `share-error=mime|size|quota|empty` при отказе; клиент забирает и очищает кэш, снимая query через `replaceState`. Импорт JSON ограничен `<= 5 МБ` UTF-8 (проверка до `FileReader.readAsText` и по `TextEncoder`) и `<= 200` поз; `onImportPosesJson` возвращает `ImportPosesJsonResult` (совместимо с `boolean` в legacy-тестах) и при `quotaExceeded: true` показывает карточку «Мало места для новых поз» с переходом «Открыть «Мои»».
31. **Усиление статичного `IMAGE`-пайплайна (`BUG-69 + AI-44 + AI-43`, `src/core/orientationSweepLogic.js`, `src/core/flipTtaLogic.js`, `src/services/imagePreprocessService.js`, `src/services/mediapipeImageService.js`):** на статичном импорте однократная проба `<= 160px` до авто-кропа проверяет `alpha < 250` и при наличии прозрачности композитирует фото на `#9E9E9E` (с `0×0` в `finally`). Анти-комок `BUG-69` (aspect-aware `bbox < 20%` со схлопнутыми сегментами или микро-комок `< 12%`) не даёт `0°` ложно пропустить поворотный каскад; выбор ориентации строится по `visibility × bboxQuality × AI-34`. Flip TTA (`AI-43`) выполняется строго на ветке `Heavy` статичного `IMAGE` (никогда в `VIDEO`; `getImageSlotLandmarker("heavy")` грузится вне `mediapipeOpQueue.enqueueOp`, внутрь очереди ставятся только синхронные WASM `detect` и блок `Lite`), разворачивая `x -> 1 - x` с перестановкой `LR_SWAP_PAIRS` и объединяя суставы по весу `visibility` с проверкой `AI-34`.
32. **Авто-раздвижка комков и 1-Tap `Л ↔ П` в Калибровке (`AI-45`, `src/core/calibrationUnclumpLogic.js`, `src/ui/screens/calibration*.js`):** DOM-free авто-раздвижка запускается однократно строго при свежем импорте (`source === "upload" && autoDetected === true && trackingMode === "skeleton"`), кладёт до-раздвижки снимок в `historyStack`, проигрывает `playUnclumpSpark(false)` (строго при `audioFxEnabled && ctx?.state === "running"`) и показывает встроенную тихую пилюлю `.calib-unclump-pill` (`.pozy-squircle--chip` + `×`, `0` `.app-toast`, взаимоисключение с `#calib-status-chip`). Кнопка `Л ↔ П` в 4-кнопочном тулбаре (`.calib-dock--4`) меняет парные индексы `LR_SWAP_PAIRS` без зеркалирования фото и без перезаписи `autoLandmarks`, перебрасывает цвета ветвей `--coat-c1`/`--coat-c2` и плечевые бейджи `Л`/`П` (скрытые в лупе) и полностью откатывается по `Отменить` / `Сброс`.
33. **Стоковые позы Heavy, `qa:presets` и геометрия оверлея Камеры (`BUG-70` + `IDEAS-V13`, `src/core/stockPhotoCatalog.js`, `src/core/packPhotoCalibrations.js`, `src/core/presetAuditLogic.js`, `src/core/overlayGeometryLogic.js`):** все `124` стоковые позы (`6` пресетов `presetData.js` + `115` поз в `26` паках `ideaPacksCatalogA..D.js` + `DEMO_REFERENCE_POSES`) питаются каноническими Heavy+FlipTTA-координатами и точными натуральными `aspect` из `121` `.webp` (`6` пресетов + `26` обложек `pack-*.webp` + `89` внутренних `assets/packs/<slug>/*.webp`, включая `11` портретных `faceData` для `trackingMode: "face"` и честный `visibility: 0` для скрытых частей тела). `npm run qa:presets` проверяет весь фонд и генерирует постраничные Contact Sheets `presets-sheet-01..05.png`. При отрисовке оверлеев Камеры (`mapLandmarksToContainRect`) используется порог видимости `OVERLAY_JOINT_VISIBILITY_THRESHOLD = 0.5` поверх базового порога редактирования `JOINT_VISIBILITY_THRESHOLD = 0.35`, обеспечивая точное совпадение `contain`-бокса слоёв «Скелет / Контур / Призрак» со слоем «Фото».
34. **Face-Only портретный режим (`AI-40`, `trackingMode: "face"`, `src/core/facePoseLogic.js`, `src/core/facePoseEvaluator.js`, `src/services/faceImageService.js`, `src/ui/portraitGuideRenderer.js`):** расширяет `TrackingMode` до `"skeleton" | "silhouette" | "face"` с lossless-дефолтом `"skeleton"` и хранением компактного `FaceReferencePose` (~220B JSON, без 478 сырых точек в `localStorage`). Инвариант `BUG-68`: при `trackingMode === "face"` даже в профиле `"basic"` запускается ровно 1 нейросеть (`FaceLandmarker` вместо `PoseLandmarker`, `0` вызовов `detectPosesOnVideo`, `0` `getImageData` в `rAF`); `FaceLandmarker` и `PoseLandmarker` сериализуют `setOptions`, статический `IMAGE.detect` и закрытие при занятой очереди через общую `mediapipeOpQueue.js` (`createFromOptions` выполняется вне очереди, `dispose()` синхронен при свободной очереди). Статический анализ лица в Калибровке использует ленивый `IMAGE` `FaceLandmarker` с `#9E9E9E` альфа-подложкой и `0×0` в `finally`; 3-я вкладка `Портрет` сохраняет Zero-CLS высоту нижней панели `88px` (`Овал | Оси`, `0` `#34D399`), а QR v1 отклоняет `face`-позы.
35. **Rear-Lens Gaze Lock (`AI-29`, `src/core/gazeLockAnalyzer.js`):** активен строго на задней камере (`facingMode === "environment"`) в профиле `"advanced"` (переиспользует единственный throttled вызов `FaceLandmarker`) либо при `trackingMode === "face"` в любом профиле (переиспользует `preDetectedFace` без дубля WASM). Dual-signal анализ (`FaceBlendshapeCategory[]` `eyeLook*` + iris `468..477` с отсевом моргания `>= 0.55` и профиля `|yaw| > 25°`), гистерезис 3/2 и анти-спам `6500 мс` выдают только мягкую голосовую подсказку (`gaze_look_lens`), никогда не блокируя автозатвор (блокирует только `AI-04`).
36. **Целевой ракурс и наклон камеры (`2.7`, `src/core/pitchGuidanceLogic.js`, `src/services/orientationService.js`, `src/ui/screens/cameraPitchGauge.js`):** `PoseReference.targetPitchDeg` (`null` по умолчанию, пресеты `-15° / 0° / +15°`, диапазон `[-45..45]`). Вращательно-инвариантный `computeCameraPitchDeg(beta, gamma) = asin(clamp(cos(beta)*cos(gamma), -1, 1))` с инверсией знака на передней камере; шкала `.cam-pitch-gauge` (`z-index: 12`, справа, без пересечения с `.cam-horizon`), `#34D399` строго в `.is-locked` (`±3°` вход / `±4.2°` выход) с `playPitchLockPing` (`180ms` debounce). На iOS `DeviceOrientationEvent.requestPermission()` для `targetPitchDeg` вызывается строго по клику на стеклянной пилюле `.cam-pitch-perm-wrap` с post-await проверкой `isMounted && !cleanedUp`.
37. **Умная серийная съёмка (`2.2`, `src/core/burstPostScoreLogic.js`, `src/services/burstSharpnessService.js`, `src/core/galleryBurstLogic.js`):** последовательный отменяемый `async`-цикл поверх `await capture()` (`0` параллельных `takeShot`), синхронный разовый Лапласиан `96×96` вне `rAF` (`0×0` в `finally`, работает в `basic` и `advanced` и в портрете `AI-40`) + `extractBlinkMetrics` + точность позы/лица. Победитель отмечается `isBurstBest: true` (`burstIndex` 1-based `1..burstCount`) через `annotateBurstGroup` без автоудаления дублей (`0` `.app-toast` в Камере, `.cam-burst-pill` + 3-сегментное кольцо без `#34D399`). В Галерее `.gal-burst-group` объединяет 2–3 выживших дубля, переизбирает победителя при удалении и схлопывается в `Одиночный кадр` при `<= 1` выжившем.
38. **Плейлисты поз и «Якорь точки» (`3.1 + AI-24`, `src/core/playlistSessionLogic.js`, `src/core/spotAnchorLogic.js`, `src/ui/screens/cameraSpotAnchor.js`):** расширенная капсула `.cam-playlist-pill` (`height: 42px`, штрихи прогресса без `#34D399`, `2 из 5 Название` без `·`), отменяемый автопереход через `1400 мс` после удачного кадра/серии (пропускается при `allFailed` серии) и финал `Вся подборка готова` + `В галерею`. Метка «Стой здесь» (`z-index: 9`) видна строго в активном плейлисте на ростовых позах (`framing === "full" && trackingMode !== "face"`), привязывается к середине щиколоток `27/28` (с зеркалированием и fallback `{0.5, 0.68}`, `maxY = 0.69` строго выше дока и плейлиста), перетаскивается через `pointerCapture` на `anchorEl` (не добавляя слушателей на `viewportBox`), сохраняется между ростовыми позами и подсвечивает уход в `--warn-amber` (`0` `#34D399`).
39. **Разбор «Почему не 100%?» поверх X-Ray (`2.10`, `src/core/shotBreakdownLogic.js`, `src/ui/screens/galleryXrayView.js`):** детерминированный (`0` МБ, без LLM) снэпшот топ 1–2 причин потери точности в момент снимка (`CapturedShot.breakdown`, `version: 1`, словарные ключи RU/EN под `[4.5]`). Считается по сырым (pre-flip) `userLandmarks`, с однократным перебросом `jointIndex` по `LR_SWAP_PAIRS` при `cameraMirrored === true` для точного совпадения тёплого ореола `--coat-c2` (`0` `#34D399`) на фото. Строго скрыт при `score >= 96%` (`97% Отлично`), на нераспознанных/свободных/силуэтных и старых legacy-снимках без `breakdown`; тап по строке причины и `×` обновляют SVG/карточку in-place без перемонтажа `<img>` и без повторного запуска скан-линии. Для портретных снимков (`trackingMode: "face"`, `userLandmarks: null`) X-Ray не подставляет скелет тела (`xrayLandmarks: null`) и показывает пилюлю + карточку портретных причин.
40. **Редизайн «Идей», 17 живых пилюль Пози, «Подкинь идею» и ленивый кэш `posematch-packs-v1` (`IDEAS-V13`, Часть 1):**
    - Витрина использует 6 фильтров (`all | signature | home | street | portrait | duo`; legacy `couple` учитывается в `duo`), 3 полки (`signature`, `home`, `duo`) с **автоскрытием пустых без заглушек**, `0 ·` (`U+00B7`), `0 #34D399`, `0` `@handles` / `priceRub` («Оплата скоро»).
    - В Части 1 все 12 стоковых паков (24 `.webp`, 48 поз) имеют `tier: "base"` — полка `★ Золотой стандарт` скрыта, Hero показывает `Выбор Pozy` без ложного `★ Signature`, `ideaPack` рисует симметричную `2×2` сетку (сетка `2+3` включается автоматически для 5 поз в Части 2).
    - 17 интерактивных пилюль Пози (4 группы по `UI_SPEC.md` §2.2, `13` ID `showOnCard: true`: `12` с `Да` в §2.1 + `home` вне полки «Дома») переключают `.pozy-director-strip` на `coachRu`/`coachEn` и подмигивание `wink` (`680ms`), `acrobatics` всегда сохраняется в срезе из 4 чипов и включает `.pozy-warmup-note` (`--warn-amber`).
    - `state.ideaSetIds` — эфемерный сессионный список поз «Мой сет» (не пишется в `localStorage`, не создаёт записи в `myPacks`); история свайпов `ideaSurprise` (`<= 20`) хранит `didAddToSet`, чтобы `Undo` не удалял позу, добавленную ранее. `handleShootSinglePose` вызывает `setActiveReference(pose)` (без `.cam-playlist-pill`), `handleShootIdeaSet` вызывает `startPoseQueue(poseIds, 0)`, а переход `navigateTo("camera")` пропускается при `currentScreen === "camera"`.
    - `PACKS_CACHE_NAME = "posematch-packs-v1"` входит в `ACTIVE_CACHE_NAMES` (`SHELL_CACHE_NAME` = `"posematch-shell-v4"`). Same-origin GET к `./assets/packs/<packId>/<file>.webp|png|jpg|jpeg` (вкл. подпуть GitHub Pages) обслуживается `cache-first` в `sw.js` и **не** попадает в `PRECACHE_URLS`; сырая `url` проверяется до `new URL()` (traversal/`%2e`/`%2f`/`%5c`/`%25`/`.svg` получают `bypass`), а `caches.open`/`match`/`clone`/`put` обёрнуты в `try/catch` (при офлайн-промахе промис отклоняется для силуэт-фолбэка в UI).
41. **Компактный приветственный онбординг `9 → 4`, Слой 2 и добровольный тур (`[WELCOME-V13-COMPACT]`, `src/core/welcomeLogic.js`, `src/services/welcomeStorageService.js`, `src/ui/welcome*.js`, `src/ui/appWelcomeWiring.js`):**
    - Контракты данных: `WELCOME_SEEN_KEY = "pozy_welcome_seen_v1"`, `WELCOME_AUDIO_LOCK_TOLERANCE_DEG = 14`, `COACH_HINT_KEYS` (`posePills`, `surpriseSwipe`, `galleryXray`, `cameraSoloTips: "pozy_hint_camera_solo_v1"`), `WELCOME_STEP_IDS` (`v13-welcome-step1..4`), `WELCOME_TOUR_STEP_IDS` (`v13-tour-tips`, `v13-tour-audio`, `v13-tour-xray`), `WelcomeOpenMode = "firstRun" | "replay" | "tour"`, `resolveWelcomeStepIndex(stepId, mode)`, `getNextWelcomeStep(stepId, delta, mode)`, `WelcomeExitAction = "surprise" | "ideas" | "upload" | "camera" | "skip" | "closeReplay"`, `WelcomeSettingsSnapshot`, `WelcomeSettingsPatch`, `WelcomeStep5FrameTransform`, `WelcomeOverlayController`.
    - Холодный старт и навигация: до первого `syncUI(getState())` проверяется `hasStartupDeepLink(window.location)` (вкл. `#pose=`, `?pose=`, `#idea=`, `?share-target=1`, `?share-error=`). При `shouldAutoShowWelcome(...)` вызываются `mistLoader?.hideImmediate()`, `welcomeOverlay.open({ mode: "firstRun" })` и `inert`/`aria-hidden` на фоновых экранах и таб-баре (`0` вызовов `getUserMedia` до выхода `"camera"`). В `welcomeOverlay.js` сохраняются все 3 режима (`firstRun`, `replay`, `tour`), единая кнопка `#wb-top-back` (`>= 44×44px`) скрыта на индексе `0` и видима на шагах `1..N-1`.
    - Маршруты выхода и добровольный тур из Настроек (`mode: "tour"`): `"surprise"` вызывает `navigateTo("ideas")` до `bottomSheet?.open("ideaSurprise")`; `"upload"` — `navigateTo("hub")` до `bottomSheet?.open("uploadPhoto")`; `"camera"` активирует камеру напрямую; `"closeReplay"`/`"skip"` в `"replay"` и `"tour"` возвращают `{ targetScreen: null, openSheet: null, activateCamera: false, persistSeen: false }` и восстанавливают `settingsView.setActive(true)`. При входе на `v13-tour-audio` сохраняется `isSpeechPaused()` (однократно при переходе `null -> boolean`) и временно снимается пауза речи, а в `pauseTransient()`/`close()`/`destroy()` выполняется `cancelSpeech()` и восстанавливается исходное состояние `setSpeechPaused(...)`. Во всех `src/ui/welcome*.js` строго `0` прямых упоминаний `window.speechSynthesis` / `SpeechSynthesisUtterance` — вся речь идёт через единый `src/services/audioVoiceService.js`.
    - Живые настройки Шага 3 и священный `#34D399`: выбор оттенка/отклика/затвора на Шаге 3 (`data-style-coat`, `data-style-profile`, `data-style-shutter`, `#wb-style-err` `role="alert"`) персистится в `AppSettings` с откатом при `QuotaExceededError`. `#34D399` разрешён строго внутри `.is-locked` на `v13-welcome-step2` (`>= 85%`) и `v13-tour-audio` (`4/4`) в `styles/welcomeTrainers.css` (риска `85%` и шкала вне `.is-locked` — нейтральные); `0` `#34D399` и `0` `✦` на шагах `1, 3, 4`, `step2-aim`, `step2-silhouette`, `replay` и в Слое 2 (`cameraSoloTips`).
42. **Волна 1 полишинга `v1.3` — надёжность, честный «Силуэт» и чистка витрины (`[AUDIT-POLISH-V13 / Волна 1]`):**
    - **Галерея / X-Ray `contain` (`src/core/galleryXrayGeometryLogic.js`, `styles/galleryStage.css`):** полный кадр `object-fit: contain` и `<svg preserveAspectRatio="xMidYMid meet">` с расчётом `viewBox` (`resolveXrayViewBoxSize`) и маппингом координат (`mapNormalizedPointToXray`) под реальный аспект фото в full-stage и `50/50 Split`, чтобы сустав `#11` на `4:3` всегда оставался в видимой зоне.
    - **Таймаут загрузки моделей и отмена импорта (`src/services/mediapipeLoadTimeout.js`, `src/ui/mistLoaderDom.js`):** единый бюджет `HEAVY_MODEL_LOAD_TIMEOUT_MS = 7000` / `FACE_MODEL_LOAD_TIMEOUT_MS = 7000` мс на попытку инициализации (WASM Fileset + `GPU`/`CPU` суммарно), per-attempt `gen`/`timedOut`, WASM-безопасное закрытие опоздавших инстансов (`closeLandmarkerSafe` через `isBusy`/`enqueueOp`) и кнопка `Отмена` (`>= 44px`, поддержка `Escape`) в `MistLoader` (`mode: "photo"`, `MistLoaderStartOptions.onCancel`). При таймауте Heavy `runImportPoseCascade` (после `checkStale()`) не залипает в `mp_loading` и не запускает повторный таймаут Face, а переводит черновик в `no_human_detected` / `Силуэт`.
    - **Отложенное удаление с Undo и ряд `44px` (`src/ui/screens/galleryDeleteUndo.js`, `src/state/shotActions.js`, `src/ui/toastController.js`):** `detachShotForUndo` / `restoreDetachedShot` (идемпотентно, LRU `<= 30`), отложенный `URL.revokeObjectURL` на `4500 мс` с интерактивным тостом `Кадр удалён` + кнопка `Отменить` (`.app-toast.is-show.is-interactive`), немедленная финализация при `onToast === false`, удалении другого кадра, `cleanup()` или `pagehide`, сохранность Undo-буфера при удалении последнего кадра (`shots.length === 0`), высота кнопок `Переснять | Скачать | Удалить` = `44px`.
    - **Честный «Силуэт» (`58/115` поз, `src/core/trackingModeLogic.js`, `#cam-silhouette-pill`):** явная маркировка `Голос и авто` vs `Силуэт, 5с` (`0` `\u00B7`, `0` `#34D399`) на карточках, шторках и в Камере (кликабельная янтарная плашка `Силуэт: без авто, таймер 5с` с 1-тап шёпотом Пози и быстрым действием `Таймер 5с`); Шаг 7 аудио-игры онбординга (`WELCOME_AUDIO_POSE`) использует скелетную позу `./assets/images/pack-s12-chair.webp` (`trackingMode: "skeleton"`).
    - **Таб-бар и чистка витрины «Поз» / «Идей»:** постоянная подпись под Пози (`Камера` в покое `--ink-2`, `Снять` при заряженной позе `--ink`), искры `✦` на кнопке «Подкинь идею», скрам `.tab-bottom-scrim` высотой `calc(92px + var(--safe-bottom))` (`0.74/0.96`), широкая горизонтальная карточка `.my-pack-stack--single` при `1` личной подборке, `buildIdeasShelves()` с `previewPacks` (`8` курированных хитов без дублей) и полным `packs` (`25` для подэкрана), `getAllCollectionPacks` = `26` (чётная сетка `13×2`, заголовок === подвал), `0` дефолтных лайков на `6` стоковых пресетах (`presetData.js`), единый словарь `Позы / Подборки`.
43. **Волна 3 полишинга `v1.3` — экраны 01–10, анатомия овала, порог `85%`, 1-клик `50/50` и прямые ссылки `#idea=` (`[AUDIT-POLISH-V13 / Волна 3]`):**
    - **Анатомический овал головы и единый порог `85%` (`src/core/overlayGeometryLogic.js`, `src/core/constants.js`):** DOM-free `computeAnatomicalHeadOval(pts, unit)` смещает центр овала вверх от носа по оси шеи `neckMid -> nose` (без изменения `pts[0]` для скелета), рассчитывает `rotation = Math.atan2(ux, -uy)` с вертикальным fallback без плеч / при короткой шее и возвращает `null` на невалидных входах (`0` `NaN`). Дефолтные пороги автозатвора и оценки (`DEFAULT_SETTINGS.threshold`, `autoThreshold`, аргументы по умолчанию в `poseEvaluator`/`poseHints`/`facePoseEvaluator`/`cameraHudLogic`/`audioFx`/UI) унифицированы на `85%` без автомиграции сохранённых значений `localStorage`; риска `#hud-tick` получает увеличенный вылет (`r2 - r1 >= 5.2`) и контрастную подложку; `FRAMING_LABELS.closeup = "Портрет"`; `FT-07` — постоянная подпись `"Снять"` на центральной кнопке таб-бара.
    - **Галерея `50/50`, порядок серий и Web Share (`src/core/galleryBurstLogic.js`, `src/core/galleryLogic.js`, `src/core/galleryV2Logic.js`, `src/ui/screens/gallery*.js`):** `nextCompareMode` переключает `off <-> split` в 1 клик (без промежуточного PiP); скраббер `.gal-split-scrubber` вынесен под сцену (с поддержкой клавиатуры и сбросом в центр). `flattenGalleryStripShots(shots)` синхронизирует шапку `N / M`, свайпы и выбор визуально следующего соседа `B2 -> B3` при удалении **без** изменения исходного порядка хранения `state.shots` (для Undo и LRU `30`). На `detected` кадре отображается ровно `1` видимый `%` (`#gal-meta-score`, сняты `.gal-thumb-score` и `#gal-xray-pill`); на `silhouette` проценты скрыты; в `.gal-meta-subrow` подпись «Дубль N из 3» (`#gal-meta-details`) всегда на фиксированной первой позиции; Empty State честно сообщает о временном хранении в памяти сессии; `shareGalleryShot` поддерживает `navigator.share` с тихим `AbortError`, fallback на скачивание и защитой `isActive`.
    - **Прямая ссылка каталожной позы `#idea=<poseId>` и шторки «Идей» (`src/core/poseQrCodec.js`, `src/services/welcomeStorageService.js`, `src/ui/poseQrSheetView.js`, `src/ui/ideas*.js`):** для всех `115` поз каталога (`skeleton`, `silhouette` и `face`) кнопка «Поделиться» на карточке позы `ideaPoseDetail` открывает `poseQr` с `source: "ideas"` и прямой ссылкой `#idea=<poseId>` (`buildIdeaPoseShareUrl`, без коллизии с локальными позами благодаря `findIdeaPoseLocation`, с QR-кодом, кнопками «Поделиться» и «Скопировать ссылку», защитой `disposed` и обнулением временного `<canvas>` в `finally`). На старте `hasStartupDeepLink` распознаёт `#idea=` (чтобы Welcome не перекрывал открытую позу), а `handleStartupIdeaPoseOpen` очищает `#idea=` через `replaceUrl`, переходит на `"ideas"` (до `syncUI`, без лишнего запроса камеры) и открывает `ideaPoseDetail` (при невалидном ID показывает ошибку). Пользовательские позы и пресеты из «Поз»/Калибровки сохраняют бинарный скелетный формат `#pose=v1.<base64url>`.
    - **Каталог «Идей», колода «Подкинь идею» и шторки «Поз»:** аудит `115` поз (`0` `(+25°)`/`(-18°)`, `U+2011` в `90‑х`/`70‑х`, `<= 4` фактических тегов без поломки `buildSurprisePool(..., "home", "no_props")`); витрина «Идей» — мини-Пози `wink` на «Подкинь идею», 2-й фильтр «Выбор Pozy», `0` `★ Signature`, сразу `2` кнопки в `ideaPack` (`handleShootIdeaPack` без автосохранения в `myPacks`), `userPack` в `.sheet--v13` с плитками `3:4`; колода «Подкинь идею» с 3 кнопками, `N / M`, `Сохранить в Мои ›` (`flushPendingThrow` до чтения `ideaSetIds` и сохранение в `myPacks` с очисткой `ideaSetIds` строго после `res.ok`); карточка позы со свайпом по подборке и `N / M`; 6 базовых поз с пробросом `PresetDefinition.photoPosition` через `buildInitialPresets`; меню `⋮` (`44px ×`, `/32`, inline-подтверждение удаления), липкая шапка `#poses-series-header` (единственная «Отмена», `cleanup()` `visualViewport`), идемпотентный `bindMyPacksRowFade`, `accept="image/*"` (`PHOTO_FILE_INPUT_ACCEPT` с сохранением отказа SVG), «Перейти к обрезке» в `Share Target` (`gap: 20px; padding-top: 16px`), строгая изоляция `welcome*` и `#34D399`.
44. **Офлайн-аудиопак русской озвучки (`[1.6]`) и открытый видоискатель Camera-First (`FT-15`, `FT-21`) (Шаг 1 v1.5):**
    - **Реестр и резолвер (`src/core/voicePackManifest.js`, `src/core/voicePackLogic.js`):** DOM-free, `0` внешних URL; `VOICE_PACK_RU_HINTS` (замороженный словарь ровно из `65` ключей: `64` `VOICE_HINTS_CATALOG` + `voice_prime: VOICE_PRIME_TEXT`), `AVAILABLE_VOICE_PACK_RU_IDS` (пустой до живой генерации Сбера — `0` HTTP 404); `resolveVoiceClipUrl` возвращает `./assets/voice/ru/<id>.mp3` только для `lang === "RU"`, валидного `hintId` в `availableIds` и непереопределённого текста; `isVoicePackAudioPath` поддерживает опциональный repo-subpath GitHub Pages и блокирует `..`, `%2e`, `%2f`, `%5c`, `%25`, `\\`, `//`.
    - **Ленивый range-safe кэш (`src/core/pwaLogic.js`, `sw.js`):** `VOICE_CACHE_NAME = "posematch-voice-v1"` включён в `ACTIVE_CACHE_NAMES` (`0` `.mp3` в `PRECACHE_URLS` и `posematch-shell-v4`); `handleVoiceCacheFirst` кэширует полный `200 OK` по `request.url` (чистый non-Range `GET`), а при входящем заголовке `Range` синтезирует `206 Partial Content` (`Content-Range`, `Accept-Ranges: bytes`) либо `416 Range Not Satisfiable` на невалидный диапазон.
    - **Плеер и единый сервис речи (`src/services/voicePackPlayer.js`, `src/services/audioVoiceService.js`):** проигрывание строго через `new window.Audio(clipUrl)` (`0` вызовов `fetch()` в `src/`), монотонный `clipSeq` против поздних `onerror`/reject после отмены, `NotAllowedError` НЕ попадает в сессионный `failedUrls`; интеграция в `speakRussianHint` и `primeSpeechSynthesis({ speakTest: true })` (`voice_prime`) до проверки `speechSynthesis` (для Android WebView / Huawei), единые `cooldown`/`busy`/`SPEECH_STUCK_MS`, сохранение формы возврата `{ ok: true }`, `getLastVoicePlaybackSource()` и `setVoicePackIdsForTest(ids | null)`; воспроизводимый dev-генератор SaluteSpeech `Nec_24000` «Наталья» (`scripts/voice-pack-passport.mjs`, `scripts/generate-voice-pack.mjs`: `--dry-run`, `--pilot`, `--all`, `--only-missing`, `ffmpeg` `-16 LUFS / -1.5 dBTP`).
    - **Открытый видоискатель Camera-First (`FT-15`, `FT-21`, `src/core/cameraFreeShotLogic.js`, `src/ui/screens/cameraFreeShotView.js`, `cameraScreen*.js`, `styles/cameraParity.css`):** центральная модальная карточка `.cam-nopose-card` и `styles/cameraNoPose.css` (с `backdrop-filter: blur(22px)` поверх `<video>`) удалены (`showNoPoseCard: false`); над `.shutter-row` смонтирована компактная Clear Glass панель `#cam-freepose-wrap` 3 действий (`[мини-Пози wink] Подкинь идею | Позы | Из фото`, `min-height: 44px`, `0` `backdrop-filter`, `0 ✦`, `0` `#34D399`) с `setActive(false)` при уходе с экрана (маскот переживает `re-enter`) и `cleanup()` с пересозданием в `sync(true)`. При запуске таймера (`FT-21`) `armTimerHide` синхронно скрывает `#cam-freepose-wrap` до 1-го тика, а `disarmTimerHide` защищает от залипания при раннем выходе без старта таймера; `notifyMissingRuVoice()` вызывается только при `currentScreen === "camera"`.
45. **Шаг 2 `v1.5` — `CameraSessionAdapter` (Фаза 0) и `[4.5]` Полный i18n `RU / EN`:**
    - **`CameraSessionAdapter` (`src/core/cameraAdapterTypes.js`, `src/services/cameraSessionAdapter.js`, `src/services/webCameraSessionAdapter.js`, `src/services/mediapipeTasksLoader.js`):** единый контракт камеры (`kind: "web" | "native"`), укрывающий все привязки к `<video>`, `MediaStream`, `getActiveVideoTrack`, `devicechange` и `loadedmetadata`. При `kind === "native"` web-only сервисы (`FaceLandmarkerService`, `FrameLightSamplerService`, `ShutterQualityGateService`, `VideoPreRotateService`) не инстанцируются, а детекция/замеры/захват снимка идут через адаптер даже при `videoWidth === 0`. Статические `import ... from "@mediapipe/tasks-vision"` в `src/` запрещены (`0` штук) — загрузка выполняется лениво через `loadMediapipeTasksVision()` со сбросом отклонённого промиса из кэша и полной обратной совместимостью с `vi.spyOn` и legacy DI. `DiagnosticsSnapshot` расширяется опциональным полем `backend?: "web" | "native"` (обратно совместимо со старыми тестами).
    - **Полный i18n `RU / EN` (`[4.5]`, `src/core/i18n*.js`, `src/core/i18nCatalogEn.js`, `src/ui/i18nDom.js`):** `AVAILABLE_UI_LANGS` включает `"RU"` и `"EN"`; шторка языка разблокирует `EN` без перезагрузки и обрабатывает `QuotaExceededError`. Все 6 экранов, таб-бар, 12 шторок, 4-шаговый Welcome (`mode: "firstRun"`), 3-шаговый тур (`mode: "tour"`), подсказки Слоя 2, Pre-Crop, MistLoader, Галерея X-Ray `[2.10]` и каталоги (через чистый ID-резолвер без мутации `localStorage`) переводятся живьём (`document.documentElement.lang = "ru" | "en"`). В Камере язык HUD (`settings.lang`) развязан с языком голоса (`resolveEffectiveVoiceLang`): при `lang === "EN"` и `hintLang === "RU"` HUD показывает английский, а `speakRussianHint` получает `voiceLang: "RU"` и канонический текст/пустую строку для сохранения офлайн-пака `./assets/voice/ru/*.mp3`. В Настройках возвращена компактная однострочная `.set-voice-subrow` (`.seg-track--hint { width: 138px }`, `styles/settings.css <= 345`). Валидации имени в Калибровке и лимитов импорта JSON используют структурированные коды (`code: "empty_name"`, `reason: "limit" | "size"`) вместо проверки русских подстрок.
    - **Ручные curated-скелеты каталога (`|c`, `src/core/packPhotoCalibrations.js`, `src/core/presetAuditLogic.js`, `scripts/qa-presets.mjs`, `scripts/calibrate-presets.mjs`):** для `8` сложных поз поддерживается явный маркер `|c` (`curated: true`, зафиксированный allowlist в `tests/presetCalibrationInvariants.test.js`). `compareLivePoseToCatalog` возвращает `driftStatus: "compared" | "curated" | "undetected"` (со строгой проверкой натуральных размеров кадра, `qa:presets` раздельно учитывает `111 авто + 8 curated + 2 без скелета`, контактные листы маркируют их `CURATED`/`NO-SKEL`), а `shouldKeepCuratedRow` защищает `|c` при перекалибровке. `SHELL_CACHE_NAME` = `"posematch-shell-v4"`.
46. **Шаг 3 `v1.5` — Внутренняя Android-оболочка (`v1.4 Core`, Capacitor 9 без поломки PWA):**
    - **Заморозка origin и SW-гард (`capacitor.config.json`, `src/core/nativePlatformLogic.js`, `src/services/capacitorRuntime.js`, `src/services/pwaService.js`, `scripts/build-capacitor-www.mjs`):** `appId: "app.pozy.posematch"`, `server: { androidScheme: "https", hostname: "localhost" }` заморожены с 1-го билда (защита `localStorage`/IndexedDB при апдейтах). В `src/` строго `0` импортов `@capacitor/*` (доступ только через типизированный `window.Capacitor?.Plugins`) и `0` вызовов `fetch()`. `canRegisterServiceWorker({ isNativeCapacitor })` запрещает SW в нативном рантайме, а `registerPwaServiceWorker()` дополнительно снимает старые SW через `Promise.allSettled`. `stageCapacitorWww({ rootDir, outDir })` собирает чистый `www/` без dev-файлов и `sw.js`. `SHELL_CACHE_NAME` поднят до `"posematch-shell-v5"`.
    - **Нативный медиа-мост, Haptics и очистка `cacheDir` (`src/services/nativeMediaBridge.js`, `src/services/nativeHapticsBridge.js`, `src/services/shotMediaService.js`, `PozyNativeMediaPlugin.kt`):** `CapturedShot` и `CapturedFrameMedia` расширены опциональным `nativeFilePath?: string`. Сохранение снимка в нативе идёт в `MediaStore.Images.Media` (`DCIM/Pozy`, API 29+, `0` storage permissions) или через системный SAF `ACTION_CREATE_DOCUMENT` (API 26–28, `0` storage permissions); системный Share (`shareFile`) использует `FileProvider` + `ClipData.newRawUri` + `FLAG_GRANT_READ_URI_PERMISSION` + `EXTRA_TEXT` (`text + "\n" + url`) без ложного `RESULT_CANCELED`; экспорт коллекции `.json` (`exportJsonFile`) идёт через SAF `ACTION_CREATE_DOCUMENT` (`application/json`, достоверный `RESULT_OK`/`RESULT_CANCELED`) без гонки `copyTextSafe`; веб-ветки `saveShot` и `downloadPosesJsonFile` остаются синхронными; `revokeShotObjectUrl` очищает `nativeFilePath` до проверки `blob:` (покрывая LRU-вытеснение, `deleteShot`, Undo-коммит, `clearShots` и сбой захвата, не трогая `detachShotForUndo`→`restoreDetachedShot`); `purgeShotCache()` чистит осиротевшие `pozy_shots/`, `pozy_share_out/` и `pozy_share_inbox/` (кроме `sessionStartMs` и активного `PozyShareIntentPlugin.getActiveBatchId()`).
    - **Жизненный цикл Android, 11-уровневый Back, публичный URL и Share Intent (`src/ui/nativeBackHandler.js`, `src/services/nativeEntryService.js`, `src/ui/appNativeWiring.js`, `PozyShareIntentPlugin.kt`):** `appStateChange` и `backButton` (`android:enableOnBackInvokedCallback="false"`) с `disposed`-защитой `Promise<PluginListenerHandle>` и `2000ms` double-back на корневой Камере (`nav.backExitHint`). `getShareBaseUrl()` в нативе возвращает канонический публичный `https://darkmiso2-png.github.io/Posematch/` (exact-path в `scripts/guardrails-egress.mjs`). На холодном старте натива `resolveNativeColdStartEntry({ timeoutMs: 800 })` проверяет `App.getLaunchUrl()` и `PozyShareIntent.consumePendingSharedPhotos()` до Welcome/Камеры с фоновой додоставкой (`onLateEntry`, общий `entrySeq`, `finally { clearBatch }`) и `replaceUrl: () => {}`; на вебе старт 100% синхронный. `PozyShareIntentPlugin.kt` (пакет `app.pozy.posematch`, `handleOnNewIntent`, отсев `FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY`, `EXTRA_STREAM` + `clipData` дедупликация) принимает `ACTION_SEND`/`ACTION_SEND_MULTIPLE` (`image/*`), проверяет magic bytes (`jpeg`/`png`/`webp`), `<= 20 МБ`, `<= 24 Мп`, `1..4` фото, и даунсэмплит `> 2048px`/EXIF с `bitmap.recycle()` в `finally` под бюджет RAM `180–280 МБ`.
47. **Шаг 4 `v1.5` — Нативное ядро камеры (`CameraX + MediaPipe GPU + нативный IMAGE/Призрак`):**
    - **CameraX под прозрачным WebView (`PozyNativeCameraPlugin.kt`, `CameraXController.kt`, `NativeCaptureHelper.kt`, `styles/cameraNativeGlass.css`, `src/ui/nativeCameraViewportSync.js`):** программная вставка `PreviewView(COMPATIBLE, FILL_CENTER)` под `CapacitorWebView` (`View.GONE` вне камеры, прозрачность 5 предков под `html.is-native-camera-active` строго после `start.ok`, `-webkit-backdrop-filter: none` и `backdrop-filter: none` + плотные стёкла на всех контролах камеры и оверлеев, `0` `#34D399`). Единая `UseCaseGroup` (`Preview` + `ImageAnalysis` + `ImageCapture`) с общим `ViewPort` гарантирует 1:1 совпадение геометрии превью, скелета и снимка (`remapLandmarksToAspectCrop` для `frameCropRect` в X-Ray); однопроходная физическая обрезка `imageProxy.cropRect` в плотный `ByteBuffer(cropW * cropH * 4)` под `PacketCreator.createImage`; `ImageCapture <= 24 Мп`, нормализация 8 EXIF-ориентаций до `isReversedHorizontal`, запись JPEG `92%` в `cacheDir/pozy_shots/` (`0` base64); аппаратная вспышка (`lastFlashMethod: "hardware"`) на задней камере и экранная на передней; защита диалога `CAMERA` через `isCameraAwaitingPermission()` в `appStateChange` (`nativeBackHandler.js`) и `visibilitychange` (`appLifecycleWiring.js`).
    - **Нативный MediaPipe VIDEO/IMAGE, crash-guard Mali/PowerVR и запрет WASM в APK (`MlDelegateGuard.kt`, `NativeFrameMetrics.kt`, `NativeMlFrameProcessor.kt`, `PozyNativeVisionPlugin.kt`, `HeavyModelDownloader.kt`, `NativeCutoutEngine.kt`, `src/services/nativeCameraSessionAdapter.js`, `src/services/nativeVisionBridge.js`, `src/services/nativeVisionCascade.js`):** `com.google.mediapipe:tasks-vision:0.10.35` (`minSdk 24 <= 26`, 16 KB ELF, `noCompress 'task'`, отключена транзитивная телеметрия `datatransport` через `tools:node="remove"`), точечное bracketing `mp_gpu_probe_in_flight` (`commit(true)` / `finally { commit(false) }`, `EGL14` без `eglTerminate` + blocklist), upright метрики света `64×64` и резкости `96×96` с учётом `rotationDegrees` (`0/90/180/270`), адаптивный `STALE_TELEMETRY_MS` (`450ms` GPU / `1000ms` CPU), `faceDetection.timestampMs` в JS-домене `performance.now()`. Статический `IMAGE`-каскад и вырезка «Призрака» работают строго на `Delegate.CPU` (с сохранением альфы в `NativeCutoutEngine`); `pose_landmarker_lite.task` и `face_landmarker.task` синхронизируются через `scripts/sync-android-models.mjs` (SHA-256, в `.gitignore`); `pose_landmarker_heavy.task` (`30.66 МБ`, `MappedByteBuffer`) докачивается по Варианту 2 (тихая single-flight предзагрузка по безлимитному Wi-Fi `ACCESS_NETWORK_STATE` с `0` storage permissions + мгновенный локальный `Lite → Face` на первом сложном импорте). В нативе `loadMediapipeTasksVision()` бросает `NativeWasmBlockedError`, `www/index.html` очищен от `<script type="importmap">`, `0` `.wasm` в APK; `SHELL_CACHE_NAME` поднят до `"posematch-shell-v6"`.
    - **Диагностика и сброс кэша (`src/services/diagnosticsService.js`, `src/ui/screens/settingsDiagnosticsSection.js`, `src/services/cutoutIdbStore.js`, `PozyNativeMediaPlugin.kt`):** в нативе диагностика опрашивает `PozyNativeCamera` и `PozyNativeVision` даже при `activeAdapter === null`, а сброс кэша вызывает `resetNativeAppCache({ onClearShots })` (`Promise.allSettled`: `purgeNativeShotCache({ includeCurrentSession: true })` с защитой активного `ShareIntent`, `clearAllCutouts()` + `idb.clearAll()`, `onClearShots()`, `disposeImageModels()`); на вебе сохраняется прямой вызов `resetServiceWorkerCache()` (`AC-215`).
48. **Pozy Beta v1.5 — Android-брендинг, усиленная обезличенная диагностика с Telegram `@kaskadiad`, подписанный Release APK и объективы `[5.1]`:**
    - **Android-иконка Пози и тёмный SplashScreen (`MainActivity.kt`, `android/app/src/main/res/**`):** замена всех заглушек Capacitor на фирменный маскот Пози (адаптивная иконка Вариант Б с полной посадкой всех лучей искры `r_max = 31.95dp < 33dp` внутри `66dp` safe zone, `<monochrome>` для Android 13+, legacy `mipmap-*`) и тёмный экран запуска `#0E1014` (удаление всех 11 белых `splash.png`, `drawable/splash.xml`, `AppTheme.NoActionBar` на `Theme.AppCompat.NoActionBar` + `windowBackground = #0E1014`, `installSplashScreen()` до `super.onCreate`, `enableEdgeToEdge(SystemBarStyle.dark(...))`, `bridge?.webView?.setBackgroundColor(0xFF0E1014.toInt())`).
    - **Усиленная обезличенная 1-тап диагностика и поддержка Telegram (`src/core/diagnosticsLogic.js`, `src/services/nativeDiagnosticsBridge.js`, `src/ui/screens/settings{Screen,AboutCard,DiagnosticsSection}.js`, `scripts/guardrails-egress.mjs`):** в нативном APK блок «Диагностика» в Настройках открыт сразу (и не скрывается 5 тапами; на вебе сохраняется 5-тап переключение и `APP_VERSION = "Pozy v1.3"`). `PozyNativeCamera.getDiagnostics()` отдаёт реальные `deviceModel`, `androidVersion`, `appVersionName`/`appVersionCode`, `glRenderer`, `availableLenses`/`zoomRange`/`cameraCount` (с кэшем последней задней камеры и API 30+ `CONTROL_ZOOM_RATIO_RANGE` fallback). В `diagnosticsLogic.js` запрещён сырой `JSON.stringify(error)` — используется whitelist полей (`name`, `code`, `message`) и `sanitizeDiagnosticText` (вырезание абсолютных путей, `content://`/`file://`/`data:image/...`, base64 и чувствительных query/hash параметров). Ссылка «Сообщить о проблеме» (`SUPPORT_ISSUE_URL`) переведена на `https://t.me/kaskadiad` (точное правило в `EGRESS_ALLOWLIST`). При отказе `copyTextSafe` в нативе работает fallback на `Share.share({ text })` с проверкой `destroyed` и различением отмены от успеха.
    - **Объективы `[5.1]` (`src/core/cameraLensLogic.js`, `src/ui/screens/cameraLensRail.js`, `styles/cameraLensRail.css`, `CameraLensZoomHelper.kt`):** левая вертикальная капсула масштаба на задней камере (`environment`) через штатный CameraX `ZoomState` / асинхронный `setZoomRatio` с `bindEpoch` + `zoomReqSeq` и снятием `zoomStateObserver` перед `unbindAll()`. Сверхширик показывается строго при `minZoomRatio <= 0.62` (`0.5x` при `<= 0.55`, `0.6x` при `0.56..0.62`, с точным `ratio = max(0.5, minZoomRatio)`), `1x`, `2x` при `maxZoomRatio >= 2.0`; автоскрытие при `< 2` шагах, на передней камере, веб-PWA, ошибке, открытом доке и Focus Mode (`0` `#34D399`, `0` тостов). Взаимная блокировка смены масштаба со съёмкой/`burst`, сброс `holdMs`/сглаживания/устаревшей детекции после переключения; `SHELL_CACHE_NAME` поднят до `"posematch-shell-v7"`.
    - **Подписанный Release APK (`android/app/build.gradle`, `proguard-rules.pro`, `scripts/verify-apk-release.mjs`):** `versionCode 3`, `versionName "1.5.0-beta.1"`, `minifyEnabled true`, `shrinkResources true`, внешний keystore вне Git (`android/keystore.properties` в `.gitignore`), проверка ELF64 `PT_LOAD` `p_align >= 16384` для каждого `.so`, `zipalign -c -P 16 4`, `apksigner verify`, сохранность 7 плагинов Capacitor в DEX и размер `<= 45 МБ`.
