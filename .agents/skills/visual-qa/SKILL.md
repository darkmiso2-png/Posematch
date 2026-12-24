---
name: visual-qa
description: >-
  Локальный бесплатный Visual & DOM QA Pozy (/visual-qa, Уровень 2). Двухшаговый протокол
  без внешних API: 1) съём эталона pozy-moc (--capture-ref) + сбор PNG, коллажей REF | ACTUAL,
  burst-раскадровки, DOM-телеметрии и датчиков динамики/Web Audio/toast/CLS -> VISUAL_QA_PACKET.md;
  2) стерильный /review (одиночный судья на 1 экран или параллельный Swarm-суд на >= 2 экранов /
  --screen=all) -> .agents/handoff/VISUAL_QA_REPORT.md.
---

# Скилл: Локальный визуальный аудит (`/visual-qa`, Уровень 2)

Полностью локальный и бесплатный контур визуальной, DOM и поведенческой проверки Pozy PWA на мобильном вьюпорте `390×844 @2x` (`0` новых npm-зависимостей, `0` внешних API-ключей, офлайн-герметичный Playwright).

## Жёсткие правила
- **НЕ правь код приложения** в рамках аудита — скилл только собирает артефакты и выносит вердикт.
- **Read-Only эталон:** папка `C:\Antigravity-ref\pozy-moc\` открывается строго на чтение; эталонные снимки и кэш `_runtime/` пишутся во внешнюю папку `C:\Antigravity-ref\pozy-moc-baseline\` (вне Git).
- **Стерильность судьи (Шаг 2 обязателен к изоляции):** субагент визуального ревью получает ТОЛЬКО `.agents/qa-auditor-prompt.md`, `.agents/handoff/VISUAL_QA_PACKET.md` и медиафайлы по правилу экономии контекста ниже. **ЗАПРЕЩЕНО** передавать ему `.agents/handoff/TASK_PLAN.md`, `STATE.md`, исходники `src/`/`styles/`, `git diff` и авторские объяснения.

---

## Шаг 0 (одноразово / при обновлении эталона) — Съём эталона `pozy-moc` и превью `v1.3`

Снимает Read-Only эталонные PNG и профиль динамики `ref-profile.json` во внешнюю папку `C:\Antigravity-ref\pozy-moc-baseline\<screen>\`:

```powershell
npm run qa:visual -- --capture-ref --screen=poses
```

- Поддерживает `--screen=poses|ideas|settings|gallery|calibration|camera|welcome|all` (7 экранов) и опциональный `--ref-url=<http://...>`.
- При первом запуске однократно кэширует React 19 ESM из `esm.sh` в `C:\Antigravity-ref\pozy-moc-baseline\_runtime\` (таймаут `8000ms`); все последующие прогоны `--capture-ref` полностью офлайн.
- **Эталоны новых экранов `v1.3` из `.agents/handoff/ui-preview.html?step=<stepId>`:**
  - Автоматически подхватываются при `--capture-ref`, если существует `.agents/handoff/ui-preview.html` и у экрана есть шаги в `V13_ONLY_STEPS`.
  - Для быстрого автономного съёма без `pozy-moc` используй `npm run qa:visual -- --capture-preview-ref --screen=<screen>` (опционально `--step=<id1,id2>` и `--preview-file=<path>`).
  - PNG сохраняются во внешнюю папку `C:\Antigravity-ref\pozy-moc-baseline\_v13-preview\<screen>\<stepId>.png` (не затираются повторным `--capture-ref` и переживают удаление worktree в `/ship`), чтобы `npm run qa:visual` клеил коллажи `REF · ui-preview | ACTUAL` со статусом `compared-preview`.

---

## Шаг 1 — Сбор скриншотов, `REF | ACTUAL` коллажей и телеметрии Уровня 2

Запусти офлайн-герметичный раннер Playwright для нужного экрана (`poses`, `ideas`, `settings`, `gallery`, `calibration`, `camera`, `welcome` или `all`):

```powershell
npm run qa:visual -- --screen=poses
```

Дополнительные флаги:
- `--no-burst` — отключить серию `t0 / +60ms / +250ms` после тапа карточки.
- `--strict` — вернуть `exit 1`, если DOM-телеметрия, датчики Уровня 2 (`tabBarDeltaPx`, `clsScore`, `toastHygiene`) или `runtimeErrors` нашли хотя бы одну аномалию.

**Детерминированный гейт перед судом (правило 10 `GEMINI.md`):** финальный прогон для вердикта идёт с `--strict`. При `exit != 0` итог = `FIX` без запуска ИИ-судьи: судья не может переквалифицировать числовую аномалию в допустимую. Исключение даёт только PM явным решением с записью в `VISUAL_QA_REPORT.md` (метрика, значение, причина). ИИ-судья оценивает то, что не измеряется: иерархию, типографику, контраст, соответствие эталону и `Intentional Deltas`.

Результат Шага 1 (папка `.agents/handoff/` находится в `.gitignore`):
- PNG-кадры и парные коллажи `REF | ACTUAL` (`*-compare.png`, если есть baseline): `.agents/handoff/qa-media/<screen>/`
- Пакет телеметрии Уровня 1 + Уровня 2 (`audioScore`, `motionInventory`, `tabBarDeltaPx`, `clsScore`, `toastHygiene`, `INFO (coldSheetMount)`, дифф с `REF` и список медиа для судьи): `.agents/handoff/VISUAL_QA_PACKET.md`

---

## Шаг 2 — Стерильный визуальный `/review` (с экономией vision-контекста)

### Вариант А — 1 экран (одиночный стерильный аудитор)

При аудите **одного** экрана запусти отдельного **стерильного аудитора** (`invoke_subagent` другой моделью в Antigravity или `peer_consult(mode="read-only", ephemeral=true)` / изолированного read-only агента в Codex, см. `GEMINI.md` §6) со следующей инструкцией:

1. Прочитай **только**:
   - `.agents/qa-auditor-prompt.md` (содержит реестр `Intentional Deltas`: `FT-07` `bottom: 5px` на «Снять» при `tabBarDeltaPx = 0`, элементы `v1.3`)
   - `.agents/handoff/VISUAL_QA_PACKET.md`
   - Медиа из `.agents/handoff/qa-media/<screen>/` **строго по правилу экономии vision-контекста**:
     - если для шага сгенерирован `<step>-compare.png` — передай судье **ТОЛЬКО `<step>-compare.png`** (без дублирования одиночного `<step>.png`);
     - одиночные `<step>.png` передавай **ТОЛЬКО** для шагов без коллажа (`burst`-кадры `02-tap-t0.png` / `03-tap-t60ms.png`, а также `v1.3-only` / `missing`).
2. **Не читай** `TASK_PLAN.md`, `STATE.md`, исходники `src/`/`styles/` и историю изменений.
3. Проверь каждый кадр/коллаж и телеметрию Уровня 2 по чек-листу из `.agents/qa-auditor-prompt.md`.
4. Запиши структурированный отчёт с классификацией `P0 / P1 / P2 / Косметика` и вердиктом `SHIP` или `FIX` в `.agents/handoff/VISUAL_QA_REPORT.md`.

### Вариант Б — Мультиэкранный суд (авто-порог: `>= 2` экранов или `--screen=all`)

Если в пакете `>= 2` экранов, запущен `--screen=all` или пользователь указал `/visual-qa swarm`, запусти многоагентный стерильный суд (`swarm` без `fork` в Antigravity либо последовательные/параллельные волны изолированных read-only судей в Codex, см. `GEMINI.md` §6):

1. Координатор поднимает **до 6–7 стерильных ролей** (по судье на каждый проверяемый экран, вкл. `@qa-camera` и `@qa-welcome`, плюс отдельный `@qa-dynamics` для числовой телеметрии Уровня 2 из `.agents/handoff/VISUAL_QA_PACKET.md`). Каждому судье передаются **только** медиа его экрана по правилу экономии vision-контекста.
2. **Жёсткая стерильность:** в брифах разрешены ТОЛЬКО пути к `.agents/qa-auditor-prompt.md`, `.agents/handoff/VISUAL_QA_PACKET.md` и целевым PNG/коллажам; **ЗАПРЕЩЕНО** передавать `TASK_PLAN.md`, `STATE.md`, `src/`, `styles/`, `git diff` и авторские объяснения.
3. После получения вердиктов Координатор сводит единый `.agents/handoff/VISUAL_QA_REPORT.md` (`P0 / P1 / P2 / Косметика`, итоговый `SHIP` / `FIX`, с мета-строкой `taskId / HEAD`) и завершает временных воркеров.

## Чек-лист аудита живых `.mp4` скринкастов (Android 390×844)

При отправке живого `.mp4` скринкаста в чат визуальный судья работает строго по этим 9 пунктам:

1. **Область ревью:** фиксируй только дефекты, реально видимые/слышимые в текущем `.mp4`, с точными таймкодами (`MM:SS`) — не подмешивай старый бэклог.
2. **Сверка с эталоном:** перед репортом проверь `pozy-moc` или `UI_SPEC.md` (`Intentional Deltas`), чтобы не забраковать фичу v1.3 или намеренный `isPozyArmed` («Снять»).
3. **Типографика на 390px:** проверь отсутствие обрезки заголовков (`Моя поз...`, `Полн...`), 2-строчных перекосов и скрытых/обрезанных чипов (`6` по счётчику vs `5` на экране).
4. **CLS и сдвиги:** ищи прыжки высоты фото-сцены при смене хинтов/скрытии панелей и горизонтальный уезд экрана при тапе по крайним фильтрам (`scrollIntoView`).
5. **Контраст и перекрытия:** проверь текст поверх фото/зума («Портрет»), наложение цифр таймера на кнопки «Поза не выбрана», наложение тостов на таб-бар или сегменты.
6. **Священный `#34D399`:** убедись, что изумрудный цвет не протёк в неактивные контролы, критику `[2.10]` или «Якорь точки» `[AI-24]`.
7. **Реальные состояния контролов:** проверь, что `Отменить`/`Сброс` реально активируются после действий, переименование обновляет шапку/QR, выбранный стиль («Призрак») визуально отличается и передаётся в Камеру.
8. **Аудио и переходы (сверка с `audio-spec.md`):** проверь живой звук **сразу после закрытия нативного пикера файлов** (`AudioContext.resume()`), отсутствие треска/double-fire на слайдерах и Target Pitch, чистоту затворов (без примеси калимбы), русский TTS таймера (`Три, два, один`) и отсутствие системного спиннера перед mist-лоадером.
9. **Покрытия и медиа:** проверь смену `opal / sakura / mint`, отсутствие мигания обложек «Моих подборок» и совпадение масштаба/вертикали между `Фото` и `Скелет/Призрак/Контур`.

