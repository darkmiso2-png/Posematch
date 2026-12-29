import { t } from "../core/i18n.js";
import { getLocalizedPackTitle, getLocalizedPoseName } from "../core/i18nCatalogEn.js";
import { getSurpriseContextChips, getSurpriseHomePropChips } from "../core/ideaSurpriseLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { createSheetCloseBtn, createSheetEmptyState, mkEl } from "./ideasCoachView.js";
import { createUiIcon } from "./uiIcons.js";

/**
 * Создаёт кнопку с ведущей SVG-иконкой и текстовым `<span>` (совместимо с `posesDomMock.js`).
 * @param {string} cls
 * @param {import("./uiIcons.js").UiIconName} icon
 * @param {number} size
 * @param {number} sw
 * @param {string} label
 * @returns {HTMLButtonElement}
 */
function buildSurpriseIconBtn(cls, icon, size, sw, label) {
  const btn = mkEl("button", cls);
  btn.append(createUiIcon(icon, size, sw), mkEl("span", "", label));
  return btn;
}

/**
 * Создаёт штамп свайпа (`Дальше` / `+ В подборку`).
 * @param {"skip" | "save"} mod
 * @param {import("./uiIcons.js").UiIconName} icon
 * @param {string} label
 * @returns {HTMLSpanElement}
 */
export function buildSurpriseSwipeStamp(mod, icon, label) {
  const stamp = mkEl("span", `surprise-swipe-stamp surprise-swipe-stamp--${mod}`);
  stamp.setAttribute("aria-hidden", "true");
  stamp.append(createUiIcon(icon, 12, mod === "save" ? 2.4 : 2.3), mkEl("span", "", label));
  return stamp;
}

/**
 * Собирает шапку шторки «Подкинь идею» с пилюлей `✓ В подборке N`, контекстным Undo и кнопкой `×`.
 * @param {{
 *   headSq: HTMLSpanElement,
 *   isEn: boolean,
 *   deckIndex?: number,
 *   deckTotal?: number,
 *   hasHistory: boolean,
 *   onUndo: () => void,
 *   onClose: () => void
 * }} opts
 * @returns {HTMLDivElement}
 */
export function buildSurpriseHeader(opts) {
  const { headSq, isEn, deckIndex = 0, deckTotal = 0, hasHistory, onUndo, onClose } = opts;
  const lang = isEn ? "EN" : "RU";
  const head = mkEl("div", "surprise-head");
  const left = mkEl("div", "surprise-head-left");
  left.append(headSq, mkEl("h3", "surprise-title", t("ideas.surprise", lang)));

  const right = mkEl("div", "surprise-head-right");
  if (deckTotal > 0) {
    const counter = mkEl(
      "span",
      "surprise-deck-counter tabnum",
      `${Math.min(deckTotal, deckIndex + 1)} / ${deckTotal}`
    );
    right.appendChild(counter);
  }
  if (hasHistory) {
    const undo = mkEl("button", "surprise-head-undo");
    undo.setAttribute("aria-label", t("ideas.surpPrev", lang));
    undo.appendChild(createUiIcon("undo", 14, 2.1));
    undo.addEventListener("click", onUndo);
    right.appendChild(undo);
  }
  right.appendChild(createSheetCloseBtn(t("ideas.surpClose", lang), onClose));
  head.append(left, right);
  return head;
}

/**
 * @param {string} rowCls
 * @param {string} chipCls
 * @param {readonly (readonly [string, string])[]} items
 * @param {string | null} activeKey
 * @param {(key: string, active: boolean) => void} onPick
 */
function buildChipRow(rowCls, chipCls, items, activeKey, onPick) {
  const row = mkEl("div", rowCls);
  for (const [key, label] of items) {
    const active = activeKey === key;
    const chip = mkEl("button", `${chipCls}${active ? " is-active" : ""}`, label);
    chip.setAttribute("aria-pressed", String(active));
    chip.addEventListener("click", () => onPick(key, active));
    row.appendChild(chip);
  }
  return row;
}

/**
 * Собирает однострочные фильтры контекста и раскрывающийся под-ряд реквизита `Дома`.
 * @param {{
 *   context: import("../core/ideasTypes.js").SurpriseContext,
 *   homeProp: import("../core/ideasTypes.js").SurpriseHomeProp | null,
 *   isEn: boolean,
 *   onSelectContext: (ctx: import("../core/ideasTypes.js").SurpriseContext) => void,
 *   onToggleHomeProp: (prop: import("../core/ideasTypes.js").SurpriseHomeProp | null) => void
 * }} opts
 * @returns {HTMLDivElement}
 */
