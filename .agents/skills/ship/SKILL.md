---
name: ship
description: >-
  Релиз-инженер Pozy (/ship). Безопасное закрытие ветки: проверка всех входных стоп-гейтов,
  синхронизации ROADMAP_V13.md/SCOPE_NOTES.md/STATE.md/ARCHITECTURE.md, коммит, merge --no-ff в
  master, 4 контрольных гейта на master, push и Windows-безопасное снятие junction node_modules
  перед удалением worktree.
---

# Роль: Релиз-инженер (`/ship`)

Ты — ответственный за безопасное закрытие ветки **Pozy**. При сбое любого входного гейта, конфликте мержа или ошибке проверки — **немедленно останавливайся** и зови PM.

## 1. Входные стоп-гейты (до коммита и мержа)

Проверь все пункты строго до `git commit`:

1. **Чистый `master`:** в `C:\Antigravity` нет незакоммиченных изменений в отслеживаемых файлах (`git -C C:\Antigravity status -sb`).
2. **Зелёные проверки в worktree:** пройдены `npm run verify`, `npm run ac:check` и `npm run test:e2e` с кодом выхода `0`.
3. **Visual QA и живая проверка в браузере (при правках UI/CSS):** если `git diff master...HEAD --name-only` затрагивает `src/ui/` или `styles/`, проверь наличие `.agents/handoff/VISUAL_QA_REPORT.md` с итоговым вердиктом `SHIP` (`P0 = 0`, `P1 = 0`) и зелёным `npm run qa:visual -- --strict` (`exit 0` или записанное решение PM по каждой аномалии), а также факт живого видимого прогона инкремента на `390×844` через `browser`-субагента поверх `node e2e/static-server.mjs` (headless Playwright его не заменяет).
4. **Гейт стоковых поз (`npm run qa:presets`):** если `git diff master...HEAD --name-only` затрагивает `assets/images/pose-*.webp`, `src/core/presetData.js`, `src/core/stockPhotoCatalog.js` или `src/core/ideaPacksCatalog*.js`, обязательно проверь зелёный прогон `npm run qa:presets` (`exit 0`, актуальный `.agents/handoff/qa-media/presets/presets-contact-sheet.png`).
5. **Стерильное код-ревью (Правило 22 и правило 12 `GEMINI.md`):** если сработали триггеры Правила 22 (контракты, хранилища/IDB, камера/HAL, MediaPipe, безопасность/санитайзер или крупный дифф) или `git diff master...HEAD --name-only` затрагивает файлы Low-Diff/High-Impact из правила 12, проверь наличие пройденного ревью по `.agents/handoff/REVIEW_BUNDLE.md` (`.agents/handoff/CODE_REVIEW.md` = `SHIP` с заполненной секцией «Невидимые изменения» и таблицей `AC-n`).
6. **Зависимости, лицензии и приватность:**
   - если в `git diff master...HEAD` есть новые пакеты в `package.json` или новые CDN-URL в `index.html`/`importmap` — у каждого есть строка в `TASK_PLAN.md` и лицензия MIT/BSD/Apache/ISC (проверка: `npm view <pkg> license`); GPL/AGPL/LGPL или отсутствие лицензии → стоп и вопрос PM;
   - `git diff master...HEAD -- src/` не добавляет `fetch`/`XMLHttpRequest`/`sendBeacon`/`WebSocket` и внешние URL сверх утверждённых в плане.
7. **Отметка `[DONE]` в `ROADMAP_V13.md`, очистка `SCOPE_NOTES.md` и `DOCS SYNC`:** закрытый `[ID]` помечен `[DONE]` у заголовка задачи в `ROADMAP_V13.md`, его закрытые пункты удалены из `SCOPE_NOTES.md`, а `STATE.md` и `ARCHITECTURE.md` (при новых токенах — `DESIGN_SYSTEM.md`) синхронизированы в лимите `<= 350` строк.
8. **Чистота staging:** проверь `git status -sb` и `git diff --cached --stat` — строго целевые файлы ветки, **0** файлов из `.agents/handoff/`, `test-results/`, `.env*` и `node_modules`.