## Гейт сверки стоковых поз (`npm run qa:presets`)

Обязателен при любых правках `assets/images/pose-*.webp`, `assets/images/pack-*.webp`, `assets/packs/**/*.webp`, `src/core/presetData.js`, `src/core/stockPhotoCatalog.js`, `src/core/packPhotoCalibrations.js` или `src/core/ideaPacksCatalog*.js`:

```powershell
npm run qa:presets
```

- Запускает офлайн-герметичную проверку всех `121` стоковых WebP / `124` поз (включая `11` портретных `faceData`) через реальный каскад MediaPipe Heavy + Flip TTA + FaceLandmarker (кэш `C:\Antigravity-ref\pozy-moc-baseline\_mp-cache\`).
- Генерирует постраничные Contact Sheets `.agents/handoff/qa-media/presets/presets-sheet-01..05.png` (фото + скелет/лицо, контур и метки плеч `Л`/`П`) и падает с `exit != 0` при дрейфе координат выше порога или инверсии `Л`/`П`.
- При обновлении стоковых фото сначала перегенерируй каталог командой `node scripts/calibrate-presets.mjs`, затем прогони `npm run qa:presets` и приложи все сгенерированные `presets-sheet-*.png` стерильному визуальному ревьюеру.

## Критерий завершения
- Заполнены `.agents/handoff/VISUAL_QA_PACKET.md` и медиа `.agents/handoff/qa-media/<screen>/` (`*-compare.png` + необходимые одиночные PNG).
- Финальный `npm run qa:visual -- --strict` завершился с `exit 0` (или каждая аномалия снята решением PM, записанным в `VISUAL_QA_REPORT.md`).
- При правках стоковых фото/каталогов пройден `npm run qa:presets` (`exit 0`) и проверены все `.agents/handoff/qa-media/presets/presets-sheet-*.png`.
- Стерильный ревьюер сформировал `.agents/handoff/VISUAL_QA_REPORT.md` с явным вердиктом `SHIP` / `FIX`.
- При вердикте `FIX` — верни список `P0`/`P1` на исправление через стандартный цикл `/plan` → `/code`.
