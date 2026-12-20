import { getShotImageSrc } from "../../core/galleryLogic.js";
import { shouldShowShotBreakdown } from "../../core/shotBreakdownLogic.js";
import { createPoseRefMedia, resolvePosePhotoSrc } from "../poseRefMedia.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { buildXraySkeletonSvg } from "./galleryXrayView.js";

export { renderGalleryFilmstrip } from "./galleryFilmstripView.js";

/**
 * @param {import("../../core/types.js").CapturedShot} shot
 * @param {string} title
 */
function buildShotPhotoLayer(shot, title) {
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
  layer.appendChild(img);
  return layer;
}

/**
 * @param {import("../../core/types.js").PoseReference} pose
 * @param {string} className
 */
function buildPoseRefMediaBox(pose, className) {
  const box = document.createElement("div");
  box.className = className;
  if (pose.bg) box.style.background = pose.bg;
  box.appendChild(
    createPoseRefMedia({
      src: resolvePosePhotoSrc(pose),
      alt: pose.name,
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
 * Рендерит содержимое сцены Галереи (полный кадр + X-Ray + PiP или сплит 50/50).
 * @param {HTMLElement} container
 * @param {{ shot: import("../../core/types.js").CapturedShot, view: import("../../core/galleryV2Logic.js").GalleryShotView, compareMode: import("../../core/galleryV2Logic.js").GalleryCompareMode, xrayActive: boolean, xrayScanSeq: number, showBreakdown?: boolean, focusedReasonIdx?: number, onCycleCompareLayout: () => void }} params
 */
export function renderGalleryStageMedia(container, params) {
  const {
    shot,
    view,
    compareMode,
    xrayActive,
    xrayScanSeq,
    showBreakdown = false,
    focusedReasonIdx = -1,
    onCycleCompareLayout
  } = params;
  const pose = view.pose;
  const reasons =
    showBreakdown && xrayActive && shouldShowShotBreakdown(shot)
      ? shot.breakdown?.reasons || null
      : null;

  if (compareMode === "split" && pose) {
    const split = document.createElement("div");
    split.className = "gal-split-view";

    const refPane = document.createElement("div");
    refPane.className = "gal-split-pane gal-split-pane--ref";
    const refTag = document.createElement("span");
    refTag.className = "gal-split-tag gal-split-tag--ref clear-glass";
    refTag.textContent = "Эталон";
    refPane.append(buildPoseRefMediaBox(pose, "gal-split-media"), refTag);

    const divider = document.createElement("div");
    divider.className = "gal-split-divider";
    divider.setAttribute("aria-hidden", "true");

    const shotPane = document.createElement("div");
    shotPane.className = "gal-split-pane gal-split-pane--shot";
    shotPane.appendChild(buildShotPhotoLayer(shot, view.title));
    if (view.canXray) {
      const skel = document.createElement("div");
      skel.className = "gal-xray-skeleton";
      skel.setAttribute("aria-hidden", String(!xrayActive));
      skel.appendChild(
        buildXraySkeletonSvg(view.xrayLandmarks, view.tier, reasons, focusedReasonIdx)
      );
      shotPane.appendChild(skel);
    }
    const shotTag = document.createElement("span");
    shotTag.className = `gal-split-tag gal-split-tag--shot${view.isUnrecognized ? " gal-split-tag--unrecognized" : ""} clear-glass`;
    shotTag.textContent = view.isUnrecognized ? "Нет позы" : "Твой кадр";
    shotPane.appendChild(shotTag);

    split.append(refPane, divider, shotPane);
    container.replaceChildren(split);
    return;
  }

  const src = getShotImageSrc(shot);
  const firstChild = /** @type {HTMLElement | null} */ (container.children?.[0] || null);
  const canKeepPhoto = Boolean(
    firstChild &&
    firstChild.classList?.contains?.("gal-photo-layer") &&
    firstChild.dataset?.shotId === shot.id &&
    firstChild.dataset?.shotSrc === src
  );

  /** @type {HTMLElement[]} */
  const overlays = [];
  if (view.canXray) {
    const vignette = document.createElement("div");
    vignette.className = "gal-xray-vignette";
    vignette.setAttribute("aria-hidden", "true");
    const skel = document.createElement("div");
    skel.className = "gal-xray-skeleton";
    skel.setAttribute("aria-hidden", String(!xrayActive));
    skel.appendChild(
      buildXraySkeletonSvg(view.xrayLandmarks, view.tier, reasons, focusedReasonIdx)
    );
    overlays.push(vignette, skel);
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
    pip.setAttribute("aria-label", "Развернуть сравнение с эталоном");
    pip.addEventListener("pointerdown", (e) => e.stopPropagation());
    pip.addEventListener("click", (e) => {
      e.stopPropagation();
      onCycleCompareLayout();
    });
    const pipLabel = document.createElement("span");
    pipLabel.className = "gal-ref-pip-label";
    pipLabel.textContent = "Эталон";
    pip.append(buildPoseRefMediaBox(pose, "gal-ref-pip-media"), pipLabel);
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
  frag.appendChild(buildShotPhotoLayer(shot, view.title));
  for (const node of overlays) frag.appendChild(node);
  container.replaceChildren(frag);
}

/**
 * Монтирует пустое состояние Галереи со сквирклом Pozy (строго на «ты»)
 * и возвращает `destroy()` для гарантированной очистки таймеров при уходе с экрана.
 * @param {HTMLElement} emptyBox
 * @param {() => void} onOpenCamera
 * @returns {{ destroy: () => void }}
 */
export function mountGalleryEmptyState(emptyBox, onOpenCamera) {
  const mascot = createSquircleMascot({
    size: "sm",
    active: true,
    enableMicroEmotions: true,
    fixedExpression: "idle"
  });
  const text = document.createElement("p");
  text.className = "gal-empty-text";
  text.textContent = "Здесь появятся твои снимки";
  const btnCamera = document.createElement("button");
  btnCamera.id = "gal-empty-camera";
  btnCamera.className = "btn-pearl btn-pearl--pill gal-empty-btn";
  btnCamera.type = "button";
  btnCamera.textContent = "Перейти в камеру";
  btnCamera.addEventListener("click", onOpenCamera);
  emptyBox.replaceChildren(mascot.el, text, btnCamera);
  return { destroy: () => mascot.destroy() };
}

/**
 * Обновляет строку метаданных кадра (название/статус, точность, подстроку серии или детали).
 * @param {{ metaTitle: HTMLElement, metaScore: HTMLElement, metaDetails: HTMLElement, metaBestInline?: HTMLElement }} dom
 * @param {import("../../core/galleryV2Logic.js").GalleryShotView} view
 * @param {string} detailsLabel
 * @param {import("../../core/galleryBurstLogic.js").ShotBurstMeta | null} [burstMeta]
 */
export function syncGalleryMetaRow(dom, view, detailsLabel, burstMeta = null) {
  dom.metaTitle.textContent = view.title;
  if (view.showScore) {
    dom.metaScore.hidden = false;
    dom.metaScore.textContent = `${view.score}%`;
    dom.metaScore.dataset.tier = view.tier;
    dom.metaScore.classList.remove("is-muted");
  } else if (view.isUnrecognized) {
    dom.metaScore.hidden = false;
    dom.metaScore.textContent = "0%";
    delete dom.metaScore.dataset.tier;
    dom.metaScore.classList.add("is-muted");
  } else {
    dom.metaScore.hidden = true;
    dom.metaScore.textContent = "";
  }

  if (burstMeta?.inGroup) {
    if (dom.metaBestInline) dom.metaBestInline.hidden = !(burstMeta.isBest && !view.isUnrecognized);
    dom.metaDetails.textContent = burstMeta.labelText;
    return;
  }
  if (dom.metaBestInline) dom.metaBestInline.hidden = true;
  dom.metaDetails.textContent = burstMeta?.wasCollapsedSingle ? burstMeta.labelText : detailsLabel;
}
