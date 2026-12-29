import { getShotImageSrc } from "../../core/galleryLogic.js";
import { DEFAULT_XRAY_ASPECT } from "../../core/galleryXrayGeometryLogic.js";
import { t } from "../../core/i18n.js";
import { getLocalizedPoseName } from "../../core/i18nCatalogEn.js";
import { shouldShowShotBreakdown } from "../../core/shotBreakdownLogic.js";
import { createPoseRefMedia, resolvePosePhotoSrc } from "../poseRefMedia.js";
import { buildXraySkeletonHost, refreshXraySkeletonAspect } from "./galleryXrayView.js";

export { renderGalleryFilmstrip } from "./galleryFilmstripView.js";
export {
  createGalleryMentorController,
  createGalleryMiniMascot,
  mountGalleryEmptyState,
  syncGalleryMetaRow
} from "./galleryMetaMentorView.js";

const MAX_ASPECT_CACHE_SIZE = 64;

/** @type {Map<string, number>} */
const shotAspectCache = new Map();
/** @type {WeakMap<HTMLElement, { shotId: string, src: string, view: import("../../core/galleryV2Logic.js").GalleryShotView, reasons: readonly import("../../core/runtimeTypes.js").ShotBreakdownReason[] | null, focusedReasonIdx: number, onSelectJoint: ((jointIndex: number) => void) | null, lang: import("../../core/types.js").UiLang }>} */
const stageXraySnapshots = new WeakMap();

/** @param {string} shotId @param {string} src */
const aspectKey = (shotId, src) => `${shotId}::${src}`;

/** @param {string} shotId @param {string} src @param {number} aspect */
function rememberShotPhotoAspect(shotId, src, aspect) {
  if (!Number.isFinite(aspect) || aspect <= 0.1 || aspect >= 10) return;
  const key = aspectKey(shotId, src);
  if (shotAspectCache.has(key)) shotAspectCache.delete(key);
  else if (shotAspectCache.size >= MAX_ASPECT_CACHE_SIZE) {
    const oldest = shotAspectCache.keys().next().value;
    if (oldest !== undefined) shotAspectCache.delete(oldest);
  }
  shotAspectCache.set(key, aspect);
}

/** @param {HTMLImageElement | null | undefined} img @returns {number | null} */
function readImgNaturalAspect(img) {
  if (!img || !img.complete) return null;
  const { naturalWidth: nw, naturalHeight: nh } = img;
  return Number.isFinite(nw) && nw > 0 && Number.isFinite(nh) && nh > 0 ? nw / nh : null;
}

/** @param {string} shotId @param {string} src @param {HTMLImageElement | null | undefined} img */
function resolveShotPhotoAspect(shotId, src, img) {
  const natural = readImgNaturalAspect(img);
  if (natural) {
    rememberShotPhotoAspect(shotId, src, natural);
    return natural;
  }
  return shotAspectCache.get(aspectKey(shotId, src)) ?? DEFAULT_XRAY_ASPECT;
}

/**
 * @param {import("../../core/types.js").CapturedShot} shot
 * @param {string} title
 * @param {{ container: HTMLElement, isHostActive: (layer: HTMLElement) => boolean, findSkeletonHost: () => HTMLElement | null }} syncCtx
 */
function buildShotPhotoLayer(shot, title, syncCtx) {
  const src = getShotImageSrc(shot);
  const layer = document.createElement("div");
  layer.className = "gal-photo-layer";
  layer.dataset.shotId = shot.id;
  layer.dataset.shotSrc = src;
  const img = document.createElement("img");
  img.className = "gal-photo-img";
  img.src = src;
  img.alt = title;
  img.draggable = false;
  img.addEventListener("load", () => {
    if (img.isConnected === false) return;
    if (layer.dataset.shotId !== shot.id || layer.dataset.shotSrc !== src) return;
    if (!syncCtx.isHostActive(layer)) return;
    const loadedAspect = readImgNaturalAspect(img);
    if (!loadedAspect) return;
    rememberShotPhotoAspect(shot.id, src, loadedAspect);
    const skel = syncCtx.findSkeletonHost();
    const latest = stageXraySnapshots.get(syncCtx.container);
    if (
      !skel ||
      !latest ||
      latest.shotId !== shot.id ||
      latest.src !== src ||
      !latest.view.canXray
    ) {
      return;
    }
    refreshXraySkeletonAspect(skel, latest, loadedAspect);
  });
  layer.appendChild(img);
  return { layer, img };
}

