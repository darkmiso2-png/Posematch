import {
  computeEffectiveBestShotIds,
  flattenGalleryStripShots,
  resolveShotBurstMeta
} from "../../core/galleryBurstLogic.js";
import { formatGalleryMetaDetails, resolveSelectedShot } from "../../core/galleryLogic.js";
import {
  formatGalleryMetaTime,
  nextCompareMode,
  resolveGalleryShotView,
  shouldResetGalleryOverlays
} from "../../core/galleryV2Logic.js";
import {
  findBreakdownReasonIndexByJoint,
  MAX_BREAKDOWN_REASONS,
  nextBreakdownReasonIndex,
  shouldShowShotBreakdown
} from "../../core/shotBreakdownLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { playXrayFocusTick } from "../../services/audioFxV13.js";
import { Haptics } from "../../services/hapticsService.js";
import { navigateTo, selectShot } from "../../state/store.js";
import { createGalleryDeleteUndoController } from "./galleryDeleteUndo.js";
import { mountGalleryShell } from "./galleryDomBuilder.js";
import {
  applyGalleryStageState,
  bindGalleryStageControls,
  createGalleryDownloadManager
} from "./galleryScreenBindings.js";
import { bindGalleryActionButtons } from "./galleryShareAction.js";
import { createGallerySplitScrubber } from "./gallerySplitScrubber.js";
import {
  createGalleryMentorController,
  createGalleryMiniMascot,
  mountGalleryEmptyState,
  renderGalleryFilmstrip,
  syncGalleryMetaRow
} from "./galleryViewHelpers.js";
import { updateGalleryXrayFocus } from "./galleryXrayView.js";

/**
 * Экран 4: полноэкранная Галерея Lens Coating Liquid Glass (v1.3 Вариант C — Glass),
 * Hold/Pin X-Ray с кликабельными суставами и 1-строчной полосой-шёпотом Пози,
 * сравнение «Эталон ↔ Твой кадр» (`off -> PiP -> 50/50 -> off`) и 1-тап ментор-пилюли.
 * @param {HTMLElement} root
 * @param {{ onToast?: (text: string, opts?: import("../toastController.js").ToastShowOptions) => boolean | void }} [options]
 * @returns {{ render: (state: import("../../core/types.js").AppState) => void, cleanup: () => void }}
 */
