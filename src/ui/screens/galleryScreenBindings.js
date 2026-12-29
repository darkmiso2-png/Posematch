import { flattenGalleryStripShots } from "../../core/galleryBurstLogic.js";
import { buildShotDownloadFilename } from "../../core/galleryLogic.js";
import {
  getCompareButtonLabel,
  getGallerySubhint,
  nextCompareMode
} from "../../core/galleryV2Logic.js";
import { shouldShowShotBreakdown } from "../../core/shotBreakdownLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { playMentorTip } from "../../services/audioFxBasket2.js";
import { Haptics } from "../../services/hapticsService.js";
import { createShotDownloadUrl } from "../../services/shotMediaService.js";
import { clearActivePose, navigateTo, selectShot, setActiveReference } from "../../state/store.js";
import { createGalleryXrayCoachHint } from "../welcomeCoachHints.js";
import { bindGalleryStageGestures } from "./galleryDomBuilder.js";
import { renderGalleryStageMedia } from "./galleryViewHelpers.js";
import { syncGalleryXrayWhisper } from "./galleryXrayView.js";

/** @typedef {ReturnType<typeof import("./galleryDomBuilder.js").mountGalleryShell>} GalleryDomRefs */
/** @typedef {{ hint: ReturnType<typeof createGalleryXrayCoachHint>, suppressNextSync: boolean }} GalleryXrayHintEntry */

/** @type {WeakMap<GalleryDomRefs, GalleryXrayHintEntry>} */
const xrayCoachHints = new WeakMap();

/**
 * @param {GalleryDomRefs} dom
 * @returns {GalleryXrayHintEntry}
 */
function getGalleryXrayCoachEntry(dom) {
  let entry = xrayCoachHints.get(dom);
  if (!entry) {
    entry = {
      hint: createGalleryXrayCoachHint(dom.xrayCoachSlot),
      suppressNextSync: false
    };
    xrayCoachHints.set(dom, entry);
  }
  return entry;
}

/** @param {Event} e */
const stopEvent = (e) => e.stopPropagation();

/**
 * Управляет временным ObjectURL для скачивания кадра и его очисткой при уходе со страницы.
 * @returns {{ saveShot: (shot: import("../../core/types.js").CapturedShot | null, title: string) => boolean }}
 */
export function createGalleryDownloadManager() {
  let activeDownloadUrl = "";
  let downloadRevokeTimer = 0;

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

  /**
   * @param {import("../../core/types.js").CapturedShot | null} shot
   * @param {string} title
   * @returns {boolean}
   */
  function saveShot(shot, title) {
    const downloadTarget = createShotDownloadUrl(shot);
    if (!shot || !downloadTarget) return false;

    const filename = buildShotDownloadFilename(shot, title);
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
    return true;
  }

  return { saveShot };
}

/**
 * Синхронизирует DOM-состояние сцены Галереи, 50/50 шторки, Clear Glass полосы-шёпота и слоя сравнения.
 * @param {GalleryDomRefs} dom
 * @param {{ shot: import("../../core/types.js").CapturedShot, view: import("../../core/galleryV2Logic.js").GalleryShotView, compareMode: import("../../core/galleryV2Logic.js").GalleryCompareMode, splitRatio?: number, xrayHold: boolean, xrayPinned: boolean, xrayScanSeq: number, deletingId: string | null, showBreakdown?: boolean, focusedReasonIdx?: number, whisperMascot?: { el: HTMLElement } | null, onSelectJoint?: ((jointIndex: number) => void) | null, onCycleCompareLayout: () => void, lang?: import("../../core/types.js").UiLang }} params
 */