/**
 * @param {import("../../core/types.js").PoseReference} pose
 * @param {string} className
 * @param {import("../../core/types.js").UiLang} [lang]
 */
function buildPoseRefMediaBox(pose, className, lang = "RU") {
  const box = document.createElement("div");
  box.className = className;
  if (pose.bg) box.style.background = pose.bg;
  box.appendChild(
    createPoseRefMedia({
      src: resolvePosePhotoSrc(pose),
      alt: getLocalizedPoseName(pose, lang),
      framing: pose.framing || "full",
      photoPosition: pose.photoPosition,
      landmarks: pose.landmarks,
      scrim: false,
      eager: true
    })
  );
  return box;
}

/**
 * Рендерит содержимое сцены Галереи (полный кадр + X-Ray или интерактивный сплит 50/50 со шторкой).
 * @param {HTMLElement} container
 * @param {{ shot: import("../../core/types.js").CapturedShot, view: import("../../core/galleryV2Logic.js").GalleryShotView, compareMode: import("../../core/galleryV2Logic.js").GalleryCompareMode, splitRatio?: number, xrayActive: boolean, xrayScanSeq: number, showBreakdown?: boolean, focusedReasonIdx?: number, onSelectJoint?: ((jointIndex: number) => void) | null, onCycleCompareLayout: () => void, lang?: import("../../core/types.js").UiLang }} params
 */