export function createGalleryScreen(root, options = {}) {
  const dom = mountGalleryShell(root);
  const downloadMgr = createGalleryDownloadManager();
  const mentorCtrl = createGalleryMentorController(dom);
  const whisperMascot = createGalleryMiniMascot(dom.xrayWhisperPozy, "happy");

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
  let focusedReasonIdx = 0;
  let activeScreen = true;
  /** @type {{ destroy: () => void } | null} */
  let emptyMascot = null;

  const applySplitPct = (/** @type {number} */ ratio) => {
    const splitEl = /** @type {HTMLElement | null} */ (
      dom.stageMedia.querySelector(".gal-split-view")
    );
    if (splitEl) splitEl.style.setProperty("--split-pct", `${Math.round(ratio * 100)}%`);
  };
  const splitScrubber = createGallerySplitScrubber(applySplitPct);
  dom.splitScrubberSlot.appendChild(splitScrubber.el);

  const deleteCtrl = createGalleryDeleteUndoController({
    stage: dom.stage,
    btnDelete: dom.btnDelete,
    onBeforeDelete: () => {
      xrayHold = false;
      xrayPinned = false;
    },
    onShowDeleteToast: options.onToast ? (text, opts) => options.onToast?.(text, opts) : undefined
  });

  const destroyEmptyMascot = () => {
    emptyMascot?.destroy();
    emptyMascot = null;
  };
  const resetBreakdownState = () => {
    focusedReasonIdx = 0;
    whisperMascot.reset();
  };

  /** @param {number} jointIndex */
  function handleSelectJoint(jointIndex) {
    if (!currentShot) return;
    const nextIdx = findBreakdownReasonIndexByJoint(
      currentShot.breakdown?.reasons,
      jointIndex,
      focusedReasonIdx
    );
    if (nextIdx < 0) return;
    focusedReasonIdx = nextIdx;
    playXrayFocusTick(true);
    Haptics.tick();
    updateGalleryXrayFocus(
      dom.stage,
      dom,
      currentShot,
      focusedReasonIdx,
      whisperMascot.show("wink")
    );
  }

  function handleCycleWhisperReason() {
    if (!currentShot) return;
    const reasons = (currentShot.breakdown?.reasons || []).slice(0, MAX_BREAKDOWN_REASONS);
    if (reasons.length === 0) return;
    focusedReasonIdx = nextBreakdownReasonIndex(focusedReasonIdx, reasons.length);
    updateGalleryXrayFocus(
      dom.stage,
      dom,
      currentShot,
      focusedReasonIdx,
      whisperMascot.show("wink")
    );
  }

  function syncStageView() {
    if (!currentShot || !currentView) return;
    const showBreakdown = Boolean(
      currentView.canXray && xrayPinned && shouldShowShotBreakdown(currentShot)
    );
    const isSplit = compareMode === "split" && Boolean(currentView.canCompareRef);
    splitScrubber.el.hidden = !isSplit;
    applyGalleryStageState(dom, {
      shot: currentShot,
      view: currentView,
      compareMode,
      splitRatio: splitScrubber.getRatio(),
      xrayHold,
      xrayPinned,
      xrayScanSeq,
      deletingId: deleteCtrl.getDeletingId(),
      showBreakdown,
      focusedReasonIdx,
      whisperMascot: showBreakdown ? whisperMascot.ensure() : null,
      onSelectJoint: showBreakdown ? handleSelectJoint : null,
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
    getDeletingId: () => deleteCtrl.getDeletingId(),
    getCompareMode: () => compareMode,
    setCompareMode: (next) => {
      compareMode = next;
      if (next !== "split") splitScrubber.reset();
    },
    onSplitRatioChange: (ratio) => splitScrubber.setRatio(ratio, true),
    getXrayHold: () => xrayHold,
    setXrayHold: (next) => (xrayHold = next),
    getXrayPinned: () => xrayPinned,
    setXrayPinned: (next) => (xrayPinned = next),
    bumpXrayScanSeq: () => (xrayScanSeq += 1),
    resetBreakdownState,
    onCycleWhisperReason: handleCycleWhisperReason,
    onToggleMentorTip: (kind) => currentView && mentorCtrl.toggle(kind, currentView, currentShot),
    onTapMetaScore: () => {
      if (!currentView || !currentShot) return;
      if (currentView.isUnrecognized) {
        mentorCtrl.toggle("unrecognized", currentView, currentShot);
        return;
      }
      if (!currentView.canXray) {
        mentorCtrl.toggle("score", currentView, currentShot);
        return;
      }
      if (!xrayPinned) {
        xrayPinned = true;
        resetBreakdownState();
        xrayScanSeq += 1;
        syncStageView();
        mentorCtrl.open("score", currentView, currentShot);
      } else if (mentorCtrl.isOpen("score")) {
        mentorCtrl.hide();
        xrayPinned = false;
        syncStageView();
      } else {
        mentorCtrl.open("score", currentView, currentShot);
      }
    },
    onDismissMentorTip: () => mentorCtrl.hide(),
    syncStageView
  });

  const actionBtns = bindGalleryActionButtons(dom, {
    getCurrentShot: () => currentShot,
    getCurrentTitle: () => currentView?.title || "pose",
    isScreenActive: () => activeScreen,
    saveShot: downloadMgr.saveShot,
    requestDelete: deleteCtrl.requestDelete,
    onToast: options.onToast
  });

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    activeScreen = true;
    lastState = state;
    currentShot = resolveSelectedShot(state.shots, state.selectedShotId);

    if (!currentShot) {
      lastShotId = null;
      currentView = null;
      compareMode = "off";
      splitScrubber.reset();
      splitScrubber.el.hidden = true;
      xrayHold = false;
      xrayPinned = false;
      resetBreakdownState();
      whisperMascot.destroy();
      mentorCtrl.destroy();
      dom.xrayWhisper.hidden = true;
      dom.counterEl.textContent = "";
      dom.counterEl.hidden = true;
      dom.subhintEl.textContent = "";
      dom.subhintEl.hidden = true;
      dom.contentBox.hidden = true;
      dom.emptyBox.hidden = false;
      dom.strip.replaceChildren();
      emptyMascot ||= mountGalleryEmptyState(dom.emptyBox, () => navigateTo("camera"));
      return;
    }

    destroyEmptyMascot();
    dom.contentBox.hidden = false;
    dom.emptyBox.hidden = true;
    dom.btnDelete.disabled = deleteCtrl.isDeleting();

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
      resetBreakdownState();
      mentorCtrl.hide();
      splitScrubber.reset();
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

    const flatShots = flattenGalleryStripShots(state.shots);
    const activeIdx = Math.max(
      0,
      flatShots.findIndex((s) => s.id === currentShot?.id)
    );
    dom.counterEl.textContent = `${activeIdx + 1} / ${flatShots.length}`;
    dom.counterEl.hidden = false;

    const burstMeta = resolveShotBurstMeta(currentShot, state.shots);
    syncGalleryMetaRow(
      dom,
      nextView,
      formatGalleryMetaDetails(
        formatGalleryMetaTime(currentShot.createdAt),
        currentShot,
        state.settings
      ),
      burstMeta
    );
    syncStageView();

    renderGalleryFilmstrip(dom.strip, {
      shots: state.shots,
      activeId: currentShot.id,
      presets: state.presets,
      savedCalibrations: state.savedCalibrations,
      myPacks: state.myPacks,
      bestShotIds: computeEffectiveBestShotIds(state.shots),
      onSelect: (shotId, selectMeta) => {
        if (shotId !== currentShot?.id && !selectMeta?.isBurstSiblingSwitch) {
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
    activeScreen = false;
    actionBtns.reset();
    AudioFX.xraySuedeStop();
    xrayHold = false;
    xrayPinned = false;
    compareMode = "off";
    splitScrubber.reset();
    splitScrubber.el.hidden = true;
    resetBreakdownState();
    deleteCtrl.cleanup();
    stageGestures.reset();
    whisperMascot.destroy();
    mentorCtrl.destroy();
    destroyEmptyMascot();
    if (currentShot && currentView) syncStageView();
  }

  return { render, cleanup };
}
