import { createUiIcon } from "../uiIcons.js";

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
 * Программно монтирует DOM-каркас Экрана 4 v1.2 в чистый контейнер `#screen-gallery`.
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
  const xraySep = mk("span", "gal-xray-sep");
  xraySep.textContent = "·";
  const xrayLbl = mk("span", "gal-xray-lbl");
  xrayLbl.textContent = "Точность";
  xrayPill.append(xrayPct, xraySep, xrayLbl);

  const unrecognizedPill = mk("div", "gal-unrecognized-pill clear-glass", "gal-unrecognized-pill");
  unrecognizedPill.setAttribute("role", "status");
  unrecognizedPill.textContent = "Поза не распознана";
  unrecognizedPill.hidden = true;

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
  stageInner.append(stageMedia, xrayPill, unrecognizedPill, stageTools);
  stage.appendChild(stageInner);

  const metaRow = mk("div", "gal-meta-row");
  const metaLeft = mk("div", "gal-meta-left");
  const metaTitle = mk("span", "gal-meta-title", "gal-meta-title");
  const metaScore = mk("span", "gal-meta-score tabnum", "gal-meta-score");
  metaLeft.append(metaTitle, metaScore);
  const metaDetails = mk("span", "gal-meta-details tabnum", "gal-meta-details");
  metaRow.append(metaLeft, metaDetails);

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

const XRAY_HOLD_MS = 180;
const CLICK_SUPPRESS_FALLBACK_MS = 400;
const TAP_DEDUP_WINDOW_MS = 150;

/**
 * Подключает Hold-to-X-Ray, тап по сцене и горизонтальный свайп кадров на сцене Галереи.
 * @param {HTMLElement} stage
 * @param {HTMLElement} stageInner
 * @param {{
 *   isBlocked: () => boolean,
 *   canXrayHold: () => boolean,
 *   getSwipeBounds: () => { index: number, total: number },
 *   onHoldStart: () => void,
 *   onHoldEnd: () => void,
 *   onTap?: () => void,
 *   onStepShot: (delta: -1 | 1) => void
 * }} handlers
 * @returns {{ reset: () => void }}
 */
