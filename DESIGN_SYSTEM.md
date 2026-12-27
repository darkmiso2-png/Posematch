# DESIGN_SYSTEM.md — Дизайн-система Pozy (Lens Coating Liquid Glass)

Документ составлен строго по реальным CSS-файлам проекта (`styles/tokens.css`, `styles/glass.css`, `styles/controls.css`, `styles/layout.css`, `styles/squircle.css`, `styles/tabBar.css`, `styles/tabBarArmed.css`, `styles/sheet.css`, `styles/mistLoader.css`, `styles/camera*.css`, `styles/calibration.css`, `styles/gallery*.css`).

---

## 1. Визуальное направление: Lens Coating Liquid Glass

Интерфейс Pozy строится на сочетании тёмного оптического фона (`#0e1014`), двух уровней стекла и динамического «просветления линзы» (Lens Coating):

- **Clear Glass (`.clear-glass`)** — лёгкое прозрачное стекло поверх живого видоискателя и сцен (`rgba(14, 16, 20, 0.3)`, `blur(12px) saturate(160%)`).
- **Liquid Glass (`.glass`, `.glass--strong`)** — плотное полупрозрачное стекло для таб-бара, доков, карточек и шторок (`rgba(18, 21, 28, 0.7)` / `0.88`, `blur(18px) saturate(180%)` / `blur(22px) saturate(190%)`).
- **Оптическая кромка (`.opal::before`)** — 1px градиентная рамка `--opal-rim`, угол которой (`--opal-angle`, по умолчанию `135deg`) динамически смещается от `pointermove` / гироскопа (`src/ui/opalGlint.js`).
- **Жемчужный CTA (`.btn-pearl`)** — высококонтрастная светлая кнопка (`--pearl: #f4f6fa`, `--pearl-ink: #0e1014`) с мягким ореолом цвета активного покрытия (`--coat-pearl-ring`).
- **Фоновое свечение (`.ambient-bg`)** — 3 размытых пятна (`filter: blur(56px)`) из `--coat-ambient-1..3`, плавно перекрашивающихся за `300ms` при смене покрытия через `@property --coat-*`.

---

## 2. CSS-переменные (`styles/tokens.css`)

### Базовые цвета, текст и семантика
На `:root` задано `color-scheme: dark` (тёмные нативные контролы и полосы прокрутки браузера).

| Переменная | Значение | Назначение |
| --- | --- | --- |
| `--bg-outer` | `#07090c` | Внешний фон (десктоп, `body` `#06080d`) |
| `--bg-app` | `#0e1014` | Основной фон `.app-shell` |
| `--bg-panel` | `#131720` | Поверхность панелей / `.app-notice` |
| `--bg-card` | `#1c222f` | Базовая карточка / `.btn` |
| `--bg-elevated` | `#232b3b` | Приподнятая поверхность |
| `--border-card` | `rgba(255, 255, 255, 0.08)` | Деликатная граница |
| `--border-strong` | `rgba(255, 255, 255, 0.16)` | Акцентная граница |
| `--ink` / `--text-main` | `#f8fafc` / `#f3f6fc` | Основной текст |
| `--ink-2` / `--text-muted` | `#a2abbc` / `#9aa5b8` | Вторичный текст и подписи |
| `--ink-3` / `--text-dim` | `rgba(162, 171, 188, 0.52)` / `#667287` | Приглушённый текст |
| `--pearl` / `--pearl-ink` | `#f4f6fa` / `#0e1014` | Жемчужная заливка CTA и активных капсул |
| `--danger` / `--danger-bg` | `#f87171` / `rgba(248, 113, 113, 0.14)` | Ошибки, деструктивные действия |
| `--warn-amber` / `--warn-amber-bg` | `#f59e0b` / `rgba(245, 158, 11, 0.12)` | Мягкие предупреждения (`[0.13]` fallback / пустые состояния) |
| `--vig-top` / `--vig-bottom` | Тёмные вертикальные градиент-скримы (`0.62` / `0.78`) | Читаемость верхних и нижних подсказок поверх фото-сцен |
| `--calib-tool-disabled` | `rgba(162, 171, 188, 0.54)` | Выровненный disabled-контраст кнопок Калибровки (`opacity: 1`) |
| `--accent-cyan` / `--accent-amber` / `--accent-red` | `#00e5ff` / `#ffab40` / `#ff5252` | Статусные индикаторы (`.dot`, `.app-notice`; готовность `.dot.ready` и `.app-notice--success` переведены с удалённого `--accent-green` на `--coat-c4` / `--coat-rim-4` / `--coat-ambient-2`) |

> **Правило сигнального зелёного:** `#34D399` используется строго для оптического подтверждения (`locked` / совпадение `>= 85%` в Камере и Галерее, портретный `is-lock` `[AI-40]`, уровень горизонта `0°` `.is-level`, попадание в целевой наклон `.cam-pitch-wrap.is-locked` `[2.7]` и состояние `.is-locked` тренажёров Шага 5 `>= 85%` / Шага 7 `4/4` в `styles/welcomeTrainers.css`). На остальных шагах Welcome, в Калибровке, опциях поз, `Best-Shot Burst` (`[2.2]`), плейлистах (`[3.1]`), «Якоре точки» (`[AI-24]`) и разборе X-Ray (`[2.10]`) `#34D399` не применяется — там используются цвета покрытия `--coat-*`.

