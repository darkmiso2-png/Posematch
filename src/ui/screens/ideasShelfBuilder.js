import { getHandleInitial, getShelfMeta, pluralCollections } from "../../core/ideasScreenLogic.js";
import { pluralPoses } from "../../core/poseCatalogLogic.js";
import { createPoseRefMedia } from "../poseRefMedia.js";
import { createUiIcon } from "../uiIcons.js";
import { buildIdeaGridCard, formatPackChipLabel } from "./ideasDomBuilder.js";
import {
  createIdeaCoverMedia,
  isIdeaImageLoaded,
  markIdeaImageLoaded,
  removeDomNode
} from "./ideasMediaHelper.js";

/**
 * Создаёт мгновенный силуэт-фолбэк для Hero-карточки.
 * @param {readonly import("../../core/types.js").JointPoint[] | undefined} landmarks
 * @returns {HTMLSpanElement}
 */
function buildHeroFallback(landmarks) {
  const wrap = document.createElement("span");
  wrap.className = "idea-cover-fallback ideas-hero-fallback";
  wrap.setAttribute("aria-hidden", "true");
  wrap.appendChild(createPoseRefMedia({ src: "", alt: "", landmarks }));
  return wrap;
}

/**
 * Строит Hero-карточку («Выбор недели») в верхней части режима «Все».
 * @param {import("../../core/ideasTypes.js").IdeaPack} heroPack
 * @param {boolean} isAdded
 * @param {{
 *   onOpenPack: (packId: string) => void,
 *   onQuickAddPack: (pack: import("../../core/ideasTypes.js").IdeaPack) => { ok?: boolean } | void,
 *   onShootPack: (pack: import("../../core/ideasTypes.js").IdeaPack) => void
 * }} handlers
 * @returns {HTMLElement}
 */
export function buildHeroCard(heroPack, isAdded, handlers) {
  const coverUrl = heroPack.coverPhotoUrl || heroPack.poses[0]?.photoUrl || "";
  const article = document.createElement("article");
  article.className = `ideas-hero glass opal${coverUrl ? " has-photo" : ""}`;
  article.style.background = heroPack.accentBg;
  article.setAttribute("role", "button");
  article.tabIndex = 0;
  article.setAttribute("aria-label", `Открыть подборку «${heroPack.title}»`);

  const openHero = () => handlers.onOpenPack(heroPack.id);
  article.addEventListener("click", (e) => {
    if (/** @type {Element | null} */ (e.target)?.closest?.(".ideas-hero-cta")) return;
    openHero();
  });
  article.addEventListener("keydown", (e) => {
    if (/** @type {Element | null} */ (e.target)?.closest?.(".ideas-hero-cta")) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openHero();
    }
  });

  const copy = document.createElement("div");
  copy.className = "ideas-hero-copy";

  if (coverUrl) {
    const img = document.createElement("img");
    img.className = "ideas-hero-photo";
    img.src = coverUrl;
    img.alt = heroPack.title;
    img.loading = "eager";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    const alreadyLoaded = isIdeaImageLoaded(coverUrl) || (img.complete && img.naturalWidth > 0);
    /** @type {HTMLSpanElement | null} */
    let fallbackWrap = null;
    if (alreadyLoaded) {
      markIdeaImageLoaded(coverUrl);
      img.classList.add("is-loaded");
    } else {
      fallbackWrap = buildHeroFallback(heroPack.poses[0]?.landmarks);
      article.appendChild(fallbackWrap);
      img.classList.add("is-loading");
      img.addEventListener("load", () => {
        markIdeaImageLoaded(coverUrl);
        img.classList.remove("is-loading");
        img.classList.add("is-loaded");
        removeDomNode(fallbackWrap);
        fallbackWrap = null;
      });
    }
    const scrim = document.createElement("span");
    scrim.className = "ideas-hero-scrim";
    scrim.setAttribute("aria-hidden", "true");
    img.addEventListener("error", () => {
      article.classList.remove("has-photo");
      removeDomNode(img);
      removeDomNode(scrim);
      if (!fallbackWrap) {
        fallbackWrap = buildHeroFallback(heroPack.poses[0]?.landmarks);
        article.insertBefore(fallbackWrap, copy);
      }
    });
    article.append(img, scrim);
  }

  const badge = document.createElement("span");
  badge.className = "ideas-hero-badge";
  badge.textContent = heroPack.heroBadge || "Выбор недели · Бесплатно";

  const title = document.createElement("h2");
  title.className = "ideas-hero-title";
  title.textContent = heroPack.title;

  const meta = document.createElement("p");
  meta.className = "ideas-hero-meta tabnum";
  meta.textContent = `${pluralPoses(heroPack.poseCount)} · ${heroPack.framingSummary}`;

  let added = isAdded;
  const cta = document.createElement("button");
  cta.type = "button";
  const ctaLabel = document.createElement("span");
  cta.appendChild(ctaLabel);
  const syncCta = () => {
    cta.className = `ideas-hero-cta${added ? " is-added" : ""}`;
    cta.setAttribute("aria-pressed", String(added));
    ctaLabel.textContent = added ? "✓ В Позах" : "Добавить в Позы";
  };
  syncCta();

  cta.addEventListener("pointerdown", (e) => e.stopPropagation());
  cta.addEventListener("keydown", (e) => e.stopPropagation());
  cta.addEventListener("click", (e) => {
    e.stopPropagation();
    if (added) {
      handlers.onShootPack(heroPack);
      return;
    }
    const res = handlers.onQuickAddPack(heroPack);
    if (res && res.ok === false) return;
    added = true;
    syncCta();
  });

  copy.append(badge, title, meta, cta);
  article.appendChild(copy);
  return article;
}

