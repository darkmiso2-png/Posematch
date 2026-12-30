# RUNBOOK.md — Эксплуатация и полевое QA PoseMatch (Day-2 Ops)

## 1. Локальный запуск и конвейер верификации

Проект работает без сборщика (No-Bundler, нативные ES-модули) и требует локальный HTTP-сервер с поддержкой `localhost` или HTTPS (для `getUserMedia`, `DeviceOrientationEvent` и Service Worker).

### Запуск локально
```powershell
# Основной способ: встроенный статический сервер проекта (Cache-Control: no-store, отдает /.agents/handoff/ui-preview.html)
node e2e/static-server.mjs

# Оффлайн-резерв (если Node занят; без заголовка no-store):
python -m http.server 4173
```
Открыть в браузере: `http://127.0.0.1:4173/` (порт по умолчанию `4173`, переопределяется через `$env:PORT`).

### Петля верификации перед коммитом
```powershell
# Windows PowerShell 5.1 (без &&):
npm run format; if ($LASTEXITCODE -eq 0) { npm run verify }
```
Команда `npm run verify` последовательно проверяет:
1. `format:check` — форматирование Prettier (`src/`, `tests/`, `styles/`, `sw.js`, `index.html`);
2. `lint` — ESLint без предупреждений и ошибок;
3. `typecheck` — `tsc --noEmit --allowJs --checkJs` по JSDoc-контрактам;
4. `test` — все юнит- и интеграционные тесты Vitest;
5. `deadcode` — `knip` (`0 issues`);
6. `guardrails` — 6 детерминированных детекторов (`PRECACHE_URLS`, AST-чистота `src/core/`, бюджет строк, гигиена тестов/ключей, запрет сетевого egress в `src/`, неизменность замороженных `AC-n`).

Дополнительно перед ревью и релизом:
- `npm run ac:check` — сверка таблицы `Acceptance Cases (frozen)` в `.agents/handoff/TASK_PLAN.md` с замороженными `test(ac):`-коммитами ветки.
- `npm run audit` — аудит dev-зависимостей (`--audit-level=high`).
- Контроль лимита размера: файлы в `src/`, `styles/`, `scripts/`, `index.html` и доках `<= 350` строк, в `tests/` и `e2e/` — `<= 500` строк.

### CI и локальные git-хуки
- **CI (`.github/workflows/verify.yml`):** запускает `npm run verify` на `push` и `pull_request` в `master` (Node 26, `contents: read`, actions закреплены по commit SHA, `GUARDRAILS_BASE_REF=origin/master`).
- **Git-хуки (`.githooks/`):** `pre-commit` прогоняет `format:check`, `lint`, `guardrails`; `pre-push` — полный `npm run verify`. Флаг `--no-verify` запрещён.
- **Разовая активация хуков (общий `.git/config` для всех worktree):**
  ```powershell
  git -C C:\Antigravity config core.hooksPath .githooks
  ```
- **Защита ветки `master` в GitHub (ручная настройка PM):** Settings → Branches/Rulesets → запретить `force-push` и удаление ветки `master` (обязательный PR не включаем, т.к. `/ship` вливает и пушит в `master` напрямую; превентивный гейт — `pre-push`, пост-мерж контроль — CI).

---

## 2. Деплой на GitHub Pages и быстрый откат

### Деплой (`darkmiso2-png/Posematch`)
1. Убедись, что ветка `master` прошла `npm run format && npm run verify` с кодом выхода `0`.
2. При обновлении файлов оболочки (`index.html`, `styles/*`, `src/*`) подними `SHELL_CACHE_NAME` в `src/core/pwaLogic.js` (например, `posematch-shell-v2` → `posematch-shell-v3`). `CDN_CACHE_NAME` меняй только при обновлении версии `@mediapipe/tasks-vision`.
3. Зафиксируй изменения и отправь в `master`:
   ```powershell
   git add -A
   git commit -m "chore: release <версия>"
   git push origin master
   ```
4. Проверь публикацию на `https://darkmiso2-png.github.io/Posematch/` (открой в инкогнито или после обновления SW, проверь статус MediaPipe и отсутствие ошибок в Console).

### Быстрый откат
- **Безопасный откат последнего коммита без переписывания истории:**
  ```powershell
  git revert HEAD --no-edit
  git push origin master
  ```
- **Откат к известному рабочему тегу (например, `v1.2.0`):**
  ```powershell
  git revert --no-commit <bad-commit-sha>..HEAD
  git commit -m "revert: rollback to v1.2.0"
  git push origin master
  ```
- После отката также подними `SHELL_CACHE_NAME`, чтобы клиенты с активным Service Worker гарантированно обновили кэш оболочки.

---

## 3. Принудительный сброс кэша Service Worker