### Стекло, радиусы и пружины
| Группа | Переменные и значения |
| --- | --- |
| **Clear Glass** | `--clear-bg: rgba(14, 16, 20, 0.3)`, `--clear-bg-hover: rgba(14, 16, 20, 0.48)`, `--clear-blur: blur(12px) saturate(160%)`, `--clear-border: 1px solid rgba(255, 255, 255, 0.12)`, `--clear-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.15), 0 4px 16px rgba(0, 0, 0, 0.24)` |
| **Liquid Glass** | `--glass-bg: rgba(18, 21, 28, 0.7)`, `--glass-strong: rgba(14, 17, 23, 0.88)`, `--glass-soft: rgba(255, 255, 255, 0.06)`, `--glass-blur: blur(18px) saturate(180%)`, `--glass-border: 1px solid rgba(255, 255, 255, 0.14)` |
| **Концентрические радиусы и пропорции** | `--r-tab-out: 28px`, `--p-tab: 5px`, `--r-tab-in: 23px`; `--r-card: 24px`, `--p-card: 16px`; `--r-seg-out: 20px`, `--p-seg: 4px`, `--r-seg-in: 16px`; `--r-ctl: 14px`, `--radius-card: 14px`, `--r-full: 999px`; `--ratio-card-pose: 10 / 11`, `--ratio-card-pack: 4 / 3`, `--photo-bleed-scale: 1.035` |
| **Кривые анимации** | `--spring: cubic-bezier(0.22, 1, 0.36, 1)`, `--spring-snappy: cubic-bezier(0.34, 1.32, 0.64, 1)` |

### 4 палитры просветления (`data-coating` на `<html>` / `document.documentElement`)
Анимируются через CSS `@property --coat-*` на `:root` (`300ms ease`, отключается при `prefers-reduced-motion: reduce`), а `--opal-rim`, `--glass-shadow` и `--pearl-shadow` переобъявлены на `[data-coating]` (Опал по умолчанию и первым в ряду):

| Токен | `opal` (по умолчанию) | `sakura` | `champagne` | `mint` («Лунный лёд») |
| --- | --- | --- | --- | --- |
| `--coat-c1` | `#c7d2fe` | `#fbcfe8` | `#fef3c7` | `#f1f5f9` |
| `--coat-c2` | `#f9a8d4` | `#f472b6` | `#dda458` | `#72b8f8` |
| `--coat-c3` | `#fde68a` | `#f9a8d4` | `#fde68a` | `#bae6fd` |
| `--coat-c4` | `#99f6e4` | `#e9d5ff` | `#f5d0b5` | `#e2e8f0` |
| `--coat-spark-mid` | `#fef3c7` | `#fce7f3` | `#fffbeb` | `#e0f2fe` |
| `--coat-pearl-ring` | `rgba(199, 210, 254, 0.38)` | `rgba(244, 114, 182, 0.38)` | `rgba(221, 164, 88, 0.36)` | `rgba(114, 184, 248, 0.38)` |

---

## 3. Шрифты и типографика

- **Основной стек (`styles/tokens.css`):** `"Inter", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif` с `-webkit-font-smoothing: antialiased`.
- **Моноширинный стек (`styles/sheet.css`, поле импорта JSON):** `ui-monospace, SFMono-Regular, Menlo, monospace` (`11.5px / 1.45`).
- **Цифры без скачков ширины:** класс `.tabnum` (`font-variant-numeric: tabular-nums`) обязателен для процентов совпадения, таймеров, счётчиков серий и ползунков.
- **Типовые размеры:** заголовки шторок `15.5px` (`700`, `-0.015em`), CTA `.btn-pearl` `14px` (`600`), кнопки действий `13px` (`600`), сегменты/тосты `12.5px` (`500`), подписи таб-бара `9.5px` (`500–600`).

---

## 4. Мобильные вьюпорты и Safe Area

- **Мета-тег (`index.html`):** `<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />`.
- **Колонка приложения (`.app-shell` в `styles/layout.css`):**
  - `width: 100%; max-width: var(--app-max-width);` (`480px`, центрирование на десктопе `margin: 0 auto`).
  - `height: 100dvh; overflow: hidden; isolation: isolate;`.
- **Токены Safe Area (`styles/tokens.css`):**
  ```css
  --safe-top: env(safe-area-inset-top, 0px);
  --safe-right: env(safe-area-inset-right, 0px);
  --safe-bottom: env(safe-area-inset-bottom, 0px);
  --safe-left: env(safe-area-inset-left, 0px);
  ```