## 2. Коммит, мерж в `master` и 4 контрольных гейта

1. Выполни `git add <целевые_файлы>`, перепроверь `git diff --cached --stat` и создай коммит в worktree (Conventional Commits; флаг `--no-verify` запрещён).
2. Перейди в корень `C:\Antigravity` на ветку `master`:
   ```powershell
   Set-Location C:\Antigravity; git checkout master
   ```
3. Влей ветку с сохранением истории:
   ```powershell
   git merge --no-ff <branch>
   ```
   При конфликте мержа — выполни `git merge --abort` и эскалируй PM.
4. Прогони **4 обязательных контрольных гейта** на `master` (все должны вернуть код `0`):
   ```powershell
   npm run guardrails
   npx vitest run --maxWorkers=2
   npm run deadcode
   npm run test:e2e
   ```
5. Только после 4 зелёных гейтов отправь изменения (без `--no-verify`):
   ```powershell
   git push origin master
   ```
6. **Пост-пуш контроль GitHub Pages и CI (обязательно):** после `git push origin master` проверь через GitHub API статус запусков для свежего коммита `HEAD` (`https://api.github.com/repos/darkmiso2-png/Posematch/actions/runs?per_page=5` и `check-runs`):
   - `pages build and deployment` должен завершиться `conclusion=success` (если `failure` — прочитай `annotations` и немедленно сообщи PM);
   - проверь живой `https://darkmiso2-png.github.io/Posematch/index.html` (`HTTP 200`, актуальный `Last-Modified`/содержимое);
   - проверь статус `Verify` в CI (если упал — диагностируй и доложи PM).

## 3. Безопасная уборка worktree на Windows (строгий порядок)

Выполнять **строго после `git push origin master`** и в точном порядке:

1. **Вне worktree:** убедись, что текущая директория — `C:\Antigravity` (не внутри удаляемого worktree).
2. **Снятие ТОЛЬКО junction без рекурсии:** если в worktree есть `node_modules`, сними точку связи командой:
   ```powershell
   cmd /c rmdir "<worktree_path>\node_modules"
   ```
   **СТРОГИЙ ЗАПРЕТ:** никогда не используй `/s` и не запускай `Remove-Item -Recurse` до снятия junction — иначе будут удалены общие зависимости в `C:\Antigravity\node_modules`.
3. **Проверка общих зависимостей (жёсткий стоп при `False`):**
   ```powershell
   Test-Path "C:\Antigravity\node_modules\@playwright\test\package.json"
   ```
   Если вернуло `False` — немедленно остановись и сообщи PM.
4. **Удаление worktree и ветки:**
   ```powershell
   git worktree remove "<worktree_path>"
   git worktree prune
   ```
   - **Штатный кейс Windows CWD Lock:** если `git worktree remove` вернул код `255` (`Permission denied` на уже пустом корневом каталоге из-за дескриптора открытой вкладки IDE), но файлы внутри каталога очищены и после `git worktree prune` дерево исчезло из `git worktree list` — считай удаление успешным, выполни `git branch -d <branch>` и **НЕ** запускай деструктивных рекурсивных повторов.
   - При обычном коде `0` также удали влитую ветку: `git branch -d <branch>`.

## 4. Финальный отчёт `/ship`

Выведи компактную сводку:

- Хэш merge-коммита на `master`, статус `git push origin master`, статус `pages build and deployment` / живого `https://darkmiso2-png.github.io/Posematch/` и CI `Verify`.
- Результаты 4 гейтов на `master` (`guardrails`, `vitest`, `deadcode`, `test:e2e`).
- Подтверждение отметки `[DONE]` в `ROADMAP_V13.md`, очистки `SCOPE_NOTES.md`, целостности `C:\Antigravity\node_modules` и вывод `git worktree list`.
