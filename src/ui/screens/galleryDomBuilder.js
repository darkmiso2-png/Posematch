import { createUiIcon } from "../uiIcons.js";

/**
 * Программно монтирует DOM-каркас Экрана 4 v1.2 в чистый контейнер `#screen-gallery`.
 * @param {HTMLElement} root
 */
export function mountGalleryShell(root) {
  const shell = document.createElement("div");
  shell.className = "gal-shell";

  const head = document.createElement("header");
  head.className = "gal-head";
  const titleRow = document.createElement("div");
  titleRow.className = "gal-title-row";
  const h1 = document.createElement("h1");
  h1.textContent = "Галерея";
  const counterEl = document.createElement("span");
  counterEl.id = "gal-counter";
  counterEl.className = "gal-counter tabnum";
  counterEl.setAttribute("aria-live", "polite");
  titleRow.append(h1, counterEl);
  const subhintEl = document.createElement("p");
  subhintEl.id = "gal-subhint";
  subhintEl.className = "gal-subhint";
  subhintEl.hidden = true;
  head.append(titleRow, subhintEl);

  const contentBox = document.createElement("div");
  contentBox.id = "gal-content";
  contentBox.className = "gal-content";

  const stage = document.createElement("div");
  stage.id = "gal-stage";
  stage.className = "gal-stage";
  stage.draggable = false;
  const stageInner = document.createElement("div");
  stageInner.className = "gal-stage-inner";
  const stageMedia = document.createElement("div");
  stageMedia.className = "gal-stage-media";

  const xrayPill = document.createElement("div");
  xrayPill.id = "gal-xray-pill";
  xrayPill.className = "gal-xray-pill clear-glass";
  xrayPill.setAttribute("aria-hidden", "true");
  const xrayPct = document.createElement("span");
  xrayPct.className = "gal-xray-pct tabnum";
  const xraySep = document.createElement("span");
  xraySep.className = "gal-xray-sep";
  xraySep.textContent = "·";
  const xrayLbl = document.createElement("span");
  xrayLbl.className = "gal-xray-lbl";
  xrayLbl.textContent = "Точность";
  xrayPill.append(xrayPct, xraySep, xrayLbl);

  const unrecognizedPill = document.createElement("div");
  unrecognizedPill.id = "gal-unrecognized-pill";
  unrecognizedPill.className = "gal-unrecognized-pill clear-glass";
  unrecognizedPill.setAttribute("role", "status");
  unrecognizedPill.textContent = "Поза не распознана";
  unrecognizedPill.hidden = true;

  const stageTools = document.createElement("div");
  stageTools.className = "gal-stage-tools";
  const btnCompare = document.createElement("button");
  btnCompare.id = "gal-btn-compare";
  btnCompare.type = "button";
  btnCompare.className = "gal-stage-chip clear-glass";
  btnCompare.setAttribute("aria-pressed", "false");
  const compareLbl = document.createElement("span");
  compareLbl.textContent = "Эталон";
  btnCompare.append(createUiIcon("layers", 13, 2), compareLbl);

  const btnSkeleton = document.createElement("button");
  btnSkeleton.id = "gal-btn-skeleton";
  btnSkeleton.type = "button";
  btnSkeleton.className = "gal-stage-chip clear-glass";
  btnSkeleton.setAttribute("aria-pressed", "false");
  const skelLbl = document.createElement("span");
  skelLbl.textContent = "Скелет";
  btnSkeleton.append(createUiIcon("skeletonNodes", 13, 2), skelLbl);

  stageTools.append(btnCompare, btnSkeleton);
  stageInner.append(stageMedia, xrayPill, unrecognizedPill, stageTools);
  stage.appendChild(stageInner);

  const metaRow = document.createElement("div");
  metaRow.className = "gal-meta-row";
  const metaLeft = document.createElement("div");
  metaLeft.className = "gal-meta-left";
  const metaTitle = document.createElement("span");
  metaTitle.id = "gal-meta-title";
  metaTitle.className = "gal-meta-title";
  const metaScore = document.createElement("span");
  metaScore.id = "gal-meta-score";
  metaScore.className = "gal-meta-score tabnum";
  metaLeft.append(metaTitle, metaScore);
  const metaDetails = document.createElement("span");
  metaDetails.id = "gal-meta-details";
  metaDetails.className = "gal-meta-details tabnum";
  metaRow.append(metaLeft, metaDetails);

  const actionsBar = document.createElement("div");
  actionsBar.className = "gal-actions-bar";

  const btnRetake = document.createElement("button");
  btnRetake.id = "gal-btn-retake";
  btnRetake.type = "button";
  btnRetake.className = "gal-retake-btn clear-glass";
  const retakeLbl = document.createElement("span");
  retakeLbl.textContent = "Переснять";
  btnRetake.append(createUiIcon("reset", 14, 2.1), retakeLbl);

  const btnDownload = document.createElement("button");
  btnDownload.id = "gal-btn-download";
  btnDownload.type = "button";
  btnDownload.className = "gal-dl-btn btn-pearl";
  const dlLbl = document.createElement("span");
  dlLbl.textContent = "Скачать";
  btnDownload.append(createUiIcon("download", 14, 2.2), dlLbl);

  const btnDelete = document.createElement("button");
  btnDelete.id = "gal-btn-delete";
  btnDelete.type = "button";
  btnDelete.className = "gal-del-btn clear-glass";
  btnDelete.setAttribute("aria-label", "Удалить кадр");
  btnDelete.title = "Удалить кадр";
  btnDelete.appendChild(createUiIcon("trash", 15, 1.9));
  actionsBar.append(btnRetake, btnDownload, btnDelete);

  const strip = document.createElement("div");
  strip.id = "gal-strip";
  strip.className = "gal-strip";
  strip.setAttribute("role", "listbox");
  strip.setAttribute("aria-label", "Плёнка снимков");

  contentBox.append(stage, metaRow, actionsBar, strip);

  const emptyBox = document.createElement("div");
  emptyBox.id = "gal-empty";
  emptyBox.className = "gal-empty";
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
    unrecognizedPill,
    stageTools,
    btnCompare,
    btnSkeleton,
    metaTitle,
    metaScore,
    metaDetails,
    btnRetake,
    btnDownload,
    btnDelete,
    strip,
    emptyBox
  };
}

