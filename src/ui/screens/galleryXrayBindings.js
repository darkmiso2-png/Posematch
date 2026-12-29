import { nextCompareMode } from "../../core/galleryV2Logic.js";
import {
  findBreakdownReasonIndexByJoint,
  MAX_BREAKDOWN_REASONS,
  nextBreakdownReasonIndex,
  shouldShowShotBreakdown
} from "../../core/shotBreakdownLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { playXrayFocusTick } from "../../services/audioFxV13.js";
import { Haptics } from "../../services/hapticsService.js";
import { applyGalleryStageState } from "./galleryScreenBindings.js";
import { updateGalleryXrayFocus } from "./galleryXrayView.js";

/**
 * Создаёт обработчики X-Ray разбора, мета-пилюли и синхронизации сцены экрана Галереи.
 * @param {{
 *   dom: ReturnType<typeof import("./galleryDomBuilder.js").mountGalleryShell>,
 *   mentorCtrl: ReturnType<typeof import("./galleryViewHelpers.js").createGalleryMentorController>,
 *   whisperMascot: ReturnType<typeof import("./galleryViewHelpers.js").createGalleryMiniMascot>,
 *   splitScrubber: ReturnType<typeof import("./gallerySplitScrubber.js").createGallerySplitScrubber>,
 *   getDeletingId: () => string | null,
 *   getCurrentShot: () => import("../../core/types.js").CapturedShot | null,
 *   getCurrentView: () => import("../../core/galleryV2Logic.js").GalleryShotView | null,
 *   getCompareMode: () => import("../../core/galleryV2Logic.js").GalleryCompareMode,
 *   setCompareMode: (next: import("../../core/galleryV2Logic.js").GalleryCompareMode) => void,
 *   getXrayHold: () => boolean,
 *   getXrayPinned: () => boolean,
 *   setXrayPinned: (next: boolean) => void,
 *   getXrayScanSeq: () => number,
 *   bumpXrayScanSeq: () => void,
 *   getFocusedReasonIdx: () => number,
 *   setFocusedReasonIdx: (idx: number) => void,
 *   resetBreakdownState: () => void
 * }} d
 */
export function createGalleryXrayHandlers(d) {
  /** @param {number} jointIndex */
  function handleSelectJoint(jointIndex) {
    const shot = d.getCurrentShot();
    if (!shot) return;
    const nextIdx = findBreakdownReasonIndexByJoint(
      shot.breakdown?.reasons,
      jointIndex,
      d.getFocusedReasonIdx()
    );
    if (nextIdx < 0) return;
    d.setFocusedReasonIdx(nextIdx);
    playXrayFocusTick(true);
    Haptics.tick();
    updateGalleryXrayFocus(d.dom.stage, d.dom, shot, nextIdx, d.whisperMascot.show("wink"));
  }

  function handleCycleWhisperReason() {
    const shot = d.getCurrentShot();
    if (!shot) return;
    const reasons = (shot.breakdown?.reasons || []).slice(0, MAX_BREAKDOWN_REASONS);
    if (reasons.length === 0) return;
    const nextIdx = nextBreakdownReasonIndex(d.getFocusedReasonIdx(), reasons.length);
    d.setFocusedReasonIdx(nextIdx);
    updateGalleryXrayFocus(d.dom.stage, d.dom, shot, nextIdx, d.whisperMascot.show("wink"));
  }

  function syncStageView() {
    const shot = d.getCurrentShot();
    const view = d.getCurrentView();
    if (!shot || !view) return;
    const xrayPinned = d.getXrayPinned();
    const compareMode = d.getCompareMode();
    const showBreakdown = Boolean(view.canXray && xrayPinned && shouldShowShotBreakdown(shot));
    const isSplit = compareMode === "split" && Boolean(view.canCompareRef);
    d.splitScrubber.el.hidden = !isSplit;
    applyGalleryStageState(d.dom, {
      shot,
      view,
      compareMode,
      splitRatio: d.splitScrubber.getRatio(),
      xrayHold: d.getXrayHold(),
      xrayPinned,
      xrayScanSeq: d.getXrayScanSeq(),
      deletingId: d.getDeletingId(),
      showBreakdown,
      focusedReasonIdx: d.getFocusedReasonIdx(),
      whisperMascot: showBreakdown ? d.whisperMascot.ensure() : null,
      onSelectJoint: showBreakdown ? handleSelectJoint : null,
      onCycleCompareLayout: () => {
        if (!d.getCurrentView()?.canCompareRef) return;
        AudioFX.tabClick();
        Haptics.tick();
        d.setCompareMode(nextCompareMode(d.getCompareMode(), "pip"));
        syncStageView();
      }
    });
  }

  function handleTapMetaScore() {
    const view = d.getCurrentView();
    const shot = d.getCurrentShot();
    if (!view || !shot) return;
    if (view.isUnrecognized) {
      d.mentorCtrl.toggle("unrecognized", view, shot);
      return;
    }
    if (!view.canXray) {
      d.mentorCtrl.toggle("score", view, shot);
      return;
    }
    if (!d.getXrayPinned()) {
      d.setXrayPinned(true);
      d.resetBreakdownState();
      d.bumpXrayScanSeq();
      syncStageView();
      d.mentorCtrl.open("score", view, shot);
    } else if (d.mentorCtrl.isOpen("score")) {
      d.mentorCtrl.hide();
      d.setXrayPinned(false);
      syncStageView();
    } else {
      d.mentorCtrl.open("score", view, shot);
    }
  }

  return {
    handleCycleWhisperReason,
    handleTapMetaScore,
    syncStageView
  };
}