/**
 * Создаёт горизонтальную полку («От фотографов» / «Бесплатный старт»).
 * @param {{
 *   shelfId: import("../../core/ideasTypes.js").IdeaShelfId,
 *   title: string,
 *   packs: readonly import("../../core/ideasTypes.js").IdeaPack[],
 *   addedIds: ReadonlySet<string>,
 *   onOpenShelf: (shelf: import("../../core/ideasTypes.js").IdeaShelfId) => void,
 *   onOpenPack: (packId: string) => void
 * }} params
 * @returns {HTMLElement}
 */
export function buildShelfSection(params) {
  const { shelfId, title, packs, addedIds, onOpenShelf, onOpenPack } = params;
  const isCreators = shelfId === "creators";

  const section = document.createElement("section");
  section.className = "ideas-shelf";
  section.dataset.shelf = shelfId;
  section.setAttribute("aria-label", title);

  const head = document.createElement("div");
  head.className = "ideas-section-head";
  const titleEl = document.createElement("h2");
  titleEl.className = "ideas-section-title";
  titleEl.textContent = title;

  const allBtn = document.createElement("button");
  allBtn.type = "button";
  allBtn.className = "ideas-shelf-all-btn tabnum";
  allBtn.setAttribute(
    "aria-label",
    isCreators
      ? `Все ${pluralCollections(packs.length)} от фотографов`
      : `Все ${pluralCollections(packs.length)} в разделе Бесплатный старт`
  );
  const allLabel = document.createElement("span");
  allLabel.textContent = `Все ${packs.length}`;
  allBtn.append(allLabel, createUiIcon("next", 11.5, 2.15));
  allBtn.addEventListener("click", () => onOpenShelf(shelfId));
  head.append(titleEl, allBtn);

  const row = document.createElement("div");
  row.className = "ideas-shelf-row";
  row.setAttribute("role", "list");

  for (const pack of packs) {
    const isAdded = addedIds.has(pack.id);
    const coverUrl = pack.coverPhotoUrl || pack.poses[0]?.photoUrl || "";
    const card = document.createElement("button");
    card.type = "button";
    card.setAttribute("role", "listitem");
    card.className = `ideas-shelf-card${isCreators ? " ideas-creator-card" : ""} glass opal`;
    card.setAttribute(
      "aria-label",
      isCreators && pack.authorHandle
        ? `Авторская подборка «${pack.title}» от ${pack.authorHandle}`
        : `Бесплатная подборка «${pack.title}»`
    );
    card.addEventListener("click", () => onOpenPack(pack.id));

    const stage = document.createElement("div");
    stage.className = `ideas-shelf-stage${coverUrl ? " has-photo" : ""}`;
    stage.style.background = pack.accentBg;
    stage.appendChild(
      createIdeaCoverMedia({
        src: coverUrl,
        alt: pack.title,
        framing: pack.poses[0]?.framing,
        photoPosition: pack.photoPosition || pack.poses[0]?.photoPosition,
        landmarks: pack.poses[0]?.landmarks,
        eager: true
      })
    );

    const chip = document.createElement("span");
    chip.className = `idea-pack-chip tabnum${isAdded ? " is-added" : ""}`;
    chip.textContent = formatPackChipLabel(pack, isAdded);
    stage.appendChild(chip);

    const meta = document.createElement("div");
    meta.className = "ideas-shelf-meta";
    if (isCreators && pack.authorHandle) {
      const byline = document.createElement("div");
      byline.className = "ideas-creator-byline";
      const avatar = document.createElement("span");
      avatar.className = "ideas-creator-avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = getHandleInitial(pack.authorHandle);
      const handle = document.createElement("span");
      handle.className = "ideas-creator-handle";
      handle.textContent = pack.authorHandle;
      byline.append(avatar, handle);
      meta.appendChild(byline);
    }

    const cardTitle = document.createElement("span");
    cardTitle.className = "ideas-shelf-title";
    cardTitle.textContent = pack.title;
    const cardSub = document.createElement("span");
    cardSub.className = "ideas-shelf-sub tabnum";
    cardSub.textContent = isCreators
      ? pack.authorStyle || pack.framingSummary
      : `${pluralPoses(pack.poseCount)} · ${pack.framingSummary}`;
    meta.append(cardTitle, cardSub);
    card.append(stage, meta);
    row.appendChild(card);
  }

  const moreBtn = document.createElement("button");
  moreBtn.type = "button";
  moreBtn.setAttribute("role", "listitem");
  moreBtn.className = "ideas-shelf-more-card glass opal";
  moreBtn.setAttribute(
    "aria-label",
    isCreators
      ? `Открыть все ${pluralCollections(packs.length)} от фотографов`
      : `Открыть все ${pluralCollections(packs.length)} бесплатных подборок`
  );
  moreBtn.addEventListener("click", () => onOpenShelf(shelfId));
  const moreIcon = document.createElement("span");
  moreIcon.className = "ideas-shelf-more-icon";
  moreIcon.setAttribute("aria-hidden", "true");
  moreIcon.appendChild(createUiIcon("arrowRight", 16, 1.9));
  const moreLabel = document.createElement("span");
  moreLabel.className = "ideas-shelf-more-label tabnum";
  moreLabel.textContent = `Все ${pluralCollections(packs.length)} →`;
  moreBtn.append(moreIcon, moreLabel);
  row.appendChild(moreBtn);
  section.append(head, row);
  return section;
}

