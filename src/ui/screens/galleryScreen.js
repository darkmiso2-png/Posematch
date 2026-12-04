import { buildShotDownloadFilename, resolveSelectedShot } from "../../core/galleryLogic.js";
import {
  computeBestTakeShotIds,
  formatGalleryMetaTime,
  getGallerySubhint,
  nextCompareMode,
  resolveGalleryShotView,
  shouldResetGalleryOverlays
} from "../../core/galleryV2Logic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { createShotDownloadUrl } from "../../services/shotMediaService.js";
import {
  clearActivePose,
  deleteShot,
  navigateTo,
  selectShot,
  setActiveReference
} from "../../state/store.js";
import { bindGalleryStageGestures, mountGalleryShell } from "./galleryDomBuilder.js";
import {
  mountGalleryEmptyState,
  renderGalleryFilmstrip,
  renderGalleryStageMedia,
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
  let activeDownloadUrl = "";
  let downloadRevokeTimer = 0;

  /** @type {{ destroy: () => void } | null} */
  let emptyMascot = null;

  function revokeActiveDownloadUrl() {
    if (downloadRevokeTimer) {
      window.clearTimeout(downloadRevokeTimer);
      downloadRevokeTimer = 0;
    }
    if (activeDownloadUrl) {
      URL.revokeObjectURL(activeDownloadUrl);
      activeDownloadUrl = "";
    }
  }
  window.addEventListener("pagehide", revokeActiveDownloadUrl);
  window.addEventListener("beforeunload", revokeActiveDownloadUrl);

  function destroyEmptyMascot() {
    if (emptyMascot) {
      emptyMascot.destroy();
      emptyMascot = null;
    }
  }

  function syncStageView() {
    if (!currentShot || !currentView) return;
    const xrayActive = currentView.canXray && (xrayHold || xrayPinned);
    const hasPip = compareMode === "pip" && Boolean(currentView.pose);

    dom.stage.dataset.xrayTier = currentView.tier;
    dom.stage.classList.toggle("is-xray", xrayActive);
    dom.stage.classList.toggle("is-split-compare", compareMode === "split");
    dom.stage.classList.toggle("has-ref-pip", hasPip);
    dom.stage.classList.toggle("is-deleting", deletingId === currentShot.id);

    dom.xrayPill.hidden = !currentView.canXray;
    dom.xrayPill.setAttribute("aria-hidden", String(!xrayActive));
    dom.xrayPct.textContent = `${currentView.score}%`;

    dom.unrecognizedPill.hidden = !currentView.isUnrecognized;

    dom.stageTools.hidden = !currentView.canCompareRef;
    dom.btnCompare.hidden = !currentView.canCompareRef;
    dom.btnCompare.classList.toggle("is-active", compareMode !== "off");
    dom.btnCompare.setAttribute("aria-pressed", String(compareMode !== "off"));

    dom.btnSkeleton.hidden = !currentView.canXray;
    dom.btnSkeleton.classList.toggle("is-active", xrayPinned && currentView.canXray);
    dom.btnSkeleton.setAttribute("aria-pressed", String(xrayPinned && currentView.canXray));

    const subhint = getGallerySubhint(currentView, compareMode);
    dom.subhintEl.textContent = subhint;
    dom.subhintEl.hidden = !subhint;

    renderGalleryStageMedia(dom.stageMedia, {
      shot: currentShot,
      view: currentView,
      compareMode,
      xrayActive,
      xrayScanSeq,
      onCycleCompareLayout: () => {
        if (!currentView?.canCompareRef) return;
        AudioFX.tabClick();
        Haptics.tick();
        compareMode = nextCompareMode(compareMode, "pip");
        syncStageView();
      }
    });
  }

  const stageGestures = bindGalleryStageGestures(dom.stage, dom.stageInner, {
    isBlocked: () => !currentShot || Boolean(deletingId),
    canXrayHold: () => Boolean(currentView?.canXray && !xrayPinned),
    getSwipeBounds: () => {
      const shots = lastState?.shots || [];
      const index = currentShot ? shots.findIndex((s) => s.id === currentShot?.id) : -1;
      return { index, total: shots.length };
    },
    onHoldStart: () => {
      AudioFX.xraySuedeStart();
      Haptics.focusLock();
      xrayScanSeq += 1;
      xrayHold = true;
      syncStageView();
    },
    onHoldEnd: () => {
      AudioFX.xraySuedeStop();
      if (!xrayHold) return;
      xrayHold = false;
      syncStageView();
    },
    onStepShot: (delta) => {
      if (!lastState || !currentShot) return;
      const idx = lastState.shots.findIndex((s) => s.id === currentShot?.id);
      const target = lastState.shots[idx + delta];
      if (!target) return;
      AudioFX.tabClick();
      Haptics.tick();
      selectShot(target.id);
    }
  });
  dom.stageTools.addEventListener("pointerdown", (e) => e.stopPropagation());

  dom.btnCompare.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!currentView?.canCompareRef) return;
    AudioFX.tabClick();
    Haptics.tick();
    compareMode = nextCompareMode(compareMode, "button");
    syncStageView();
  });

  dom.btnSkeleton.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!currentView?.canXray) return;
    AudioFX.tabClick();
    Haptics.tick();
    xrayPinned = !xrayPinned;
    if (xrayPinned) xrayScanSeq += 1;
    syncStageView();
  });

  dom.btnRetake.addEventListener("click", () => {
    if (!currentShot) return;
    AudioFX.tabClick();
    Haptics.tick();
    if (currentView?.pose) {
      setActiveReference(currentView.pose);
    } else {
      clearActivePose();
    }
    navigateTo("camera");
  });

  dom.btnDownload.addEventListener("click", () => {
    const downloadTarget = createShotDownloadUrl(currentShot);
    if (!currentShot || !downloadTarget) {
      options.onToast?.("Нет корректного изображения для скачивания", { tone: "error" });
      return;
    }

    const filename = buildShotDownloadFilename(currentShot, currentView?.title || "pose");
    revokeActiveDownloadUrl();

    const link = document.createElement("a");
    link.href = downloadTarget.href;
    link.download = filename;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();

    if (downloadTarget.isObjectUrl) {
      activeDownloadUrl = downloadTarget.href;
      downloadRevokeTimer = window.setTimeout(revokeActiveDownloadUrl, 60_000);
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

    syncGalleryMetaRow(dom, nextView, formatGalleryMetaTime(currentShot.createdAt));

    syncStageView();

    const bestShotIds = computeBestTakeShotIds(state.shots);
    renderGalleryFilmstrip(dom.strip, {
      shots: state.shots,
      activeId: currentShot.id,
      presets: state.presets,
      savedCalibrations: state.savedCalibrations,
      bestShotIds,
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