- **Отступы экранов и фиксированных элементов:**
  - Обычный `.screen`: `overflow-x: hidden; scrollbar-width: none;` (и `.screen::-webkit-scrollbar { display: none }`), `padding: calc(14px + var(--safe-top)) max(14px, var(--safe-right)) calc(132px + var(--safe-bottom)) max(14px, var(--safe-left))` (запас под плавающий таб-бар и кнопку Pozy); на экранах «Идеи», «Позы» и «Настройки» — `calc(138px + var(--safe-bottom))`, а в режиме «Собрать серию» на «Позах» дополнительно `+ calc(168px + var(--safe-bottom))`.
  - `#screen-camera` и `#screen-calibration`: `padding-bottom: calc(14px + var(--safe-bottom))` (таб-бар скрыт).
  - `.topbar`: скрыт (`display: none`); `.cam-top`: `top: calc(16px + var(--safe-top))`; `.cam-bottom`: `bottom: calc(20px + var(--safe-bottom))`.
  - `.tab-wrap`: `bottom: calc(16px + var(--safe-bottom))`; `.sheet`: `max-height: 88dvh; overflow-x: hidden; overscroll-behavior: contain; scrollbar-width: none;` (и `.sheet::-webkit-scrollbar { display: none }`), `padding-bottom: calc(26px + var(--safe-bottom))`, непрозрачный фон `#141822` с выездом по `translateY`, верхней ручкой `.sheet-handle` (`38×4px`), кромкой `.sheet.opal::before { inset: 0; padding: 1px }` (без вылета за скролл-область) и затемнением на `.sheet-bg::before` (`0.32s`).
  - Безопасная зона тостов (`.app-toast`): по умолчанию `bottom: calc(112px + var(--safe-bottom))`; в Камере `168px` / `292px` (при открытом доке); в Галерее `320px` (при наличии кадров).
- **Тестовые мобильные вьюпорты для превью и ревью:** `390×844` (iPhone 14/15), `375×667` (SE, компактная высота), `430×932` (Pro Max).

---

## 5. Карта слоёв (`z-index`)

Все глобальные слои живут внутри `.app-shell` (`isolation: isolate`):

| `z-index` | Элемент / Селектор | Файл |
| --- | --- | --- |
| `0` | `.ambient-bg` (фоновое свечение) | `styles/glass.css` |
| `2` | `.screen`, `.topbar`, `#photo-overlay` (фото-слой камеры) | `styles/layout.css`, `styles/cameraStyleOverlay.css` |
| `4` | `.cam-vignette-top`, `.cam-vignette-bottom` | `styles/camera.css` |
| `5` | `.cam-grid` (сетка `3×3`) | `styles/cameraGuides.css` |
| `6` | `.cam-aspect-mask` (маска формата кадра) | `styles/cameraGuides.css` |
| `7` | `.cam-horizon` (уровень горизонта `0°`), `.gal-xray-whisper` (Clear Glass полоса-шёпот X-Ray, Корзина 2) | `styles/cameraGuides.css`, `styles/galleryWaveB.css` |
| `8` | `.shutter-flash` (вспышка спуска) | `styles/layout.css` |
| `9` | `.cam-spot-anchor` (перетаскиваемый «Якорь точки» `[AI-24]`) | `styles/cameraWaveBBurstPlaylist.css` |
| `12` | `.viewport-box::after` (кроссфейд камеры), `.cam-pitch-wrap` (`[2.7]`), `.calib-pitch-btn` | `styles/camera.css`, `styles/cameraPitchGauge.css`, `styles/calibrationMode.css` |
| `22` | Оптическая лупа `112px` в Калибровке | `styles/calibration.css` |
| `28` | `.cam-bottom` (док и строка затвора Камеры) | `styles/camera.css` |
| `30` | `.cam-top` (однострочная шапка Камеры) | `styles/cameraHeader.css` |
| `31` | `.cam-countdown` (крупный отсчёт `3 · 2 · 1`) | `styles/cameraGuides.css` |
| `32` | `.tab-bottom-scrim`, оверлей записи позы 3с | `styles/tabBar.css`, `styles/camera.css` |
| `34` | `.cam-denied-overlay` (экран «Нет доступа к камере») | `styles/camera.css` |
| `36` | `.cam-floating-notice` (баннер уведомлений Камеры) | `styles/camera.css` |
| `38` | `.cam-fly-shot` (полёт снимка), `.series-dock-wrap` (плашка серии) | `styles/cameraFx.css`, `styles/posesSheets.css` |
| `40` | `.tab-wrap` (плавающий концентрический таб-бар) | `styles/tabBar.css` |
| `45` | `.cam-screen-flash` (экранная вспышка передней камеры) | `styles/cameraGuides.css` |
| `48` | `.app-toast` (системный тост, не рисуется поверх шторок) | `styles/controls.css` |
| `54` | `.precrop-screen` (полноэкранный darkroom Pre-Crop одной позы) | `styles/preCrop.css` |
| `60` | `.sheet-bg` (нижние шторки `BottomSheet`, верхний модальный слой) | `styles/sheet.css` |
| `61` | `.welcome-cinema-overlay` (9-шаговый кино-онбординг `[WELCOME-V13]`) | `styles/welcomeOverlay.css` |
| `62` | `.deep-mist-overlay` (Deep Evening Ambient Mist Loader) | `styles/mistLoader.css` |

---

## 6. Эталонные компоненты из кода

