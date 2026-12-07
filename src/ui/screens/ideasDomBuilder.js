import { IDEA_FILTERS } from "../../core/ideaPacksData.js";
import { getHandleInitial, pluralCollections } from "../../core/ideasScreenLogic.js";
import { pluralPoses } from "../../core/poseCatalogLogic.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";
import { createIdeaCoverMedia } from "./ideasMediaHelper.js";
import { buildHeroCard, buildShelfSection } from "./ideasShelfBuilder.js";

/**
 * @param {import("../../core/ideasTypes.js").IdeaPack} pack
 * @param {boolean} isAdded
 * @returns {string}
 */
export function formatPackChipLabel(pack, isAdded) {
  if (isAdded) return "В Позах ✓";
  return pack.priceRub !== null ? `${pack.priceRub} ₽` : "Бесплатно";
}

/**
 * Создаёт карточку подборки 4:3 для 2-колоночной сетки.
 * @param {import("../../core/ideasTypes.js").IdeaPack} pack
 * @param {number} _idx
 * @param {ReadonlySet<string>} addedIds
 * @param {{ showCreatorStyle?: boolean, onOpenPack: (packId: string) => void }} opts
 * @returns {HTMLButtonElement}
 */
export function buildIdeaGridCard(pack, _idx, addedIds, opts) {
  const isAdded = addedIds.has(pack.id);
  const coverUrl = pack.coverPhotoUrl || pack.poses[0]?.photoUrl || "";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "idea-pack-card glass opal";
  btn.dataset.packId = pack.id;
  btn.setAttribute("aria-label", `Открыть подборку «${pack.title}»`);
  btn.addEventListener("click", () => opts.onOpenPack(pack.id));

  const stage = document.createElement("div");
  stage.className = `idea-pack-stage${coverUrl ? " has-photo" : ""}`;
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
  meta.className = "idea-pack-meta";
  if (opts.showCreatorStyle && pack.authorHandle) {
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

  const title = document.createElement("span");
  title.className = "idea-pack-title";
  title.textContent = pack.title;

  const sub = document.createElement("span");
  sub.className = "idea-pack-sub tabnum";
  const posesCountLabel = pluralPoses(pack.poseCount);
  if (opts.showCreatorStyle && pack.authorStyle) {
    sub.textContent = `${posesCountLabel} · ${pack.authorStyle}`;
  } else if (pack.authorHandle) {
    sub.classList.add("has-creator-pill");
    const countSpan = document.createElement("span");
    countSpan.textContent = posesCountLabel;
    const pill = document.createElement("span");
    pill.className = "idea-creator-pill";
    pill.textContent = pack.authorHandle;
    sub.append(countSpan, pill);
  } else {
    sub.textContent = `${posesCountLabel} · ${pack.framingSummary}`;
  }
  meta.append(title, sub);
  btn.append(stage, meta);
  return btn;
}

/**
 * Индикатор догрузки следующего батча (IntersectionObserver sentinel).
 * @returns {HTMLDivElement}
 */
function buildLoadSentinel() {
  const sentinel = document.createElement("div");
  sentinel.className = "ideas-load-sentinel";
  sentinel.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 3; i += 1) {
    const dot = document.createElement("span");
    dot.className = "ideas-load-dot";
    sentinel.appendChild(dot);
  }
  return sentinel;
}

/**
 * Финальная карточка предложения авторской подборки.
 * @param {boolean} showEndNote
 * @param {() => void} onSuggestPack
 * @returns {HTMLDivElement}
 */
function buildFinaleBlock(showEndNote, onSuggestPack) {
  const finale = document.createElement("div");
  finale.className = "ideas-finale";

  const suggestBtn = document.createElement("button");
  suggestBtn.type = "button";
  suggestBtn.className = "ideas-suggest-card glass opal";
  suggestBtn.addEventListener("click", onSuggestPack);

  const copy = document.createElement("div");
  copy.className = "ideas-suggest-copy";
  const kicker = document.createElement("span");
  kicker.className = "ideas-suggest-kicker";
  kicker.textContent = "Снимаешь крутые кадры?";
  const action = document.createElement("span");
  action.className = "ideas-suggest-action";
  action.textContent = "Предложить подборку →";
  copy.append(kicker, action);

  const iconWrap = document.createElement("span");
  iconWrap.className = "ideas-suggest-ic";
  iconWrap.setAttribute("aria-hidden", "true");
  iconWrap.appendChild(createUiIcon("sparkle", 16, 1.8));

  suggestBtn.append(copy, iconWrap);
  finale.appendChild(suggestBtn);

  if (showEndNote) {
    const note = document.createElement("p");
    note.className = "ideas-end-note";
    note.textContent = "Все подборки просмотрены";
    finale.appendChild(note);
  }
  return finale;
}

/**
 * Защитное пустое состояние при отсутствии подборок по сценарию.
 * @param {() => void} onReset
 * @returns {{ el: HTMLElement, destroy: () => void }}
 */
function buildEmptyIdeasFilterState(onReset) {
  const box = document.createElement("div");
  box.className = "empty-box glass opal";

  const mascot = createSquircleMascot({
    size: "sm",
    active: true,
    enableMicroEmotions: false,
    fixedExpression: "puzzled"
  });

  const text = document.createElement("span");
  text.textContent = "По этому сценарию подборок пока нет";

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "empty-reset-btn clear-glass";
  resetBtn.textContent = "Показать все";
  resetBtn.addEventListener("click", onReset);

  box.append(mascot.el, text, resetBtn);
  return { el: box, destroy: () => mascot.destroy() };
}