export function bindGalleryStageGestures(stage, stageInner, handlers) {
  /** @type {{ pointerId: number, startX: number, startY: number | null, dx: number, dist: number, swiping: boolean, movedBeyondTap: boolean, downAt: number, xrayHoldTriggered: boolean, longHoldFired: boolean } | null} */
  let gesture = null;
  /** @type {number | null} */
  let holdTimerId = null;
  /** @type {number | null} */
  let suppressClickTimerId = null;
  let suppressNextClick = false;
  let lastPointerTapAt = -1;

  /** @param {number | null} id @returns {null} */
  const clearTimer = (id) => {
    if (id !== null) window.clearTimeout(id);
    return null;
  };

  function clearSuppressClick() {
    suppressNextClick = false;
    suppressClickTimerId = clearTimer(suppressClickTimerId);
  }

  function armSuppressNextClick() {
    clearSuppressClick();
    suppressNextClick = true;
    suppressClickTimerId = window.setTimeout(clearSuppressClick, CLICK_SUPPRESS_FALLBACK_MS);
  }

  function resetVisual() {
    stage.classList.remove("is-swiping");
    stageInner.style.transform = "";
    stageInner.style.opacity = "";
  }

  /** @param {PointerEvent} e */
  function onDown(e) {
    if (handlers.isBlocked() || (e.pointerType === "mouse" && e.button !== 0)) return;
    holdTimerId = clearTimer(holdTimerId);
    clearSuppressClick();
    lastPointerTapAt = -1;
    const canHold = handlers.canXrayHold();
    const pointerId = e.pointerId;
    const startY = typeof e.clientY === "number" ? e.clientY : null;
    gesture = {
      pointerId,
      startX: e.clientX,
      startY,
      dx: 0,
      dist: 0,
      swiping: false,
      movedBeyondTap: false,
      downAt: Date.now(),
      xrayHoldTriggered: canHold,
      longHoldFired: false
    };
    if (canHold) {
      handlers.onHoldStart();
      holdTimerId = window.setTimeout(() => {
        holdTimerId = null;
        if (gesture?.pointerId === pointerId && gesture.xrayHoldTriggered) {
          gesture.longHoldFired = true;
        }
      }, XRAY_HOLD_MS);
    }
    resetVisual();
    try {
      stage.setPointerCapture(pointerId);
    } catch {
      // ignore when pointer capture is unavailable (e.g., jsdom)
    }
  }

  /** @param {PointerEvent} e */
  function onMove(e) {
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    const dx = e.clientX - gesture.startX;
    const dy =
      typeof e.clientY === "number" && gesture.startY !== null ? e.clientY - gesture.startY : 0;
    const dist = Math.hypot(dx, dy);
    gesture.dx = dx;
    gesture.dist = dist;

    if (dist > 10) {
      gesture.movedBeyondTap = true;
      holdTimerId = clearTimer(holdTimerId);
      handlers.onHoldEnd();
    }
    if (Math.abs(dx) > 15) {
      gesture.swiping = true;
      const { index, total } = handlers.getSwipeBounds();
      const canMove = (dx > 0 && index > 0) || (dx < 0 && index >= 0 && index < total - 1);
      const clamped = Math.max(-130, Math.min(130, dx * (canMove ? 0.46 : 0.16)));
      stage.classList.add("is-swiping");
      stageInner.style.transform = `translate3d(${clamped}px, 0, 0)`;
      stageInner.style.opacity = String(Math.max(0.74, 1 - Math.abs(clamped) / 360));
    }
  }

  /** @param {number | undefined} pointerId */
  function releaseCaptureSafe(pointerId) {
    if (typeof pointerId !== "number") return;
    try {
      if (stage.hasPointerCapture?.(pointerId)) {
        stage.releasePointerCapture?.(pointerId);
      }
    } catch {
      // ignore when pointer capture is unavailable (e.g., jsdom)
    }
  }

  /**
   * @param {PointerEvent | undefined} e
   * @param {boolean} allowSwitch
   */
  function finish(e, allowSwitch) {
    const g = gesture;
    if (e && g && g.pointerId !== e.pointerId) return;
    holdTimerId = clearTimer(holdTimerId);
    gesture = null;
    releaseCaptureSafe(g?.pointerId);
    handlers.onHoldEnd();
    resetVisual();
    if (!g || !allowSwitch) return;

    if (g.swiping && Math.abs(g.dx) >= 42) {
      const { index, total } = handlers.getSwipeBounds();
      if (g.dx < 0 && index >= 0 && index < total - 1) handlers.onStepShot(1);
      else if (g.dx > 0 && index > 0) handlers.onStepShot(-1);
      armSuppressNextClick();
      return;
    }

    const longHold =
      g.xrayHoldTriggered &&
      (g.longHoldFired || (!g.movedBeyondTap && Date.now() - g.downAt >= XRAY_HOLD_MS));
    if (longHold) {
      armSuppressNextClick();
      return;
    }
    if (g.swiping || g.movedBeyondTap) {
      armSuppressNextClick();
      return;
    }
    if (g.dist <= 10) {
      lastPointerTapAt = Date.now();
      handlers.onTap?.();
    }
  }

  /** @param {MouseEvent} e */
  function onClick(e) {
    if (suppressNextClick) {
      e.stopPropagation();
      clearSuppressClick();
      return;
    }
    if (lastPointerTapAt >= 0 && Date.now() - lastPointerTapAt < TAP_DEDUP_WINDOW_MS) {
      lastPointerTapAt = -1;
      return;
    }
    lastPointerTapAt = -1;
    const target = /** @type {Element | null} */ (e.target);
    if (!target?.closest?.(".gal-stage-tools, #gal-ref-pip") && !handlers.isBlocked()) {
      handlers.onTap?.();
    }
  }

  stage.addEventListener("pointerdown", onDown);
  stage.addEventListener("pointermove", onMove);
  stage.addEventListener("pointerup", (e) => finish(e, true));
  stage.addEventListener("pointercancel", (e) => finish(e, false));
  stage.addEventListener("click", onClick);
  stage.addEventListener("contextmenu", (e) => e.preventDefault());

  return {
    reset() {
      const pid = gesture?.pointerId;
      holdTimerId = clearTimer(holdTimerId);
      clearSuppressClick();
      lastPointerTapAt = -1;
      gesture = null;
      releaseCaptureSafe(pid);
      resetVisual();
    }
  };
}