export function buildSurpriseFilters(opts) {
  const { context, homeProp, isEn, onSelectContext, onToggleHomeProp } = opts;
  const lang = isEn ? "EN" : "RU";
  const filters = mkEl("div", "surprise-filters");
  const ctxRow = buildChipRow(
    "surprise-ctx-row",
    "surprise-ctx-chip",
    getSurpriseContextChips(lang),
    context,
    (key) => {
      AudioFX.playTick(1.04);
      Haptics.tick();
      onSelectContext(/** @type {import("../core/ideasTypes.js").SurpriseContext} */ (key));
    }
  );
  const collapse = mkEl("div", `surprise-prop-collapse${context === "home" ? " is-open" : ""}`);
  const inner = mkEl("div", "surprise-prop-inner");
  inner.appendChild(
    buildChipRow(
      "surprise-prop-row",
      "surprise-prop-chip",
      getSurpriseHomePropChips(lang),
      homeProp,
      (key, active) => {
        AudioFX.playTick(1.12);
        Haptics.tick();
        onToggleHomeProp(
          active ? null : /** @type {import("../core/ideasTypes.js").SurpriseHomeProp} */ (key)
        );
      }
    )
  );
  collapse.appendChild(inner);
  filters.append(ctxRow, collapse);
  return filters;
}

/**
 * Собирает тихую 2-строчную редакционную подпись и кнопку «Вся подборка» под карточкой колоды (0 средних точек).
 * @param {import("../core/ideasTypes.js").SurprisePoolItem} item
 * @param {boolean} inSet
 * @param {boolean} isEn
 * @param {() => void} onOpenPack
 * @returns {HTMLDivElement}
 */
export function buildSurpriseMeta(item, inSet, isEn, onOpenPack) {
  const lang = isEn ? "EN" : "RU";
  const poseName = getLocalizedPoseName(item.pose, lang) || item.pose.name;
  const packTitle = getLocalizedPackTitle(item.pack, lang);

  const meta = mkEl("div", "surprise-single-meta");
  const mTop = mkEl("div", "surprise-meta-top");
  const packLink = mkEl("button", "surprise-pack-link");
  packLink.append(
    mkEl("span", "", t("ideas.surpFullPack", lang)),
    createUiIcon("arrowRight", 13, 2.2)
  );
  packLink.addEventListener("click", onOpenPack);
  mTop.append(mkEl("span", "surprise-pose-name", poseName), packLink);

  const mSub = mkEl("div", "surprise-meta-sub");
  mSub.appendChild(mkEl("span", "surprise-pack-name", packTitle));
  if (inSet) {
    const pill = mkEl("span", "surprise-inset-pill");
    pill.append(createUiIcon("check", 10, 2.5), mkEl("span", "", t("ideas.inPack", lang)));
    mSub.appendChild(pill);
  }
  meta.append(mTop, mSub);
  return meta;
}

/**
 * Собирает пустое состояние колоды «Подкинь идею» с кнопкой сброса фильтров.
 * Выделено из `ideasSurpriseSheetView.js` в рамках `pre-extract` под `[WELCOME-V13]`.
 * @param {boolean} isEn
 * @param {() => void} onReset
 */
export function buildSurpriseEmptyView(isEn, onReset) {
  const lang = isEn ? "EN" : "RU";
  const empty = createSheetEmptyState(
    t("ideas.surpEmptyTitle", lang),
    t("ideas.surpEmptyDesc", lang)
  );
  const resetBtn = mkEl("button", "btn-pearl surprise-shoot-btn", t("ideas.surpShowAll", lang));
  resetBtn.addEventListener("click", () => {
    AudioFX.playTick(1.0);
    Haptics.tick();
    onReset();
  });
  return { emptyEl: empty.el, mascot: empty.mascot, resetBtn };
}

/**
 * Собирает нижний ряд из 3 кнопок «Дальше | + В подборку | Снять» для колоды «Подкинь идею».
 * @param {{ isEn: boolean, inSet: boolean, onReroll: () => void, onAdd: () => void, onShoot: () => void }} opts
 */
export function buildSurpriseActions({ isEn, inSet, onReroll, onAdd, onShoot }) {
  const lang = isEn ? "EN" : "RU";
  const rerollBtn = buildSurpriseIconBtn(
    "surprise-reroll-btn",
    "reset",
    15,
    2,
    t("common.next", lang)
  );
  rerollBtn.addEventListener("click", () => {
    rerollBtn.classList.add("is-spinning");
    onReroll();
  });
  const addBtn = buildSurpriseIconBtn(
    `surprise-add-btn${inSet ? " is-in-set" : ""}`,
    inSet ? "check" : "plus",
    15,
    2.3,
    t(inSet ? "ideas.inPack" : "ideas.addToPack", lang)
  );
  addBtn.setAttribute("aria-pressed", String(inSet));
  addBtn.addEventListener("click", onAdd);

  const shootBtn = buildSurpriseIconBtn(
    "btn-pearl surprise-shoot-btn",
    "camera",
    16,
    2,
    t("tab.shoot", lang)
  );
  shootBtn.addEventListener("click", onShoot);
  return { rerollBtn, addBtn, shootBtn };
}