/**
 * Собирает поток режима «Все»: Hero, 2 полки и 2-колоночную сетку с sentinel.
 * @param {{
 *   heroPack: import("../../core/ideasTypes.js").IdeaPack,
 *   creatorPacks: readonly import("../../core/ideasTypes.js").IdeaPack[],
 *   freeStartPacks: readonly import("../../core/ideasTypes.js").IdeaPack[],
 *   allCollectionPacks: readonly import("../../core/ideasTypes.js").IdeaPack[],
 *   visibleCount: number,
 *   supportsObserver: boolean,
 *   subscreenClosed: boolean,
 *   addedIds: ReadonlySet<string>,
 *   onOpenPack: (packId: string) => void,
 *   onQuickAddPack: (pack: import("../../core/ideasTypes.js").IdeaPack) => { ok?: boolean } | void,
 *   onShootPack: (pack: import("../../core/ideasTypes.js").IdeaPack) => void,
 *   onOpenShelf: (shelf: import("../../core/ideasTypes.js").IdeaShelfId) => void,
 *   onSuggestPack: () => void
 * }} params
 * @returns {{ el: HTMLElement, sentinel: HTMLElement | null }}
 */
export function buildIdeasAllFlow(params) {
  const flow = document.createElement("div");
  flow.className = "ideas-editorial-flow";

  flow.appendChild(
    buildHeroCard(params.heroPack, params.addedIds.has(params.heroPack.id), {
      onOpenPack: params.onOpenPack,
      onQuickAddPack: params.onQuickAddPack,
      onShootPack: params.onShootPack
    })
  );
  flow.appendChild(
    buildShelfSection({
      shelfId: "creators",
      title: "От фотографов",
      packs: params.creatorPacks,
      addedIds: params.addedIds,
      onOpenShelf: params.onOpenShelf,
      onOpenPack: params.onOpenPack
    })
  );
  flow.appendChild(
    buildShelfSection({
      shelfId: "free",
      title: "Бесплатный старт",
      packs: params.freeStartPacks,
      addedIds: params.addedIds,
      onOpenShelf: params.onOpenShelf,
      onOpenPack: params.onOpenPack
    })
  );

  const allSection = document.createElement("section");
  allSection.className = "ideas-all-section";
  allSection.setAttribute("aria-label", "Все подборки");

  const head = document.createElement("div");
  head.className = "ideas-section-head";
  const h2 = document.createElement("h2");
  h2.className = "ideas-section-title";
  h2.textContent = "Все подборки";
  const count = document.createElement("span");
  count.className = "ideas-section-count tabnum";
  count.textContent = String(params.allCollectionPacks.length);
  head.append(h2, count);

  const effectiveCount = params.supportsObserver
    ? params.visibleCount
    : params.allCollectionPacks.length;
  const visiblePacks = params.allCollectionPacks.slice(0, effectiveCount);
  const hasMore = params.supportsObserver && effectiveCount < params.allCollectionPacks.length;

  const grid = document.createElement("div");
  grid.className = "ideas-grid";
  visiblePacks.forEach((pack, idx) =>
    grid.appendChild(
      buildIdeaGridCard(pack, idx, params.addedIds, {
        showCreatorStyle: false,
        onOpenPack: params.onOpenPack
      })
    )
  );

  allSection.append(head, grid);
  let sentinel = null;
  if (hasMore && params.subscreenClosed) {
    sentinel = buildLoadSentinel();
    allSection.appendChild(sentinel);
  } else {
    allSection.appendChild(buildFinaleBlock(true, params.onSuggestPack));
  }
  flow.appendChild(allSection);
  return { el: flow, sentinel };
}

/**
 * Собирает отфильтрованную сетку подборок по сценарию.
 * @param {{
 *   activeFilter: import("../../core/ideasTypes.js").IdeaFilter,
 *   filteredPacks: readonly import("../../core/ideasTypes.js").IdeaPack[],
 *   addedIds: ReadonlySet<string>,
 *   onOpenPack: (packId: string) => void,
 *   onSuggestPack: () => void,
 *   onResetFilter: () => void
 * }} params
 * @returns {{ el: HTMLElement, destroyMascot: (() => void) | null }}
 */
export function buildIdeasFilteredView(params) {
  const wrap = document.createElement("div");
  wrap.className = "ideas-filtered-view";

  const head = document.createElement("div");
  head.className = "ideas-section-head ideas-filtered-head";
  const h2 = document.createElement("h2");
  h2.className = "ideas-section-title";
  h2.textContent = IDEA_FILTERS.find(([k]) => k === params.activeFilter)?.[1] || "Все";
  const count = document.createElement("span");
  count.className = "ideas-filtered-count tabnum";
  count.textContent = pluralCollections(params.filteredPacks.length);
  head.append(h2, count);
  wrap.appendChild(head);

  if (params.filteredPacks.length === 0) {
    const empty = buildEmptyIdeasFilterState(params.onResetFilter);
    wrap.appendChild(empty.el);
    return { el: wrap, destroyMascot: empty.destroy };
  }

  const grid = document.createElement("div");
  grid.className = "ideas-grid";
  params.filteredPacks.forEach((pack, idx) =>
    grid.appendChild(
      buildIdeaGridCard(pack, idx, params.addedIds, {
        showCreatorStyle: false,
        onOpenPack: params.onOpenPack
      })
    )
  );
  wrap.append(grid, buildFinaleBlock(false, params.onSuggestPack));
  return { el: wrap, destroyMascot: null };
}