export function renderGalleryStageMedia(container, params) {
  const {
    shot,
    view,
    compareMode,
    splitRatio = 0.5,
    xrayActive,
    xrayScanSeq,
    showBreakdown = false,
    focusedReasonIdx = -1,
    onSelectJoint = null,
    onCycleCompareLayout,
    lang = "RU"
  } = params;
  const pose = view.pose;
  const src = getShotImageSrc(shot);
  const reasons =
    showBreakdown && xrayActive && shouldShowShotBreakdown(shot)
      ? shot.breakdown?.reasons || null
      : null;

  stageXraySnapshots.set(container, {
    shotId: shot.id,
    src,
    view,
    reasons,
    focusedReasonIdx,
    onSelectJoint,
    lang
  });

  if (compareMode === "split" && pose) {
    const pct = Math.round(Math.max(5, Math.min(95, splitRatio * 100)));
    const split = document.createElement("div");
    split.className = "gal-split-view gal-split-curtain";
    split.style.setProperty("--split-pct", `${pct}%`);

    const shotPane = document.createElement("div");
    shotPane.className = "gal-split-pane gal-split-pane--shot";
    const { layer, img } = buildShotPhotoLayer(shot, view.title, {
      container,
      isHostActive: (targetLayer) =>
        container.children?.[0] === split && shotPane.children?.[0] === targetLayer,
      findSkeletonHost: () =>
        /** @type {HTMLElement | null} */ (shotPane.querySelector(".gal-xray-skeleton"))
    });
    const photoAspect = resolveShotPhotoAspect(shot.id, src, img);
    shotPane.appendChild(layer);
    if (view.canXray) {
      shotPane.appendChild(
        buildXraySkeletonHost(
          view,
          xrayActive,
          reasons,
          focusedReasonIdx,
          photoAspect,
          onSelectJoint,
          lang
        )
      );
    }

    const refPane = document.createElement("div");
    refPane.className = "gal-split-pane gal-split-pane--ref";
    refPane.appendChild(buildPoseRefMediaBox(pose, "gal-split-media", lang));

    const divider = document.createElement("div");
    divider.className = "gal-split-divider";
    divider.setAttribute("aria-hidden", "true");

    const refTag = document.createElement("span");
    refTag.className = "gal-split-tag gal-split-tag--ref clear-glass";
    refTag.textContent = t("gal.refFallback", lang);

    const shotTag = document.createElement("span");
    shotTag.className = `gal-split-tag gal-split-tag--shot${view.isUnrecognized ? " gal-split-tag--unrecognized" : ""} clear-glass`;
    shotTag.textContent = t(view.isUnrecognized ? "gal.noPose" : "gal.yourShot", lang);

    split.append(shotPane, refPane, divider, refTag, shotTag);
    container.replaceChildren(split);
    return;
  }

  const firstChild = /** @type {HTMLElement | null} */ (container.children?.[0] || null);
  const canKeepPhoto = Boolean(
    firstChild &&
    firstChild.classList?.contains?.("gal-photo-layer") &&
    firstChild.dataset?.shotId === shot.id &&
    firstChild.dataset?.shotSrc === src
  );

  /** @type {{ layer: HTMLElement, img: HTMLImageElement } | null} */
  let freshPhoto = null;
  const existingImg = canKeepPhoto
    ? /** @type {HTMLImageElement | null} */ (firstChild?.children?.[0] || null)
    : null;
  if (existingImg && existingImg.alt !== view.title) existingImg.alt = view.title;
  if (!canKeepPhoto) {
    freshPhoto = buildShotPhotoLayer(shot, view.title, {
      container,
      isHostActive: (targetLayer) => container.children?.[0] === targetLayer,
      findSkeletonHost: () =>
        /** @type {HTMLElement | null} */ (container.querySelector(".gal-xray-skeleton"))
    });
  }
  const photoAspect = resolveShotPhotoAspect(
    shot.id,
    src,
    canKeepPhoto ? existingImg : freshPhoto?.img
  );

  /** @type {HTMLElement[]} */
  const overlays = [];
  if (view.canXray) {
    const vignette = document.createElement("div");
    vignette.className = "gal-xray-vignette";
    vignette.setAttribute("aria-hidden", "true");
    overlays.push(
      vignette,
      buildXraySkeletonHost(
        view,
        xrayActive,
        reasons,
        focusedReasonIdx,
        photoAspect,
        onSelectJoint,
        lang
      )
    );
    if (xrayActive) {
      const scanner = document.createElement("div");
      scanner.className = "gal-xray-scanner";
      scanner.dataset.scanSeq = String(xrayScanSeq);
      scanner.setAttribute("aria-hidden", "true");
      overlays.push(scanner);
    }
  }

  if (compareMode === "pip" && pose) {
    const pip = document.createElement("button");
    pip.id = "gal-ref-pip";
    pip.type = "button";
    pip.className = "gal-ref-pip";
    pip.setAttribute("aria-label", t("gal.expandSplit", lang));
    pip.addEventListener("pointerdown", (e) => e.stopPropagation());
    pip.addEventListener("click", (e) => {
      e.stopPropagation();
      onCycleCompareLayout();
    });
    const pipExpand = document.createElement("span");
    pipExpand.className = "gal-ref-pip-expand";
    pipExpand.setAttribute("aria-hidden", "true");
    pipExpand.textContent = "⤢ 50/50";
    const pipLabel = document.createElement("span");
    pipLabel.className = "gal-ref-pip-label";
    pipLabel.textContent = t("gal.refFallback", lang);
    pip.append(buildPoseRefMediaBox(pose, "gal-ref-pip-media", lang), pipExpand, pipLabel);
    overlays.push(pip);
  }

  if (canKeepPhoto) {
    while (container.children.length > 1) {
      const last = /** @type {any} */ (container.children[container.children.length - 1]);
      if (typeof last.remove === "function") last.remove();
      else if (typeof container.removeChild === "function") container.removeChild(last);
      else if (Array.isArray(container.children)) {
        container.children.pop();
        last.parentElement = null;
      } else break;
    }
    for (const node of overlays) container.appendChild(node);
    return;
  }

  const frag = document.createDocumentFragment();
  if (freshPhoto) frag.appendChild(freshPhoto.layer);
  for (const node of overlays) frag.appendChild(node);
  container.replaceChildren(frag);
}
