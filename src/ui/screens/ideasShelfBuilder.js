import { normalizeUiLang, t } from "../../core/i18n.js";
import { getLocalizedPackTitle } from "../../core/i18nCatalogEn.js";
import {
  IDEA_CONDITIONS,
  getConditionLabel,
  pickCardConditionBadge
} from "../../core/ideasConditions.js";
import { getShelfMeta, pluralCollections } from "../../core/ideasScreenLogic.js";
import { pluralPoses } from "../../core/poseCatalogLogic.js";
import { createUiIcon } from "../uiIcons.js";
import { createIdeaCoverMedia } from "./ideasMediaHelper.js";

/**
 * Создаёт полноформатную 3:4 постер-карточку подборки (полки, сетка и подэкран полки).
 * Показывает максимум 1 короткий бейдж условия слева сверху и статус «✓ В Позах» справа сверху.
 * @param {import("../../core/ideasTypes.js").IdeaPack} pack
 * @param {ReadonlySet<string>} addedIds
 * @param {{
 *   variantClass?: "ideas-shelf-card" | "idea-pack-card",
 *   insideHomeShelf?: boolean,
 *   role?: string,
 *   lang?: unknown,
 *   onOpenPack: (packId: string) => void
 * }} opts
 * @returns {HTMLButtonElement}
 */
export function buildIdeaPosterCard(pack, addedIds, opts) {
  const lang = normalizeUiLang(opts.lang);
  const packTitle = getLocalizedPackTitle(pack, lang);
  const variantClass = opts.variantClass || "idea-pack-card";
  const isAdded = addedIds.has(pack.id);
  const coverUrl = pack.coverPhotoUrl || pack.poses[0]?.photoUrl || "";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = `${variantClass} ideas-poster-card opal`;
  btn.dataset.packId = pack.id;
  if (opts.role) btn.setAttribute("role", opts.role);
  btn.setAttribute("aria-label", t("ideas.openPack", lang, { title: packTitle }));
  btn.addEventListener("click", () => opts.onOpenPack(pack.id));

  const stage = document.createElement("span");
  const stageBase = variantClass === "ideas-shelf-card" ? "ideas-shelf-stage" : "idea-pack-stage";
  stage.className = `${stageBase}${coverUrl ? " has-photo" : ""}`;
  stage.style.background = pack.accentBg;
  stage.appendChild(
    createIdeaCoverMedia({
      src: coverUrl,
      alt: packTitle,
      framing: pack.poses[0]?.framing,
      photoPosition: pack.photoPosition || pack.poses[0]?.photoPosition,
      landmarks: pack.poses[0]?.landmarks,
      eager: true
    })
  );
  btn.appendChild(stage);

  const scrim = document.createElement("span");
  scrim.className = "idea-card-scrim";
  scrim.setAttribute("aria-hidden", "true");
  btn.appendChild(scrim);

  const badgeId = pickCardConditionBadge(pack.conditions || [], {
    insideHomeShelf: Boolean(opts.insideHomeShelf)
  });
  const condMeta = badgeId ? IDEA_CONDITIONS[badgeId] : null;
  if (condMeta) {
    const condLabel = getConditionLabel(badgeId, lang, true);
    if (condLabel) {
      const badge = document.createElement("span");
      badge.className = `idea-cond-badge${condMeta.warn ? " idea-cond-badge--warn" : ""}`;
      badge.textContent = condLabel;
      btn.appendChild(badge);
    }
  }

  if (isAdded) {
    const addedChip = document.createElement("span");
    addedChip.className = "idea-pack-chip tabnum is-added";
    addedChip.textContent = t("ideas.inPosesCheck", lang);
    btn.appendChild(addedChip);
  }

  const overlay = document.createElement("span");
  overlay.className = "idea-card-overlay";
  const titleEl = document.createElement("span");
  titleEl.className = "idea-card-title";
  titleEl.textContent = packTitle;
  const subEl = document.createElement("span");
  subEl.className = "idea-card-sub tabnum";
  subEl.textContent = pluralPoses(pack.poseCount, lang);
  overlay.append(titleEl, subEl);
  btn.appendChild(overlay);

  return btn;
}

/**
 * Создаёт горизонтальную полку витрины. Возвращает null, если список подборок пуст.
 * @param {{
 *   shelfId: import("../../core/ideasTypes.js").IdeaShelfId,
 *   title: string,
 *   packs: readonly import("../../core/ideasTypes.js").IdeaPack[],
 *   previewPacks?: readonly import("../../core/ideasTypes.js").IdeaPack[],
 *   addedIds: ReadonlySet<string>,
 *   lang?: unknown,
 *   onOpenShelf: (shelf: import("../../core/ideasTypes.js").IdeaShelfId) => void,
 *   onOpenPack: (packId: string) => void
 * }} params
 * @returns {HTMLElement | null}
 */
