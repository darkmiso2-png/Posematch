import { BONE_CONNECTIONS, JOINT_VISIBILITY_THRESHOLD } from "../../core/constants.js";
import { getShotImageSrc } from "../../core/galleryLogic.js";
import { resolveGalleryShotView } from "../../core/galleryV2Logic.js";
import { createPoseRefMedia, resolvePosePhotoSrc } from "../poseRefMedia.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const XRAY_KEYPOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

/** @type {Record<import("../../core/galleryV2Logic.js").AccuracyTier, string>} */
const XRAY_TIER_COLOR = {
  lock: "#34D399",
  hint: "#FCD34D",
  neutral: "#F8FAFC"
};

/**
 * @param {string} tag
 * @param {Record<string, string>} attrs
 */
function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/**
 * Строит SVG-скелет для X-Ray слоя поверх снимка.
 * @param {readonly import("../../core/types.js").JointPoint[] | null} landmarks
 * @param {import("../../core/galleryV2Logic.js").AccuracyTier} tier
 * @returns {SVGSVGElement}
 */
function buildXraySkeletonSvg(landmarks, tier) {
  const svg = /** @type {SVGSVGElement} */ (
    svgEl("svg", { viewBox: "0 0 100 100", preserveAspectRatio: "none", "aria-hidden": "true" })
  );
  if (!landmarks || landmarks.length < 29) return svg;

  const color = XRAY_TIER_COLOR[tier] || XRAY_TIER_COLOR.neutral;
  /** @param {number} idx */
  const isVis = (idx) => {
    const pt = landmarks[idx];
    return Boolean(pt) && (pt.visibility ?? 1) >= JOINT_VISIBILITY_THRESHOLD;
  };
  /** @param {number} idx */
  const pt = (idx) => ({
    x: (landmarks[idx]?.x ?? 0.5) * 100,
    y: (landmarks[idx]?.y ?? 0.5) * 100
  });

  for (const { a, b } of BONE_CONNECTIONS) {
    if (!isVis(a) || !isVis(b)) continue;
    const p1 = pt(a);
    const p2 = pt(b);
    svg.appendChild(
      svgEl("line", {
        x1: p1.x.toFixed(1),
        y1: p1.y.toFixed(1),
        x2: p2.x.toFixed(1),
        y2: p2.y.toFixed(1),
        stroke: color,
        "stroke-width": "1.6",
        "stroke-linecap": "round",
        "stroke-opacity": "0.92"
      })
    );
  }

  for (const idx of XRAY_KEYPOINTS) {
    if (!isVis(idx)) continue;
    const p = pt(idx);
    svg.appendChild(
      svgEl("circle", {
        cx: p.x.toFixed(1),
        cy: p.y.toFixed(1),
        r: "1.45",
        fill: "#FFFFFF",
        stroke: color,
        "stroke-width": "0.7"
      })
    );
  }
  return svg;
}

/**
 * Создаёт слой фотографии снимка.
 * @param {import("../../core/types.js").CapturedShot} shot
 * @param {string} title
 */
function buildShotPhotoLayer(shot, title) {
  const layer = document.createElement("div");
  layer.className = "gal-photo-layer";
  const img = document.createElement("img");
  img.className = "gal-photo-img";
  img.src = getShotImageSrc(shot);
  img.alt = title;
  img.draggable = false;
  layer.appendChild(img);
  return layer;
}

/**
 * Рендерит содержимое сцены Галереи (полный кадр + X-Ray + PiP или сплит 50/50).
 * @param {HTMLElement} container
 * @param {{
 *   shot: import("../../core/types.js").CapturedShot,
 *   view: import("../../core/galleryV2Logic.js").GalleryShotView,
 *   compareMode: import("../../core/galleryV2Logic.js").GalleryCompareMode,
 *   xrayActive: boolean,
 *   xrayScanSeq: number,
 *   onCycleCompareLayout: () => void
 * }} params
 */
