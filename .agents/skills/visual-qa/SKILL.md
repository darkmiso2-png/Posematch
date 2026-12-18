---
name: visual-qa
description: >-
  Локальный бесплатный Visual & DOM QA Pozy (/visual-qa, Уровень 2). Двухшаговый протокол
  без внешних API: 1) съём эталона pozy-moc (--capture-ref) + сбор PNG, коллажей REF | ACTUAL,
  burst-раскадровки, DOM-телеметрии и датчиков динамики/Web Audio/toast/CLS -> VISUAL_QA_PACKET.md;
  2) стерильный /review (с экономией vision-контекста) -> .agents/handoff/VISUAL_QA_REPORT.md.
---

# Скилл: Локальный визуальный аудит (`/visual-qa`, Уровень 2)

Полностью локальный и бесплатный контур визуальной, DOM и поведенческой проверки Pozy PWA на мобильном вьюпорте `390×844 @2x` (`0` новых npm-зависимостей, `0` внешних API-ключей, офлайн-герметичный Playwright).

## Жёсткие правила
- **НЕ правь код приложения** в рамках аудита — скилл только собирает артефакты и выносит вердикт.
- **Read-Only эталон:** папка `C:\Antigravity-ref\pozy-moc\` открывается строго на чтение; эталонные снимки и кэш `_runtime/` пишутся во внешнюю папку `C:\Antigravity-ref\pozy-moc-baseline\` (вне Git).
- **Стерильность судьи (Шаг 2 обязателен к изоляции):** субагент визуального ревью получает ТОЛЬКО `.agents/qa-auditor-prompt.md`, `.agents/handoff/VISUAL_QA_PACKET.md` и медиафайлы по правилу экономии контекста ниже. **ЗАПРЕЩЕНО** передавать ему `.agents/handoff/TASK_PLAN.md`, `STATE.md`, исходники `src/`/`styles/`, `git diff` и авторские объяснения.

---

## Шаг 0 (одноразово / при обновлении эталона) — Съём эталона `pozy-moc`

Снимает Read-Only эталонные PNG и профиль динамики `ref-profile.json` во внешнюю папку `C:\Antigravity-ref\pozy-moc-baseline\<screen>\`:

```powershell
npm run qa:visual -- --capture-ref --screen=poses
```

- Поддерживает `--screen=poses|ideas|settings|gallery|calibration|all` и опциональный `--ref-url=<http://...>`.
- При первом запуске однократно кэширует React 19 ESM из `esm.sh` в `C:\Antigravity-ref\pozy-moc-baseline\_runtime\` (таймаут `8000ms`); все последующие прогоны `--capture-ref` полностью офлайн.

---

## Шаг 1 — Сбор скриншотов, `REF | ACTUAL` коллажей и телеметрии Уровня 2

Запусти офлайн-герметичный раннер Playwright для нужного экрана (`poses`, `ideas`, `settings`, `gallery`, `calibration` или `all`):

```powershell
npm run qa:visual -- --screen=poses
```

Дополнительные флаги:
- `--no-burst` — отключить серию `t0 / +60ms / +250ms` после тапа карточки.
- `--strict` — вернуть `exit 1`, если DOM-телеметрия, датчики Уровня 2 (`tabBarDeltaPx`, `clsScore`, `toastHygiene`) или `runtimeErrors` нашли хотя бы одну аномалию.

Результат Шага 1 (папка `.agents/handoff/` находится в `.gitignore`):
- PNG-кадры и парные коллажи `REF | ACTUAL` (`*-compare.png`, если есть baseline): `.agents/handoff/qa-media/<screen>/`
- Пакет телеметрии Уровня 1 + Уровня 2 (`audioScore`, `motionInventory`, `tabBarDeltaPx`, `clsScore`, `toastHygiene`, `INFO (coldSheetMount)`, дифф с `REF` и список медиа для судьи): `.agents/handoff/VISUAL_QA_PACKET.md`

---

## Шаг 2 — Стерильный визуальный `/review` (с экономией vision-контекста)

Запусти отдельного **стерильного субагента** (желательно другой моделью, чем модель разработки) со следующей инструкцией:

1. Прочитай **только**:
   - `.agents/qa-auditor-prompt.md` (содержит реестр `Intentional Deltas`: `FT-07` `bottom: 5px` на «Снять» при `tabBarDeltaPx = 0`, элементы `v1.3`)
   - `.agents/handoff/VISUAL_QA_PACKET.md`
   - Медиа из `.agents/handoff/qa-media/<screen>/` **строго по правилу экономии vision-контекста**:
     - если для шага сгенерирован `<step>-compare.png` — передай судье **ТОЛЬКО `<step>-compare.png`** (без дублирования одиночного `<step>.png`);
     - одиночные `<step>.png` передавай **ТОЛЬКО** для шагов без коллажа (`burst`-кадры `02-tap-t0.png` / `03-tap-t60ms.png`, а также `v1.3-only` / `missing`).
2. **Не читай** `TASK_PLAN.md`, `STATE.md`, исходники `src/`/`styles/` и историю изменений.
3. Проверь каждый кадр/коллаж и телеметрию Уровня 2 по чек-листу из `.agents/qa-auditor-prompt.md`.
4. Запиши структурированный отчёт с классификацией `P0 / P1 / P2 / Косметика` и вердиктом `SHIP` или `FIX` в `.agents/handoff/VISUAL_QA_REPORT.md`.

## Критерий завершения
- Заполнены `.agents/handoff/VISUAL_QA_PACKET.md` и медиа `.agents/handoff/qa-media/<screen>/` (`*-compare.png` + необходимые одиночные PNG).
- Стерильный ревьюер сформировал `.agents/handoff/VISUAL_QA_REPORT.md` с явным вердиктом `SHIP` / `FIX`.
- При вердикте `FIX` — верни список `P0`/`P1` на исправление через стандартный цикл `/plan` → `/code`.
