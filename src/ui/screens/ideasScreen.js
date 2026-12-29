import { normalizeUiLang } from "../../core/i18n.js";
import { getLocalizedIdeaFilterLabel } from "../../core/i18nCatalogEn.js";
import { IDEA_FILTERS, IDEA_PACKS } from "../../core/ideaPacksData.js";
import {
  FEED_BATCH_SIZE,
  buildIdeasShelves,
  computeNextVisibleCount,
  getAddedIdeaPackIds,
  getAllCollectionPacks,
  getFilteredIdeaPacks,
  getHeroPack
} from "../../core/ideasScreenLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { applyI18nTree, markI18n } from "../i18nDom.js";
import { createPozyMiniChip } from "../ideasCoachView.js";
import { buildIdeasAllFlow, buildIdeasFilteredView } from "./ideasDomBuilder.js";
import { preloadIdeaCoverImages } from "./ideasMediaHelper.js";
import { renderIdeasSubscreenContent } from "./ideasShelfBuilder.js";

/**
 * Экран «Идеи» (#screen-ideas): шапка с живой кнопкой «Подкинь идею»,
 * 6 фильтров, Hero, динамические 3:4 полки, батч-сетка и выезжающий подэкран полки.
 * @param {HTMLElement} root
 * @param {{
 *   onOpenPack: (packId: string) => void,
 *   onQuickAddPack: (pack: import("../../core/ideasTypes.js").IdeaPack) => { ok?: boolean } | void,
 *   onShootPack: (pack: import("../../core/ideasTypes.js").IdeaPack) => void,
 *   onOpenSurprise: () => void,
 *   onOpenMyPoses?: () => void
 * }} actions
 */
