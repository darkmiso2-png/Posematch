import { SURPRISE_CONTEXT_CHIPS, SURPRISE_HOME_PROP_CHIPS } from "../core/ideaSurpriseLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { createSheetCloseBtn, createSheetEmptyState, mkEl } from "./ideasCoachView.js";
import { createUiIcon } from "./uiIcons.js";

const CTX_EN = { anywhere: "Anywhere", home: "Home", street: "Street", duo: "Duo" };
const PROP_EN = { no_props: "No props", chair: "Chair", mirror: "Mirror", bare_wall: "Wall" };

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
 *   ideaSetIds: readonly string[],
 *   setBumped: boolean,
 *   hasHistory: boolean,
 *   onShootSet: () => void,
 *   onUndo: () => void,
 *   onClose: () => void
 * }} opts
 * @returns {HTMLDivElement}
 */
export function buildSurpriseHeader(opts) {
  const { headSq, isEn, ideaSetIds, setBumped, hasHistory, onShootSet, onUndo, onClose } = opts;
  const head = mkEl("div", "surprise-head");
  const left = mkEl("div", "surprise-head-left");
  left.append(headSq, mkEl("h3", "surprise-title", isEn ? "Surprise me" : "Подкинь идею"));

  const right = mkEl("div", "surprise-head-right");
  if (ideaSetIds.length > 0) {
    const cls = `surprise-set-pill tabnum${setBumped ? " is-bumping" : ""}`;
    const label = isEn ? `In set ${ideaSetIds.length}` : `В подборке ${ideaSetIds.length}`;
    const pill = buildSurpriseIconBtn(cls, "check", 12, 2.5, label);
    pill.addEventListener("click", onShootSet);
    right.appendChild(pill);
  }
  if (hasHistory) {
    const undo = mkEl("button", "surprise-head-undo");
    undo.setAttribute("aria-label", isEn ? "Previous idea" : "Предыдущая идея");
    undo.appendChild(createUiIcon("undo", 14, 2.1));
    undo.addEventListener("click", onUndo);
    right.appendChild(undo);
  }
  right.appendChild(
    createSheetCloseBtn(isEn ? "Close Surprise me" : "Закрыть «Подкинь идею»", onClose)
  );
  head.append(left, right);
  return head;
}

/**
 * @param {string} rowCls
 * @param {string} chipCls
 * @param {readonly (readonly [string, string])[]} items
 * @param {string | null} activeKey
 * @param {Record<string, string>} enMap
 * @param {boolean} isEn
 * @param {(key: string, active: boolean) => void} onPick
 */
function buildChipRow(rowCls, chipCls, items, activeKey, enMap, isEn, onPick) {
  const row = mkEl("div", rowCls);
  for (const [key, ru] of items) {
    const active = activeKey === key;
    const chip = mkEl("button", `${chipCls}${active ? " is-active" : ""}`, isEn ? enMap[key] : ru);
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
  const filters = mkEl("div", "surprise-filters");
  const ctxRow = buildChipRow(
    "surprise-ctx-row",
    "surprise-ctx-chip",
    SURPRISE_CONTEXT_CHIPS,
    context,
    CTX_EN,
    isEn,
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
      SURPRISE_HOME_PROP_CHIPS,
      homeProp,
      PROP_EN,
      isEn,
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
 * Собирает тихую 2-строчную редакционную подпись под карточкой колоды (0 средних точек).
 * @param {import("../core/ideasTypes.js").SurprisePoolItem} item
 * @param {boolean} inSet
 * @param {boolean} isEn
 * @param {() => void} onOpenPack
 * @returns {HTMLDivElement}
 */
export function buildSurpriseMeta(item, inSet, isEn, onOpenPack) {
  const meta = mkEl("div", "surprise-single-meta");
  const mTop = mkEl("div", "surprise-meta-top");
  const packLink = mkEl("button", "surprise-pack-link");
  packLink.append(
    mkEl("span", "", isEn ? "Full pack" : "Вся подборка"),
    createUiIcon("arrowRight", 13, 2.2)
  );
  packLink.addEventListener("click", onOpenPack);
  mTop.append(mkEl("span", "surprise-pose-name", item.pose.name), packLink);

  const mSub = mkEl("div", "surprise-meta-sub");
  if (item.pack.tier === "signature") {
    const sig = mkEl("span", "surprise-sig-inline");
    const star = mkEl("span", "pack-sig-star", "★");
    star.setAttribute("aria-hidden", "true");
    sig.append(star, mkEl("span", "", "Signature"));
    mSub.appendChild(sig);
  }
  mSub.appendChild(mkEl("span", "surprise-pack-name", item.pack.title));
  if (inSet) {
    const pill = mkEl("span", "surprise-inset-pill");
    pill.append(createUiIcon("check", 10, 2.5), mkEl("span", "", isEn ? "In set" : "В подборке"));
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
  const empty = createSheetEmptyState(
    isEn ? "No matching poses" : "Под эти условия поз не нашлось",
    isEn ? "Try another context or show every idea" : "Попробуй другой фильтр или посмотри все идеи"
  );
  const resetBtn = mkEl(
    "button",
    "btn-pearl surprise-shoot-btn",
    isEn ? "Show all ideas" : "Показать все идеи"
  );
  resetBtn.addEventListener("click", () => {
    AudioFX.playTick(1.0);
    Haptics.tick();
    onReset();
  });
  return { emptyEl: empty.el, mascot: empty.mascot, resetBtn };
}

/**
 * Собирает нижнюю пару кнопок «Ещё вариант» и «Снять сейчас» для колоды «Подкинь идею».
 * Выделено из `ideasSurpriseSheetView.js` в рамках `pre-extract` под `[WELCOME-V13]`.
 * @param {{ isEn: boolean, onReroll: () => void, onShoot: () => void }} opts
 */
export function buildSurpriseActions({ isEn, onReroll, onShoot }) {
  const rerollBtn = buildSurpriseIconBtn(
    "surprise-reroll-btn",
    "reset",
    15,
    2,
    isEn ? "Next idea" : "Ещё вариант"
  );
  rerollBtn.addEventListener("click", () => {
    rerollBtn.classList.add("is-spinning");
    onReroll();
  });
  const shootBtn = buildSurpriseIconBtn(
    "btn-pearl surprise-shoot-btn",
    "camera",
    16,
    2,
    isEn ? "Shoot now" : "Снять сейчас"
  );
  shootBtn.addEventListener("click", onShoot);
  return { rerollBtn, shootBtn };
}