/**
 * Подключает Hold-to-X-Ray и горизонтальный свайп кадров на сцене Галереи.
 * @param {HTMLElement} stage
 * @param {HTMLElement} stageInner
 * @param {{
 *   isBlocked: () => boolean,
 *   canXrayHold: () => boolean,
 *   getSwipeBounds: () => { index: number, total: number },
 *   onHoldStart: () => void,
 *   onHoldEnd: () => void,
 *   onStepShot: (delta: -1 | 1) => void
 * }} handlers
 * @returns {{ reset: () => void }}
 */
export function bindGalleryStageGestures(stage, stageInner, handlers) {
  /** @type {{ pointerId: number, startX: number, dx: number, swiping: boolean } | null} */
  let gesture = null;

  function resetVisual() {
    stage.classList.remove("is-swiping");
    stageInner.style.transform = "";
    stageInner.style.opacity = "";
  }

  /** @param {PointerEvent} e */
  function onDown(e) {
    if (handlers.isBlocked()) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;

    gesture = { pointerId: e.pointerId, startX: e.clientX, dx: 0, swiping: false };
    if (handlers.canXrayHold()) handlers.onHoldStart();
    resetVisual();
    try {
      stage.setPointerCapture(e.pointerId);
    } catch {
      // ignore when pointer capture is unavailable (e.g., jsdom)
    }
  }

  /** @param {PointerEvent} e */
  function onMove(e) {
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    const dx = e.clientX - gesture.startX;
    gesture.dx = dx;

    if (Math.abs(dx) > 10) handlers.onHoldEnd();

    if (Math.abs(dx) > 15) {
      gesture.swiping = true;
      const { index, total } = handlers.getSwipeBounds();
      const canMoveRight = dx > 0 && index > 0;
      const canMoveLeft = dx < 0 && index >= 0 && index < total - 1;
      const resistance = canMoveLeft || canMoveRight ? 0.46 : 0.16;
      const clamped = Math.max(-130, Math.min(130, dx * resistance));
      stage.classList.add("is-swiping");
      stageInner.style.transform = `translate3d(${clamped}px, 0, 0)`;
      stageInner.style.opacity = String(Math.max(0.74, 1 - Math.abs(clamped) / 360));
    }
  }

  /**
   * @param {PointerEvent | undefined} e
   * @param {boolean} allowSwitch
   */
  function finish(e, allowSwitch) {
    const g = gesture;
    if (e && g && g.pointerId !== e.pointerId) return;
    gesture = null;
    handlers.onHoldEnd();
    resetVisual();

    if (allowSwitch && g?.swiping && Math.abs(g.dx) >= 42) {
      const { index, total } = handlers.getSwipeBounds();
      if (g.dx < 0 && index >= 0 && index < total - 1) handlers.onStepShot(1);
      else if (g.dx > 0 && index > 0) handlers.onStepShot(-1);
    }
  }

  stage.addEventListener("pointerdown", onDown);
  stage.addEventListener("pointermove", onMove);
  stage.addEventListener("pointerup", (e) => finish(e, true));
  stage.addEventListener("pointercancel", (e) => finish(e, false));
  stage.addEventListener("contextmenu", (e) => e.preventDefault());

  return {
    reset() {
      gesture = null;
      resetVisual();
    }
  };
}
