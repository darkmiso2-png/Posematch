import { formatGalleryMetaDetails, resolveSelectedShot } from "../../core/galleryLogic.js";
import {
  computeBestTakeShotIds,
  formatGalleryMetaTime,
  nextCompareMode,
  resolveGalleryShotView,
  shouldResetGalleryOverlays
} from "../../core/galleryV2Logic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { deleteShot, navigateTo, selectShot } from "../../state/store.js";
import { mountGalleryShell } from "./galleryDomBuilder.js";
import {
  applyGalleryStageState,
  bindGalleryStageControls,
  createGalleryDownloadManager
} from "./galleryScreenBindings.js";
import {
  mountGalleryEmptyState,
  renderGalleryFilmstrip,
  syncGalleryMetaRow
} from "./galleryViewHelpers.js";

/**
 * Экран 4 v1.2: полноэкранная Галерея Lens Coating Liquid Glass,
 * Hold/Pin X-Ray, сравнение «Эталон ↔ Твой кадр» (PiP / 50-50),
 * плёнка миниатюр с «Лучшим дублем» и пустое состояние с Pozy.
 * @param {HTMLElement} root
 * @param {{ onToast?: (text: string, opts?: import("../toastController.js").ToastShowOptions) => void }} [options]
 * @returns {{ render: (state: import("../../core/types.js").AppState) => void, cleanup: () => void }}
 */
