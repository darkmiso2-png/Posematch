import { markI18n } from "../i18nDom.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * Бейдж «100% локально» (Clear Glass + белый щит).
 * Вынесено из `settingsViewHelpers.js` (`pre-extract` Wave 2).
 * @param {() => void} onClick
 */
export function createPrivacyBadge(onClick) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "privacy-badge";
  markI18n(btn, "set.localBadgeAria", "aria");
  const ic = document.createElement("span");
  ic.className = "privacy-badge-ic";
  ic.setAttribute("aria-hidden", "true");
  ic.appendChild(createUiIcon("shield", 14, 2));
  const text = document.createElement("span");
  markI18n(text, "set.localBadge");
  btn.append(ic, text);
  btn.addEventListener("click", onClick);
  return btn;
}

const COATING_OPTIONS = /** @type {const} */ ([
  { key: "opal", labelKey: "coating.opal" },
  { key: "sakura", labelKey: "coating.sakura" },
  { key: "champagne", labelKey: "coating.champagne" },
  { key: "mint", labelKey: "coating.mint" }
]);

/**
 * Карточка «Оттенок интерфейса».
 * @param {(coating: import("../../core/types.js").CoatingTheme) => void} onSelect
 */
export function createCoatingCard(onSelect) {
  const card = document.createElement("div");
  card.className = "coating-card glass opal";

  const head = document.createElement("div");
  const title = document.createElement("span");
  title.className = "coating-card-title";
  markI18n(title, "coating.title");
  head.appendChild(title);

  const row = document.createElement("div");
  row.className = "coating-row";
  row.setAttribute("role", "radiogroup");
  markI18n(row, "coating.title", "aria");

  const buttons = COATING_OPTIONS.map((opt) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "coating-lens-btn";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", "false");
    btn.dataset.coating = opt.key;

    const lens = document.createElement("span");
    lens.className = `coating-lens coating-lens--${opt.key}`;
    lens.setAttribute("aria-hidden", "true");
    const core = document.createElement("span");
    core.className = "coating-lens-core";
    lens.appendChild(core);

    const lbl = document.createElement("span");
    lbl.className = "coating-lens-label";
    markI18n(lbl, opt.labelKey);

    btn.append(lens, lbl);
    btn.addEventListener("click", () => onSelect(opt.key));
    row.appendChild(btn);
    return { key: opt.key, btn };
  });

  card.append(head, row);
  return {
    el: card,
    /** @param {import("../../core/types.js").CoatingTheme} current */
    update(current) {
      for (const item of buttons) {
        const active = item.key === current;
        item.btn.classList.toggle("is-active", active);
        item.btn.setAttribute("aria-checked", String(active));
      }
    }
  };
}
