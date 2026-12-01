import { shouldMirrorReferencePreview } from "../core/cameraMirrorLogic.js";
import { clampOverlayOpacity } from "./overlayStyleRenderer.js";
import { resolvePosePhotoSrc } from "./poseRefMedia.js";

/**
 * Изолированный DOM-слой фото-референса под #overlay-canvas, сеткой 3×3, маской, шапкой и доком.
 * Обрабатывает `onerror` с мягким откатом к `skeleton`/`outline` и синхронизирует зеркало с оверлеем.
 * @param {HTMLElement} viewportBox
 * @param {HTMLCanvasElement} overlayCanvas
 * @param {{ onPhotoError?: () => void }} [options]
 */
export function createCameraPhotoOverlay(viewportBox, overlayCanvas, options = {}) {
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

  let currentSrc = "";
  let failedSrc = "";
  let active = false;

  img.addEventListener("error", () => {
    if (!currentSrc) return;
    failedSrc = currentSrc;
    active = false;
    wrap.hidden = true;
    wrap.classList.remove("is-on", "is-ghost-fallback");
    options.onPhotoError?.();
  });

  img.addEventListener("load", () => {
    if (currentSrc && failedSrc === currentSrc) {
      failedSrc = "";
    }
  });

  function hide() {
    active = false;
    wrap.hidden = true;
    wrap.classList.remove("is-on", "is-ghost-fallback");
  }

  /**
   * @param {{
   *   ref: import("../core/types.js").PoseReference | null,
   *   overlayStyle: import("../core/types.js").OverlayStyle,
   *   overlayOpacity: number,
   *   mirrorRef: boolean,
   *   effectiveCameraMirror: boolean,
   *   hasCameraError: boolean
   * }} params
   * @returns {boolean}
   */
  function sync(params) {
    const { ref, overlayStyle, overlayOpacity, mirrorRef, effectiveCameraMirror, hasCameraError } =
      params;
    const nextSrc = ref ? resolvePosePhotoSrc(ref) : "";
    if (nextSrc !== currentSrc) {
      currentSrc = nextSrc;
      failedSrc = "";
      if (nextSrc) {
        img.src = nextSrc;
      } else {
        img.removeAttribute("src");
      }
    }

    const wantsPhoto = overlayStyle === "photo" || overlayStyle === "ghost";
    const usable = Boolean(
      ref && !hasCameraError && wantsPhoto && currentSrc && currentSrc !== failedSrc
    );
    if (!usable) {
      hide();
      return false;
    }

    const op = clampOverlayOpacity(overlayOpacity);
    const mirrored = shouldMirrorReferencePreview(mirrorRef, effectiveCameraMirror);
    img.classList.toggle("is-mirrored", mirrored);
    img.style.objectPosition = ref?.photoPosition || "center 18%";
    wrap.hidden = false;
    wrap.classList.add("is-on");
    wrap.classList.toggle("is-ghost-fallback", overlayStyle === "ghost");
    wrap.style.opacity = String(overlayStyle === "ghost" ? (op / 100) * 0.78 : op / 100);
    active = true;
    return true;
  }

  return {
    el: wrap,
    img,
    sync,
    hide,
    hasActivePhoto: () => active
  };
}
