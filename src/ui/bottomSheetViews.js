import { createUiIcon } from "./uiIcons.js";

/**
 * @typedef {Object} SheetRenderContext
 * @property {(explicit?: boolean) => void} close
 * @property {import("../core/types.js").UiLang} uiLang
 * @property {(lang: import("../core/types.js").UiLang) => void} onSelectUiLang
 * @property {(rawJson: string) => boolean} onImportPosesJson
 */

const UI_LANG_OPTIONS = /** @type {const} */ ([
  { code: "RU", native: "Русский", sub: "Russian · RU", disabled: false, badge: "" },
  { code: "EN", native: "English", sub: "Английский · EN", disabled: true, badge: "Скоро" }
]);

const PRIVACY_POINTS = [
  "Камера и распознавание позы работают полностью офлайн",
  "Снимки и твои позы хранятся только в памяти устройства",
  "Перенос коллекции — только вручную через файл"
];

/**
 * @param {string} title
 * @param {string} subtitle
 * @param {string} closeAriaLabel
 * @param {() => void} onClose
 * @param {HTMLElement | null} [leadingEl]
 */
function createSheetHeader(title, subtitle, closeAriaLabel, onClose, leadingEl = null) {
  const head = document.createElement("div");
  head.className = "sheet-head";
  if (leadingEl) head.appendChild(leadingEl);

  const info = document.createElement("div");
  info.className = "sheet-head-info";
  const titleEl = document.createElement("b");
  titleEl.textContent = title;
  const subEl = document.createElement("span");
  subEl.textContent = subtitle;
  info.append(titleEl, subEl);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "sheet-close-btn";
  closeBtn.setAttribute("aria-label", closeAriaLabel);
  closeBtn.appendChild(createUiIcon("x", 15, 2));
  closeBtn.addEventListener("click", onClose);

  head.append(info, closeBtn);
  return head;
}

/**
 * Шторка приватности («100% локально на устройстве»).
 * @param {HTMLElement} panel
 * @param {SheetRenderContext} ctx
 */
export function renderPrivacySheet(panel, ctx) {
  const shieldBox = document.createElement("div");
  shieldBox.className = "shield-box--glass";
  shieldBox.setAttribute("aria-hidden", "true");
  shieldBox.appendChild(createUiIcon("shield", 19, 1.9));

  const head = createSheetHeader(
    "100% локально на устройстве",
    "Без облака, трекинга и регистрации",
    "Закрыть информацию о приватности",
    () => ctx.close(true),
    shieldBox
  );

  const divider = document.createElement("div");
  divider.className = "sheet-divider";

  const body = document.createElement("div");
  body.className = "privacy-sheet-body";
  const intro = document.createElement("p");
  intro.textContent =
    "Фотографии, контуры поз и расчёт совпадения не покидают твой смартфон и не требуют аккаунта.";
  const ul = document.createElement("ul");
  ul.className = "privacy-sheet-points";

  for (const text of PRIVACY_POINTS) {
    const li = document.createElement("li");
    const ic = document.createElement("span");
    ic.className = "privacy-point-ic";
    ic.setAttribute("aria-hidden", "true");
    ic.appendChild(createUiIcon("check", 13, 2.4));
    const span = document.createElement("span");
    span.textContent = text;
    li.append(ic, span);
    ul.appendChild(li);
  }
  body.append(intro, ul);

  const okBtn = document.createElement("button");
  okBtn.type = "button";
  okBtn.className = "btn-pearl privacy-sheet-btn";
  okBtn.textContent = "Понятно";
  okBtn.addEventListener("click", () => ctx.close(true));

  panel.append(head, divider, body, okBtn);
}

/**
 * Шторка выбора языка интерфейса («Русский» / «English»).
 * @param {HTMLElement} panel
 * @param {SheetRenderContext} ctx
 */