export function renderGalleryStageMedia(container, params) {
  const { shot, view, compareMode, xrayActive, xrayScanSeq, onCycleCompareLayout } = params;
  const pose = view.pose;

  if (compareMode === "split" && pose) {
    const split = document.createElement("div");
    split.className = "gal-split-view";

    const refPane = document.createElement("div");
    refPane.className = "gal-split-pane gal-split-pane--ref";
    const refMedia = document.createElement("div");
    refMedia.className = "gal-split-media";
    if (pose.bg) refMedia.style.background = pose.bg;
    refMedia.appendChild(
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
    const refTag = document.createElement("span");
    refTag.className = "gal-split-tag gal-split-tag--ref clear-glass";
    refTag.textContent = "Эталон";
    refPane.append(refMedia, refTag);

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
      skel.appendChild(buildXraySkeletonSvg(view.xrayLandmarks, view.tier));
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

  const frag = document.createDocumentFragment();
  frag.appendChild(buildShotPhotoLayer(shot, view.title));

  if (view.canXray) {
    const vignette = document.createElement("div");
    vignette.className = "gal-xray-vignette";
    vignette.setAttribute("aria-hidden", "true");
    const skel = document.createElement("div");
    skel.className = "gal-xray-skeleton";
    skel.setAttribute("aria-hidden", String(!xrayActive));
    skel.appendChild(buildXraySkeletonSvg(view.xrayLandmarks, view.tier));
    frag.appendChild(vignette);
    frag.appendChild(skel);

    if (xrayActive) {
      const scanner = document.createElement("div");
      scanner.className = "gal-xray-scanner";
      scanner.dataset.scanSeq = String(xrayScanSeq);
      scanner.setAttribute("aria-hidden", "true");
      frag.appendChild(scanner);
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

    const pipMedia = document.createElement("div");
    pipMedia.className = "gal-ref-pip-media";
    if (pose.bg) pipMedia.style.background = pose.bg;
    pipMedia.appendChild(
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
    const pipLabel = document.createElement("span");
    pipLabel.className = "gal-ref-pip-label";
    pipLabel.textContent = "Эталон";
    pip.append(pipMedia, pipLabel);
    frag.appendChild(pip);
  }

  container.replaceChildren(frag);
}

/**
 * Рендерит горизонтальную плёнку миниатюр (56×68px) с точностью > 0% и меткой «Лучший дубль».
 * @param {HTMLElement} stripEl
 * @param {{
 *   shots: readonly import("../../core/types.js").CapturedShot[],
 *   activeId: string | null,
 *   presets: readonly import("../../core/types.js").PoseReference[],
 *   savedCalibrations: readonly import("../../core/types.js").PoseReference[],
 *   bestShotIds: ReadonlySet<string>,
 *   onSelect: (shotId: string) => void
 * }} params
 */
export function renderGalleryFilmstrip(stripEl, params) {
  const { shots, activeId, presets, savedCalibrations, bestShotIds, onSelect } = params;
  const fragment = document.createDocumentFragment();

  shots.forEach((shot, idx) => {
    const view = resolveGalleryShotView(shot, presets, savedCalibrations);
    const isActive = activeId === shot.id;
    const isBest = bestShotIds.has(shot.id);
    const showThumbScore = Boolean(shot.referenceId && view.score > 0);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `gal-thumb${isActive ? " is-active" : ""}`;
    btn.dataset.shotId = shot.id;
    btn.setAttribute("role", "option");
    btn.setAttribute("aria-selected", String(isActive));
    btn.setAttribute(
      "aria-label",
      `${view.title}${showThumbScore ? `, точность ${view.score}%` : ""}${isBest ? ", лучший дубль" : ""}, кадр ${idx + 1} из ${shots.length}`
    );

    const img = document.createElement("img");
    img.src = getShotImageSrc(shot);
    img.alt = view.title;
    img.loading = "lazy";
    btn.appendChild(img);

    if (isBest) {
      const bestEl = document.createElement("span");
      bestEl.className = "gal-thumb-best";
      bestEl.title = "Лучший дубль";
      bestEl.setAttribute("aria-hidden", "true");
      bestEl.appendChild(createUiIcon("sparkle", 9, 1.5, "currentColor"));
      btn.appendChild(bestEl);
    }

    if (showThumbScore) {
      const scoreEl = document.createElement("span");
      scoreEl.className = "gal-thumb-score tabnum";
      scoreEl.dataset.tier = view.tier;
      scoreEl.textContent = `${view.score}%`;
      btn.appendChild(scoreEl);
    }

    btn.addEventListener("click", () => onSelect(shot.id));
    fragment.appendChild(btn);
  });

  stripEl.replaceChildren(fragment);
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
 * Обновляет строку метаданных кадра (название/статус, точность с пороговым цветом, время).
 * @param {{ metaTitle: HTMLElement, metaScore: HTMLElement, metaDetails: HTMLElement }} dom
 * @param {import("../../core/galleryV2Logic.js").GalleryShotView} view
 * @param {string} timeLabel
 */
export function syncGalleryMetaRow(dom, view, timeLabel) {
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
  dom.metaDetails.textContent = timeLabel;
}
