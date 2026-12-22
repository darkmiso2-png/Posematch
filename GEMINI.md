# GEMINI.md — Конституция проекта Pozy (PoseMatch)

## 1. Назначение проекта

**Pozy (PoseMatch)** — mobile-first веб-приложение для съёмки фото с точным повторением позы по эталону (AI-ассистент позирования на базе MediaPipe Pose Landmarker).

## 2. Технологический стек и ограничения

- **UI и вьюпорт:** Mobile-First поток (`max-width: 480px`, `100dvh`, `viewport-fit=cover`, центрирование на ПК), нативный HTML/CSS без фреймворков. Дизайн-система: **Lens Coating Liquid Glass** (см. `DESIGN_SYSTEM.md`).
- **Runtime:** чистый браузерный JavaScript (ES2022+, нативные ES-модули, **No-Bundler** — без Webpack/Vite/Babel). Весь код в `src/` запускается напрямую через `<script type="module" src="./src/main.js">` и локальный HTTP-сервер.
- **Компьютерное зрение:** `@mediapipe/tasks-vision@0.10.14` через `<script type="importmap">` и CDN `jsdelivr`.
- **Графика, медиа и сенсоры:** HTML5 `<canvas>`, `navigator.mediaDevices.getUserMedia`, Web Audio API, Web Speech API (`speechSynthesis`), `DeviceOrientationEvent`.
- **Хранение:** `localStorage` для калибровок и настроек; `Blob` + `ObjectURL` (LRU `30` кадров) в памяти для снимков сессии; IndexedDB для кэша вырезок «Призрак».
- **Качество и тесты (devDependencies):** Vitest (`npm run test`), Prettier, ESLint, TypeScript JSDoc-проверка (`tsc --noEmit --allowJs --checkJs`), Knip, детерминированные рельсы (`npm run guardrails`), `npm audit`. Единый конвейер: `npm run verify`.

## 3. Копирайтинг UI

- **Подписи камер:** строго **«Передняя»** и **«Задняя»**. Слова «Фронт», «Фронтальная», «Тыл», «Тыловая» в интерфейсе **запрещены**.
- **Тон подсказок:** дружелюбный, на «ты», лаконичный.

## 4. Архитектура и разделение слоёв

- `src/core/*` — только чистые DOM-free функции и константы. Никаких обращений к `document`, `window`, `navigator` или `localStorage`.
- `src/services/*` — обёртки над браузерными API, Web Audio, MediaPipe и хранилищами; не управляют DOM экранов напрямую.
- `src/state/*` — единый реактивный Store состояния (`AppState`) и фабрики экшенов.
- `src/ui/*` — рендеринг, роутинг, оверлеи, экраны и обработчики событий.
- **Строгая JSDoc-типизация:** все функции, параметры, возвращаемые значения и контракты данных типизируются через JSDoc (`@typedef`, `@param`, `@returns`) и проверяются `tsc --noEmit`. Использование `@ts-ignore` запрещено.

## 5. Инженерные правила (Обязательно)

1. **PLAN FIRST:** никаких правок кода без утверждённого плана. Перед задачей изучи `GEMINI.md`, `SPEC.md`, `ARCHITECTURE.md`, `STATE.md`, оформи план на 4–6 пунктов (`.agents/handoff/TASK_PLAN.md`) и дождись подтверждения пользователя.
2. **UI CONTRACT FIRST:** любые заметные правки интерфейса начинаются с UI-спецификации `.agents/handoff/UI_SPEC.md` (5 состояний + превью на мобильном вьюпорте). В конце каждого `/design` агент сам поднимает локальный сервер (`node e2e/static-server.mjs` в фоне) и сам открывает `http://127.0.0.1:4173/.agents/handoff/ui-preview.html` в браузере, оставляя сервер и вкладку открытыми для пользователя (никогда не просить пользователя запускать сервер вручную).
3. **БЮДЖЕТ СТРОК:** один модуль не более **350 строк** (`src/**`, `styles/**`, `tests/**`, `index.html`). Если файл приближается к 300 строкам — декомпозируй на узкие модули.
4. **BLAST RADIUS:** одна изолированная задача за раз; не смешивай новую фичу и рефакторинг старого кода в одной задаче.
5. **GOLDEN EXAMPLES:** перед написанием кода изучи похожий эталонный модуль в проекте и следуй его паттернам.
6. **VERIFICATION LOOP:** после правок обязательно прогоняй Vitest и рельсы (`npm run verify`, включая `npm run guardrails`, все тесты зелёные, код выхода `0`) и проверяй инкремент UI вживую в видимом браузере на мобильном вьюпорте (`390×844`, 0 ошибок консоли, 0 overflow) — поднимай фоновый `node e2e/static-server.mjs` (`IsDaemon: true`), прогоняй сценарии через `browser`-субагента и **оставляй сервер и вкладку открытыми** для пользователя до `/ship`. Headless Playwright (`test:e2e`, `qa:visual`, CLI-скрипты) дополняет, но **не заменяет** живой прогон в видимом браузере (включая завершение `/swarm`).
7. **RULE OF TWO:** если одна и та же ошибка падает **2 раза подряд** — остановись, честно опиши причину и позови пользователя (для обсуждения или отката `git checkout .`).
8. **YAGNI:** без лишних абстракций, библиотек, незапланированных фич и закомментированного мёртвого кода.
9. **DOCS SYNC:** в конце каждой задачи обновляй `STATE.md` и `ARCHITECTURE.md` (а при добавлении новых CSS-токенов/компонентов — и `DESIGN_SYSTEM.md`).
10. **DESIGN & VISUAL QA GATE:** для нового UI `v1.3` вне `pozy-moc` обязательны входной `/design`, маркировка шагов в `V13_ONLY_STEPS` и запись в `Intentional Deltas` (`.agents/qa-auditor-prompt.md`). Для любых правок `src/ui/` и `styles/` обязательны выходной `npm run qa:visual` и стерильный `/visual-qa` по правилу экономии медиа до вердикта `SHIP` (`P0 = 0`, `P1 = 0`). Перед правкой `src/` на аномалию Visual QA сначала выполни триаж сида и таймингов в `scripts/`.

