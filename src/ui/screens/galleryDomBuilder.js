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
 * Программно монтирует DOM-каркас Экрана 4 (Вариант C — Clear Glass X-Ray) в `#screen-gallery`.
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

  const xrayPill = mk("button", "gal-xray-pill clear-glass", "gal-xray-pill");
  xrayPill.type = "button";
  xrayPill.tabIndex = -1;
  xrayPill.setAttribute("aria-hidden", "true");
  xrayPill.setAttribute("aria-expanded", "false");
  xrayPill.setAttribute("aria-label", "Пояснение точности от Пози");
  const xrayPct = mk("span", "gal-xray-pct tabnum");
  const xrayLbl = mk("span", "gal-xray-lbl");
  xrayLbl.textContent = "Точность";
  xrayPill.append(xrayPct, xrayLbl);

  const unrecognizedPill = mk(
    "button",
    "gal-unrecognized-pill clear-glass",
    "gal-unrecognized-pill"
  );
  unrecognizedPill.type = "button";
  unrecognizedPill.setAttribute("aria-expanded", "false");
  unrecognizedPill.setAttribute("aria-label", "Поза не распознана — почему так вышло");
  unrecognizedPill.textContent = "Поза не распознана";
  unrecognizedPill.hidden = true;

  const xrayWhisper = mk("button", "gal-xray-whisper", "gal-xray-whisper");
  xrayWhisper.type = "button";
  xrayWhisper.hidden = true;
  const xrayWhisperPozy = mk("span", "gal-xray-whisper-pozy", "gal-xray-whisper-pozy");
  xrayWhisperPozy.setAttribute("aria-hidden", "true");
  const xrayWhisperText = mk("span", "gal-xray-whisper-text", "gal-xray-whisper-text");
  const xrayWhisperStep = mk("span", "gal-xray-whisper-step tabnum", "gal-xray-whisper-step");
  xrayWhisperStep.hidden = true;
  const xrayWhisperStepCount = mk("span", "gal-xray-whisper-step-count");
  xrayWhisperStep.append(xrayWhisperStepCount, createUiIcon("next", 12, 2.2));
  xrayWhisper.append(xrayWhisperPozy, xrayWhisperText, xrayWhisperStep);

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
  skelLbl.textContent = "Разбор";
  const btnSkeletonDot = mk("span", "gal-chip-dot", "gal-btn-skeleton-dot");
  btnSkeletonDot.setAttribute("aria-hidden", "true");
  btnSkeletonDot.hidden = true;
  btnSkeleton.append(createUiIcon("skeletonNodes", 13, 2), skelLbl, btnSkeletonDot);

  stageTools.append(btnCompare, btnSkeleton);
  stageInner.append(stageMedia, xrayPill, unrecognizedPill, xrayWhisper, stageTools);
  stage.appendChild(stageInner);

  const metaRow = mk("div", "gal-meta-row");
  const metaLeft = mk("div", "gal-meta-left");
  const metaTitle = mk("span", "gal-meta-title", "gal-meta-title");
  const metaScore = mk("button", "gal-meta-score tabnum", "gal-meta-score");
  metaScore.type = "button";
  metaScore.setAttribute("aria-expanded", "false");
  metaLeft.append(metaTitle, metaScore);

  const metaSubrow = mk("div", "gal-meta-subrow");
  const metaBestInline = mk("button", "gal-best-inline", "gal-best-inline");
  metaBestInline.type = "button";
  metaBestInline.setAttribute("aria-expanded", "false");
  metaBestInline.hidden = true;
  const bestInlineLbl = mk("span");
  bestInlineLbl.textContent = "Лучший кадр серии";
  metaBestInline.append(createUiIcon("star", 11, 1.8, "currentColor"), bestInlineLbl);
  const metaDetails = mk("span", "gal-meta-details tabnum", "gal-meta-details");
  metaSubrow.append(metaBestInline, metaDetails);

  const mentorTip = mk("button", "gal-mentor-tip", "gal-mentor-tip");
  mentorTip.type = "button";
  mentorTip.setAttribute("aria-live", "polite");
  mentorTip.setAttribute("aria-label", "Скрыть подсказку Пози");
  mentorTip.hidden = true;
  const mentorTipPozy = mk("span", "gal-mentor-tip-pozy", "gal-mentor-tip-pozy");
  mentorTipPozy.setAttribute("aria-hidden", "true");
  const mentorTipText = mk("span", "gal-mentor-tip-text", "gal-mentor-tip-text");
  mentorTip.append(mentorTipPozy, mentorTipText);

  const xrayCoachSlot = mk("div", "gal-xray-coach-slot", "gal-xray-coach-hint");
  xrayCoachSlot.hidden = true;
  xrayCoachSlot.setAttribute("aria-hidden", "true");

  metaRow.append(metaLeft, metaSubrow, mentorTip, xrayCoachSlot);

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
    xrayWhisper,
    xrayWhisperPozy,
    xrayWhisperText,
    xrayWhisperStep,
    xrayWhisperStepCount,
    stageTools,
    btnCompare,
    compareLbl,
    btnSkeleton,
    btnSkeletonDot,
    metaTitle,
    metaScore,
    metaBestInline,
    metaDetails,
    mentorTip,
    mentorTipPozy,
    mentorTipText,
    xrayCoachSlot,
    btnRetake,
    btnDownload,
    btnDelete,
    strip,
    emptyBox
  };
}
