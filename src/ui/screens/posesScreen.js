import { normalizeUiLang, t } from "../../core/i18n.js";
import { filterPoses, pluralPoses } from "../../core/poseCatalogLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import {
  addCustomUserPack,
  clearActivePose,
  clearPoseQueue,
  clearSeriesSelection,
  getState,
  navigateTo,
  setActiveReference,
  setHubFavOnly,
  setHubFilter,
  setSeriesMode,
  startPoseQueue,
  togglePoseFavorite,
  toggleSeriesPose
} from "../../state/store.js";
import { applyI18nTree } from "../i18nDom.js";
import { preloadPoseMediaImages, resolvePosePhotoSrc } from "../poseRefMedia.js";
import { createUiIcon } from "../uiIcons.js";
import { reconcilePoseGrid } from "./posesCardFx.js";
import { bindMyPacksRowFade, renderMyPacksShelf } from "./posesMyPacksShelf.js";
import { createSeriesDockController } from "./posesSeriesDock.js";
import {
  bindPosesFilterFade,
  buildEmptyFilterState,
  buildEmptyMineState,
  buildPosesFilterRow,
  buildPosesHeader,
  buildPosesSeriesHeader,
  clearTimerMap
} from "./posesShelfHelpers.js";
import { buildPoseCard, updatePoseCard } from "./posesViewHelpers.js";

/** Экран «Позы» (каталог, фильтры, «Мои подборки» и режим «Собрать подборку»). */
/** @type {readonly [import("../../core/types.js").HubFilter, string][]} */
const FILTER_TABS = [
  ["all", "common.all"],
  ["mine", "poses.filterMine"],
  ["full", "poses.filterFull"],
  ["waist", "poses.filterWaist"],
  ["closeup", "poses.filterCloseup"]
];

/**
 * Экран 1: Каталог «Позы» (живые фото-карточки, фильтры, избранное, сборщик подборок).
 * @param {HTMLElement} root
 * @param {{
 *   onOpenUploadPhoto: () => void,
 *   onOpenPoseOptions: (poseId: string) => void,
 *   onOpenMyPack?: (packId: string) => void,
 *   onToast?: (text: string, opts?: { star?: boolean, tone?: "default" | "error" }) => void
 * }} actions
 * @returns {{ render: (state: import("../../core/types.js").AppState) => void, cleanup: () => void }}
 */
