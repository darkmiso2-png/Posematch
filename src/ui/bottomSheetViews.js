import { validateImportJsonFile, validateImportJsonText } from "../core/shareTargetLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { Haptics } from "../services/hapticsService.js";
import { createImportAlertCard } from "./importAlertCard.js";
import { createUiIcon } from "./uiIcons.js";

/**
 * @typedef {Object} SheetRenderContext
 * @property {(explicit?: boolean) => void} close
 * @property {import("../core/types.js").UiLang} uiLang
 * @property {(lang: import("../core/types.js").UiLang) => void} onSelectUiLang
 * @property {(rawJson: string) => boolean | import("../core/shareTargetLogic.js").ImportPosesJsonResult} onImportPosesJson
 * @property {() => void} [onOpenMyPoses]
 * @property {(fn: () => void) => void} [registerCleanup]
 */

const UI_LANG_OPTIONS = /** @type {const} */ ([
  { code: "RU", native: "Русский", sub: "Russian", disabled: false, badge: "" },
  { code: "EN", native: "English", sub: "Английский", disabled: true, badge: "Скоро" }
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

  const form = Object.assign(document.createElement("form"), { className: "import-form" });
  const fileInput = Object.assign(document.createElement("input"), {
    type: "file",
    accept: ".json,application/json",
    hidden: true
  });
  const textarea = Object.assign(document.createElement("textarea"), {
    className: "import-textarea",
    rows: 4,
    placeholder: '{"app":"Pozy","poses":[{"id":"...","title":"...","framing":"full"}]}'
  });
  textarea.setAttribute("aria-label", "Код коллекции поз в формате JSON");

  const errorEl = Object.assign(document.createElement("p"), {
    className: "import-error",
    hidden: true
  });
  const alertSlot = Object.assign(document.createElement("div"), {
    className: "upload-feedback-slot",
    hidden: true
  });
  const actions = Object.assign(document.createElement("div"), { className: "sheet-actions" });

  const pickBtn = Object.assign(document.createElement("button"), {
    type: "button",
    className: "act-btn"
  });
  pickBtn.append(
    createUiIcon("upload", 15, 2),
    Object.assign(document.createElement("span"), { textContent: "Выбрать файл" })
  );
  const submitBtn = Object.assign(document.createElement("button"), {
    type: "submit",
    className: "act-btn act-btn--pearl",
    textContent: "Импортировать",
    disabled: true
  });

  const clearErrors = () => {
    errorEl.hidden = true;
    errorEl.textContent = "";
    alertSlot.hidden = true;
    alertSlot.replaceChildren();
  };
  /** @param {string} msg */
  const showInlineError = (msg) => {
    clearErrors();
    errorEl.textContent = msg;
    errorEl.hidden = false;
    playErrorThud(true);
    Haptics.tick();
  };
  /** @param {import("./importAlertCard.js").ImportAlertCardOptions} opts */
  const showAlertError = (opts) => {
    clearErrors();
    alertSlot.replaceChildren(createImportAlertCard(opts));
    alertSlot.hidden = false;
    playErrorThud(true);
    Haptics.tick();
  };

  /** @param {string} rawText */
  const runImportText = (rawText) => {
    const check = validateImportJsonText(rawText);
    if (!check.ok) {
      if (check.reason === "size")
        showAlertError({ tone: "danger", title: check.title, desc: check.desc });
      else showInlineError(check.error);
      return;
    }
    const rawRes = ctx.onImportPosesJson(rawText);
    const res =
      typeof rawRes === "boolean"
        ? rawRes
          ? { ok: true, importedCount: 0 }
          : { ok: false, error: "" }
        : rawRes && typeof rawRes === "object" && "ok" in rawRes
          ? rawRes
          : { ok: false, error: "" };
    if (res.ok) return clearErrors();
    if ("quotaExceeded" in res && res.quotaExceeded) {
      return showAlertError({
        tone: "danger",
        title: "Мало места для новых поз",
        desc: "Удали пару старых в «Моих», чтобы освободить место",
        ...(ctx.onOpenMyPoses
          ? {
              actionLabel: "Открыть «Мои»",
              onAction: () => (ctx.close(false), ctx.onOpenMyPoses?.())
            }
          : {})
      });
    }
    const errText = "error" in res && typeof res.error === "string" ? res.error : "";
    if (errText.includes("200 поз") || errText.includes("5 МБ")) {
      return showAlertError({
        tone: "danger",
        title: "Коллекция слишком большая",
        desc: "За раз поместится до 200 поз (файл до 5 МБ)"
      });
    }
    showInlineError(
      errText || "Не удалось прочитать коллекцию. Вставь код из «Экспорта поз» или выбери файл."
    );
  };

  textarea.addEventListener("input", () => {
    clearErrors();
    submitBtn.disabled = !textarea.value.trim();
  });
  pickBtn.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    fileInput.click();
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    const fc = validateImportJsonFile(file);
    if (!fc.ok) {
      if (fc.reason === "size") showAlertError({ tone: "danger", title: fc.title, desc: fc.desc });
      else showInlineError(fc.error);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => runImportText(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () =>
      showInlineError("Не удалось прочитать выбранный файл. Попробуй вставить JSON вручную.");
    reader.readAsText(file);
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (textarea.value.trim()) runImportText(textarea.value);
  });

  actions.append(pickBtn, submitBtn);
  form.append(fileInput, textarea, errorEl, alertSlot, actions);
  panel.append(head, form);
}
