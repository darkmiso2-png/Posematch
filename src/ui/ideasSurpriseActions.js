/**
 * Строители сцены карточек и подписи-шёпота шторки «Подкинь идею»
 * (pre-extract из `src/ui/ideasSurpriseSheetView.js` для соблюдения бюджета строк).
 */
import { IDEA_WARMUP_TAG_EN, IDEA_WARMUP_TAG_RU } from "../core/ideasConditions.js";
import { createSheetPoseCover, mkEl } from "./ideasCoachView.js";
import { buildSurpriseSwipeStamp } from "./ideasSurpriseChrome.js";

/**
 * Создаёт DOM сцены стопки карточек и штампов свайпа для текущей позы.
 * @param {{
 *   item: import("../core/ideasTypes.js").SurprisePoolItem,
 *   nextItem: import("../core/ideasTypes.js").SurprisePoolItem,
 *   inSet: boolean,
 *   isEn: boolean,
 *   enterDir: "from-left" | "from-right" | null,
 *   reduced: boolean
 * }} params
 */
export function buildSurpriseDeckStage({ item, nextItem, inSet, isEn, enterDir, reduced }) {
  /** @param {string} ru @param {string} en */
  const t = (ru, en) => (isEn ? en : ru);

  const deckStage = mkEl("div", "surprise-deck-stage");
  const ghost = mkEl("span", "surprise-deck-ghost surprise-deck-ghost--2");
  ghost.setAttribute("aria-hidden", "true");

  const nextCard = mkEl("div", "surprise-deck-next");
  nextCard.setAttribute("aria-hidden", "true");
  nextCard.appendChild(createSheetPoseCover(nextItem.pose, ""));

  const cardEl = mkEl("div", "surprise-single-card");
  cardEl.setAttribute("role", "button");
  cardEl.setAttribute("tabindex", "0");
  cardEl.setAttribute("aria-label", item.pose.name);
  if (enterDir && !reduced) cardEl.classList.add(`is-entering-${enterDir}`);

  const skipStamp = buildSurpriseSwipeStamp("skip", "reset", t("Дальше", "Next"));
  const saveStamp = buildSurpriseSwipeStamp(
    "save",
    inSet ? "check" : "plus",
    inSet ? t("Уже в подборке", "In set") : t("В подборку", "Add to set")
  );
  cardEl.append(createSheetPoseCover(item.pose, item.pose.name), skipStamp, saveStamp);
  deckStage.append(ghost, nextCard, cardEl);

  return { deckStage, ghost, nextCard, cardEl, skipStamp, saveStamp };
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