export function createPosesScreen(root, actions) {
  /** @type {(() => void) | null} */
  let activeMascotCleanup = null;
  /** @type {HTMLElement | null} */
  let currentGrid = null;
  /** @type {Map<string, HTMLElement>} */
  const cardMap = new Map();
  /** @type {string[]} */
  let renderedIds = [];
  /** @type {Map<string, number>} */
  const burstTimers = new Map();
  /** @type {Map<string, number>} */
  const sweepTimers = new Map();
  let prevSeriesMode = false;

  function destroyMascot() {
    if (activeMascotCleanup) {
      activeMascotCleanup();
      activeMascotCleanup = null;
    }
  }

  const scrollBody = document.createElement("div");
  scrollBody.className = "poses-scroll-body";

  const { headerBlock, countEl, seriesTriggerBtn, uploadBtn, favFilterBtn } = buildPosesHeader(
    () => {
      AudioFX.playTick();
      Haptics.tick();
      actions.onOpenUploadPhoto();
    },
    () => {
      const nextFav = !getState().hubFavOnly;
      AudioFX.toggleSwitch(nextFav);
      Haptics.tick();
      setHubFavOnly(nextFav);
    },
    () => {
      const s = getState();
      if (s.seriesMode) {
        AudioFX.softDismiss();
        Haptics.tick();
        clearSeriesSelection();
      } else {
        AudioFX.opticalDroplet(true);
        Haptics.tap();
        setSeriesMode(true);
      }
    }
  );
  const { seriesHeader, seriesCountEl } = buildPosesSeriesHeader(() => {
    AudioFX.softDismiss();
    Haptics.tick();
    clearSeriesSelection();
  });

  const { filterRow, filterBtns } = buildPosesFilterRow(FILTER_TABS, (key) => {
    AudioFX.tabClick(1.04);
    Haptics.tick();
    setHubFilter(key);
  });
  const filterFade = bindPosesFilterFade(filterRow);

  const myPacksHost = document.createElement("div");
  myPacksHost.className = "my-packs-host";
  myPacksHost.hidden = true;
  const myPacksFade = bindMyPacksRowFade(myPacksHost);

  const contentHost = document.createElement("div");
  contentHost.className = "poses-content-host";

  const seriesDockWrap = document.createElement("div");
  seriesDockWrap.className = "series-dock-wrap is-hidden";
  seriesDockWrap.setAttribute("aria-hidden", "true");

  const seriesDock = createSeriesDockController(seriesDockWrap, {
    getState,
    toggleSeriesPose,
    clearSeriesSelection,
    startPoseQueue,
    navigateTo,
    addCustomUserPack,
    setHubFilter,
    setHubFavOnly,
    onToast: actions.onToast
  });

  scrollBody.append(headerBlock, seriesHeader, filterRow, myPacksHost, contentHost);
  root.replaceChildren(scrollBody, seriesDockWrap);

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    destroyMascot();
    const lang = normalizeUiLang(state.settings?.lang);
    applyI18nTree(root, lang);

    const allPoses = [...state.savedCalibrations, ...state.presets];
    preloadPoseMediaImages(allPoses.map((p) => resolvePosePhotoSrc(p)).filter(Boolean));
    const customCount = state.savedCalibrations.length;
    const isEmptyMine = state.hubFilter === "mine" && customCount === 0 && !state.hubFavOnly;
    const list = filterPoses(allPoses, state.hubFilter, state.hubFavOnly);

    const nextSeriesMode = Boolean(state.seriesMode);
    if (!prevSeriesMode && nextSeriesMode) {
      root.scrollTop = 0;
    }
    prevSeriesMode = nextSeriesMode;

    scrollBody.classList.toggle("is-series-mode", state.seriesMode);
    scrollBody.classList.toggle("is-empty-mine", isEmptyMine);
    headerBlock.hidden = state.seriesMode;
    seriesHeader.hidden = !state.seriesMode;
    seriesCountEl.textContent = t("poses.selectedN", lang, { n: state.seriesIds.length });
    uploadBtn.classList.toggle("is-muted-glass", isEmptyMine);

    favFilterBtn.classList.toggle("is-active", state.hubFavOnly);
    favFilterBtn.setAttribute("aria-pressed", String(state.hubFavOnly));
    favFilterBtn.replaceChildren(
      createUiIcon("heart", 16, 1.65, state.hubFavOnly ? "currentColor" : "none")
    );

    for (const [key, btn] of filterBtns.entries()) {
      const isActive = state.hubFilter === key;
      btn.classList.toggle("is-active", isActive);
      btn.setAttribute("aria-pressed", String(isActive));
      if (key === "mine") {
        const span = btn.querySelector("span");
        if (span) span.textContent = t("poses.filterMineN", lang, { n: customCount });
      }
    }
    filterFade.sync();

    countEl.hidden = isEmptyMine;
    countEl.textContent = String(list.length);
    countEl.setAttribute("aria-label", pluralPoses(list.length, lang));

    const showMyPacksShelf =
      state.hubFilter === "all" &&
      !state.hubFavOnly &&
      !state.seriesMode &&
      state.myPacks.length > 0;
    renderMyPacksShelf(myPacksHost, {
      visible: showMyPacksShelf,
      myPacks: state.myPacks,
      lang,
      onOpenMyPack: (packId) => {
        AudioFX.playTick();
        Haptics.tick();
        actions.onOpenMyPack?.(packId);
      }
    });
    myPacksFade.sync();

    const canBuildSeries = !state.seriesMode && list.length >= 2;
    seriesTriggerBtn.hidden = !canBuildSeries;
    seriesTriggerBtn.classList.toggle("is-done", state.seriesMode);
    seriesTriggerBtn.setAttribute("aria-pressed", String(state.seriesMode));

    /** @type {import("./posesViewHelpers.js").PoseCardHandlers} */
    const cardHandlers = {
      seriesMode: state.seriesMode,
      seriesIds: state.seriesIds,
      selectedPoseId: state.activeReference?.id || null,
      hubFilter: state.hubFilter,
      lang,
      sweepTimers,
      onToggleFavorite: (p) => {
        const nextLiked = !p.favorite;
        AudioFX.heartPluck(nextLiked, true);
        if (nextLiked) Haptics.tap();
        else Haptics.tick();
        togglePoseFavorite(p.id);
      },
      onPrimaryClick: (p) => {
        const s = getState();
        if (s.seriesMode) {
          toggleSeriesPose(p.id);
          const after = getState().seriesIds;
          const added = after.includes(p.id);
          AudioFX.seriesStep(after.length, added, true);
          if (added) Haptics.tap();
          else Haptics.tick();
          return;
        }
        const deselecting = s.activeReference?.id === p.id;
        AudioFX.poseSelect(!deselecting);
        if (deselecting) {
          Haptics.tick();
          clearActivePose();
        } else {
          Haptics.tap();
          if (s.poseQueue.length > 0) clearPoseQueue();
          setActiveReference(p);
        }
      },
      onOpenOptions: (p) => {
        AudioFX.playTick();
        Haptics.tick();
        actions.onOpenPoseOptions(p.id);
      }
    };

    if (isEmptyMine) {
      currentGrid = null;
      renderedIds = [];
      cardMap.clear();
      const empty = buildEmptyMineState(() => {
        AudioFX.playTick();
        Haptics.tick();
        actions.onOpenUploadPhoto();
      }, lang);
      activeMascotCleanup = empty.destroy;
      contentHost.replaceChildren(empty.el);
    } else if (list.length === 0) {
      currentGrid = null;
      renderedIds = [];
      cardMap.clear();
      const empty = buildEmptyFilterState(
        state.hubFavOnly,
        () => {
          AudioFX.playTick();
          Haptics.tick();
          setHubFilter("all");
          setHubFavOnly(false);
        },
        lang
      );
      activeMascotCleanup = empty.destroy;
      contentHost.replaceChildren(empty.el);
    } else {
      const next = reconcilePoseGrid({
        contentHost,
        list,
        cardMap,
        burstTimers,
        currentGrid,
        renderedIds,
        buildCard: (pose) => buildPoseCard(pose, cardHandlers),
        updateCard: (card, pose) => updatePoseCard(card, pose, cardHandlers, burstTimers)
      });
      currentGrid = next.currentGrid;
      renderedIds = next.renderedIds;
    }

    seriesDock.render(state);
  }

  return {
    render,
    cleanup: () => {
      prevSeriesMode = false;
      filterFade.destroy();
      myPacksFade.destroy();
      seriesDock.cleanup();
      destroyMascot();
      clearTimerMap(burstTimers);
      clearTimerMap(sweepTimers);
    }
  };
}