### Компонент 1: Стеклянная поверхность с оптической кромкой (`.glass.opal` и `.btn-pearl` — `styles/glass.css`)
```css
.glass {
  position: relative;
  background: var(--glass-bg);
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  border: var(--glass-border);
  box-shadow: var(--glass-shadow);
}
.opal::before {
  content: "";
  position: absolute;
  inset: -1px;
  border-radius: inherit;
  padding: 1px;
  background: var(--opal-rim);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  mask-composite: exclude;
  pointer-events: none;
}
.btn-pearl {
  width: 100%;
  padding: 13px 18px;
  border-radius: var(--r-seg-in);
  background: linear-gradient(135deg, #ffffff 0%, var(--pearl) 65%, #e7edf6 100%);
  color: var(--pearl-ink);
  font-size: 14px;
  font-weight: 600;
  box-shadow: var(--pearl-shadow);
}
```
*Использование:* основные карточки, таб-бар, морфинг-док камеры и главные CTA-кнопки («Сохранить» в Калибровке). Для лёгких оверлеев поверх видеопотока вместо `.glass` используется `.clear-glass`.

### Компонент 2: Жидкий тумблер и концентрические сегменты (`.switch` и `.seg-track` — `styles/controls.css`)
```css
.seg-track {
  position: relative;
  display: grid;
  gap: 4px;
  padding: var(--p-seg);
  border-radius: var(--r-seg-out);
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.09);
}
.seg-sliding-thumb {
  border-radius: var(--r-seg-in);
  background: linear-gradient(
    var(--opal-angle),
    color-mix(in srgb, var(--coat-c1) 26%, rgba(255, 255, 255, 0.14)),
    color-mix(in srgb, var(--coat-c2) 22%, rgba(255, 255, 255, 0.08))
  );
  border: 1px solid var(--coat-rim-1);
  transform: translate3d(calc(var(--seg-index, 0) * (100% + 4px)), 0, 0);
  transition: transform 320ms var(--spring-snappy), box-shadow 300ms ease;
}
.switch.is-on {
  background: linear-gradient(
    var(--opal-angle),
    color-mix(in srgb, var(--coat-c1) 54%, #181c2a),
    color-mix(in srgb, var(--coat-c2) 72%, #181c2a)
  );
  border-color: var(--coat-rim-1);
  box-shadow: 0 0 12px var(--coat-glow-soft);
}
```
*Использование:* концентричность соблюдается формулой `r_out = r_in + padding` (`20px = 16px + 4px`). Во всех анимациях обязательно предусмотрен `@media (prefers-reduced-motion: reduce)`.

### Компонент 3: Плавающий концентрический таб-бар (`.tab-bar` — `styles/tabBar.css`)
```css
.tab-bar {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 64px minmax(0, 1fr) minmax(0, 1fr);
  align-items: center;
  gap: 4px;
  padding: var(--p-tab); /* 5px */
  border-radius: var(--r-tab-out); /* 28px; внутренние кнопки --r-tab-in: 23px */
  overflow: visible;
}
```
*Использование:* 5-слотовая нижняя навигация (`Позы` с сеткой `2×2`, `Идеи` с SVG-компасом на `--coat-*` без `#34D399`, центральный слот Пози / Камера `52×52px` с вылетом `margin-top: -20px`, круглым утопленным оптическим гнездом `.tab-cam-btn::before` (`border-radius: 50%`), тактильным прожатием `translateY(2px) scale(0.94)` и круглым ореолом `.is-armed::after` с `tabBarDeltaPx = 0px`, `Галерея`, `Настройки`) на слое `z-index: 40` над затемняющей подложкой `.tab-bottom-scrim` (`z-index: 32`).

### Компонент 4: Deep Evening Ambient Mist Loader (`.deep-mist-overlay` и `.mist-pill` — `styles/mistLoader.css`)
- **3 GPU-слоя тумана (`.deep-mist-blob--1..3`):** радиальные градиенты на `--coat-c1..c4`, анимируются строго через `transform` и `opacity` (`animation-play-state: paused` в скрытом состоянии).
- **Объёмная пилюля (`.deep-mist-pill.mist-pill`):** отдельный слой бегущего блика `.mist-pill-sheen`, мини-Pozy (`30×30px`, хореография глаз в `scanning`, `happy` + `--coat-*` рамка в `ready`) и жемчужно-опаловая точка `.mist-dot` с импульсным кольцом `.mist-dot-ring`.
- **Инварианты:** 0 `#34D399` (готовность строится строго через `--coat-*`), 0 тостов, ровная плотность тёмной вуали (`0.90/0.94/0.97`) между фазой 1 и фазой 2 без скачка яркости и со стартовым `.is-boot` слоем, `backdrop-filter` активен на `.is-active` и `[data-phase="dissolving"]`, полная остановка анимаций в `@media (prefers-reduced-motion: reduce)`.
- **Производительность скролла и тач-поведение (`styles/layout.css`):** на скроллящихся карточках, списках, чипсах (`:not(.is-active)`) и бейджах `backdrop-filter` отключён в пользу лёгких полупрозрачных слоёв палитры Lens Coating; глобально заданы `-webkit-tap-highlight-color: transparent` и `user-select: none` (выделение сохранено для `input`, `textarea`, `[contenteditable="true"]` и области лога «Диагностики»).

