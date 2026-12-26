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
 * Рендерит нижнюю шторку просмотра отдельной позы `ideaPoseDetail` с чистым фото 3:4
 * и транзитивным возвратом `returnTo` (`ideaSurprise -> ideaPack -> ideaPoseDetail`).
 * @param {HTMLElement} panel
 * @param {Record<string, unknown>} payload
 * @param {import("./bottomSheetViews.js").SheetRenderContext} ctx
 * @param {import("./ideasSheetViews.js").IdeasSheetDeps} deps
 * @param {(kind: string, nextPayload?: Record<string, unknown>) => boolean} navigateSheet
 */
export function renderIdeaPoseDetailSheet(panel, payload, ctx, deps, navigateSheet) {
  const poseId = typeof payload?.poseId === "string" ? payload.poseId : "";
  const packId = typeof payload?.packId === "string" ? payload.packId : "";
  const returnTo =
    payload?.returnTo && typeof payload.returnTo === "object"
      ? /** @type {Record<string, unknown>} */ (payload.returnTo)
      : null;

  const lang = ctx.uiLang === "EN" ? "EN" : "RU";
  const isEn = lang === "EN";
  const located = poseId ? findIdeaPoseLocation(poseId) : null;
  const pack = (packId ? getIdeaPackById(packId) : null) || located?.pack || null;
  const pose = located?.pose || pack?.poses.find((p) => p.id === poseId) || null;

  panel.classList.add("sheet--v13");
  const wrap = mkEl("div", "pose-detail-wrap");
  const nav = mkEl("div", "pose-detail-nav");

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
      typeof returnTo?.packId === "string" ? returnTo.packId : pack?.id || packId;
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

  const backBtn = mkEl("button", "pose-detail-back");
  backBtn.append(createUiIcon("back", 14, 2.2), mkEl("span", "", backLabel));
  backBtn.addEventListener("click", handleBack);
  nav.append(
    backBtn,
    createSheetCloseBtn(isEn ? "Close pose view" : "Закрыть просмотр позы", () => ctx.close(true))
  );
  wrap.appendChild(nav);

  if (!pack || !pose) {
    const empty = createSheetEmptyState(
      isEn ? "Could not find this pose" : "Эту позу не удалось найти",
      isEn
        ? "The pack may have been updated. Head back to the list"
        : "Возможно, подборка обновилась. Вернись к списку поз",
      backLabel,
      handleBack
    );
    ctx.registerCleanup?.(() => empty.mascot.destroy());
    wrap.appendChild(empty.el);
    panel.appendChild(wrap);
    return;
  }

  const stage = mkEl("div", "pose-detail-stage");
  stage.appendChild(createSheetPoseCover(pose, pose.name));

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
    createUiIcon(isSil ? "timer" : "sparkle", 13, 2.1),
    mkEl("span", "", trackBadge.detailLabel)
  );

  const errBox = createSheetInlineError();
  wrap.append(
    mkEl("h3", "pose-detail-title", pose.name),
    mkEl("span", "pose-detail-pack-sub", pack.title),
    stage,
    trackPill,
    coach.row
  );
  const hasCondChips = coach.row.querySelectorAll(".idea-cond-chip").length > 0;
  const pillsHint = hasCondChips ? mountPosePillsCoachHint(wrap, lang) : null;
  /** @param {Event} e */
  const onCoachRowClick = (e) => {
    if (!pillsHint || !isConditionChipTarget(e.target, coach.row)) return;
    pillsHint.dismiss();
    coach.row.removeEventListener("click", onCoachRowClick);
  };
  if (pillsHint) coach.row.addEventListener("click", onCoachRowClick);
  ctx.registerCleanup?.(() => {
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
    setBtn.replaceChildren(createUiIcon(inSet ? "check" : "plus", 15, 2.3), mkEl("span", "", lbl));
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
  panel.appendChild(wrap);
}