export function createGalleryScreen(root, options = {}) {
  const dom = mountGalleryShell(root);
  const downloadMgr = createGalleryDownloadManager();

  /** @type {import("../../core/types.js").AppState | null} */
  let lastState = null;
  /** @type {import("../../core/types.js").CapturedShot | null} */
  let currentShot = null;
  /** @type {import("../../core/galleryV2Logic.js").GalleryShotView | null} */
  let currentView = null;
  /** @type {string | null} */
  let lastShotId = null;

  /** @type {import("../../core/galleryV2Logic.js").GalleryCompareMode} */
  let compareMode = "off";
  let xrayHold = false;
  let xrayPinned = false;
  let xrayScanSeq = 0;
  /** @type {string | null} */
  let deletingId = null;
  /** @type {number | null} */
  let deleteTimerId = null;
  /** @type {{ destroy: () => void } | null} */
  let emptyMascot = null;

  function destroyEmptyMascot() {
    if (emptyMascot) {
      emptyMascot.destroy();
      emptyMascot = null;
    }
  }

  function syncStageView() {
    if (!currentShot || !currentView) return;
    applyGalleryStageState(dom, {
      shot: currentShot,
      view: currentView,
      compareMode,
      xrayHold,
      xrayPinned,
      xrayScanSeq,
      deletingId,
      onCycleCompareLayout: () => {
        if (!currentView?.canCompareRef) return;
        AudioFX.tabClick();
        Haptics.tick();
        compareMode = nextCompareMode(compareMode, "pip");
        syncStageView();
      }
    });
  }

  const stageGestures = bindGalleryStageControls(dom, {
    getLastState: () => lastState,
    getCurrentShot: () => currentShot,
    getCurrentView: () => currentView,
    getDeletingId: () => deletingId,
    getCompareMode: () => compareMode,
    setCompareMode: (next) => {
      compareMode = next;
    },
    getXrayHold: () => xrayHold,
    setXrayHold: (next) => {
      xrayHold = next;
    },
    getXrayPinned: () => xrayPinned,
    setXrayPinned: (next) => {
      xrayPinned = next;
    },
    bumpXrayScanSeq: () => {
      xrayScanSeq += 1;
    },
    syncStageView
  });

  dom.btnDownload.addEventListener("click", () => {
    if (!downloadMgr.saveShot(currentShot, currentView?.title || "pose")) {
      options.onToast?.("Нет корректного изображения для скачивания", { tone: "error" });
      return;
    }
    AudioFX.opticalDroplet(true);
    Haptics.tick();
    options.onToast?.("Снимок сохранён", { star: true });
  });

  dom.btnDelete.addEventListener("click", () => {
    if (!currentShot || deletingId) return;
    const targetId = currentShot.id;
    AudioFX.xraySuedeStop();
    AudioFX.toggleSwitch(false);
    Haptics.tick();
    xrayHold = false;
    xrayPinned = false;
    deletingId = targetId;
    dom.btnDelete.disabled = true;
    dom.stage.classList.add("is-deleting");
    if (deleteTimerId !== null) window.clearTimeout(deleteTimerId);
    deleteTimerId = window.setTimeout(() => {
      deleteTimerId = null;
      deletingId = null;
      dom.btnDelete.disabled = false;
      if (deleteShot(targetId)) {
        options.onToast?.("Кадр удалён");
      }
    }, 170);
  });

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    lastState = state;
    currentShot = resolveSelectedShot(state.shots, state.selectedShotId);

    if (!currentShot) {
      lastShotId = null;
      currentView = null;
      compareMode = "off";
      xrayHold = false;
      xrayPinned = false;
      dom.counterEl.textContent = "";
      dom.counterEl.hidden = true;
      dom.subhintEl.textContent = "";
      dom.subhintEl.hidden = true;
      dom.contentBox.hidden = true;
      dom.emptyBox.hidden = false;
      dom.strip.replaceChildren();
      if (!emptyMascot) {
        emptyMascot = mountGalleryEmptyState(dom.emptyBox, () => navigateTo("camera"));
      }
      return;
    }

    destroyEmptyMascot();
    dom.contentBox.hidden = false;
    dom.emptyBox.hidden = true;
    dom.btnDelete.disabled = deletingId !== null;

    const nextView = resolveGalleryShotView(
      currentShot,
      state.presets,
      state.savedCalibrations,
      state.myPacks
    );
    const shotChanged = lastShotId !== null && lastShotId !== currentShot.id;
    lastShotId = currentShot.id;
    currentView = nextView;

    if (shotChanged) {
      const reset = shouldResetGalleryOverlays(nextView);
      if (reset.resetCompare) compareMode = "off";
      if (reset.resetXray) {
        xrayPinned = false;
        xrayHold = false;
        AudioFX.xraySuedeStop();
      }
    } else {
      if (!nextView.canCompareRef) compareMode = "off";
      if (!nextView.canXray) {
        xrayPinned = false;
        xrayHold = false;
      }
    }

    const activeIdx = Math.max(
      0,
      state.shots.findIndex((s) => s.id === currentShot?.id)
    );
    dom.counterEl.textContent = `${activeIdx + 1} / ${state.shots.length}`;
    dom.counterEl.hidden = false;

    syncGalleryMetaRow(
      dom,
      nextView,
      formatGalleryMetaDetails(
        formatGalleryMetaTime(currentShot.createdAt),
        currentShot,
        state.settings
      )
    );
    syncStageView();

    renderGalleryFilmstrip(dom.strip, {
      shots: state.shots,
      activeId: currentShot.id,
      presets: state.presets,
      savedCalibrations: state.savedCalibrations,
      bestShotIds: computeBestTakeShotIds(state.shots),
      onSelect: (shotId) => {
        if (shotId !== currentShot?.id) {
          AudioFX.tabClick();
          Haptics.tick();
        }
        AudioFX.xraySuedeStop();
        xrayHold = false;
        selectShot(shotId);
      }
    });
  }

  function cleanup() {
    AudioFX.xraySuedeStop();
    xrayHold = false;
    xrayPinned = false;
    compareMode = "off";
    deletingId = null;
    if (deleteTimerId !== null) {
      window.clearTimeout(deleteTimerId);
      deleteTimerId = null;
    }
    stageGestures.reset();
    destroyEmptyMascot();
    if (currentShot && currentView) {
      syncStageView();
    }
  }

  return { render, cleanup };
}