export function renderUiLangSheet(panel, ctx) {
  const head = createSheetHeader(
    "Язык интерфейса",
    "Язык меню и подписей приложения",
    "Закрыть выбор языка",
    () => ctx.close(true)
  );
  const divider = document.createElement("div");
  divider.className = "sheet-divider";

  const list = document.createElement("div");
  list.className = "lang-opt-list";
  list.setAttribute("role", "radiogroup");
  list.setAttribute("aria-label", "Язык интерфейса");

  for (const opt of UI_LANG_OPTIONS) {
    const isActive = !opt.disabled && ctx.uiLang === opt.code;
    const row = document.createElement("button");
    row.type = "button";
    row.className = `lang-opt-row${isActive ? " is-active" : ""}${opt.disabled ? " is-disabled" : ""}`;
    row.setAttribute("role", "radio");
    row.setAttribute("aria-checked", String(isActive));
    row.disabled = opt.disabled;
    if (opt.disabled) row.setAttribute("aria-disabled", "true");
    row.dataset.lang = opt.code;

    const code = document.createElement("span");
    code.className = "lang-opt-code";
    code.textContent = opt.code;

    const copy = document.createElement("span");
    copy.className = "lang-opt-copy";
    const b = document.createElement("b");
    b.textContent = opt.native;
    const s = document.createElement("span");
    s.textContent = opt.sub;
    copy.append(b, s);

    row.append(code, copy);
    if (opt.badge) {
      const badge = document.createElement("span");
      badge.className = "lang-opt-badge";
      badge.textContent = opt.badge;
      row.appendChild(badge);
    }

    const check = document.createElement("span");
    check.className = `lang-opt-check${isActive ? " is-on" : ""}`;
    check.setAttribute("aria-hidden", "true");
    if (isActive) check.appendChild(createUiIcon("check", 14, 2.5));

    row.appendChild(check);
    row.addEventListener("click", () => {
      if (opt.disabled) return;
      ctx.onSelectUiLang(opt.code);
    });
    list.appendChild(row);
  }

  panel.append(head, divider, list);
}

/**
 * Шторка «Импорт поз» (JSON-код или выбор .json файла).
 * @param {HTMLElement} panel
 * @param {SheetRenderContext} ctx
 */
export function renderImportPosesSheet(panel, ctx) {
  const head = createSheetHeader(
    "Импорт поз",
    "Вставь скопированный код коллекции или выбери файл",
    "Закрыть импорт",
    () => ctx.close(true)
  );

  const form = document.createElement("form");
  form.className = "import-form";

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = ".json,application/json";
  fileInput.hidden = true;

  const textarea = document.createElement("textarea");
  textarea.className = "import-textarea";
  textarea.rows = 4;
  textarea.placeholder = '{"app":"Pozy","poses":[{"id":"...","title":"...","framing":"full"}]}';
  textarea.setAttribute("aria-label", "Код коллекции поз в формате JSON");

  const errorEl = document.createElement("p");
  errorEl.className = "import-error";
  errorEl.hidden = true;

  const actions = document.createElement("div");
  actions.className = "sheet-actions";

  const pickBtn = document.createElement("button");
  pickBtn.type = "button";
  pickBtn.className = "act-btn";
  pickBtn.appendChild(createUiIcon("upload", 15, 2));
  const pickLabel = document.createElement("span");
  pickLabel.textContent = "Выбрать файл";
  pickBtn.appendChild(pickLabel);

  const submitBtn = document.createElement("button");
  submitBtn.type = "submit";
  submitBtn.className = "act-btn act-btn--pearl";
  submitBtn.textContent = "Импортировать";
  submitBtn.disabled = true;

  function syncSubmitState() {
    submitBtn.disabled = !textarea.value.trim();
  }

  textarea.addEventListener("input", () => {
    errorEl.hidden = true;
    errorEl.textContent = "";
    syncSubmitState();
  });

  pickBtn.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawText = typeof reader.result === "string" ? reader.result : "";
      if (!rawText.trim()) {
        errorEl.textContent =
          "Выбранный файл пуст. Выбери файл экспорта Pozy или вставь JSON вручную.";
        errorEl.hidden = false;
        return;
      }
      const ok = ctx.onImportPosesJson(rawText);
      if (!ok) {
        errorEl.textContent =
          "Не удалось прочитать коллекцию. Вставь код из «Экспорта поз» или выбери файл.";
        errorEl.hidden = false;
      } else {
        errorEl.hidden = true;
        errorEl.textContent = "";
      }
    };
    reader.onerror = () => {
      errorEl.textContent = "Не удалось прочитать выбранный файл. Попробуй вставить JSON вручную.";
      errorEl.hidden = false;
    };
    reader.readAsText(file);
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!textarea.value.trim()) return;
    const ok = ctx.onImportPosesJson(textarea.value);
    if (!ok) {
      errorEl.textContent =
        "Не удалось прочитать коллекцию. Вставь код из «Экспорта поз» или выбери файл.";
      errorEl.hidden = false;
    }
  });

  actions.append(pickBtn, submitBtn);
  form.append(fileInput, textarea, errorEl, actions);
  panel.append(head, form);
}