/**
 * Рендерит содержимое подэкрана полки («От фотографов» / «Бесплатный старт»).
 * @param {HTMLElement} subLayer
 * @param {{
 *   renderedShelf: import("../../core/ideasTypes.js").IdeaShelfId | null,
 *   creatorPacks: readonly import("../../core/ideasTypes.js").IdeaPack[],
 *   freeStartPacks: readonly import("../../core/ideasTypes.js").IdeaPack[],
 *   addedIds: ReadonlySet<string>,
 *   onClose: () => void,
 *   onOpenPack: (packId: string) => void
 * }} params
 */
export function renderIdeasSubscreenContent(subLayer, params) {
  const { renderedShelf, creatorPacks, freeStartPacks, addedIds, onClose, onOpenPack } = params;
  if (!renderedShelf) {
    subLayer.replaceChildren();
    return;
  }
  const isCreators = renderedShelf === "creators";
  const packs = isCreators ? creatorPacks : freeStartPacks;
  const { title, subtitle } = getShelfMeta(renderedShelf, creatorPacks.length);

  const head = document.createElement("div");
  head.className = "ideas-subscreen-head";
  const backBtn = document.createElement("button");
  backBtn.type = "button";
  backBtn.className = "ideas-back-btn";
  backBtn.setAttribute("aria-label", "Вернуться в Идеи");
  const backSpan = document.createElement("span");
  backSpan.textContent = "Идеи";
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
  packs.forEach((pack, idx) => {
    grid.appendChild(
      buildIdeaGridCard(pack, idx, addedIds, { showCreatorStyle: isCreators, onOpenPack })
    );
  });
  subLayer.replaceChildren(head, grid);
}
