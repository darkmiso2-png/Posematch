import { normalizeUiLang, t } from "../../core/i18n.js";
import { getLocalizedIdeaFilterLabel } from "../../core/i18nCatalogEn.js";
import { pluralCollections } from "../../core/ideasScreenLogic.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";
import { buildHeroCard } from "./ideasHeroBuilder.js";
import { buildIdeaPosterCard, buildShelfSection } from "./ideasShelfBuilder.js";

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
 * Финальная карточка «Пози подкинет идею» со сквиртлом Pozy.
 * @param {number} totalPackCount
 * @param {boolean} showEndNote
 * @param {() => void} onOpenSurprise
 * @param {unknown} [lang]
 * @returns {{ el: HTMLDivElement, destroy: () => void }}
 */
function buildFinaleSurpriseBlock(totalPackCount, showEndNote, onOpenSurprise, lang = "RU") {
  const finale = document.createElement("div");
  finale.className = "ideas-finale";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ideas-finale-surprise opal";
  btn.addEventListener("click", onOpenSurprise);

  const mascot = createSquircleMascot({
    size: "mini",
    interactive: false,
    active: false,
    fixedExpression: "happy"
  });

  const copy = document.createElement("span");
  copy.className = "ideas-finale-copy";
  const kicker = document.createElement("span");
  kicker.className = "ideas-finale-kicker";
  kicker.textContent = t("ideas.bannerTitle", lang);
  const action = document.createElement("span");
  action.className = "ideas-finale-action";
  action.textContent = t("ideas.bannerSub", lang);
  copy.append(kicker, action);

  const arrow = document.createElement("span");
  arrow.className = "ideas-finale-arrow";
  arrow.setAttribute("aria-hidden", "true");
  arrow.appendChild(createUiIcon("arrowRight", 15, 2));

  btn.append(mascot.el, copy, arrow);
  finale.appendChild(btn);

  if (showEndNote) {
    const note = document.createElement("p");
    note.className = "ideas-end-note tabnum";
    note.textContent = t("ideas.allViewed", lang, {
      count: pluralCollections(totalPackCount, lang)
    });
    finale.appendChild(note);
  }

  return { el: finale, destroy: () => mascot.destroy() };
}

/**
 * Пустое состояние фильтра с растерянным сквиртлом Пози и двумя действиями.
 * @param {() => void} onReset
 * @param {() => void} onOpenSurprise
 * @param {unknown} [lang]
 * @returns {{ el: HTMLElement, destroy: () => void }}
 */
function buildEmptyIdeasFilterState(onReset, onOpenSurprise, lang = "RU") {
  const box = document.createElement("div");
  box.className = "empty-box ideas-state-box opal";

  const mascot = createSquircleMascot({
    size: "sm",
    interactive: false,
    active: false,
    fixedExpression: "puzzled"
  });

  const title = document.createElement("h2");
  title.className = "ideas-state-title";
  title.textContent = t("ideas.emptyTitle", lang);

  const text = document.createElement("p");
  text.className = "ideas-state-text";
  text.textContent = t("ideas.emptyDesc", lang);

  const actions = document.createElement("div");
  actions.className = "ideas-state-actions";

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "btn-pearl btn-pearl--pill empty-reset-btn";
  resetBtn.textContent = t("ideas.showAll", lang);
  resetBtn.addEventListener("click", onReset);

  const surpriseBtn = document.createElement("button");
  surpriseBtn.type = "button";
  surpriseBtn.className = "ideas-state-secondary-btn";
  surpriseBtn.textContent = t("ideas.surprise", lang);
  surpriseBtn.addEventListener("click", onOpenSurprise);

  actions.append(resetBtn, surpriseBtn);
  box.append(mascot.el, title, text, actions);
  return { el: box, destroy: () => mascot.destroy() };
}

/**
 * Собирает поток режима «Все»: Hero, непустые полки и 2-колоночную сетку 3:4 с sentinel.
 * @param {{
 *   heroPack: import("../../core/ideasTypes.js").IdeaPack,
 *   shelves: readonly { id: import("../../core/ideasTypes.js").IdeaShelfId, title: string, packs: import("../../core/ideasTypes.js").IdeaPack[], previewPacks?: import("../../core/ideasTypes.js").IdeaPack[] }[],
 *   allCollectionPacks: readonly import("../../core/ideasTypes.js").IdeaPack[],
 *   totalPackCount?: number,
 *   visibleCount: number,
 *   supportsObserver: boolean,
 *   subscreenClosed: boolean,
 *   addedIds: ReadonlySet<string>,
 *   lang?: unknown,
 *   onOpenPack: (packId: string) => void,
 *   onQuickAddPack: (pack: import("../../core/ideasTypes.js").IdeaPack) => { ok?: boolean } | void,
 *   onShootPack: (pack: import("../../core/ideasTypes.js").IdeaPack) => void,
 *   onOpenShelf: (shelf: import("../../core/ideasTypes.js").IdeaShelfId) => void,
 *   onOpenSurprise: () => void
 * }} params
 * @returns {{ el: HTMLElement, sentinel: HTMLElement | null, destroyMascot: (() => void) | null }}
 */