export function applyGalleryStageState(dom, params) {
  const {
    shot,
    view,
    compareMode,
    splitRatio = 0.5,
    xrayHold,
    xrayPinned,
    xrayScanSeq,
    deletingId,
    lang = "RU"
  } = params;
  const showBreakdown = Boolean(params.showBreakdown);
  const focusedReasonIdx = params.focusedReasonIdx ?? 0;
  const xrayActive = view.canXray && (xrayHold || xrayPinned);
  const isSplit = compareMode === "split";

  dom.stage.dataset.xrayTier = view.tier;
  dom.stage.classList.toggle("is-xray", xrayActive);
  dom.stage.classList.toggle("is-split-compare", isSplit);
  dom.stage.classList.toggle("has-ref-pip", compareMode === "pip" && Boolean(view.pose));
  dom.stage.classList.toggle("is-deleting", deletingId === shot.id);

  dom.unrecognizedPill.hidden = !view.isUnrecognized || isSplit;

  dom.stageTools.hidden = !view.canCompareRef;
  dom.btnCompare.hidden = !view.canCompareRef;
  dom.compareLbl.textContent = getCompareButtonLabel(compareMode, lang);
  dom.btnCompare.classList.toggle("is-active", compareMode !== "off");
  dom.btnCompare.setAttribute("aria-pressed", String(compareMode !== "off"));

  dom.btnSkeleton.hidden = !view.canXray;
  dom.btnSkeleton.classList.toggle("is-active", xrayPinned && view.canXray);
  dom.btnSkeleton.setAttribute("aria-pressed", String(xrayPinned && view.canXray));
  dom.btnSkeletonDot.hidden = !(view.canXray && !xrayPinned && shouldShowShotBreakdown(shot));

  const subhint = getGallerySubhint(view, compareMode, lang);
  dom.subhintEl.textContent = subhint;
  dom.subhintEl.hidden = !subhint;

  renderGalleryStageMedia(dom.stageMedia, {
    shot,
    view,
    compareMode,
    splitRatio,
    xrayActive,
    xrayScanSeq,
    showBreakdown,
    focusedReasonIdx,
    onSelectJoint: params.onSelectJoint ?? null,
    onCycleCompareLayout: params.onCycleCompareLayout,
    lang
  });
  syncGalleryXrayWhisper(dom, {
    shot,
    visible: Boolean(xrayActive && showBreakdown),
    focusedIdx: focusedReasonIdx,
    mascot: params.whisperMascot ?? null,
    lang
  });
  const coachEntry = getGalleryXrayCoachEntry(dom);
  if (coachEntry.suppressNextSync) {
    coachEntry.suppressNextSync = false;
  } else {
    coachEntry.hint.sync({ canXray: view.canXray, xrayActive, lang });
  }
}

/**
 * Подключает жесты сцены, кнопки Разбор/50/50, полосу-шёпот, 1-тап ментор-пилюли и пересъёмку.
 * @param {GalleryDomRefs} dom
 * @param {{ getLastState: () => import("../../core/types.js").AppState | null, getCurrentShot: () => import("../../core/types.js").CapturedShot | null, getCurrentView: () => import("../../core/galleryV2Logic.js").GalleryShotView | null, getDeletingId: () => string | null, getCompareMode: () => import("../../core/galleryV2Logic.js").GalleryCompareMode, setCompareMode: (next: import("../../core/galleryV2Logic.js").GalleryCompareMode) => void, onSplitRatioChange?: (ratio: number) => void, getXrayHold: () => boolean, setXrayHold: (next: boolean) => void, getXrayPinned: () => boolean, setXrayPinned: (next: boolean) => void, bumpXrayScanSeq: () => void, resetBreakdownState?: () => void, onCycleWhisperReason?: () => void, onTapMetaScore?: () => void, onToggleMentorTip?: (kind: import("./galleryMetaMentorView.js").GalleryMentorTipKind) => void, onDismissMentorTip?: () => void, syncStageView: () => void }} ctx
 * @returns {{ reset: () => void }}
 */