### В браузере на ПК (Chrome / Edge DevTools)
1. Открой **DevTools → Application → Service Workers**.
2. Нажми **Unregister** напротив `./sw.js` (или отметь **Bypass for network** для отладки).
3. Перейди в **Application → Storage** и нажми **Clear site data** (при необходимости сними галочку `Local storage`, чтобы сохранить пользовательские позы и настройки).
4. Выполни жёсткую перезагрузку (`Ctrl+Shift+R`).

### На смартфоне (Android Chrome / iOS Safari)
- **Android Chrome:** Настройки сайта (иконка замка/настроек в адресной строке) → *Удалить данные и сбросить разрешения* (или *Настройки Chrome → Настройки сайтов → Все сайты → darkmiso2-png.github.io*).
- **iOS Safari / PWA:** *Настройки iOS → Safari → Дополнения → Данные сайтов* → удалить запись для `github.io`, затем перезапустить PWA.
- **Программный путь для пользователей (реализовано, `settingsDiagnosticsSection.js`):** в Настройках сделай 5 тапов по карточке `Pozy v1.3` → откроется блок «Диагностика» с кнопкой принудительного сброса кэша SW и перерегистрации без потери пользовательских поз в `localStorage`.

---

## 4. Чек-лист полевого QA на реальном смартфоне

Перед релизом проверь на физическом устройстве (Android Chrome + iOS Safari):
- [ ] **FPS и стабильность камеры:** видоискатель держит плавный поток без фризов; при уходе в фон (`visibilitychange`) и возврате камера корректно освобождает и перезапускает сенсор; переключение «Передняя / Задняя» и «Честная передняя камера» работают без чёрного экрана.
- [ ] **Разрешения камеры и гироскопа:** при отказе в камере показывается мягкий экран «Нет доступа к камере» с Pozy и кнопками «Повторить» / «Позы»; уровень горизонта `0°` запрашивает `DeviceOrientationEvent.requestPermission()` по пользовательскому тапу на iOS.
- [ ] **Режимы наложения и Cut-out:** переключение `Скелет / Фото / Контур / Призрак` не роняет FPS; режим `Призрак` корректно строит вырезку и освобождает память при смене позы.
- [ ] **Сканирование и импорт `QR-поза`:** сгенерированный QR-код с экрана «Позы → ⋮ → QR-поза» распознаётся камерой другого телефона, открывает приложение по `#pose=v1.<base64url>` и импортирует позу без фото.
- [ ] **Офлайн-запуск PWA:** после одного онлайн-открытия (и загрузки моделей MediaPipe) включи авиарежим, запусти установленное PWA с домашнего экрана — интерфейс, пресеты и калибровка открываются и работают без сети.
- [ ] **Память Галереи и экспорт:** съёмка серии из > 10 фото, просмотр X-Ray / PiP / 50/50, скачивание JPG и удаление снимков не вызывают деградации памяти (LRU-лимит `30` кадров).

---

## 5. Локальная сборка Android APK (Capacitor 9 + нативное ядро CameraX/MediaPipe, `v1.5`)

Веб-приложение остаётся No-Bundler (без сборщика). Для Android Capacitor используется промежуточный whitelist-стейджинг `www/` (в `.gitignore`, без `sw.js`, `.wasm` и `<script type="importmap">`), который копируется в `android/app/src/main/assets/public/`, а встроенные модели MediaPipe (`pose_landmarker_lite.task`, `face_landmarker.task`) синхронизируются с проверкой SHA-256 в `android/app/src/main/assets/models/` (в `.gitignore`; `pose_landmarker_heavy.task` `30.66 МБ` запрещена в APK и докачивается on-demand / по безлимитному Wi-Fi).

### Требуемое локальное окружение (Windows без Android Studio)
- `JAVA_HOME`: `C:\Android\jdk-21` (Microsoft OpenJDK 21 LTS, портативный)
- `ANDROID_HOME` / `ANDROID_SDK_ROOT`: `C:\Android\Sdk` (`platform-tools`, `platforms;android-37.0`, `build-tools;36.0.0` / `37.0.0-rc2`)
- Опционально: `$env:POZY_MODEL_CACHE_DIR` — локальная папка с предзагруженными `.task` моделями для офлайн-синхронизации.

