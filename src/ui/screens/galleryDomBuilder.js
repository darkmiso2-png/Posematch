import { markI18n } from "../i18nDom.js";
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
  const h1 = markI18n(mk("h1"), "screen.gallery");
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

  const unrecognizedPill = mk(
    "button",
    "gal-unrecognized-pill clear-glass",
    "gal-unrecognized-pill"
  );
  unrecognizedPill.type = "button";
  unrecognizedPill.setAttribute("aria-expanded", "false");
  markI18n(unrecognizedPill, "gal.unrecAria", "aria");
  markI18n(unrecognizedPill, "gal.unrec");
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
  const btnSkeleton = mk("button", "gal-stage-chip clear-glass", "gal-btn-skeleton");
  btnSkeleton.type = "button";
  btnSkeleton.setAttribute("aria-pressed", "false");
  const skelLbl = markI18n(mk("span"), "gal.breakdown");
  const btnSkeletonDot = mk("span", "gal-chip-dot", "gal-btn-skeleton-dot");
  btnSkeletonDot.setAttribute("aria-hidden", "true");
  btnSkeletonDot.hidden = true;
  btnSkeleton.append(createUiIcon("skeletonNodes", 13, 2), skelLbl, btnSkeletonDot);

  const btnCompare = mk("button", "gal-stage-chip clear-glass", "gal-btn-compare");
  btnCompare.type = "button";
  btnCompare.setAttribute("aria-pressed", "false");
  const compareLbl = mk("span");
  compareLbl.textContent = "50/50";
  btnCompare.append(createUiIcon("layers", 13, 2), compareLbl);

  stageTools.append(btnSkeleton, btnCompare);
  stageInner.append(stageMedia, unrecognizedPill, xrayWhisper, stageTools);
  stage.appendChild(stageInner);

  const splitScrubberSlot = mk("div", "gal-split-scrubber-slot");

  const metaRow = mk("div", "gal-meta-row");
  const metaLeft = mk("div", "gal-meta-left");
  const metaTitle = mk("span", "gal-meta-title", "gal-meta-title");
  const metaScore = mk("button", "gal-meta-score tabnum", "gal-meta-score");
  metaScore.type = "button";
  metaScore.setAttribute("aria-expanded", "false");
  metaLeft.append(metaTitle, metaScore);

  const metaSubrow = mk("div", "gal-meta-subrow");
  const metaDetails = mk("span", "gal-meta-details tabnum", "gal-meta-details");
  const metaBestInline = mk("button", "gal-best-inline", "gal-best-inline");
  metaBestInline.type = "button";
  metaBestInline.setAttribute("aria-expanded", "false");
  metaBestInline.hidden = true;
  const bestInlineLbl = markI18n(mk("span"), "gal.bestShot");
  metaBestInline.append(createUiIcon("star", 11, 1.8, "currentColor"), bestInlineLbl);
  metaSubrow.append(metaDetails, metaBestInline);

  const mentorTip = mk("button", "gal-mentor-tip", "gal-mentor-tip");
  mentorTip.type = "button";
  mentorTip.setAttribute("aria-live", "polite");
  markI18n(mentorTip, "gal.hideCoach", "aria");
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
  const retakeLbl = markI18n(mk("span"), "gal.reshoot");
  btnRetake.append(createUiIcon("reset", 14, 2.1), retakeLbl);

  const btnDownload = mk("button", "gal-dl-btn btn-pearl", "gal-btn-download");
  btnDownload.type = "button";
  const dlLbl = markI18n(mk("span"), "common.download");
  btnDownload.append(createUiIcon("download", 14, 2.2), dlLbl);

  const btnShare = mk("button", "gal-share-btn clear-glass", "gal-btn-share");
  btnShare.type = "button";
  markI18n(btnShare, "gal.shareAria", "aria");
  markI18n(btnShare, "common.share", "title");
  btnShare.appendChild(createUiIcon("share", 15, 1.9));

  const btnDelete = mk("button", "gal-del-btn clear-glass", "gal-btn-delete");
  btnDelete.type = "button";
  markI18n(btnDelete, "gal.deleteAria", "aria");
  markI18n(btnDelete, "gal.deleteAria", "title");
  btnDelete.appendChild(createUiIcon("trash", 15, 1.9));
  actionsBar.append(btnRetake, btnDownload, btnShare, btnDelete);

  const strip = mk("div", "gal-strip", "gal-strip");
  strip.setAttribute("role", "listbox");
  markI18n(strip, "gal.filmAria", "aria");

  contentBox.append(stage, splitScrubberSlot, metaRow, actionsBar, strip);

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
    splitScrubberSlot,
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
    btnShare,
    btnDelete,
    strip,
    emptyBox
  };
}
