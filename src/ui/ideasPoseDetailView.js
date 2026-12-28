import { findIdeaPoseLocation, getIdeaPackById, getIdeaPoseMeta } from "../core/ideaPacksData.js";
import { resolvePoseTrackingBadge } from "../core/trackingModeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import {
  createInteractiveConditionCoach,
  createSheetCloseBtn,
  createSheetEmptyState,
  createSheetInlineError,
  createSheetPoseCover,
  mkEl
} from "./ideasCoachView.js";
import { createPoseDetailSwipeController } from "./poseDetailSwipe.js";
import { createUiIcon } from "./uiIcons.js";
import { mountPosePillsCoachHint } from "./welcomeCoachHints.js";

/**
 * Проверяет, пришёл ли клик по чипу условия `.idea-cond-chip` внутри `boundary`.
 * @param {EventTarget | null} target
 * @param {HTMLElement} boundary
 * @returns {boolean}
 */
function isConditionChipTarget(target, boundary) {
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
 * @param {string} poseId
 * @param {import("./ideasSheetViews.js").IdeasSheetDeps} deps
 * @returns {{ ok: boolean, inSet: boolean }}
 */
function togglePoseInSet(poseId, deps) {
  if (deps.onToggleIdeaSetPose) {
    const res = deps.onToggleIdeaSetPose(poseId);
    return { ok: res.ok, inSet: res.inSet };
  }
  const current = new Set(deps.getState().ideaSetIds ?? []);
  if (current.has(poseId) && deps.onRemoveIdeaSetPose) {
    const res = deps.onRemoveIdeaSetPose(poseId);
    return { ok: res.ok, inSet: !res.ok };
  }
  if (!current.has(poseId) && deps.onAddIdeaSetPose) {
    const res = deps.onAddIdeaSetPose(poseId);
    return { ok: res.ok, inSet: res.ok };
  }
  return { ok: false, inSet: current.has(poseId) };
}

/**
 * Рендерит нижнюю шторку просмотра отдельной позы `ideaPoseDetail` с перелистыванием внутри подборки,
 * кнопкой «Поделиться» (`poseQr` с `#idea=<poseId>` для всех 115 поз) и возвратом `returnTo`.
 * @param {HTMLElement} panel
 * @param {Record<string, unknown>} payload
 * @param {import("./bottomSheetViews.js").SheetRenderContext} ctx
 * @param {import("./ideasSheetViews.js").IdeasSheetDeps} deps
 * @param {(kind: string, nextPayload?: Record<string, unknown>) => boolean} navigateSheet
 */
export function renderIdeaPoseDetailSheet(panel, payload, ctx, deps, navigateSheet) {
  const initPoseId = typeof payload?.poseId === "string" ? payload.poseId : "";
  const initPackId = typeof payload?.packId === "string" ? payload.packId : "";
  const returnTo =
    payload?.returnTo && typeof payload.returnTo === "object"
      ? /** @type {Record<string, unknown>} */ (payload.returnTo)
      : null;

  const lang = ctx.uiLang === "EN" ? "EN" : "RU";
  const isEn = lang === "EN";
  const located = initPoseId ? findIdeaPoseLocation(initPoseId) : null;
  const pack = (initPackId ? getIdeaPackById(initPackId) : null) || located?.pack || null;
  const initialPose = located?.pose || pack?.poses.find((p) => p.id === initPoseId) || null;

  panel.classList.add("sheet--v13");
  const wrap = mkEl("div", "pose-detail-wrap");
  const backToSurprise = returnTo?.kind === "ideaSurprise";
  const backLabel = backToSurprise
    ? isEn
      ? "Back to idea"
      : "К идее"
    : isEn
      ? "Back to pack"
      : "К подборке";

  const handleBack = () => {
    AudioFX.softDismiss();
    Haptics.tick();
    if (returnTo && returnTo.kind === "ideaSurprise") {
      const s =
        returnTo.surpriseState && typeof returnTo.surpriseState === "object"
          ? /** @type {Record<string, unknown>} */ (returnTo.surpriseState)
          : {};
      navigateSheet("ideaSurprise", s);
      return;
    }
    const targetPackId =
      typeof returnTo?.packId === "string" ? returnTo.packId : pack?.id || initPackId;
    if (targetPackId) {
      const parentReturnTo =
        returnTo?.parentReturnTo && typeof returnTo.parentReturnTo === "object"
          ? /** @type {Record<string, unknown>} */ (returnTo.parentReturnTo)
          : null;
      navigateSheet("ideaPack", {
        packId: targetPackId,
        ...(parentReturnTo ? { returnTo: parentReturnTo } : {})
      });
      return;
    }
    ctx.close(true);
  };

  /** @type {Array<() => void>} */
  let viewCleanups = [];
  const runViewCleanups = () => {
    const list = viewCleanups;
    viewCleanups = [];
    for (const fn of list) fn();
  };
  ctx.registerCleanup?.(runViewCleanups);

  if (!pack || !initialPose) {
    const nav = mkEl("div", "pose-detail-nav");
    const backBtn = mkEl("button", "pose-detail-back");
    backBtn.append(createUiIcon("back", 14, 2.2), mkEl("span", "", backLabel));
    backBtn.addEventListener("click", handleBack);
    nav.append(
      backBtn,
      createSheetCloseBtn(isEn ? "Close pose view" : "Закрыть просмотр позы", () => ctx.close(true))
    );
    const empty = createSheetEmptyState(
      isEn ? "Could not find this pose" : "Эту позу не удалось найти",
      isEn
        ? "The pack may have been updated. Head back to the list"
        : "Возможно, подборка обновилась. Вернись к списку поз",
      backLabel,
      handleBack
    );
    viewCleanups.push(() => empty.mascot.destroy());
    wrap.append(nav, empty.el);
    panel.appendChild(wrap);
    return;
  }

  const poses = pack.poses;
  let currentIdx = Math.max(
    0,
    poses.findIndex((p) => p.id === initialPose.id)
  );

  /** @param {number} nextIdx */
  const stepTo = (nextIdx) => {
    if (poses.length <= 1) return;
    const wrapped = ((nextIdx % poses.length) + poses.length) % poses.length;
    if (wrapped === currentIdx) return;
    const activeEl = /** @type {HTMLElement | null} */ (document.activeElement);
    const focusSel = activeEl?.classList?.contains("pose-detail-prev-btn")
      ? ".pose-detail-prev-btn"
      : activeEl?.classList?.contains("pose-detail-next-btn")
        ? ".pose-detail-next-btn"
        : null;
    AudioFX.playTick(1.06);
    Haptics.tick();
    currentIdx = wrapped;
    renderCurrent();
    if (focusSel) /** @type {HTMLElement | null} */ (wrap.querySelector(focusSel))?.focus?.();
  };

  function renderCurrent() {
    runViewCleanups();
    const pose = poses[currentIdx] || initialPose;
    if (!pack || !pose) return;

    const nav = mkEl("div", "pose-detail-nav");
    const backBtn = mkEl("button", "pose-detail-back");
    backBtn.append(createUiIcon("back", 14, 2.2), mkEl("span", "", backLabel));
    backBtn.addEventListener("click", handleBack);

    const counterEl = mkEl(
      "span",
      "pose-detail-counter tabnum",
      `${currentIdx + 1} / ${poses.length}`
    );

    const navRight = mkEl("div", "pose-detail-nav-right");
    const shareBtn = mkEl("button", "pose-detail-share-btn");
    shareBtn.setAttribute("aria-label", isEn ? "Share pose" : "Поделиться позой");
    shareBtn.appendChild(createUiIcon("share", 15, 2));
    shareBtn.addEventListener("click", () => {
      AudioFX.playTick(1.08);
      Haptics.tick();
      navigateSheet("poseQr", { poseId: pose.id, packId: pack.id, source: "ideas" });
    });
    navRight.append(
      shareBtn,
      createSheetCloseBtn(isEn ? "Close pose view" : "Закрыть просмотр позы", () => ctx.close(true))
    );
    nav.append(backBtn, counterEl, navRight);

    const stage = mkEl("div", "pose-detail-stage");
    stage.appendChild(createSheetPoseCover(pose, pose.name));
    if (poses.length > 1) {
      const prevBtn = mkEl("button", "pose-detail-nav-arrow pose-detail-prev-btn");
      prevBtn.setAttribute("aria-label", isEn ? "Previous pose" : "Предыдущая поза");
      prevBtn.appendChild(createUiIcon("back", 15, 2.2));
      prevBtn.addEventListener("click", () => stepTo(currentIdx - 1));

      const nextBtn = mkEl("button", "pose-detail-nav-arrow pose-detail-next-btn");
      nextBtn.setAttribute("aria-label", isEn ? "Next pose" : "Следующая поза");
      nextBtn.appendChild(createUiIcon("next", 15, 2.2));
      nextBtn.addEventListener("click", () => stepTo(currentIdx + 1));

      stage.append(prevBtn, nextBtn);
      const swipe = createPoseDetailSwipeController({
        stageEl: stage,
        onPrev: () => stepTo(currentIdx - 1),
        onNext: () => stepTo(currentIdx + 1)
      });
      viewCleanups.push(() => swipe.dispose());
    }

    const dots = mkEl("div", "pose-detail-dots");
    dots.setAttribute("aria-hidden", "true");
    if (poses.length > 1) {
      for (let i = 0; i < poses.length; i += 1) {
        dots.appendChild(mkEl("span", `pose-detail-dot${i === currentIdx ? " is-active" : ""}`));
      }
    }

    const meta = getIdeaPoseMeta(pose.id);
    const condIds =
      meta && Array.isArray(meta.conditions) && meta.conditions.length > 0
        ? meta.conditions
        : pack.conditions || [];
    const defaultTip = isEn
      ? meta?.coachTipEn || meta?.coachTip || pack.coachTipEn || pack.coachTip || pack.description
      : meta?.coachTip || pack.coachTip || pack.description;
    const coach = createInteractiveConditionCoach({
      conditionIds: condIds,
      defaultText: defaultTip,
      lang,
      isWarmupDefault: condIds.includes("acrobatics")
    });

    const trackBadge = resolvePoseTrackingBadge(pose, lang);
    const isSil = !trackBadge.supportsVoiceAuto;
    const trackPill = mkEl(
      "div",
      `pose-detail-track-pill${isSil ? " pose-detail-track-pill--sil" : ""}`
    );
    trackPill.append(
      createUiIcon(isSil ? "timer" : "skeletonNodes", 13, 2.1),
      mkEl("span", "", trackBadge.detailLabel)
    );

    const errBox = createSheetInlineError();
    const nodes = [
      nav,
      mkEl("h3", "pose-detail-title", pose.name),
      mkEl("span", "pose-detail-pack-sub", pack.title),
      stage
    ];
    if (poses.length > 1) nodes.push(dots);
    nodes.push(trackPill, coach.row);
    wrap.replaceChildren(...nodes);

    const hasCondChips = coach.row.querySelectorAll(".idea-cond-chip").length > 0;
    const pillsHint = hasCondChips ? mountPosePillsCoachHint(wrap, lang) : null;
    /** @param {Event} e */
    const onCoachRowClick = (e) => {
      if (!pillsHint || !isConditionChipTarget(e.target, coach.row)) return;
      pillsHint.dismiss();
      coach.row.removeEventListener("click", onCoachRowClick);
    };
    if (pillsHint) coach.row.addEventListener("click", onCoachRowClick);
    viewCleanups.push(() => {
      coach.row.removeEventListener("click", onCoachRowClick);
      pillsHint?.destroy();
      coach.cleanup();
    });

    if (coach.warmupNote) wrap.appendChild(coach.warmupNote);
    wrap.append(coach.strip, errBox);

    const actions = mkEl("div", "pose-detail-actions");
    let inSet = new Set(deps.getState().ideaSetIds ?? []).has(pose.id);
    const setBtn = mkEl("button", `pose-detail-set-btn${inSet ? " is-in-set" : ""}`);
    const renderSetBtn = () => {
      setBtn.classList.toggle("is-in-set", inSet);
      setBtn.setAttribute("aria-pressed", String(inSet));
      const lbl = inSet
        ? isEn
          ? "In collection"
          : "В подборке"
        : isEn
          ? "Add to collection"
          : "В подборку";
      setBtn.replaceChildren(
        createUiIcon(inSet ? "check" : "plus", 15, 2.3),
        mkEl("span", "", lbl)
      );
    };
    renderSetBtn();
    setBtn.addEventListener("click", () => {
      const res = togglePoseInSet(pose.id, deps);
      if (!res.ok) return;
      inSet = res.inSet;
      AudioFX.poseSelect(inSet);
      if (inSet) Haptics.tap();
      else Haptics.tick();
      renderSetBtn();
    });

    const shootBtn = mkEl("button", "btn-pearl pose-detail-shoot-btn");
    shootBtn.append(
      createUiIcon("camera", 16, 2),
      mkEl("span", "", isEn ? "Shoot now" : "Снять сейчас")
    );
    shootBtn.addEventListener("click", () => {
      errBox.hidden = true;
      const res = deps.onShootSinglePose?.(pose);
      if (res && !res.ok) {
        errBox.textContent =
          res.error || (isEn ? "Could not open the camera." : "Не удалось открыть камеру.");
        errBox.hidden = false;
        return;
      }
      if (!deps.onShootSinglePose) {
        AudioFX.poseSelect(true);
        Haptics.tap();
        ctx.close(false);
        deps.onSetActiveReference?.(pose);
      }
    });

    actions.append(setBtn, shootBtn);
    wrap.appendChild(actions);
  }

  renderCurrent();
  panel.appendChild(wrap);
}