### Сборка подписанного Release APK (`Pozy Beta v1.5`, `arm64-v8a`, `28 МБ`) и аудит
Ключ подписи хранится строго вне Git (`C:\Android\keystore\pozy-beta-release.jks`, бэкап в `c:\PC Admin\_Backup\pozy-keystore\`, локальный конфиг `android\keystore.properties` в `.gitignore`, публичный SHA-256 сертификата — `C:\Android\keystore\pozy-cert-sha256.txt`). Для Release-сборки `verifyReleaseSigningConfig` завершается ошибкой при отсутствии ключа.
```powershell
$env:JAVA_HOME="C:\Android\jdk-21"; $env:ANDROID_HOME="C:\Android\Sdk"
$apk = "android\app\build\outputs\apk\release\app-arm64-v8a-release.apk"
$cert = (Get-Content "C:\Android\keystore\pozy-cert-sha256.txt" -Raw).Trim()

node scripts/sync-android-models.mjs --check
if ($LASTEXITCODE -eq 0) { npm run cap:stage; if ($LASTEXITCODE -eq 0) { node scripts/build-capacitor-www.mjs --check } }
if ($LASTEXITCODE -eq 0) { npx cap sync android; git checkout -- android/capacitor.settings.gradle }
if ($LASTEXITCODE -eq 0) { Push-Location android; try { .\gradlew.bat testDebugUnitTest assembleRelease --no-daemon } finally { Pop-Location } }
if ($LASTEXITCODE -eq 0) { & "C:\Android\Sdk\build-tools\36.0.0\zipalign.exe" -c -P 16 4 $apk }
if ($LASTEXITCODE -eq 0) { & "C:\Android\Sdk\build-tools\36.0.0\apksigner.bat" verify --verbose --print-certs $apk }
if ($LASTEXITCODE -eq 0) { node scripts/verify-apk-release.mjs $apk $cert }
```
- Готовый пакет для раздачи тестерам экспортируется в `C:\Antigravity\_releases\` (в `.gitignore`): `Pozy-v1.5.0-beta.1-arm64.apk` (`28.00 МБ`, `versionCode 3`, `minifyEnabled true`, `shrinkResources true`, 16 KB ELF, 7 DEX-плагинов, `0` storage/media-разрешений и `0` `datatransport`), `SHA256SUMS.txt` и памятка `TESTER_GUIDE.txt`.
- При переходе с Debug APK на подписанный Release APK старую сборку нужно предварительно удалить (`adb uninstall app.pozy.posematch`); все следующие Release-версии с тем же ключом ставятся поверх без удаления.

### Сборка Debug APK (`arm64-v8a`) и проверка 16 KB ELF
```powershell
# 1. Синк и SHA-256 аудит встроенных .task моделей
node scripts/sync-android-models.mjs; if ($LASTEXITCODE -eq 0) { node scripts/sync-android-models.mjs --check }

# 2. Стейджинг runtime-файлов в www/ (без importmap/WASM), проверка и синк в android/
npm run cap:stage; if ($LASTEXITCODE -eq 0) { node scripts/build-capacitor-www.mjs --check }; if ($LASTEXITCODE -eq 0) { npx cap sync android }

# 3. Kotlin JVM-тесты, сборка Debug APK и проверка 16 KB выравнивания (PowerShell 5.1)
$env:JAVA_HOME="C:\Android\jdk-21"; $env:ANDROID_HOME="C:\Android\Sdk"
Push-Location android; .\gradlew.bat testDebugUnitTest assembleDebug --no-daemon; Pop-Location
if ($LASTEXITCODE -eq 0) { & "C:\Android\Sdk\build-tools\36.0.0\zipalign.exe" -c -P 16 4 "android\app\build\outputs\apk\debug\app-arm64-v8a-debug.apk" }
```
- Выходной артефакт: `android\app\build\outputs\apk\debug\app-arm64-v8a-debug.apk` (`~35.2 МБ`, `minSdk 26`, `targetSdk 37`, `CameraX 1.7.0`, `tasks-vision:0.10.35`, все `.so` с 16 KB ELF `0x4000`, `0` `.wasm`, `0` storage-разрешений, `ACCESS_NETWORK_STATE` для Wi-Fi prefetch, `usesCleartextTraffic="false"`, транзитивная телеметрия `datatransport` вырезана через `tools:node="remove"`).
- Установка на подключённый смартфон по USB (Отладка по USB): `adb install -r android\app\build\outputs\apk\debug\app-arm64-v8a-debug.apk`.
- **Отладка WebView:** в `capacitor.config.json` зафиксировано `webContentsDebuggingEnabled: false` (закрытый периметр). Включать `true` допускается только локально на время USB-отладки в `chrome://inspect`, не коммитя в репозиторий.
- **Важно в git worktree (Windows junction `node_modules`):** после `npx cap sync android` проверь `git diff android/capacitor.settings.gradle` и при необходимости верни относительные пути `../node_modules/...`, чтобы не коммитить абсолютный/глубокий путь worktree.
- **Быстрый откат Android-ядра:** `git revert -m 1 <merge-sha>` после `--no-ff` слияния ветки Шага 4 в `master` без затрагивания веб-PWA (веб работает напрямую из корня репозитория с `index.html` и `<script type="importmap">`).