export function buildShelfSection(params) {
  const { shelfId, title, packs, previewPacks, addedIds, onOpenShelf, onOpenPack } = params;
  const lang = normalizeUiLang(params.lang);
  if (!packs || packs.length === 0) return null;
  const stripPacks = previewPacks && previewPacks.length > 0 ? previewPacks : packs;
  const countLabel = pluralCollections(packs.length, lang);

  const section = document.createElement("section");
  section.className = "ideas-shelf";
  section.dataset.shelf = shelfId;
  section.setAttribute("aria-label", title);

  const head = document.createElement("div");
  head.className = "ideas-section-head";
  const titleEl = document.createElement("h2");
  titleEl.className = "ideas-section-title";
  const titleText = document.createElement("span");
  titleText.textContent = title;
  titleEl.appendChild(titleText);

  const allBtn = document.createElement("button");
  allBtn.type = "button";
  allBtn.className = "ideas-shelf-all-btn tabnum";
  allBtn.setAttribute("aria-label", t("ideas.shelfAllAria", lang, { count: countLabel, title }));
  const allLabel = document.createElement("span");
  allLabel.textContent = t("ideas.shelfAllBtn", lang, { n: packs.length });
  allBtn.append(allLabel, createUiIcon("next", 11.5, 2.15));
  allBtn.addEventListener("click", () => onOpenShelf(shelfId));
  head.append(titleEl, allBtn);

  const row = document.createElement("div");
  row.className = "ideas-shelf-row";
  row.setAttribute("role", "list");

  const isHomeShelf = shelfId === "home";
  for (const pack of stripPacks) {
    row.appendChild(
      buildIdeaPosterCard(pack, addedIds, {
        variantClass: "ideas-shelf-card",
        insideHomeShelf: isHomeShelf,
        role: "listitem",
        lang,
        onOpenPack
      })
    );
  }

  const moreBtn = document.createElement("button");
  moreBtn.type = "button";
  moreBtn.setAttribute("role", "listitem");
  moreBtn.className = "ideas-shelf-more-card opal";
  moreBtn.setAttribute(
    "aria-label",
    t("ideas.shelfOpenAllAria", lang, { count: countLabel, title })
  );
  moreBtn.addEventListener("click", () => onOpenShelf(shelfId));

  const moreIcon = document.createElement("span");
  moreIcon.className = "ideas-shelf-more-icon";
  moreIcon.setAttribute("aria-hidden", "true");
  moreIcon.appendChild(createUiIcon("arrowRight", 16, 1.9));
  const moreLabel = document.createElement("span");
  moreLabel.className = "ideas-shelf-more-label tabnum";
  moreLabel.textContent = t("ideas.shelfAllArrow", lang, { count: countLabel });
  moreBtn.append(moreIcon, moreLabel);

  row.appendChild(moreBtn);
  section.append(head, row);
  return section;
}

/**
 * Рендерит содержимое выезжающего подэкрана выбранной полки.
 * @param {HTMLElement} subLayer
 * @param {{
 *   renderedShelf: import("../../core/ideasTypes.js").IdeaShelfId | null,
 *   shelves: readonly { id: import("../../core/ideasTypes.js").IdeaShelfId, title: string, packs: import("../../core/ideasTypes.js").IdeaPack[] }[],
 *   addedIds: ReadonlySet<string>,
 *   lang?: unknown,
 *   onClose: () => void,
 *   onOpenPack: (packId: string) => void
 * }} params
 */
export function renderIdeasSubscreenContent(subLayer, params) {
  const { renderedShelf, shelves, addedIds, onClose, onOpenPack } = params;
  const lang = normalizeUiLang(params.lang);
  const activeShelf = renderedShelf ? shelves.find((shelf) => shelf.id === renderedShelf) : null;
  if (!renderedShelf || !activeShelf || activeShelf.packs.length === 0) {
    subLayer.replaceChildren();
    return;
  }

  const { title, subtitle } = getShelfMeta(renderedShelf, activeShelf.packs.length, lang);

  const head = document.createElement("div");
  head.className = "ideas-subscreen-head";
  const backBtn = document.createElement("button");
  backBtn.type = "button";
  backBtn.className = "ideas-back-btn";
  backBtn.setAttribute("aria-label", t("ideas.backToIdeas", lang));
  const backSpan = document.createElement("span");
  backSpan.textContent = t("tab.ideas", lang);
  backBtn.append(createUiIcon("back", 14, 2.15), backSpan);
  backBtn.addEventListener("click", onClose);

  const titles = document.createElement("div");
  titles.className = "ideas-subscreen-titles";
  const h1 = document.createElement("h1");
  h1.className = "ideas-subscreen-title";
  h1.textContent = title;
  const sub = document.createElement("p");
  sub.className = "ideas-subtitle tabnum";
  sub.textContent = subtitle;
  titles.append(h1, sub);
  head.append(backBtn, titles);

  const grid = document.createElement("div");
  grid.className = "ideas-grid";
  const isHomeShelf = renderedShelf === "home";
  for (const pack of activeShelf.packs) {
    grid.appendChild(
      buildIdeaPosterCard(pack, addedIds, {
        variantClass: "idea-pack-card",
        insideHomeShelf: isHomeShelf,
        lang,
        onOpenPack
      })
    );
  }
  subLayer.replaceChildren(head, grid);
}
