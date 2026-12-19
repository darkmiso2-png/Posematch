# SCOPE_NOTES.md — Burn-down буфер прицепов задач v1.3

> **Правило жизненного цикла:** при старте задачи `[ID]` через `/architect` все пункты соответствующей секции обязательно включаются в `.agents/handoff/TASK_PLAN.md`. При закрытии задачи `[ID]` секция удаляется из этого файла **в том же коммите** (контролируется на этапе `/ship`).

## [BUG-69 / AI-33 + AI-44 + AI-43]

Усиление статичного импорта фото:

- DOM-free штраф за схлопнутый `bbox` (`< ~20%`) и вырожденные сегменты при `0°` в `src/core/`.
- Нейтральная подложка `#9E9E9E` вместо `#000000` для прозрачных PNG/WebP (`AI-44`) с обязательным обнулением временного `<canvas>` (`c.width = 0; c.height = 0`) в `finally`.
- Зеркальный консенсус `Heavy` со свопом `left <-> right` строго через `src/services/mediapipeOpQueue.js` (`AI-43`).

## [0.12]

Pre-Crop + UI-сплиттер коллажей (`AI-35`):

- Лимиты `file.size <= 15..20 МБ` и `naturalWidth * naturalHeight` (защита от декомпрессионных бомб) в `src/ui/posesUploadSheetView.js` и `src/services/cameraService.js`.
- Обнуление `c.width = 0; c.height = 0` в `finally` внутри `loadImageFile` и `captureVideoFrame` + таймаут загрузки `img` + `try/catch` на `toDataURL`.
- Обязательный входной `/design` + регистрация новых шагов в `V13_ONLY_STEPS` (`scripts/visual-qa-ref.mjs`) и `Intentional Deltas` (`.agents/qa-auditor-prompt.md`).

## [0.15]

Буфер обмена + Web Share Target / Импорт коллекций:

- В `src/ui/bottomSheetViews.js` ввести лимиты: `.json <= 5 МБ`, ограничение длины текста в `<textarea>` и `<= 200` импортируемых поз за раз.
- Изменить контракт `onImportPosesJson` в `src/main.js` на `{ ok, error, quotaExceeded }` для точного тоста при переполнении `localStorage`.

## [AI-45]

Калибровка — авто-раздвижка + 1-Tap своп L/R:

- Предварительный `pre-extract` для `src/ui/screens/calibrationScreenBindings.js` (`340/350`).
- Чистая геометрия авто-раздвижки и свопа в `src/core/` с полной поддержкой Undo/Reset.
- До внесения новых правок выровнять визуальную асимметрию контраста кнопок `Отменить` и `Сброс`.

## [BUG-70]

Перекалибровка стоковых поз и подборок Идей + контур надзора Ассет ↔ Разметка (`qa:presets`, после связки `BUG-69 + AI-44 + AI-43`):

- Dev-скрипт `scripts/calibrate-presets.mjs`: прогон всех стоковых фото (`src/core/presetData.js`, `src/core/ideaPacksCatalogA.js`, `src/core/ideaPacksCatalogB.js`) через реальный каскад `PoseLandmarker Heavy` (`BUG-69 + AI-44 + AI-43`) с выгрузкой точных координат, корректных `left`/`right` и честного `visibility = 0` для невидимых ног/частей тела; пометить «Крупный портрет» под переход на `trackingMode: 'face'` при реализации `[AI-40]`.
- Быстрые unit-инварианты в `npm run verify` (без браузера): проверка `framing ↔ visibility` (запрет видимых коленей/щиколоток в `closeup` и щиколоток в `waist`), анатомия `AI-34`, конвенция `left`/`right` и непротиворечивость скелетов при переиспользовании одного `photoUrl`.
- Визуальный гейт `npm run qa:presets`: генерация единого Contact Sheet PNG по всем стоковым позам (фото + скелет, контур и метки `Л`/`П`) и сверка с живым прогоном MediaPipe (падение при смещении суставов выше порога или инверсии `Л`/`П`).
- Прописать обязательный запуск `npm run qa:presets` в `.agents/skills/visual-qa/SKILL.md` и `.agents/skills/ship/SKILL.md` при любых изменениях `assets/images/pose-*.webp`, `src/core/presetData.js` или `src/core/ideaPacksCatalog*.js`.
- Проверить и выровнять геометрию в Камере: слои «Скелет / Контур / Призрак» на стоковых позах должны совпадать по системе координат (`contain`-бокс) со слоем «Фото» и не рисовать суставы с `visibility < 0.5`.

## [2.10]

Разбор «Почему не 100%?» поверх X-Ray в Галерее:

- Предварительное обновление контракта `CapturedShot` в `SPEC.md` с обратной совместимостью старых снимков.
- DOM-free расчёт топ-2 причин в `src/core/` со словарём ключей, готовым под локализацию `4.5`.
- Подсветка суставов тёплым акцентом `--coat-*` (строго БЕЗ `#34D399`), без критики при точности `>= 96%`.
- Учёт красной зоны: предварительный `pre-extract` для `src/core/galleryLogic.js` (`349`), `src/ui/screens/galleryViewHelpers.js` (`344`) и `src/ui/screens/galleryDomBuilder.js` (`341`).

## [4.5]

Полный i18n `RU / EN`:

- Закрыть `P2` из `VISUAL_QA_REPORT` на `settings`: вернуть компактную однострочную вёрстку `.set-voice-subrow` (подпись + `Авто | RU | EN`), чтобы «Камера по умолчанию» помещалась в первый экран `390×844`.
- Предварительный `pre-extract` для `src/ui/screens/settingsScreen.js` (`347`) и `src/ui/screens/settingsViewHelpers.js` (`347`).

## [UI-Polish]

Попутная косметика:

- Внести пункт «Поделиться QR» шторки `06-pose-options-sheet` в `Intentional Deltas` (`.agents/qa-auditor-prompt.md`).
- При заходе в `poses` / `audioFx` проверить ширину правого `mask-image` фейда ленты фильтров и 3-й обертон Web Audio на тапе карточки / `♡`.
