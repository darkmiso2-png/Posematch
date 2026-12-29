import {
  computeEffectiveBestShotIds,
  flattenGalleryStripShots,
  resolveShotBurstMeta
} from "../../core/galleryBurstLogic.js";
import { formatGalleryMetaDetails, resolveSelectedShot } from "../../core/galleryLogic.js";
import {
  formatGalleryMetaTime,
  resolveGalleryShotView,
  shouldResetGalleryOverlays
} from "../../core/galleryV2Logic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { navigateTo, selectShot } from "../../state/store.js";
import { createGalleryDeleteUndoController } from "./galleryDeleteUndo.js";
import { mountGalleryShell } from "./galleryDomBuilder.js";
import { bindGalleryStageControls, createGalleryDownloadManager } from "./galleryScreenBindings.js";
import { bindGalleryActionButtons } from "./galleryShareAction.js";
import { createGallerySplitScrubber } from "./gallerySplitScrubber.js";
import {
  createGalleryMentorController,
  createGalleryMiniMascot,
  mountGalleryEmptyState,
  renderGalleryFilmstrip,
  syncGalleryMetaRow
} from "./galleryViewHelpers.js";
import { createGalleryXrayHandlers } from "./galleryXrayBindings.js";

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

  const xray = createGalleryXrayHandlers({
    dom,
    mentorCtrl,
    whisperMascot,
    splitScrubber,
    getDeletingId: () => deleteCtrl.getDeletingId(),
    getCurrentShot: () => currentShot,
    getCurrentView: () => currentView,
    getCompareMode: () => compareMode,
    setCompareMode: (next) => {
      compareMode = next;
    },
    getXrayHold: () => xrayHold,
    getXrayPinned: () => xrayPinned,
    setXrayPinned: (next) => {
      xrayPinned = next;
    },
    getXrayScanSeq: () => xrayScanSeq,
    bumpXrayScanSeq: () => {
      xrayScanSeq += 1;
    },
    getFocusedReasonIdx: () => focusedReasonIdx,
    setFocusedReasonIdx: (idx) => {
      focusedReasonIdx = idx;
    },
    resetBreakdownState
  });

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
    onCycleWhisperReason: xray.handleCycleWhisperReason,
    onToggleMentorTip: (kind) => currentView && mentorCtrl.toggle(kind, currentView, currentShot),
    onTapMetaScore: xray.handleTapMetaScore,
    onDismissMentorTip: () => mentorCtrl.hide(),
    syncStageView: xray.syncStageView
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
    xray.syncStageView();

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
    if (currentShot && currentView) xray.syncStageView();
  }

  return { render, cleanup };
}
