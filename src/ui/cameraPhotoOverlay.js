import { shouldMirrorReferencePreview } from "../core/cameraMirrorLogic.js";
import {
  buildPhotoOverlayTransformCss,
  resolveEffectiveMirrorRef
} from "../core/overlayTransformLogic.js";
import { getOrCreateCutoutUrl } from "../services/cutoutCacheService.js";
import { clearGhostSilhouetteCache, computeGhostLayerAlpha } from "./ghostSilhouetteRenderer.js";
import { clampOverlayOpacity } from "./overlayStyleRenderer.js";
import { resolvePosePhotoSrc } from "./poseRefMedia.js";

/**
 * Изолированный DOM-слой фото-референса под #overlay-canvas, сеткой 3×3, маской, шапкой и доком.
 * Поддерживает «Фото» и «Призрак» (мгновенный 0.5a fallback -> плавный cut-out 0.5b)
 * с защитой от гонок, анти-мерцанием и раздельным onerror для вырезки и исходного фото.
 * @param {HTMLElement} viewportBox
 * @param {HTMLCanvasElement} overlayCanvas
 * @param {{
 *   onPhotoError?: () => void,
 *   getCutoutUrl?: (poseId: string, photoSrc: string) => Promise<string | null>
 * }} [options]
 */
export function createCameraPhotoOverlay(viewportBox, overlayCanvas, options = {}) {
  const fetchCutoutUrl = options.getCutoutUrl ?? getOrCreateCutoutUrl;

  const wrap = document.createElement("div");
  wrap.id = "cam-photo-overlay";
  wrap.className = "cam-photo-overlay";
  wrap.setAttribute("aria-hidden", "true");
  wrap.hidden = true;

  const img = document.createElement("img");
  img.className = "cam-photo-overlay-img";
  img.alt = "";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  wrap.appendChild(img);

  if (overlayCanvas.parentNode === viewportBox) {
    viewportBox.insertBefore(wrap, overlayCanvas);
  } else {
    viewportBox.appendChild(wrap);
  }

  let activePoseId = "";
  let activePhotoSrc = "";
  /** @type {import("../core/types.js").OverlayStyle | ""} */
  let activeStyle = "";
  let activeCutoutUrl = "";
  let requestedCutoutKey = "";
  let failedPhotoSrc = "";
  let failedCutoutKey = "";
  let showingCutout = false;
  let lastOpacity = 62;
  let active = false;
  let requestToken = 0;

  /** @param {string} photoSrc */
  function applyFallbackVisual(photoSrc) {
    showingCutout = false;
    activeCutoutUrl = "";
    wrap.classList.remove("is-ghost-cutout");
    wrap.classList.add("is-ghost-fallback");
    wrap.style.opacity = String(computeGhostLayerAlpha(lastOpacity, 1));
    if (photoSrc && img.getAttribute("src") !== photoSrc) {
      img.src = photoSrc;
    }
  }

  img.addEventListener("error", () => {
    if (showingCutout) {
      failedCutoutKey = `${activePoseId}::${activePhotoSrc}`;
      if (activePhotoSrc && activePhotoSrc !== failedPhotoSrc && activeStyle === "ghost") {
        applyFallbackVisual(activePhotoSrc);
        return;
      }
    }
    if (!activePhotoSrc) return;
    failedPhotoSrc = activePhotoSrc;
    requestToken++;
    requestedCutoutKey = "";
    active = false;
    showingCutout = false;
    activeCutoutUrl = "";
    wrap.hidden = true;
    wrap.classList.remove("is-on", "is-ghost-fallback", "is-ghost-cutout");
    options.onPhotoError?.();
  });

  img.addEventListener("load", () => {
    if (!showingCutout && activePhotoSrc && failedPhotoSrc === activePhotoSrc) {
      failedPhotoSrc = "";
    }
  });

  function hide() {
    const shouldClearGhostCache = active || activeStyle === "ghost";
    requestToken++;
    active = false;
    activeStyle = "";
    requestedCutoutKey = "";
    showingCutout = false;
    wrap.style.opacity = "0";
    wrap.hidden = true;
    wrap.classList.remove("is-on", "is-ghost-fallback", "is-ghost-cutout");
    if (shouldClearGhostCache) clearGhostSilhouetteCache();
  }

  /**
   * @param {{
   *   ref: import("../core/types.js").PoseReference | null,
   *   overlayStyle: import("../core/types.js").OverlayStyle,
   *   overlayOpacity: number,
   *   mirrorRef: boolean,
   *   effectiveCameraMirror: boolean,
   *   hasCameraError: boolean,
   *   overlayTransform?: import("../core/types.js").OverlayTransform
   * }} params
   * @returns {boolean}
   */
  function sync(params) {
    const {
      ref,
      overlayStyle,
      overlayOpacity,
      mirrorRef,
      effectiveCameraMirror,
      hasCameraError,
      overlayTransform
    } = params;
    const nextPoseId = ref?.id || "";
    const nextPhotoSrc = ref ? resolvePosePhotoSrc(ref) : "";

    if (nextPoseId !== activePoseId || nextPhotoSrc !== activePhotoSrc) {
      requestToken++;
      activePoseId = nextPoseId;
      activePhotoSrc = nextPhotoSrc;
      activeCutoutUrl = "";
      requestedCutoutKey = "";
      showingCutout = false;
      failedCutoutKey = "";
      clearGhostSilhouetteCache();
      if (nextPhotoSrc !== failedPhotoSrc) failedPhotoSrc = "";
      if (!nextPhotoSrc) img.removeAttribute("src");
    }

    const wantsPhoto = overlayStyle === "photo" || overlayStyle === "ghost";
    const usable = Boolean(
      ref && !hasCameraError && wantsPhoto && activePhotoSrc && activePhotoSrc !== failedPhotoSrc
    );
    if (!usable) {
      hide();
      return false;
    }

    const op = clampOverlayOpacity(overlayOpacity);
    lastOpacity = op;
    const effectiveMirrorRef = resolveEffectiveMirrorRef(
      mirrorRef,
      Boolean(overlayTransform?.flipX)
    );
    const mirrored = shouldMirrorReferencePreview(effectiveMirrorRef, effectiveCameraMirror);
    img.classList.toggle("is-mirrored", mirrored);
    img.style.transform = buildPhotoOverlayTransformCss(overlayTransform, mirrored);
    img.style.objectPosition = "center center";
    wrap.hidden = false;
    wrap.classList.add("is-on");
    active = true;

    if (overlayStyle === "photo") {
      if (activeStyle !== "photo") {
        requestToken++;
        requestedCutoutKey = "";
      }
      activeStyle = "photo";
      showingCutout = false;
      wrap.classList.remove("is-ghost-fallback", "is-ghost-cutout");
      wrap.style.opacity = String(op / 100);
      if (img.getAttribute("src") !== activePhotoSrc) img.src = activePhotoSrc;
      return true;
    }

    const cutoutKey = `${activePoseId}::${activePhotoSrc}`;
    activeStyle = "ghost";

    if (showingCutout && activeCutoutUrl) {
      wrap.classList.remove("is-ghost-fallback");
      wrap.classList.add("is-ghost-cutout");
      wrap.style.opacity = String(computeGhostLayerAlpha(op, 1));
      return true;
    }

    applyFallbackVisual(activePhotoSrc);

    if (failedCutoutKey !== cutoutKey && requestedCutoutKey !== cutoutKey) {
      requestedCutoutKey = cutoutKey;
      const token = ++requestToken;
      const reqPoseId = activePoseId;
      const reqPhotoSrc = activePhotoSrc;
      void Promise.resolve(fetchCutoutUrl(reqPoseId, reqPhotoSrc))
        .then((cutoutUrl) => {
          if (
            token !== requestToken ||
            !active ||
            activeStyle !== "ghost" ||
            activePoseId !== reqPoseId ||
            activePhotoSrc !== reqPhotoSrc
          ) {
            return;
          }
          if (!cutoutUrl) {
            failedCutoutKey = cutoutKey;
            return;
          }
          activeCutoutUrl = cutoutUrl;
          showingCutout = true;
          img.src = cutoutUrl;
          wrap.classList.remove("is-ghost-fallback");
          wrap.classList.add("is-ghost-cutout");
          wrap.style.opacity = String(computeGhostLayerAlpha(lastOpacity, 1));
        })
        .catch(() => {
          if (token === requestToken) failedCutoutKey = cutoutKey;
        });
    }

    return true;
  }

  return {
    el: wrap,
    img,
    sync,
    hide,
    hasActivePhoto: () => active,
    hasGhostCutout: () => active && showingCutout
  };
}
