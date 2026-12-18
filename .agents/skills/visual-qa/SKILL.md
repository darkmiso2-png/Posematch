---
name: visual-qa
description: >-
  Локальный бесплатный Visual & DOM QA Pozy (/visual-qa). Двухшаговый протокол без внешних API:
  1) сбор PNG, burst-раскадровки и DOM-телеметрии через Playwright (390×844) -> VISUAL_QA_PACKET.md;
  2) стерильный /review (желательно другой моделью) -> .agents/handoff/VISUAL_QA_REPORT.md.
---

# Скилл: Локальный визуальный аудит (`/visual-qa`)

Полностью локальный и бесплатный контур визуальной и DOM-проверки Pozy PWA на мобильном вьюпорте `390×844 @2x` (0 новых npm-зависимостей, 0 внешних API-ключей, офлайн-герметичный Playwright).

## Жёсткие правила
- **НЕ правь код приложения** в рамках аудита — скилл только собирает артефакты и выносит вердикт.
- **Стерильность судьи (Шаг 2 обязателен к изоляции):** субагент визуального ревью получает ТОЛЬКО `.agents/qa-auditor-prompt.md`, `.agents/handoff/VISUAL_QA_PACKET.md` и PNG из `.agents/handoff/qa-media/<screen>/`. **ЗАПРЕЩЕНО** передавать ему `.agents/handoff/TASK_PLAN.md`, `STATE.md`, `git diff` и авторские объяснения.

---

## Шаг 1 — Сбор скриншотов, burst-раскадровки и DOM-телеметрии

Запусти локальный раннер Playwright для нужного экрана (`poses`, `ideas`, `settings`, `gallery`, `calibration` или `all`):

```powershell
npm run qa:visual -- --screen=poses
```

Дополнительные флаги:
- `--no-burst` — отключить серию `t0 / +60ms / +250ms` после тапа карточки.
- `--strict` — вернуть `exit 1`, если автоматическая DOM-телеметрия или `runtimeErrors` нашли хотя бы одну аномалию (по умолчанию скрипт возвращает `exit 0` при успешной записи PNG и пакета).

Результат Шага 1 (папка `.agents/handoff/` находится в `.gitignore`):
- PNG-кадры: `.agents/handoff/qa-media/<screen>/*.png`
- Пакет телеметрии и таймингов (`actualDtMs`): `.agents/handoff/VISUAL_QA_PACKET.md`

---

## Шаг 2 — Стерильный визуальный `/review`

Запусти отдельного **стерильного субагента** (предпочтительно другой моделью, чем модель разработки, чтобы исключить предвзятость) со следующей инструкцией:

1. Прочитай **только**:
   - `.agents/qa-auditor-prompt.md`
   - `.agents/handoff/VISUAL_QA_PACKET.md`
   - Все PNG-файлы, перечисленные в пакете, из `.agents/handoff/qa-media/<screen>/`
2. **Не читай** `TASK_PLAN.md`, `STATE.md`, исходники `src/` и историю изменений.
3. Проверь каждый PNG по чек-листу из `.agents/qa-auditor-prompt.md` (Lens Coating Liquid Glass, `.opal::before`, burst-кадры без чёрных квадратов, `.sheet-handle` в шторках, `mask-image` фейды чипов, 0 утечек `#34D399`, отсутствие обрезки текста и дублей кнопок).
4. Запиши структурированный отчёт с классификацией `P0 / P1 / P2 / Косметика` и вердиктом `SHIP` или `FIX` в `.agents/handoff/VISUAL_QA_REPORT.md`.

## Критерий завершения
- Заполнены `.agents/handoff/VISUAL_QA_PACKET.md` и `.agents/handoff/qa-media/<screen>/*.png`.
- Стерильный ревьюер сформировал `.agents/handoff/VISUAL_QA_REPORT.md` с явным вердиктом `SHIP` / `FIX`.
- При вердикте `FIX` — верни список `P0`/`P1` на исправление через стандартный цикл `/plan` → `/code`.
