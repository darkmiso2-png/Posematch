import { buildShotDownloadFilename } from "../../core/galleryLogic.js";
import { getGallerySubhint, nextCompareMode } from "../../core/galleryV2Logic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { createShotDownloadUrl } from "../../services/shotMediaService.js";
import { clearActivePose, navigateTo, selectShot, setActiveReference } from "../../state/store.js";
import { bindGalleryStageGestures } from "./galleryDomBuilder.js";
import { renderGalleryStageMedia } from "./galleryViewHelpers.js";

/** @typedef {ReturnType<typeof import("./galleryDomBuilder.js").mountGalleryShell>} GalleryDomRefs */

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
 * Синхронизирует DOM-состояние сцены Галереи, пилюль X-Ray и слоя сравнения.
 * @param {GalleryDomRefs} dom
 * @param {{
 *   shot: import("../../core/types.js").CapturedShot,
 *   view: import("../../core/galleryV2Logic.js").GalleryShotView,
 *   compareMode: import("../../core/galleryV2Logic.js").GalleryCompareMode,
 *   xrayHold: boolean,
 *   xrayPinned: boolean,
 *   xrayScanSeq: number,
 *   deletingId: string | null,
 *   onCycleCompareLayout: () => void
 * }} params
 */
export function applyGalleryStageState(dom, params) {
  const { shot, view, compareMode, xrayHold, xrayPinned, xrayScanSeq, deletingId } = params;
  const xrayActive = view.canXray && (xrayHold || xrayPinned);
  const hasPip = compareMode === "pip" && Boolean(view.pose);

  dom.stage.dataset.xrayTier = view.tier;
  dom.stage.classList.toggle("is-xray", xrayActive);
  dom.stage.classList.toggle("is-split-compare", compareMode === "split");
  dom.stage.classList.toggle("has-ref-pip", hasPip);
  dom.stage.classList.toggle("is-deleting", deletingId === shot.id);

  dom.xrayPill.hidden = !view.canXray;
  dom.xrayPill.setAttribute("aria-hidden", String(!xrayActive));
  dom.xrayPct.textContent = `${view.score}%`;

  dom.unrecognizedPill.hidden = !view.isUnrecognized || compareMode === "split";

  dom.stageTools.hidden = !view.canCompareRef;
  dom.btnCompare.hidden = !view.canCompareRef;
  dom.btnCompare.classList.toggle("is-active", compareMode !== "off");
  dom.btnCompare.setAttribute("aria-pressed", String(compareMode !== "off"));

  dom.btnSkeleton.hidden = !view.canXray;
  dom.btnSkeleton.classList.toggle("is-active", xrayPinned && view.canXray);
  dom.btnSkeleton.setAttribute("aria-pressed", String(xrayPinned && view.canXray));

  const subhint = getGallerySubhint(view, compareMode);
  dom.subhintEl.textContent = subhint;
  dom.subhintEl.hidden = !subhint;

  renderGalleryStageMedia(dom.stageMedia, {
    shot,
    view,
    compareMode,
    xrayActive,
    xrayScanSeq,
    onCycleCompareLayout: params.onCycleCompareLayout
  });
}

/**
 * Подключает жесты сцены, кнопки X-Ray/Эталон и пересъёмку на экране Галереи.
 * @param {GalleryDomRefs} dom
 * @param {{
 *   getLastState: () => import("../../core/types.js").AppState | null,
 *   getCurrentShot: () => import("../../core/types.js").CapturedShot | null,
 *   getCurrentView: () => import("../../core/galleryV2Logic.js").GalleryShotView | null,
 *   getDeletingId: () => string | null,
 *   getCompareMode: () => import("../../core/galleryV2Logic.js").GalleryCompareMode,
 *   setCompareMode: (next: import("../../core/galleryV2Logic.js").GalleryCompareMode) => void,
 *   getXrayHold: () => boolean,
 *   setXrayHold: (next: boolean) => void,
 *   getXrayPinned: () => boolean,
 *   setXrayPinned: (next: boolean) => void,
 *   bumpXrayScanSeq: () => void,
 *   syncStageView: () => void
 * }} ctx
 * @returns {{ reset: () => void }}
 */
export function bindGalleryStageControls(dom, ctx) {
  const stageGestures = bindGalleryStageGestures(dom.stage, dom.stageInner, {
    isBlocked: () => !ctx.getCurrentShot() || Boolean(ctx.getDeletingId()),
    canXrayHold: () => Boolean(ctx.getCurrentView()?.canXray && !ctx.getXrayPinned()),
    getSwipeBounds: () => {
      const shots = ctx.getLastState()?.shots || [];
      const current = ctx.getCurrentShot();
      const index = current ? shots.findIndex((s) => s.id === current.id) : -1;
      return { index, total: shots.length };
    },
    onHoldStart: () => {
      AudioFX.xraySuedeStart();
      Haptics.focusLock();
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
      const idx = state.shots.findIndex((s) => s.id === current.id);
      const target = state.shots[idx + delta];
      if (!target) return;
      AudioFX.tabClick();
      Haptics.tick();
      selectShot(target.id);
    }
  });

  dom.stageTools.addEventListener("pointerdown", (e) => e.stopPropagation());
  dom.stageTools.addEventListener("click", (e) => e.stopPropagation());

  dom.btnCompare.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!ctx.getCurrentView()?.canCompareRef) return;
    AudioFX.tabClick();
    Haptics.tick();
    ctx.setCompareMode(nextCompareMode(ctx.getCompareMode(), "button"));
    ctx.syncStageView();
  });

  dom.btnSkeleton.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!ctx.getCurrentView()?.canXray) return;
    AudioFX.tabClick();
    Haptics.tick();
    const nextPinned = !ctx.getXrayPinned();
    ctx.setXrayPinned(nextPinned);
    if (nextPinned) ctx.bumpXrayScanSeq();
    ctx.syncStageView();
  });

  dom.btnRetake.addEventListener("click", () => {
    if (!ctx.getCurrentShot()) return;
    AudioFX.tabClick();
    Haptics.tick();
    const view = ctx.getCurrentView();
    if (view?.pose) {
      setActiveReference(view.pose);
    } else {
      clearActivePose();
    }
    navigateTo("camera");
  });

  return stageGestures;
}
