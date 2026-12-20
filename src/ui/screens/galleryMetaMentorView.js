import { createSquircleMascot } from "../squircleMascot.js";

/**
 * Монтирует пустое состояние Галереи со сквирклом Pozy (строго на «ты»)
 * и возвращает `destroy()` для гарантированной очистки таймеров при уходе с экрана.
 * Вынесено из `galleryViewHelpers.js` (`pre-extract`) для удержания бюджета строк.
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
 * Вынесено из `galleryViewHelpers.js` (`pre-extract`) для удержания бюджета строк.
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
  dom.metaDetails.textContent = burstMeta?.wasCollapsedSingle
    ? detailsLabel
      ? `${burstMeta.labelText}, ${detailsLabel}`
      : burstMeta.labelText
    : detailsLabel;
}
