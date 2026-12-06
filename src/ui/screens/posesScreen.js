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
import { createUiIcon } from "../uiIcons.js";
import { preloadPoseMediaImages, resolvePosePhotoSrc } from "../poseRefMedia.js";
import { reconcilePoseGrid } from "./posesCardFx.js";
import { renderMyPacksShelf } from "./posesMyPacksShelf.js";
import { createSeriesDockController } from "./posesSeriesDock.js";
import {
  buildEmptyFilterState,
  buildEmptyMineState,
  buildPoseCard,
  updatePoseCard
} from "./posesViewHelpers.js";

/** @type {readonly [import("../../core/types.js").HubFilter, string][]} */
const FILTER_TABS = [
  ["all", "Все"],
  ["mine", "Мои"],
  ["full", "Полный рост"],
  ["waist", "По пояс"],
  ["closeup", "Портрет"]
];

/**
 * Экран 1: Каталог «Позы» (живые фото-карточки, фильтры, избранное, сборщик серий).
 * @param {HTMLElement} root
 * @param {{
 *   onOpenUploadPhoto: () => void,
 *   onOpenPoseOptions: (poseId: string) => void,
 *   onOpenMyPack?: (packId: string) => void,
 *   onToast?: (text: string, opts?: { star?: boolean, tone?: string }) => void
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

  function destroyMascot() {
    if (activeMascotCleanup) {
      activeMascotCleanup();
      activeMascotCleanup = null;
    }
  }

  function clearBurstTimers() {
    for (const timerId of burstTimers.values()) clearTimeout(timerId);
    burstTimers.clear();
  }

  const scrollBody = document.createElement("div");
  scrollBody.className = "poses-scroll-body";

  const headerBlock = document.createElement("div");
  headerBlock.className = "hub-header-block";

  const head = document.createElement("div");
  head.className = "hub-head";

  const titleEl = document.createElement("h1");
  titleEl.className = "hub-title";
  titleEl.textContent = "Позы";

  const headActions = document.createElement("div");
  headActions.className = "hub-head-actions";

  const uploadBtn = document.createElement("button");
  uploadBtn.type = "button";
  uploadBtn.id = "poses-btn-upload";
  uploadBtn.className = "btn-pearl upload-pill-btn";
  uploadBtn.appendChild(createUiIcon("plus", 14, 2.3));
  const uploadSpan = document.createElement("span");
  uploadSpan.textContent = "Загрузить фото";
  uploadBtn.appendChild(uploadSpan);
  uploadBtn.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    actions.onOpenUploadPhoto();
  });

  const favFilterBtn = document.createElement("button");
  favFilterBtn.type = "button";
  favFilterBtn.id = "poses-btn-fav";
  favFilterBtn.className = "circle-btn fav-filter-btn glass opal";
  favFilterBtn.setAttribute("aria-label", "Только избранное");
  favFilterBtn.setAttribute("aria-pressed", "false");
  favFilterBtn.appendChild(createUiIcon("heart", 16, 1.65, "none"));
  favFilterBtn.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    setHubFavOnly(!getState().hubFavOnly);
  });

  headActions.append(uploadBtn, favFilterBtn);
  head.append(titleEl, headActions);

  const subtitle = document.createElement("p");
  subtitle.className = "hub-subtitle";
  subtitle.textContent = "Твоя коллекция · хранится только у тебя";

  headerBlock.append(head, subtitle);

  const filterRow = document.createElement("div");
  filterRow.className = "filter-row";
  filterRow.setAttribute("role", "group");
  filterRow.setAttribute("aria-label", "Фильтр поз");

  /** @type {Map<import("../../core/types.js").HubFilter, HTMLButtonElement>} */
  const filterBtns = new Map();
  for (const [key, label] of FILTER_TABS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill-chip tabnum";
    btn.dataset.filter = key;
    const span = document.createElement("span");
    span.textContent = label;
    btn.appendChild(span);
    btn.addEventListener("click", () => {
      AudioFX.playTick();
      Haptics.tick();
      setHubFilter(key);
    });
    filterBtns.set(key, btn);
    filterRow.appendChild(btn);
  }

  const subbar = document.createElement("div");
  subbar.className = "hub-subbar";

  const countEl = document.createElement("span");
  countEl.className = "hub-count tabnum";

  const seriesTriggerBtn = document.createElement("button");
  seriesTriggerBtn.type = "button";
  seriesTriggerBtn.id = "poses-btn-series";
  seriesTriggerBtn.className = "series-trigger-btn";
  seriesTriggerBtn.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    const s = getState();
    if (s.seriesMode) clearSeriesSelection();
    else setSeriesMode(true);
  });

  subbar.append(countEl, seriesTriggerBtn);

  const myPacksHost = document.createElement("div");
  myPacksHost.className = "my-packs-host";
  myPacksHost.hidden = true;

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

  scrollBody.append(headerBlock, filterRow, myPacksHost, subbar, contentHost);
  root.replaceChildren(scrollBody, seriesDockWrap);

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    destroyMascot();

    const allPoses = [...state.savedCalibrations, ...state.presets];
    preloadPoseMediaImages(allPoses.map((p) => resolvePosePhotoSrc(p)).filter(Boolean));
    const customCount = state.savedCalibrations.length;
    const isEmptyMine = state.hubFilter === "mine" && customCount === 0 && !state.hubFavOnly;
    const list = filterPoses(allPoses, state.hubFilter, state.hubFavOnly);

    scrollBody.classList.toggle("is-series-mode", state.seriesMode);
    scrollBody.classList.toggle("is-empty-mine", isEmptyMine);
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
        if (span) span.textContent = `Мои (${customCount})`;
      }
    }

    subbar.hidden = isEmptyMine;
    countEl.textContent = pluralPoses(list.length);

    const showMyPacksShelf =
      state.hubFilter === "all" &&
      !state.hubFavOnly &&
      !state.seriesMode &&
      state.myPacks.length > 0;
    renderMyPacksShelf(myPacksHost, {
      visible: showMyPacksShelf,
      myPacks: state.myPacks,
      onOpenMyPack: (packId) => {
        AudioFX.playTick();
        Haptics.tick();
        actions.onOpenMyPack?.(packId);
      }
    });

    const canBuildSeries = state.seriesMode || list.length >= 2;
    seriesTriggerBtn.hidden = !canBuildSeries;
    seriesTriggerBtn.classList.toggle("is-done", state.seriesMode);
    seriesTriggerBtn.setAttribute("aria-pressed", String(state.seriesMode));
    if (state.seriesMode) {
      const txt = document.createElement("span");
      txt.textContent = "Отмена";
      seriesTriggerBtn.replaceChildren(txt);
    } else {
      const txt = document.createElement("span");
      txt.textContent = "Собрать серию";
      seriesTriggerBtn.replaceChildren(createUiIcon("layers", 14, 1.9), txt);
    }

    /** @type {import("./posesViewHelpers.js").PoseCardHandlers} */
    const cardHandlers = {
      seriesMode: state.seriesMode,
      seriesIds: state.seriesIds,
      selectedPoseId: state.activeReference?.id || null,
      hubFilter: state.hubFilter,
      onToggleFavorite: (p) => {
        AudioFX.playTick();
        Haptics.tick();
        togglePoseFavorite(p.id);
      },
      onPrimaryClick: (p) => {
        AudioFX.playTick();
        Haptics.tick();
        const s = getState();
        if (s.seriesMode) {
          toggleSeriesPose(p.id);
          return;
        }
        if (s.activeReference?.id === p.id) {
          clearActivePose();
        } else {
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
      });
      activeMascotCleanup = empty.destroy;
      contentHost.replaceChildren(empty.el);
    } else if (list.length === 0) {
      currentGrid = null;
      renderedIds = [];
      cardMap.clear();
      const empty = buildEmptyFilterState(state.hubFavOnly, () => {
        AudioFX.playTick();
        Haptics.tick();
        setHubFilter("all");
        setHubFavOnly(false);
      });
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
      destroyMascot();
      clearBurstTimers();
    }
  };
}
