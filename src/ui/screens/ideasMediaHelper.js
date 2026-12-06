import { createPoseRefMedia } from "../poseRefMedia.js";

/** @type {Set<string>} */
const loadedCoverUrls = new Set();

/** @type {Map<string, HTMLImageElement>} */
const preloadedImages = new Map();

/**
 * Фоново предзагружает обложки подборок «Идей» в память браузера,
 * чтобы при повторном входе и переключении категорий фото рендерились без вспышек.
 * @param {readonly string[]} urls
 */
export function preloadIdeaCoverImages(urls) {
  if (typeof Image === "undefined") return;
  for (const url of urls) {
    if (!url || loadedCoverUrls.has(url) || preloadedImages.has(url)) continue;
    const img = new Image();
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("load", () => {
      loadedCoverUrls.add(url);
    });
    img.addEventListener("error", () => {
      preloadedImages.delete(url);
    });
    preloadedImages.set(url, img);
    img.src = url;
    if (img.complete && img.naturalWidth > 0) {
      loadedCoverUrls.add(url);
    }
  }
}

/**
 * Помечает URL как загруженный (используется и для Hero-изображения).
 * @param {string} url
 */
export function markIdeaImageLoaded(url) {
  if (url) loadedCoverUrls.add(url);
}

/**
 * Проверяет, находится ли URL обложки уже в прогретом кэше сессии.
 * @param {string} url
 * @returns {boolean}
 */
export function isIdeaImageLoaded(url) {
  return Boolean(url) && loadedCoverUrls.has(url);
}

/**
 * Создаёт обложку карточки подборки с мгновенным силуэтом-фолбэком
 * и защитой от мигания чёрных квадратов с голым `alt`-текстом.
 * @param {{
 *   src?: string,
 *   alt: string,
 *   framing?: import("../../core/types.js").PoseFraming,
 *   photoPosition?: string,
 *   landmarks?: readonly import("../../core/types.js").JointPoint[],
 *   eager?: boolean
 * }} options
 * @returns {DocumentFragment}
 */
export function createIdeaCoverMedia(options) {
  const { src = "", alt, framing = "full", photoPosition, landmarks, eager = true } = options;
  const frag = createPoseRefMedia({
    src,
    alt,
    framing,
    photoPosition,
    landmarks,
    eager
  });

  if (!src) return frag;

  const slot = /** @type {HTMLElement | null} */ (
    (typeof frag.querySelector === "function"
      ? frag.querySelector(".pose-ref-media-slot")
      : null) ||
      frag.children?.[0] ||
      null
  );
  const img = /** @type {HTMLImageElement | null} */ (slot?.querySelector("img.pose-ref-photo"));
  if (!slot || !img) return frag;

  const alreadyLoaded = isIdeaImageLoaded(src) || (img.complete && img.naturalWidth > 0);
  if (alreadyLoaded) {
    loadedCoverUrls.add(src);
    img.classList.add("is-loaded");
    return frag;
  }

  // Пока изображение декодируется, показываем мгновенный силуэт поверх градиента
  const fallbackWrap = document.createElement("span");
  fallbackWrap.className = "idea-cover-fallback";
  fallbackWrap.setAttribute("aria-hidden", "true");
  fallbackWrap.appendChild(createPoseRefMedia({ src: "", alt: "", landmarks }));

  img.classList.add("is-loading");
  slot.insertBefore(fallbackWrap, img);

  img.addEventListener("load", () => {
    loadedCoverUrls.add(src);
    img.classList.remove("is-loading");
    img.classList.add("is-loaded");
    fallbackWrap.remove();
  });

  return frag;
}