export function buildIdeasAllFlow(params) {
  const lang = normalizeUiLang(params.lang);
  const flow = document.createElement("div");
  flow.className = "ideas-editorial-flow";

  flow.appendChild(
    buildHeroCard(params.heroPack, params.addedIds.has(params.heroPack.id), {
      lang,
      onOpenPack: params.onOpenPack,
      onQuickAddPack: params.onQuickAddPack,
      onShootPack: params.onShootPack
    })
  );

  for (const shelf of params.shelves) {
    const section = buildShelfSection({
      shelfId: shelf.id,
      title: shelf.title,
      packs: shelf.packs,
      previewPacks: shelf.previewPacks,
      addedIds: params.addedIds,
      lang,
      onOpenShelf: params.onOpenShelf,
      onOpenPack: params.onOpenPack
    });
    if (section) flow.appendChild(section);
  }

  const allSection = document.createElement("section");
  allSection.className = "ideas-all-section";
  const allPacksLabel = t("ideas.allPacks", lang);
  allSection.setAttribute("aria-label", allPacksLabel);

  const head = document.createElement("div");
  head.className = "ideas-section-head";
  const h2 = document.createElement("h2");
  h2.className = "ideas-section-title";
  h2.textContent = allPacksLabel;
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
  for (const pack of visiblePacks) {
    grid.appendChild(
      buildIdeaPosterCard(pack, params.addedIds, {
        variantClass: "idea-pack-card",
        lang,
        onOpenPack: params.onOpenPack
      })
    );
  }

  allSection.append(head, grid);
  /** @type {HTMLElement | null} */
  let sentinel = null;
  /** @type {(() => void) | null} */
  let destroyMascot = null;
  if (hasMore && params.subscreenClosed) {
    sentinel = buildLoadSentinel();
    allSection.appendChild(sentinel);
  } else {
    const finale = buildFinaleSurpriseBlock(
      params.allCollectionPacks.length,
      true,
      params.onOpenSurprise,
      lang
    );
    destroyMascot = finale.destroy;
    allSection.appendChild(finale.el);
  }
  flow.appendChild(allSection);
  return { el: flow, sentinel, destroyMascot };
}

/**
 * Собирает отфильтрованную 3:4 сетку подборок по выбранному сценарию.
 * @param {{
 *   activeFilter: import("../../core/ideasTypes.js").IdeaFilter,
 *   filteredPacks: readonly import("../../core/ideasTypes.js").IdeaPack[],
 *   addedIds: ReadonlySet<string>,
 *   lang?: unknown,
 *   onOpenPack: (packId: string) => void,
 *   onOpenSurprise: () => void,
 *   onResetFilter: () => void
 * }} params
 * @returns {{ el: HTMLElement, destroyMascot: (() => void) | null }}
 */
export function buildIdeasFilteredView(params) {
  const lang = normalizeUiLang(params.lang);
  const wrap = document.createElement("div");
  wrap.className = "ideas-filtered-view";

  const head = document.createElement("div");
  head.className = "ideas-section-head ideas-filtered-head";
  const h2 = document.createElement("h2");
  h2.className = "ideas-section-title";
  h2.textContent = getLocalizedIdeaFilterLabel(params.activeFilter, lang);
  const count = document.createElement("span");
  count.className = "ideas-filtered-count tabnum";
  count.textContent = pluralCollections(params.filteredPacks.length, lang);
  head.append(h2, count);
  wrap.appendChild(head);

  if (params.filteredPacks.length === 0) {
    const empty = buildEmptyIdeasFilterState(params.onResetFilter, params.onOpenSurprise, lang);
    wrap.appendChild(empty.el);
    return { el: wrap, destroyMascot: empty.destroy };
  }

  const grid = document.createElement("div");
  grid.className = "ideas-grid";
  for (const pack of params.filteredPacks) {
    grid.appendChild(
      buildIdeaPosterCard(pack, params.addedIds, {
        variantClass: "idea-pack-card",
        lang,
        onOpenPack: params.onOpenPack
      })
    );
  }
  const finale = buildFinaleSurpriseBlock(
    params.filteredPacks.length,
    false,
    params.onOpenSurprise,
    lang
  );
  wrap.append(grid, finale.el);
  return { el: wrap, destroyMascot: finale.destroy };
}
