/**
 * Строители 3-карточной сцены, шёпота и панели сохранения шторки «Подкинь идею»
 * (pre-extract из `src/ui/ideasSurpriseSheetView.js` для соблюдения бюджета строк).
 */
import { t } from "../core/i18n.js";
import { getLocalizedPoseName } from "../core/i18nCatalogEn.js";
import { IDEA_PACKS } from "../core/ideaPacksData.js";
import { buildSurprisePool } from "../core/ideaSurpriseLogic.js";
import { IDEA_WARMUP_TAG_EN, IDEA_WARMUP_TAG_RU } from "../core/ideasConditions.js";
import { createSheetPoseCover, mkEl } from "./ideasCoachView.js";
import { buildSurpriseSwipeStamp } from "./ideasSurpriseChrome.js";
import { createUiIcon } from "./uiIcons.js";

/**
 * Вычисляет стартовый индекс колоды (пропускает уже добавленные в `ideaSetIds` на свежем открытии).
 * @param {Record<string, unknown> | undefined} payload
 * @param {import("../core/ideasTypes.js").SurpriseContext} context
 * @param {import("../core/ideasTypes.js").SurpriseHomeProp | null} homeProp
 * @param {readonly string[]} existingIds
 * @returns {number}
 */
export function resolveInitialSurpriseIndex(payload, context, homeProp, existingIds) {
  if (typeof payload?.index === "number" && Number.isFinite(payload.index) && payload.index >= 0) {
    return Math.trunc(payload.index);
  }
  const existingSet = new Set(existingIds);
  if (existingSet.size === 0) return 0;
  const pool = buildSurprisePool(IDEA_PACKS, context, context === "home" ? homeProp : null);
  const firstFresh = pool.findIndex((item) => !existingSet.has(item.pose.id));
  return firstFresh >= 0 ? firstFresh : 0;
}

/**
 * Создаёт DOM 3-карточной сцены стопки и штампов свайпа для текущей позы.
 * @param {{
 *   item: import("../core/ideasTypes.js").SurprisePoolItem,
 *   nextItem: import("../core/ideasTypes.js").SurprisePoolItem,
 *   backItem?: import("../core/ideasTypes.js").SurprisePoolItem,
 *   inSet: boolean,
 *   isEn: boolean,
 *   enterDir: "from-left" | "from-right" | null,
 *   reduced: boolean
 * }} params
 */
export function buildSurpriseDeckStage({
  item,
  nextItem,
  backItem,
  inSet,
  isEn,
  enterDir,
  reduced
}) {
  const lang = isEn ? "EN" : "RU";
  const poseName = getLocalizedPoseName(item.pose, lang) || item.pose.name;

  const deckStage = mkEl("div", "surprise-deck-stage");
  const backCard = mkEl("div", "surprise-deck-ghost surprise-deck-ghost--2 surprise-deck-back");
  backCard.setAttribute("aria-hidden", "true");
  if (backItem) backCard.appendChild(createSheetPoseCover(backItem.pose, ""));

  const nextCard = mkEl("div", "surprise-deck-next");
  nextCard.setAttribute("aria-hidden", "true");
  nextCard.appendChild(createSheetPoseCover(nextItem.pose, ""));

  const cardEl = mkEl("div", "surprise-single-card");
  cardEl.setAttribute("role", "button");
  cardEl.setAttribute("tabindex", "0");
  cardEl.setAttribute("aria-label", poseName);
  if (enterDir && !reduced) cardEl.classList.add(`is-entering-${enterDir}`);

  const skipStamp = buildSurpriseSwipeStamp("skip", "reset", t("common.next", lang));
  const saveStamp = buildSurpriseSwipeStamp(
    "save",
    inSet ? "check" : "plus",
    t(inSet ? "ideas.surpAlready" : "ideas.addToPack", lang)
  );
  cardEl.append(createSheetPoseCover(item.pose, poseName), skipStamp, saveStamp);
  deckStage.append(backCard, nextCard, cardEl);

  return { deckStage, ghost: backCard, nextCard, cardEl, skipStamp, saveStamp };
}

/**
 * Строит редакционный совет Пози с опциональной пометкой о разминке (`acrobatics`).
 * @param {import("../core/ideasTypes.js").SurprisePoolItem} item
 * @param {boolean} isEn
 * @returns {HTMLParagraphElement}
 */
export function buildSurpriseWhisper(item, isEn) {
  const hasAcro = item.conditions.includes("acrobatics");
  const whisper = mkEl(
    "p",
    `surprise-editorial-whisper${hasAcro ? " surprise-editorial-whisper--warn" : ""}`
  );
  if (hasAcro) {
    whisper.appendChild(
      mkEl("span", "surprise-warmup-inline", isEn ? IDEA_WARMUP_TAG_EN : IDEA_WARMUP_TAG_RU)
    );
  }
  whisper.appendChild(mkEl("span", "", isEn ? item.coachTipEn : item.coachTip));
  return whisper;
}

/**
 * Строит компактную панель накопленной подборки (`В подборке: N | Сохранить в Мои ›`)
 * либо инлайн-подтверждение сохранения в «Мои подборки» (когда тост подавлен открытой шторкой).
 * @param {{
 *   count: number,
 *   isEn: boolean,
 *   setBumped: boolean,
 *   noticeText?: string,
 *   onShootSet: () => void,
 *   onSaveSet: () => void
 * }} opts
 * @returns {HTMLDivElement | null}
 */
export function buildSurpriseSaveBar({
  count,
  isEn,
  setBumped,
  noticeText = "",
  onShootSet,
  onSaveSet
}) {
  const lang = isEn ? "EN" : "RU";
  if (count <= 0) {
    if (!noticeText) return null;
    const notice = mkEl("div", "surprise-save-notice");
    notice.setAttribute("role", "status");
    notice.append(createUiIcon("check", 13, 2.4), mkEl("span", "", noticeText));
    return notice;
  }
  const bar = mkEl("div", `surprise-save-bar${setBumped ? " is-bumping" : ""}`);
  const shootPill = mkEl("button", "surprise-set-pill tabnum");
  shootPill.append(
    createUiIcon("check", 12, 2.5),
    mkEl("span", "", t("ideas.surpCount", lang, { n: count }))
  );
  shootPill.addEventListener("click", onShootSet);

  const saveBtn = mkEl("button", "surprise-save-my-btn");
  saveBtn.append(mkEl("span", "", t("ideas.surpSaveMine", lang)), createUiIcon("next", 12, 2.2));
  saveBtn.addEventListener("click", onSaveSet);

  bar.append(shootPill, saveBtn);
  return bar;
}