export function createIdeasScreen(root, actions) {
  /** @type {import("../../core/ideasTypes.js").IdeaFilter} */
  let activeFilter = "all";
  /** @type {import("../../core/ideasTypes.js").IdeaShelfId | null} */
  let activeShelf = null;
  /** @type {import("../../core/ideasTypes.js").IdeaShelfId | null} */
  let renderedShelf = null;
  let visibleCount = FEED_BATCH_SIZE;
  /** @type {import("../../core/types.js").AppState | null} */
  let lastState = null;

  /** @type {IntersectionObserver | null} */
  let batchObserver = null;
  /** @type {number | null} */
  let loadTimerId = null;
  /** @type {number | null} */
  let shelfUnmountTimerId = null;
  /** @type {(() => void) | null} */
  let viewMascotCleanup = null;

  const heroPack = getHeroPack(IDEA_PACKS);
  /** @type {import("../../core/types.js").UiLang} */
  let cachedShelvesLang = "RU";
  let shelves = buildIdeasShelves(IDEA_PACKS, cachedShelvesLang);
  const allCollectionPacks = getAllCollectionPacks(IDEA_PACKS);
  preloadIdeaCoverImages(
    IDEA_PACKS.map((pack) => pack.coverPhotoUrl || pack.poses[0]?.photoUrl || "").filter(Boolean)
  );

  const openSurprise = () => {
    AudioFX.opticalDroplet(true);
    Haptics.tap();
    actions.onOpenSurprise();
  };

  const mainLayer = document.createElement("div");
  mainLayer.className = "ideas-scroll-body ideas-main-layer";

  const headerBlock = document.createElement("header");
  headerBlock.className = "ideas-header-block";
  const titleEl = document.createElement("h1");
  titleEl.className = "hub-title";
  markI18n(titleEl, "tab.ideas");

  const surpriseBtn = document.createElement("button");
  surpriseBtn.type = "button";
  surpriseBtn.className = "ideas-surprise-btn opal";
  const surpriseSheen = document.createElement("span");
  surpriseSheen.className = "ideas-surprise-sheen";
  surpriseSheen.setAttribute("aria-hidden", "true");
  const { wrap: surprisePozy } = createPozyMiniChip(
    "pozy-squircle--chip ideas-surprise-pozy",
    "wink"
  );
  const surpriseLabel = document.createElement("span");
  surpriseLabel.className = "ideas-surprise-label";
  markI18n(surpriseLabel, "ideas.surprise");
  surpriseBtn.append(surpriseSheen, surprisePozy, surpriseLabel);
  surpriseBtn.addEventListener("click", openSurprise);
  headerBlock.append(titleEl, surpriseBtn);

  const filterRow = document.createElement("div");
  filterRow.className = "ideas-filter-row";
  filterRow.setAttribute("role", "group");
  markI18n(filterRow, "ideas.filterAria", "aria");

  const filterTrack = document.createElement("div");
  filterTrack.className = "ideas-filter-track";

  /** @type {Map<import("../../core/ideasTypes.js").IdeaFilter, HTMLButtonElement>} */
  const chipBtns = new Map();
  for (const [key, label] of IDEA_FILTERS) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "ideas-filter-chip";
    chip.dataset.filter = key;
    const span = document.createElement("span");
    span.textContent = label;
    chip.appendChild(span);
    chip.addEventListener("click", () => {
      AudioFX.tabClick(1.04);
      Haptics.tick();
      if (activeFilter !== key) {
        activeFilter = key;
        if (key === "all") visibleCount = FEED_BATCH_SIZE;
        if (lastState) render(lastState);
      }
      const chipCenter =
        (chip.offsetLeft || 0) + (filterTrack.offsetLeft || 0) + (chip.offsetWidth || 0) / 2;
      const rowWidth = filterRow.clientWidth || 0;
      const maxLeft = Math.max(0, (filterRow.scrollWidth || 0) - rowWidth);
      const targetLeft = Math.max(0, Math.min(maxLeft, chipCenter - rowWidth / 2));
      if (typeof filterRow.scrollTo === "function") {
        filterRow.scrollTo({ left: targetLeft, behavior: "smooth" });
      } else {
        filterRow.scrollLeft = targetLeft;
      }
    });
    chipBtns.set(key, chip);
    filterTrack.appendChild(chip);
  }
  filterRow.appendChild(filterTrack);

  const feedHost = document.createElement("div");
  feedHost.className = "ideas-feed-host";
  mainLayer.append(headerBlock, filterRow, feedHost);

  const subLayer = document.createElement("div");
  subLayer.className = "ideas-scroll-body ideas-subscreen";
  subLayer.setAttribute("aria-hidden", "true");
  root.replaceChildren(mainLayer, subLayer);

  function clearObserver() {
    batchObserver?.disconnect();
    batchObserver = null;
    if (loadTimerId !== null) {
      window.clearTimeout(loadTimerId);
      loadTimerId = null;
    }
  }

  function destroyViewMascots() {
    if (viewMascotCleanup) {
      viewMascotCleanup();
      viewMascotCleanup = null;
    }
  }

  /** @param {import("../../core/ideasTypes.js").IdeaShelfId} shelf */
  function openShelf(shelf) {
    AudioFX.playTick(1.06);
    Haptics.tick();
    if (shelfUnmountTimerId !== null) {
      window.clearTimeout(shelfUnmountTimerId);
      shelfUnmountTimerId = null;
    }
    activeShelf = shelf;
    renderedShelf = shelf;
    subLayer.scrollTop = 0;
    if (lastState) render(lastState);
  }

  function closeShelf(silent = false) {
    if (activeShelf === null) return;
    if (!silent) {
      AudioFX.softDismiss();
      Haptics.tick();
    }
    activeShelf = null;
    if (shelfUnmountTimerId !== null) window.clearTimeout(shelfUnmountTimerId);
    shelfUnmountTimerId = window.setTimeout(() => {
      shelfUnmountTimerId = null;
      if (activeShelf === null) {
        renderedShelf = null;
        subLayer.replaceChildren();
      }
    }, 240);
    if (lastState) render(lastState);
  }

  /**
   * @param {HTMLElement} sentinel
   * @param {import("../../core/types.js").AppState} state
   */
  function attachBatchObserver(sentinel, state) {
    clearObserver();
    if (typeof IntersectionObserver === "undefined") return;
    batchObserver = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        batchObserver?.disconnect();
        batchObserver = null;
        if (loadTimerId !== null) window.clearTimeout(loadTimerId);
        loadTimerId = window.setTimeout(() => {
          loadTimerId = null;
          visibleCount = computeNextVisibleCount(visibleCount, allCollectionPacks.length);
          render(lastState || state);
        }, 120);
      },
      { root: mainLayer, rootMargin: "110px 0px", threshold: 0.05 }
    );
    batchObserver.observe(sentinel);
  }

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    lastState = state;
    destroyViewMascots();
    clearObserver();
    const lang = normalizeUiLang(state.settings?.lang);
    applyI18nTree(root, lang);
    if (lang !== cachedShelvesLang) {
      cachedShelvesLang = lang;
      shelves = buildIdeasShelves(IDEA_PACKS, lang);
    }

    for (const [key, btn] of chipBtns.entries()) {
      const isSelected = activeFilter === key;
      btn.classList.toggle("is-active", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
      const span = btn.querySelector("span");
      if (span) span.textContent = getLocalizedIdeaFilterLabel(key, lang);
    }

    const addedIds = getAddedIdeaPackIds(state.myPacks);
    if (activeFilter === "all") {
      const allView = buildIdeasAllFlow({
        heroPack,
        shelves,
        allCollectionPacks,
        totalPackCount: IDEA_PACKS.length,
        visibleCount,
        supportsObserver: typeof IntersectionObserver !== "undefined",
        subscreenClosed: activeShelf === null,
        addedIds,
        lang,
        onOpenPack: actions.onOpenPack,
        onQuickAddPack: actions.onQuickAddPack,
        onShootPack: actions.onShootPack,
        onOpenShelf: openShelf,
        onOpenSurprise: openSurprise
      });
      viewMascotCleanup = allView.destroyMascot;
      feedHost.replaceChildren(allView.el);
      if (allView.sentinel) attachBatchObserver(allView.sentinel, state);
    } else {
      const filteredView = buildIdeasFilteredView({
        activeFilter,
        filteredPacks: getFilteredIdeaPacks(activeFilter, IDEA_PACKS),
        addedIds,
        lang,
        onOpenPack: actions.onOpenPack,
        onOpenSurprise: openSurprise,
        onResetFilter: () => {
          AudioFX.playTick(1.0);
          Haptics.tick();
          activeFilter = "all";
          visibleCount = FEED_BATCH_SIZE;
          if (lastState) render(lastState);
        }
      });
      viewMascotCleanup = filteredView.destroyMascot;
      feedHost.replaceChildren(filteredView.el);
    }

    const isSubOpen = activeShelf !== null;
    mainLayer.classList.toggle("is-recessed", isSubOpen);
    mainLayer.setAttribute("aria-hidden", String(isSubOpen));
    subLayer.classList.toggle("is-open", isSubOpen);
    subLayer.setAttribute("aria-hidden", String(!isSubOpen));
    renderIdeasSubscreenContent(subLayer, {
      renderedShelf,
      shelves,
      addedIds,
      lang,
      onClose: () => closeShelf(false),
      onOpenPack: actions.onOpenPack
    });
  }

  function cleanup() {
    clearObserver();
    destroyViewMascots();
    if (shelfUnmountTimerId !== null) {
      window.clearTimeout(shelfUnmountTimerId);
      shelfUnmountTimerId = null;
    }
    activeShelf = null;
    renderedShelf = null;
    mainLayer.classList.remove("is-recessed");
    mainLayer.setAttribute("aria-hidden", "false");
    subLayer.classList.remove("is-open");
    subLayer.setAttribute("aria-hidden", "true");
    subLayer.replaceChildren();
  }

  return {
    render,
    cleanup,
    closeShelf: () => closeShelf(false),
    hasOpenShelf: () => activeShelf !== null
  };
}