### Компонент 5: Режимы трекинга Калибровки и Zero-CLS панель (`styles/calibrationMode.css`, `[0.13]` / `[AI-40]` / `[2.7]`)
- **3-вкладочный сегмент `.calib-mode-track.seg-track.seg-track--3.glass.opal`:** в вертикальном flex-контейнере переопределяет `flex: 0 0 auto; width: 100%; height: 38px;` (`Скелет | Силуэт | Портрет`, `.seg-item` `28px`, 0 `#34D399`).
- **Zero-CLS док `.calib-mode-controls` (`height: 88px`):** в `Скелет` содержит `.calib-layer-dock` (`38px`) + `.calib-dock` (`42px`), в `Силуэт` — `.calib-sil-opacity-bar` (`38px`, ползунок «Видимость 62%`) + `.calib-dock.calib-dock--2` (`42px`), в `Портрет` — `.calib-face-style` (`38px`, `Фото | Контур`) + `.calib-dock.calib-dock--2` (`42px`), давая `0px` сдвига высоты `.calib-stage`.
- **Чип целевого наклона `.calib-pitch-btn` (`z-index: 12`, `top: 52px` / `12px` в `.is-no-framing-bar`):** циклический выбор `Авто -> Снизу -15° -> Уровень глаз 0° -> Сверху +15°` в `--coat-*` (0 `#34D399`).
- **Живые пилюли Pozy (`.calib-status-chip`, `.calib-sparse-card`, `.calib-face-error-card`, `bottom: 36px`, `z-index: 11`):** без верхнего бейджа над фото; `.calib-canvas-slot.is-no-framing-bar` сокращает `padding-top` до `12px`, обёртка `.pozy-squircle--chip` (`22×22px`) оборачивает `createSquircleMascot({ size: "mini", interactive: false, active: false })`, а загрузка вырезки/лица использует штатный Deep Mist Loader (`styles/mistLoader.css`) без CSS-шиммеров.

### Компонент 6: Волна A — Pre-Crop (`[0.12]`), Import/Share (`[0.15]`) и Калибровка `[AI-45]`
- **Pre-Crop одной позы (`styles/preCrop.css`, `z-index: 54`, Корзина 2 — Коллаж `AI-35` удалён):** полноэкранный darkroom-этап `‹ Назад | Выдели позу | Сброс` с рамкой `0..100%` (pan перетаскиванием внутри), 4 опаловыми L-уголками (`44×44px`), сеткой третей, кликабельной строкой Пози `.precrop-pozy-whisper`, Opal Layer 2 чипами `Свободно | 3:4 | 4:3 | 1:1` и 1 Pearl CTA «Найти позу».
- **Шторка «Новая поза из фото» (Компромисс C, `styles/posesUploadSheet.css`):** 1 воздушная Opal-карточка `.upload-dropzone` («Выбрать фото из галереи», иконка `gallery`, 0 пунктира, 0 облака `↑`, `.is-dragover`) + 1 безрамочная кликабельная строка Пози `.upload-pozy-whisper` (мини-сквиркл, `wink`, `playMentorTip`).
- **Шторки импорта и Web Share Target (`styles/importSheets.css`):** карточки ошибок `.upload-alert-card--danger` / `--warn` (`Мало места для новых поз` + `Открыть «Мои»`), чистое 4:3 превью `shareTarget` (`1..4` фото без сырых имён/МБ), 0 `#34D399`.
- **Калибровка `[AI-45]` (`styles/calibrationUnclump.css`):** 4-кнопочный тулбар `.calib-dock--4` (`Отменить | Л ↔ П | Отразить | Сброс`) с выровненным disabled-контрастом (`--calib-tool-disabled`), цветовая кодировка сторон `--coat-c1`/`--coat-c2` + плечевые бейджи `Л`/`П`, тихая встроенная пилюля `.calib-unclump-pill` (`.pozy-squircle--chip`, `bottom: 34px`, 0 `.app-toast`) и фиксированная строка подсказки `.calib-framing-hint` (`height: 34px`, `.pozy-squircle--inline`).

### Компонент 7: Волна B — Наклон (`[2.7]`), Burst (`[2.2]`), Плейлист + Якорь (`[3.1]`/`[AI-24]`) и X-Ray Разбор (`[2.10]`)
- **Шкала целевого наклона (`styles/cameraPitchGauge.css`, `z-index: 12`):** правая вертикальная Clear Glass капсула `.cam-pitch-gauge` (`32×152px`) с целевой зоной `--coat-c1` и живой точкой; `#34D399` разрешён строго внутри `.cam-pitch-wrap.is-locked`. iOS-пилюля разрешения `.cam-pitch-perm-wrap` оформлена в `--coat-*` (0 `#34D399`).
- **Умная серия, плейлист и единый слот над затвором (`styles/cameraWaveBBurstPlaylist.css`):** 3-сегментное кольцо `.shutter .burst-seg` (`--coat-c1`/`--coat-c2`), in-place бейдж `.thumb-count-badge`, арбитр слота `(1) .cam-burst-pill > (2) .cam-pitch-perm-wrap > (3) .cam-series-row` (`cameraWaveBSlot.js`), капсула `.cam-playlist-pill` (`42px`) и круглая кнопка `.cam-anchor-btn` (`40×40px`).
- **«Якорь точки» `.cam-spot-anchor` (`z-index: 9`):** перетаскиваемая опаловая метка `72×26px` с клампом `min(y%, calc(100% - 250px - var(--safe-bottom, 0px)))` (без перекрытия дока на `375×667` и `390×844`) и предупреждением дрейфа в `--warn-amber` (0 `#34D399`).
- **Галерея Burst + X-Ray Вариант C — Glass (`styles/galleryWaveB.css`, `styles/galleryXray.css`, `styles/galleryCompare.css`):** рамка серии `.gal-burst-group` + инлайн-бейдж `.gal-best-inline` (`★ Лучший кадр серии` в `--coat-c2`); тяжёлая карточка `#gal-xray-card` удалена (Корзина 2) — вместо неё кликабельные светящиеся суставы `.gal-xray-joint-hit` (`--coat-c2`, `pointer-events: auto` только на суставах) и 1-строчная Clear Glass полоса-шёпот `.gal-xray-whisper` (мини-Пози + `(1/3 ›)`) над `Эталон | Разбор`, обновляемая in-place без перезапуска `.gal-xray-scanner`; PiP с бейджем `⤢ 50/50`, штампы 50/50 `7px`, чип `Разбор` с микро-точкой `.gal-chip-dot` (0 `#34D399` вне `[data-xray-tier="lock"]`).

### Компонент 8: Корзина 2 — Камера, Калибровка и Пози-наставник (`basket_two_redesign_v13`)
- **Оптический HUD `%` (`styles/cameraHeader.css`):** `<button id="hud-pill" class="hud-pill is-optical">` без внешней капсулы (`24×24` SVG-кольцо + белая риска порога + `15px` `tabular-nums`, `backdrop-filter: none`) и парящий `#hud-hint`; кликабельные пилюли HUD открывают 1-тап шёпот Пози `#cam-hud-whisper` (`3.5s`).
- **Арбитраж слоёв A:** `.has-morph-open` скрывает шкалу наклона, плейлист, метку на полу и HUD-шёпот.
- **Симметричный док `Вид` (`styles/cameraDock.css`, `styles/cameraStyleOverlay.css`):** 4 ряда без скачка высоты (`[Стиль | Подгонка] + [×]` с `gap: 8px` → кнопки `37px` → слайдер `28px` без `−/+` с лейблом `min-width: 64px` → 1 строка Пози `.dock-mentor-bar`).
- **Карточка «Поза не выбрана» (`styles/cameraNoPose.css`):** сияющая AI-кнопка «✦ Подкинь идею» (`camAiSheen`, без тёмного `drop-shadow`) → `Выбрать позу | Из фото` (`grid-template-columns: 1.22fr 1fr`) → «Снимать без позы».
- **Калибровка A+B (`styles/calibration*.css`):** Empty-state `#calib-no-human-card` (`puzzled`-Пози, Pearl «Выбрать другое фото» + opt-in «Расставить вручную»), full-bleed сцена (`+40px`), Clear Glass `∠ Ракурс` (`top: 12px`, 0 CLS), живая строка `.calib-pozy-strip`, soft-disabled `.is-soft-disabled` `QR` и 4 кнопки `↩ Отменить | Л ↔ П | Отразить | ↺ Сброс`.
- **Бейдж «Скоро» (`.lang-opt-badge`, `styles/sheetViews.css`):** нейтральный приглушённый штамп `6.5px` без `--coat-rim-1`.

### Компонент 9: Раздел «Идеи» v1.3, 17 пилюль Пози-наставника и «Подкинь идею» (`[IDEAS-V13 / Часть 1]`)
- **Токены (`styles/tokens.css`):** `--ratio-card-editorial`, `--hero-media-w`, `--idea-poster-scrim`.
- **Витрина (`styles/ideas.css`, `ideasHeroShelves.css`, `ideasCards.css`, `ideasParity.css`):** живая оптическая пилюля `.ideas-surprise-btn.opal` (Deep Mist sheen DNA), асимметричная обсидиановая Hero-карточка (`#0C0F16`, плоский кикер `Выбор Pozy`, `★ Signature` только при `tier === "signature"`, чистое `3:4` фото справа, `0` текста поверх кадра, тизер `rgba(248, 250, 252, 0.7)`), автоскрытие пустых полок без заглушек, full-bleed постеры `3:4`, `0` `backdrop-filter: blur` на карточках/чипах/бейджах, `0` `·` и `0` `#34D399`.
- **Шторки и интерактивный наставник (`styles/ideasSheets.css`, `ideasCoach.css`, `ideasPoseDetail.css`):** плотное тело `.sheet--v13`, 17 интерактивных пилюль `<button class="idea-cond-chip" aria-pressed>` (`.pozy-squircle--director` `24×24px`, 1-тап объяснение на «ты» прямо в плашке Пози, `wink` `680ms`, `acrobatics` с `.is-warmup` и `warmupNote`, `0` тостов), сетка `2×2` / `2+3` (`data-count`).
- **Tinder-колода «Подкинь идею» (`styles/ideasSurprise.css`, `ideasSurpriseDeck.css`):** карточки `228×304px` (`180×240px` SE), `.pozy-squircle--head` `28×28px`, свайп вправо `+ В мой сет` + шапка `✓ В сете N` и `↩ Undo`, свайп влево `Дальше`, 2 нижних CTA `Ещё вариант` / `Снять сейчас` (без режима «Сет из 3»).

### Компонент 10: Маскот Пози — Вариант D («Кнопка-Чиби», `styles/squircle.css`, `src/ui/squircleSvg.js`)
- **Геометрия и оптика (`viewBox="0 0 64 64"`):** обсидиановый 3D-кабошон оптической линзы `240°` с ушками Killer Queen, опаловыми гранями на `--coat-c1..c4`, внутренней 3D-фаской, выпуклым бликом, концентрическим кольцом объектива, ромбовидным носиком и 7 режимами глаз (раздельные дуги `sleeping` vs `squint`, зрачки и двойные блики).
- **6 размеров и micro-LOD (`<= 30px`):** `lg 76px`, `sm 56px`, `tab 52px`, `mini 30px`, `director 24px`, `chip 22px`; на `<= 30px` скрываются 3D-ступенька, внутреннее кольцо, зрачки, носик и искра на `wink` ради чёткого силуэта на светлых фото и в однострочных плашках.
- **Физика и инварианты:** тактильное прожатие `.pozy-squircle:not(.is-static):active { translateY(2px) scale(0.94) }`, `@media (hover: hover)` для lift, круглая волна `.pozy-squircle-wave` (`border-radius: 50%`), GPU-безопасное дыхание во сне (`opacity`-only без `filter` в `@keyframes`), полная остановка в `prefers-reduced-motion`, 0 `#34D399` и автономные PWA-иконки (`icons/icon.svg` + `icon-192`/`512`/`maskable-512`/`apple-touch-icon` без `var(--coat-*)`).

### Компонент 11: 9-шаговый кино-онбординг и Слой 2 (`[WELCOME-V13]`, `styles/welcome*.css`, `z-index: 61`)
- **Оболочка и живые токены (`styles/welcomeOverlay.css`):** полноэкранный слой `.welcome-cinema-overlay` (`z-index: 61`, 9-сегментный `role="progressbar"`, свайп + клавиши, `--wb-f` + `h2.wb-title` `19.5px` / `17.5px` SE) с переобъявлением `--opal-rim`/`--glass-shadow`/`--pearl-shadow` на `.app-shell[data-coating] .welcome-cinema-overlay` для мгновенного перекрашивания Шагов `3–9` при переключении покрытия.
- **Тренажёры и студийный Пози (`styles/welcomeStyle.css`, `welcomeTrainers.css`, `welcomeExplore.css`, `welcomeFinishAndHints.css`):** Шаг 3 — нативный Пози `lg` с SVG-наушниками `#wb-pozy-headphones` внутри `.pozy-squircle-body`, 11-полосной волной и 3-секционной консолью (`0` blur); Шаги 5 и 7 — единственные шаги с `#34D399` строго в `.is-locked` (`styles/welcomeTrainers.css`); Шаг 6 — `2×2` сетка (`0` blur); Шаг 8 — X-Ray `81%` (`--coat-c2` хотспоты `52×52px`, 0 `#34D399`); Шаг 9 — Вариант А (3-карточный веер + Deep Mist `.wb-surprise-btn.opal` + режим `replay`); Слой 2 — одноразовые пилюли `.wb-coach-hint` / `.wb-coach-hint--swipe` (`min-height: 44px`, 0 тостов).

### Компонент 12: Паттерны Волны 1 и UI Kit v1.3 (Figma `3bQv8qr3xiZBGs5ZXZgk7L` → `🎨 Foundations & UI Kit v1.3`)
- **Таб-бар и скрам (`styles/tabBar.css`, `styles/tabBarArmed.css`):** подпись `.tab-cam-label` видима постоянно (`Камера` `--ink-2` в покое, `Снять` `--ink` при `is-armed`, `position: absolute; bottom: 5px;`, `tabBarDeltaPx = 0px`); нижний скрам `.tab-bottom-scrim` высотой `calc(92px + var(--safe-bottom))` (`0% → 0.74 @ 48% → 0.96 @ 100%`); кнопка «Подкинь идею» в шапке «Идей» использует искры `.ideas-surprise-spark` (`✦`) без кота.
- **Интерактивные тосты и отмена загрузки (`styles/controls.css`, `styles/mistLoaderPill.css`):** `.app-toast.is-show.is-interactive` открывает `pointer-events: auto` строго пока показан тост с кнопкой `.toast-action-btn` (`min-height: 44px`, `--coat-c1`); в `MistLoader` (`mode: "photo"`) при переданном `onCancel` рендерится `.mist-cancel-btn.clear-glass` (`min-height: 44px`, `Escape`, `0` `#34D399`).
- **Честный «Силуэт» (`styles/posesCards.css`, `styles/ideasPoseDetail.css`, `styles/cameraHeader.css`):** янтарные бейджи `.pose-track-badge--sil` (`Силуэт, 5с`), `.pose-detail-track-pill--sil` и кликабельная плашка Камеры `#cam-silhouette-pill` (`Силуэт: без авто, таймер 5с`, `::after` `44px`, 1-тап шёпот Пози + `Таймер 5с`) с дублированием смысла иконкой и текстом (`0` `\u00B7`, `0` `#34D399`).
- **Галерея и одиночная подборка (`styles/galleryStage.css`, `styles/galleryCompare.css`, `styles/posesMyPacks.css`):** `object-fit: contain` + `xMidYMid meet` в полном X-Ray и синхронно на обеих половинах `50/50 Split`, ряд действий `44px`; при `1` личной подборке — широкая горизонтальная карточка `.my-pack-stack--single` (`width: 100%`, `0` нового `backdrop-filter`).

### Компонент 13: Паттерны Волны 2 (`styles/touchTargets.css`, `cameraHeaderRail.css`, `cameraDockControls.css`, `cameraSpotAnchor.css`, `sheet.css`)
- **Единый слой тач-таргетов `>= 44×44px` (`styles/touchTargets.css`, подключается последним, `0` `#34D399`):** расширяет хит-зону (`::after`/`::before`/`min-height`) мелких кнопок (`dock-info-btn`, `#calib-title-btn`, `privacy-badge`, тумблеры, чипы шапки «Позы», `fav-dot`, `pose-more-btn`, контролы Камеры и CTA) без поломки `position: absolute` у `.fav-dot-anchor` и без горизонтального переполнения.
- **Камера Волны 2 (`cameraHeader.css`, `cameraHeaderRail.css`, `cameraDockControls.css`, `cameraSpotAnchor.css`, `camera.css`):** 3-элементная шапка (`⊞ 44×44` | кликабельная Clear Glass капсула `#hud-pill` с коротким статусом и `›` | `#btn-cam-more 44×44` с меню `Таймер`/`Вспышка`/`Настройки` и индикатором активных опций), `overflow: clip` на `#screen-camera` и `.viewport-box`, приглушение кольца затвора `.track` (`0.24`) во время зелёного удержания `#34D399`, 4 переключаемых чипа `Вид → Стиль` + `#btn-cam-eye` + независимый PiP `#cam-pip-card` + `[ Соло | Друг ]`, засечка `100%` (`left: 44.44%`, под бегунком), единая «Метка на полу» со шёпотом `#cam-spot-whisper` (`0` `#34D399`), горизонт `opacity: 0.28` вне выравнивания, 2 шага восстановления в `#camera-error-steps`.
- **Настройки, Калибровка, Позы и чистые тосты (`settingsCards.css`, `sheet.css`, `calibration.css`, `poses.css`):** 4 линзы покрытий в 1 строку (`repeat(4, minmax(0, 1fr))`) сверху Настроек, сворачиваемые подстроки звука/языка, диалог сброса кэша `role="alertdialog"` (`.cache-reset-*` вне `.glass`), инлайн-имя в `.calib-head` + `100%` CTA + `overflow: clip` + фото-выравнивание `.calib-hud-top`, 1-строчная шапка «Позы» (`0 .hub-subbar`), чистые тосты (`0 ✦`).

### Компонент 14: Паттерны Волны 3 (`userPackSheet.css`, `ideasPackGrid.css`, `ideasSurprise*.css`, `galleryCompare.css`, `posesSheets.css`, `importSheets.css`, `poseQrSheet.css`)
- **Витрина и шторки «Идей»:** фильтр «Выбор Pozy» (0 `★ Signature`), подмигивающий мини-Пози (`wink`) на кнопке «Подкинь идею», 2 CTA на Hero и `ideaPack` (`+ В Позы | Снимать подборку`), липкий хедер `ideaPack`/`userPack` с верхним `16px` градиентным фейдом и плитками `3:4` (`50% 18%`), 3-карточная стопка колоды (`N / M`, панель `В подборке: N` + `Сохранить в Мои ›`, инлайн-подтверждение и 3 кнопки `48px`), свайп/стрелки/точки в `ideaPoseDetail` с кнопкой Share (`44×44`).
- **Галерея 1-клик `50/50` и скраббер (`galleryCompare.css`, `galleryStage.css`):** прямой переключатель `Разбор | 50/50`, тонкая линия стыка на сцене и отдельная дорожка-скраббер `.gal-split-scrubber` (`role="slider"`, `5..95%`, клавиатура + двойной клик сброса) **под фото**; ровно 1 честный `%` (`#gal-meta-score`, `0` дублей), фиксированный «Дубль N из 3» слева, 4 кнопки действий (`Переснять | Скачать | Поделиться | Удалить`), честный Empty State про память сессии.
- **Сборка серии, меню `⋮`, `Share Target` и `QR-поза`:** липкая шапка `#poses-series-header` (`× Отмена | Выбрано: N`, единственная «Отмена» на экране) и подъём формы сохранения через `--vv-bottom-offset`; счётчик `N / 32` и 2-шаговое inline-удаление в меню `⋮`; `44×44` хит-зоны крестиков (`.pose-opt-close::after`, `.share-thumb-del::after` с `gap: 20px`); в `poseQr` — пара «Поделиться» + «Скопировать ссылку» для `#pose=v1...` и прямых ссылок `#idea=<poseId>` (`115` поз каталога).
- **Геометрия, порог и таб-бар:** анатомический овал головы вдоль оси шеи в «Призраке» и «Контуре» (`0` правок «Скелета»), единый дефолт `85%`, контрастная риска `#hud-tick` и постоянная подпись центральной вкладки `Снять` (`tabBarDeltaPx = 0px`, `0` `#34D399` в новых слоях).