## 6. Пайплайн команд-ролей (`.agents/skills/`)

В проекте настроены роли с обменом артефактами через `.agents/handoff/` (папка в `.gitignore`):

- `/design` — UI/UX-дизайнер → `.agents/handoff/UI_SPEC.md` + `.agents/handoff/ui-preview.html` (авто-порог Design Swarm на `>= 2` экранах или концептах с `@ux-critic`).
- `/architect` — Локальный Техлид (`guardrails`-радар, `ROADMAP_V13.md`, `SCOPE_NOTES.md`, `.agents/invariants.md`, ролевая топология `/swarm` без потолка в 3 воркера + `Plan Swarm` и изолированный `plan-breaker`) → `.agents/handoff/TASK_PLAN.md` + `.agents/handoff/PLAN_REVIEW.md`.
- `/plan` — лёгкий планировщик точечных правок → `.agents/handoff/TASK_PLAN.md`.
- `/review plan` / `/review code` — Контролёр плана и кода → `.agents/handoff/PLAN_REVIEW.md` / `.agents/handoff/CODE_REVIEW.md` (авто-порог стерильного срезового read-only Swarm из 4–5 ролей на Правиле 22 / волнах).
- `/code` — Разработчик → реализация по плану, `npm run verify`, проверка в браузере, синхронизация документации.
- `/visual-qa` — Локальный Visual & DOM QA Уровня 2 → `.agents/handoff/VISUAL_QA_REPORT.md` (авто-порог мультиэкранного стерильного Swarm-суда на `>= 2` экранах / `--screen=all`).
- `/ship` — Релиз-инженер → входные стоп-гейты, отметка `[DONE]` в `ROADMAP_V13.md`, очистка `SCOPE_NOTES.md`, `merge --no-ff` в `master`, 4 контрольных гейта, `push` и Windows-безопасная уборка worktree.

По завершении крупной задачи выводи краткий блок **HANDOFF**: список изменённых/созданных файлов, результат `npm run verify`, обновления контрактов данных и следующий шаг по `STATE.md`.

## 7. Внешний эталонный макет (Read-Only)

- **Путь к исходникам макета:** `C:\Antigravity-ref\pozy-moc\src\` (фото-референсы лежат в `C:\Antigravity-ref\pozy-moc\src\assets\images\`).
- **Режим доступа:** СТРОГО только чтение — ничего не изменять, не создавать и не удалять в `C:\Antigravity-ref\pozy-moc\`.
- **Назначение:** источник эталонных CSS-токенов, текстов интерфейса и графических ассетов (используется в ролях `/design` и `/plan`).
- **Жёсткое правило экономии контекста:** **ЗАПРЕЩЕНО** читать монолитный `C:\Antigravity-ref\pozy-moc\src\index.css` целиком. Извлекай только нужные секции через поиск (`grep` / `Select-String`) или чтение целевых диапазонов строк (`StartLine`/`EndLine`).

## 8. Внешняя память проекта

- `GEMINI.md` — конституция, стек, инженерные правила и ограничения.
- `DESIGN_SYSTEM.md` — реальная дизайн-система Lens Coating Liquid Glass, токены, `z-index`, safe-area и эталонные компоненты.
- `SPEC.md` — функциональные требования экранов, жёсткие контракты данных и Edge Cases.
- `ARCHITECTURE.md` — плоская карта файлов проекта и ADR.
- `STATE.md` — текущий этап, выполненные задачи и бэклог.
- `ROADMAP_V13.md` — продуктовые контракты, порядок и зависимости задач волны `v1.3` (отметка `[DONE]` проверяется `/ship`).
- `BACKLOG_FUTURE.md` — справочный бэклог пост-`v1.3` (`v1.4+` / Cloud / B2B), **OUT OF SCOPE**: не брать в работу без прямой команды PM, ID не переиспользовать.
- `COMPETITORS_SCOPE.md` — отдельная сырая копилка идей из анализа конкурентов и рынка СНГ (без ID), **OUT OF SCOPE**.
- `SCOPE_NOTES.md` / `.agents/invariants.md` — burn-down буфер прицепов задач `v1.3` и доменные инварианты Срезов 1–4.
- `RUNBOOK.md` — локальный запуск, деплой/откат GitHub Pages, сброс кэша SW и чек-лист полевого QA.
