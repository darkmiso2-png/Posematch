import { resolvePoseTrackingBadge } from "../core/trackingModeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { createSheetCloseBtn, createSheetPoseCover, mkEl } from "./ideasCoachView.js";
import { createPoseDetailSwipeController } from "./poseDetailSwipe.js";
import { createUiIcon } from "./uiIcons.js";

/**
 * Проверяет, пришёл ли клик по чипу условия `.idea-cond-chip` внутри `boundary`.
 * @param {EventTarget | null} target
 * @param {HTMLElement} boundary
 * @returns {boolean}
 */
export function isConditionChipTarget(target, boundary) {
  if (!target || typeof target !== "object") return false;
  const el = /** @type {Element} */ (target);
  if (typeof el.closest === "function") return Boolean(el.closest(".idea-cond-chip"));
  /** @type {Element | null} */
  let cur = el;
  while (cur && cur !== boundary) {
    if (cur.classList?.contains?.("idea-cond-chip")) return true;
    cur = cur.parentElement;
  }
  return false;
}

/**
 * Собирает шапку навигации карточки позы (`Назад`, счётчик `N / M`, `Поделиться`, `Закрыть`).
 * @param {{
 *   backLabel: string, currentIdx: number, total: number, isEn: boolean,
 *   onBack: () => void, onShare: () => void, onClose: () => void
 * }} opts
 */
export function buildPoseDetailNav(opts) {
  const nav = mkEl("div", "pose-detail-nav");
  const backBtn = mkEl("button", "pose-detail-back");
  backBtn.append(createUiIcon("back", 14, 2.2), mkEl("span", "", opts.backLabel));
  backBtn.addEventListener("click", opts.onBack);

  const counterEl = mkEl(
    "span",
    "pose-detail-counter tabnum",
    `${opts.currentIdx + 1} / ${opts.total}`
  );

  const navRight = mkEl("div", "pose-detail-nav-right");
  const shareBtn = mkEl("button", "pose-detail-share-btn");
  shareBtn.setAttribute("aria-label", opts.isEn ? "Share pose" : "Поделиться позой");
  shareBtn.appendChild(createUiIcon("share", 15, 2));
  shareBtn.addEventListener("click", () => {
    AudioFX.playTick(1.08);
    Haptics.tick();
    opts.onShare();
  });
  navRight.append(
    shareBtn,
    createSheetCloseBtn(opts.isEn ? "Close pose view" : "Закрыть просмотр позы", opts.onClose)
  );
  nav.append(backBtn, counterEl, navRight);
  return nav;
}

/**
 * Собирает сцену фото позы со стрелками/свайпом, точками и бейджем режима трекинга.
 * @param {{
 *   pose: import("../core/types.js").PoseReference,
 *   poseLabel: string,
 *   currentIdx: number,
 *   total: number,
 *   lang: import("../core/types.js").UiLang,
 *   onStep: (delta: number) => void,
 *   registerCleanup: (fn: () => void) => void
 * }} opts
 */
export function buildPoseDetailStageAndBadges(opts) {
  const isEn = opts.lang === "EN";
  const stage = mkEl("div", "pose-detail-stage");
  stage.appendChild(createSheetPoseCover(opts.pose, opts.poseLabel));
  if (opts.total > 1) {
    const prevBtn = mkEl("button", "pose-detail-nav-arrow pose-detail-prev-btn");
    prevBtn.setAttribute("aria-label", isEn ? "Previous pose" : "Предыдущая поза");
    prevBtn.appendChild(createUiIcon("back", 15, 2.2));
    prevBtn.addEventListener("click", () => opts.onStep(-1));

    const nextBtn = mkEl("button", "pose-detail-nav-arrow pose-detail-next-btn");
    nextBtn.setAttribute("aria-label", isEn ? "Next pose" : "Следующая поза");
    nextBtn.appendChild(createUiIcon("next", 15, 2.2));
    nextBtn.addEventListener("click", () => opts.onStep(1));

    stage.append(prevBtn, nextBtn);
    const swipe = createPoseDetailSwipeController({
      stageEl: stage,
      onPrev: () => opts.onStep(-1),
      onNext: () => opts.onStep(1)
    });
    opts.registerCleanup(() => swipe.dispose());
  }

  const dots = mkEl("div", "pose-detail-dots");
  dots.setAttribute("aria-hidden", "true");
  if (opts.total > 1) {
    for (let i = 0; i < opts.total; i += 1) {
      dots.appendChild(mkEl("span", `pose-detail-dot${i === opts.currentIdx ? " is-active" : ""}`));
    }
  }

  const trackBadge = resolvePoseTrackingBadge(opts.pose, opts.lang);
  const isSil = !trackBadge.supportsVoiceAuto;
  const trackPill = mkEl(
    "div",
    `pose-detail-track-pill${isSil ? " pose-detail-track-pill--sil" : ""}`
  );
  trackPill.append(
    createUiIcon(isSil ? "timer" : "skeletonNodes", 13, 2.1),
    mkEl("span", "", trackBadge.detailLabel)
  );

  return { stage, dots, trackPill };
}
