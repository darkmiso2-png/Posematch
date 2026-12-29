import { normalizeUiLang, t } from "../core/i18n.js";
import { renderImportPosesSheetView } from "./importPosesSheetView.js";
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
  { code: "RU", native: "Русский", subKey: "", subStatic: "Russian", disabled: false, badge: "" },
  {
    code: "EN",
    native: "English",
    subKey: "set.voiceLangEn",
    subStatic: "",
    disabled: false,
    badge: ""
  }
]);

const PRIVACY_POINT_KEYS = /** @type {const} */ ([
  "set.privacyB1",
  "set.privacyB2",
  "set.privacyB3"
]);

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
  const lang = normalizeUiLang(ctx.uiLang);
  const shieldBox = document.createElement("div");
  shieldBox.className = "shield-box--glass";
  shieldBox.setAttribute("aria-hidden", "true");
  shieldBox.appendChild(createUiIcon("shield", 19, 1.9));

  const head = createSheetHeader(
    t("set.privacyTitle", lang),
    t("set.privacySub", lang),
    t("set.privacyClose", lang),
    () => ctx.close(true),
    shieldBox
  );

  const divider = document.createElement("div");
  divider.className = "sheet-divider";

  const body = document.createElement("div");
  body.className = "privacy-sheet-body";
  const intro = document.createElement("p");
  intro.textContent = t("set.privacyDesc", lang);
  const ul = document.createElement("ul");
  ul.className = "privacy-sheet-points";

  for (const key of PRIVACY_POINT_KEYS) {
    const li = document.createElement("li");
    const ic = document.createElement("span");
    ic.className = "privacy-point-ic";
    ic.setAttribute("aria-hidden", "true");
    ic.appendChild(createUiIcon("check", 13, 2.4));
    const span = document.createElement("span");
    span.textContent = t(key, lang);
    li.append(ic, span);
    ul.appendChild(li);
  }
  body.append(intro, ul);

  const okBtn = document.createElement("button");
  okBtn.type = "button";
  okBtn.className = "btn-pearl privacy-sheet-btn";
  okBtn.textContent = t("common.gotIt", lang);
  okBtn.addEventListener("click", () => ctx.close(true));

  panel.append(head, divider, body, okBtn);
}

/**
 * Шторка выбора языка интерфейса («Русский» / «English»).
 * @param {HTMLElement} panel
 * @param {SheetRenderContext} ctx
 */
export function renderUiLangSheet(panel, ctx) {
  const lang = normalizeUiLang(ctx.uiLang);
  const head = createSheetHeader(
    t("set.uiLang", lang),
    t("set.uiLangSub", lang),
    t("set.uiLangClose", lang),
    () => ctx.close(true)
  );
  const divider = document.createElement("div");
  divider.className = "sheet-divider";

  const list = document.createElement("div");
  list.className = "lang-opt-list";
  list.setAttribute("role", "radiogroup");
  list.setAttribute("aria-label", t("set.uiLang", lang));

  for (const opt of UI_LANG_OPTIONS) {
    const isActive = !opt.disabled && lang === opt.code;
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
    s.textContent = opt.subKey ? t(opt.subKey, lang) : opt.subStatic;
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
  renderImportPosesSheetView(panel, ctx, createSheetHeader);
}