export function bindGalleryStageControls(dom, ctx) {
  const stageGestures = bindGalleryStageGestures(dom.stage, dom.stageInner, {
    isBlocked: () => !ctx.getCurrentShot() || Boolean(ctx.getDeletingId()),
    isSplitActive: () => ctx.getCompareMode() === "split",
    onSplitDrag: (ratio) => ctx.onSplitRatioChange?.(ratio),
    canXrayHold: () => Boolean(ctx.getCurrentView()?.canXray && !ctx.getXrayPinned()),
    getSwipeBounds: () => {
      const flat = flattenGalleryStripShots(ctx.getLastState()?.shots || []);
      const current = ctx.getCurrentShot();
      return {
        index: current ? flat.findIndex((s) => s.id === current.id) : -1,
        total: flat.length
      };
    },
    onHoldStart: () => {
      if (ctx.getCurrentView()?.canXray) getGalleryXrayCoachEntry(dom).hint.dismiss();
      AudioFX.xraySuedeStart();
      Haptics.focusLock();
      ctx.resetBreakdownState?.();
      ctx.bumpXrayScanSeq();
      ctx.setXrayHold(true);
      ctx.syncStageView();
    },
    onHoldEnd: () => {
      AudioFX.xraySuedeStop();
      if (!ctx.getXrayHold()) return;
      ctx.setXrayHold(false);
      ctx.syncStageView();
    },
    onTap: () => {
      if (ctx.getCompareMode() !== "pip") return;
      AudioFX.tabClick();
      Haptics.tick();
      ctx.setCompareMode("off");
      ctx.syncStageView();
    },
    onStepShot: (delta) => {
      const state = ctx.getLastState();
      const current = ctx.getCurrentShot();
      if (!state || !current) return;
      const flat = flattenGalleryStripShots(state.shots);
      const target = flat[flat.findIndex((s) => s.id === current.id) + delta];
      if (!target) return;
      AudioFX.tabClick();
      Haptics.tick();
      selectShot(target.id);
    }
  });

  for (const el of [dom.stageTools, dom.xrayWhisper, dom.unrecognizedPill]) {
    el.addEventListener("pointerdown", stopEvent);
  }
  dom.stageTools.addEventListener("click", stopEvent);

  dom.xrayWhisper.addEventListener("click", (e) => {
    e.stopPropagation();
    playMentorTip(true);
    Haptics.tick();
    ctx.onCycleWhisperReason?.();
  });

  dom.unrecognizedPill.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!ctx.getCurrentView()?.isUnrecognized) return;
    playMentorTip(true);
    Haptics.tick();
    ctx.onToggleMentorTip?.("unrecognized");
  });

  dom.metaScore.addEventListener("click", (e) => {
    e.stopPropagation();
    const view = ctx.getCurrentView();
    if (!view) return;
    if (view.canXray) getGalleryXrayCoachEntry(dom).hint.dismiss();
    playMentorTip(true);
    Haptics.tick();
    ctx.onTapMetaScore?.();
  });

  dom.metaBestInline.addEventListener("click", (e) => {
    e.stopPropagation();
    playMentorTip(true);
    Haptics.tick();
    ctx.onToggleMentorTip?.("best");
  });

  dom.mentorTip.addEventListener("click", (e) => {
    e.stopPropagation();
    AudioFX.softDismiss();
    Haptics.tick();
    ctx.onDismissMentorTip?.();
  });

  dom.btnCompare.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!ctx.getCurrentView()?.canCompareRef) return;
    const next = nextCompareMode(ctx.getCompareMode(), "button");
    if (next === "off") AudioFX.softDismiss();
    else AudioFX.tabClick();
    Haptics.tick();
    ctx.setCompareMode(next);
    ctx.syncStageView();
  });

  dom.btnSkeleton.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!ctx.getCurrentView()?.canXray) return;
    getGalleryXrayCoachEntry(dom).hint.dismiss();
    const nextPinned = !ctx.getXrayPinned();
    if (nextPinned) AudioFX.tabClick();
    else AudioFX.softDismiss();
    Haptics.tick();
    ctx.setXrayPinned(nextPinned);
    if (nextPinned) {
      ctx.resetBreakdownState?.();
      ctx.bumpXrayScanSeq();
    }
    ctx.syncStageView();
  });

  dom.btnRetake.addEventListener("click", () => {
    if (!ctx.getCurrentShot()) return;
    AudioFX.tabClick();
    Haptics.tick();
    const view = ctx.getCurrentView();
    if (view?.pose) setActiveReference(view.pose);
    else clearActivePose();
    navigateTo("camera");
  });

  return {
    reset() {
      stageGestures.reset();
      const coachEntry = getGalleryXrayCoachEntry(dom);
      coachEntry.hint.destroy();
      coachEntry.suppressNextSync = Boolean(ctx.getCurrentShot() && ctx.getCurrentView());
    }
  };
}
