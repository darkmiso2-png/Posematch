import { createUiIcon } from "../uiIcons.js";

export { bindGalleryStageGestures } from "./galleryStageGestures.js";

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string} [className]
 * @param {string} [id]
 * @returns {HTMLElementTagNameMap[K]}
 */
function mk(tag, className = "", id = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (id) node.id = id;
  return node;
}

/**
 * Программно монтирует DOM-каркас Экрана 4 в чистый контейнер `#screen-gallery`.
 * @param {HTMLElement} root
 */
export function mountGalleryShell(root) {
  const shell = mk("div", "gal-shell");

  const head = mk("header", "gal-head");
  const titleRow = mk("div", "gal-title-row");
  const h1 = mk("h1");
  h1.textContent = "Галерея";
  const counterEl = mk("span", "gal-counter tabnum", "gal-counter");
  counterEl.setAttribute("aria-live", "polite");
  titleRow.append(h1, counterEl);
  const subhintEl = mk("p", "gal-subhint", "gal-subhint");
  subhintEl.hidden = true;
  head.append(titleRow, subhintEl);

  const contentBox = mk("div", "gal-content", "gal-content");
  const stage = mk("div", "gal-stage", "gal-stage");
  stage.draggable = false;
  const stageInner = mk("div", "gal-stage-inner");
  const stageMedia = mk("div", "gal-stage-media");

  const xrayPill = mk("div", "gal-xray-pill clear-glass", "gal-xray-pill");
  xrayPill.setAttribute("aria-hidden", "true");
  const xrayPct = mk("span", "gal-xray-pct tabnum");
  const xrayLbl = mk("span", "gal-xray-lbl");
  xrayLbl.textContent = "Точность";
  xrayPill.append(xrayPct, xrayLbl);

  const unrecognizedPill = mk("div", "gal-unrecognized-pill clear-glass", "gal-unrecognized-pill");
  unrecognizedPill.setAttribute("role", "status");
  unrecognizedPill.textContent = "Поза не распознана";
  unrecognizedPill.hidden = true;

  const xrayCard = mk("div", "gal-xray-card glass opal", "gal-xray-card");
  xrayCard.hidden = true;
  const xrayCardHead = mk("div", "gal-xray-card-head");
  const xrayCardPozy = mk("span", "pozy-squircle--chip", "gal-xray-pozy");
  xrayCardPozy.setAttribute("aria-hidden", "true");
  const xrayCardTitle = mk("span", "gal-xray-card-title", "gal-xray-card-title");
  xrayCardTitle.textContent = "Что подправить для 100%";
  const btnXrayCardClose = mk("button", "gal-xray-card-close", "gal-xray-card-close");
  btnXrayCardClose.type = "button";
  btnXrayCardClose.setAttribute("aria-label", "Свернуть разбор");
  btnXrayCardClose.textContent = "×";
  xrayCardHead.append(xrayCardPozy, xrayCardTitle, btnXrayCardClose);
  const xrayReasons = mk("div", "gal-xray-reasons", "gal-xray-reasons");
  xrayCard.append(xrayCardHead, xrayReasons);

  const stageTools = mk("div", "gal-stage-tools");
  const btnCompare = mk("button", "gal-stage-chip clear-glass", "gal-btn-compare");
  btnCompare.type = "button";
  btnCompare.setAttribute("aria-pressed", "false");
  const compareLbl = mk("span");
  compareLbl.textContent = "Эталон";
  btnCompare.append(createUiIcon("layers", 13, 2), compareLbl);

  const btnSkeleton = mk("button", "gal-stage-chip clear-glass", "gal-btn-skeleton");
  btnSkeleton.type = "button";
  btnSkeleton.setAttribute("aria-pressed", "false");
  const skelLbl = mk("span");
  skelLbl.textContent = "Скелет";
  btnSkeleton.append(createUiIcon("skeletonNodes", 13, 2), skelLbl);

  stageTools.append(btnCompare, btnSkeleton);
  stageInner.append(stageMedia, xrayPill, unrecognizedPill, xrayCard, stageTools);
  stage.appendChild(stageInner);

  const metaRow = mk("div", "gal-meta-row");
  const metaLeft = mk("div", "gal-meta-left");
  const metaTitle = mk("span", "gal-meta-title", "gal-meta-title");
  const metaScore = mk("span", "gal-meta-score tabnum", "gal-meta-score");
  metaLeft.append(metaTitle, metaScore);

  const metaSubrow = mk("div", "gal-meta-subrow");
  const metaBestInline = mk("span", "gal-best-inline", "gal-best-inline");
  metaBestInline.hidden = true;
  const bestInlineLbl = mk("span");
  bestInlineLbl.textContent = "Лучший кадр серии";
  metaBestInline.append(createUiIcon("star", 11, 1.8, "currentColor"), bestInlineLbl);
  const metaDetails = mk("span", "gal-meta-details tabnum", "gal-meta-details");
  metaSubrow.append(metaBestInline, metaDetails);
  metaRow.append(metaLeft, metaSubrow);

  const actionsBar = mk("div", "gal-actions-bar");
  const btnRetake = mk("button", "gal-retake-btn clear-glass", "gal-btn-retake");
  btnRetake.type = "button";
  const retakeLbl = mk("span");
  retakeLbl.textContent = "Переснять";
  btnRetake.append(createUiIcon("reset", 14, 2.1), retakeLbl);

  const btnDownload = mk("button", "gal-dl-btn btn-pearl", "gal-btn-download");
  btnDownload.type = "button";
  const dlLbl = mk("span");
  dlLbl.textContent = "Скачать";
  btnDownload.append(createUiIcon("download", 14, 2.2), dlLbl);

  const btnDelete = mk("button", "gal-del-btn clear-glass", "gal-btn-delete");
  btnDelete.type = "button";
  btnDelete.setAttribute("aria-label", "Удалить кадр");
  btnDelete.title = "Удалить кадр";
  btnDelete.appendChild(createUiIcon("trash", 15, 1.9));
  actionsBar.append(btnRetake, btnDownload, btnDelete);

  const strip = mk("div", "gal-strip", "gal-strip");
  strip.setAttribute("role", "listbox");
  strip.setAttribute("aria-label", "Плёнка снимков");

  contentBox.append(stage, metaRow, actionsBar, strip);

  const emptyBox = mk("div", "gal-empty", "gal-empty");
  emptyBox.hidden = true;

  shell.append(head, contentBox, emptyBox);
  root.replaceChildren(shell);

  return {
    counterEl,
    subhintEl,
    contentBox,
    stage,
    stageInner,
    stageMedia,
    xrayPill,
    xrayPct,
    xrayLbl,
    unrecognizedPill,
    xrayCard,
    xrayCardPozy,
    xrayCardTitle,
    btnXrayCardClose,
    xrayReasons,
    stageTools,
    btnCompare,
    btnSkeleton,
    metaTitle,
    metaScore,
    metaBestInline,
    metaDetails,
    btnRetake,
    btnDownload,
    btnDelete,
    strip,
    emptyBox
  };
}
