import { getIdeaPackById, getIdeaPoseMeta } from "../core/ideaPacksData.js";
import { getAddedIdeaPackIds } from "../core/ideasScreenLogic.js";
import {
  isSilhouetteTrackingMode,
  resolvePoseTrackingBadge,
  summarizePackTracking
} from "../core/trackingModeLogic.js";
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

/**
 * Собирает уникальный список условий пака (с фолбэком на метаданные поз).
 * @param {import("../core/ideasTypes.js").IdeaPack} pack
 * @returns {import("../core/ideasTypes.js").IdeaConditionId[]}
 */
function resolvePackConditions(pack) {
  if (Array.isArray(pack.conditions) && pack.conditions.length > 0) return [...pack.conditions];
  /** @type {Set<import("../core/ideasTypes.js").IdeaConditionId>} */
  const collected = new Set();
  for (const pose of pack.poses) {
    const meta = getIdeaPoseMeta(pose.id);
    if (meta && Array.isArray(meta.conditions)) {
      for (const id of meta.conditions) collected.add(id);
    }
  }
  return [...collected];
}

/**
 * @param {import("../core/types.js").PoseReference} pose
 * @param {number} idx
 * @param {boolean} inSet
 * @param {"RU" | "EN"} lang
 * @param {() => void} onOpen
 * @param {boolean} [isMixedPack]
 */
function buildPoseTile(pose, idx, inSet, lang, onOpen, isMixedPack = false) {
  const isEn = lang === "EN";
  const isSil = isSilhouetteTrackingMode(pose);
  const trackBadge = resolvePoseTrackingBadge(pose, lang);
  const tile = mkEl("button", "pack-pose-tile");
  tile.dataset.poseId = pose.id;
  tile.setAttribute("role", "listitem");
  const baseAria = isEn
    ? `Open pose ${idx + 1}: ${pose.name}`
    : `Открыть позу №${idx + 1} «${pose.name}»`;
  tile.setAttribute("aria-label", isSil ? `${baseAria}, ${trackBadge.shortLabel}` : baseAria);
  tile.addEventListener("click", onOpen);
  tile.appendChild(createSheetPoseCover(pose, pose.name));

  const topBar = mkEl("div", "pack-pose-top");
  const num = mkEl("span", "pack-pose-num tabnum", String(idx + 1));
  num.setAttribute("aria-hidden", "true");
  topBar.appendChild(num);

  if ((isSil && isMixedPack) || inSet) {
    const topRight = mkEl("div", "pack-pose-top-right");
    if (isSil && isMixedPack) {
      const silBadge = mkEl(
        "span",
        "pose-track-badge pose-track-badge--sil pose-track-badge--tile"
      );
      silBadge.setAttribute("aria-hidden", "true");
      silBadge.append(createUiIcon("timer", 10, 2.2), mkEl("span", "tabnum", isEn ? "5s" : "5с"));
      topRight.appendChild(silBadge);
    }
    if (inSet) {
      const mark = mkEl("span", "pack-pose-in-set");
      mark.setAttribute("aria-label", isEn ? "In collection" : "В подборке");
      mark.appendChild(createUiIcon("check", 11, 2.4));
      topRight.appendChild(mark);
    }
    topBar.appendChild(topRight);
  }
  tile.appendChild(topBar);

  const scrim = mkEl("span", "pack-pose-scrim");
  scrim.setAttribute("aria-hidden", "true");
  const cap = mkEl("div", "pack-pose-caption");
  const chev = mkEl("span", "pack-pose-chev");
  chev.setAttribute("aria-hidden", "true");
  chev.appendChild(createUiIcon("next", 12, 2.2));
  cap.append(mkEl("span", "pack-pose-name", pose.name), chev);
  tile.append(scrim, cap);
  return tile;
}

/**
 * Рендерит нижнюю шторку `ideaPack` (чистая редакционная шапка, наставник и сетка 2×2 / 2+3).
 * @param {HTMLElement} panel
 * @param {Record<string, unknown>} payload
 * @param {import("./bottomSheetViews.js").SheetRenderContext} ctx
 * @param {import("./ideasSheetViews.js").IdeasSheetDeps} deps
 * @param {(kind: string, nextPayload?: Record<string, unknown>) => boolean} navigateSheet
 */
export function renderIdeaPackSheet(panel, payload, ctx, deps, navigateSheet) {
  const packId = typeof payload?.packId === "string" ? payload.packId : "";
  const pack = getIdeaPackById(packId);
  if (!pack) {
    ctx.close(false);
    return;
  }

  const lang = ctx.uiLang === "EN" ? "EN" : "RU";
  const isEn = lang === "EN";
  const parentReturnTo =
    payload?.returnTo && typeof payload.returnTo === "object"
      ? /** @type {Record<string, unknown>} */ (payload.returnTo)
      : null;

  panel.classList.add("sheet--v13");
  let isAdded = getAddedIdeaPackIds(deps.getState().myPacks).has(pack.id);
  const inSetIds = new Set(deps.getState().ideaSetIds ?? []);

  const top = mkEl("div", "pack-sheet-top");
  const head = mkEl("div", "pack-sheet-head");
  const titleWrap = mkEl("div", "pack-sheet-title-wrap");
  const badges = mkEl("div", "pack-sheet-badges");
  const isSig = pack.tier === "signature";
  const tierBadge = mkEl(
    "span",
    `pack-badge ${isSig ? "pack-badge--signature" : "pack-badge--base"}`
  );
  if (isSig) {
    tierBadge.appendChild(mkEl("span", "", isEn ? "Pozy Pick" : "Выбор Pozy"));
  } else {
    tierBadge.appendChild(mkEl("span", "", isEn ? "Everyday picks" : "На каждый день"));
  }

  const trackingSummary = summarizePackTracking(pack.poses, lang);
  const trackSummaryBadge = trackingSummary.label
    ? mkEl(
        "span",
        `pack-badge pack-badge--track${trackingSummary.silhouetteCount > 0 ? " pack-badge--sil" : ""}`,
        trackingSummary.label
      )
    : null;

  const addedBadge = mkEl("span", "pack-badge pack-badge--added pack-sheet-price--added");
  addedBadge.append(
    createUiIcon("check", 11, 2.4),
    mkEl("span", "", isEn ? "In Poses" : "В Позах")
  );
  addedBadge.hidden = !isAdded;
  badges.append(tierBadge);
  if (trackSummaryBadge) badges.appendChild(trackSummaryBadge);
  badges.appendChild(addedBadge);
  titleWrap.append(badges, mkEl("h3", "pack-sheet-title", pack.title));

  const headRight = mkEl("div", "pack-sheet-head-right");
  if (parentReturnTo?.kind === "ideaSurprise") {
    const backIdea = mkEl("button", "pose-detail-back pack-back-pill");
    backIdea.append(createUiIcon("back", 13, 2.2), mkEl("span", "", isEn ? "Idea" : "К идее"));
    backIdea.addEventListener("click", () => {
      AudioFX.softDismiss();
      Haptics.tick();
      const s =
        parentReturnTo.surpriseState && typeof parentReturnTo.surpriseState === "object"
          ? /** @type {Record<string, unknown>} */ (parentReturnTo.surpriseState)
          : {};
      navigateSheet("ideaSurprise", s);
    });
    headRight.appendChild(backIdea);
  }
  headRight.appendChild(
    createSheetCloseBtn(isEn ? "Close pack preview" : "Закрыть просмотр подборки", () =>
      ctx.close(true)
    )
  );
  head.append(titleWrap, headRight);
  top.appendChild(head);

  const scroll = mkEl("div", "pack-sheet-scroll");
  const syncScrollDivider = () => top.classList.toggle("is-scrolled", scroll.scrollTop > 4);
  scroll.addEventListener("scroll", syncScrollDivider, { passive: true });
  ctx.registerCleanup?.(() => scroll.removeEventListener("scroll", syncScrollDivider));
  if (pack.poses.length === 0) {
    const empty = createSheetEmptyState(
      isEn ? "This pack is empty" : "В этой подборке пока пусто",
      isEn ? "Pick another collection in Ideas" : "Выбери другую подборку в разделе Идеи",
      isEn ? "Back to Ideas" : "Вернуться в Идеи",
      () => ctx.close(true)
    );
    ctx.registerCleanup?.(() => empty.mascot.destroy());
    scroll.appendChild(empty.el);
  } else {
    const condIds = resolvePackConditions(pack);
    const defaultText = isEn
      ? pack.coachTipEn || pack.coachTip || pack.description
      : pack.coachTip || pack.description;
    const coach = createInteractiveConditionCoach({
      conditionIds: condIds,
      defaultText,
      lang,
      isWarmupDefault: condIds.includes("acrobatics")
    });
    ctx.registerCleanup?.(coach.cleanup);
    scroll.appendChild(coach.row);
    if (coach.warmupNote) scroll.appendChild(coach.warmupNote);
    scroll.appendChild(coach.strip);

    const grid = mkEl("div", "pack-poses-grid-23");
    grid.dataset.count = String(pack.poses.length);
    grid.setAttribute("role", "list");
    grid.setAttribute(
      "aria-label",
      isEn ? `Poses in ${pack.title}` : `Позы подборки «${pack.title}»`
    );
    const isMixedPack = trackingSummary.autoCount > 0 && trackingSummary.silhouetteCount > 0;
    pack.poses.forEach((pose, idx) => {
      grid.appendChild(
        buildPoseTile(
          pose,
          idx,
          inSetIds.has(pose.id),
          lang,
          () => {
            AudioFX.playTick(1.12);
            Haptics.tick();
            navigateSheet("ideaPoseDetail", {
              packId: pack.id,
              poseId: pose.id,
              returnTo: {
                kind: "ideaPack",
                packId: pack.id,
                ...(parentReturnTo ? { parentReturnTo } : {})
              }
            });
          },
          isMixedPack
        )
      );
    });
    scroll.appendChild(grid);
  }

  const footer = mkEl("div", "pack-sheet-footer");
  const errBox = createSheetInlineError();
  const actionsWrap = mkEl("div", "pack-sheet-actions");

  const renderFooter = () => {
    const split = mkEl("div", "pack-sheet-cta-split");

    const shootBtn = mkEl("button", "btn-pearl pack-sheet-cta pack-sheet-shoot-btn tabnum");
    shootBtn.append(
      createUiIcon("camera", 16, 2),
      mkEl("span", "", isEn ? "Shoot pack" : "Снимать подборку")
    );
    shootBtn.addEventListener("click", () => {
      errBox.hidden = true;
      const res = deps.onShootIdeaPack(pack);
      if (res && !res.ok) {
        errBox.textContent =
          res.error || (isEn ? "Could not start this pack." : "Не удалось запустить подборку.");
        errBox.hidden = false;
      }
    });

    if (isAdded) {
      const addedBtn = mkEl("button", "pack-sheet-added-btn");
      addedBtn.setAttribute(
        "aria-label",
        isEn ? "Pack in Poses, close" : "Подборка в Позах, закрыть"
      );
      const ic = mkEl("span", "pack-sheet-added-ic");
      ic.setAttribute("aria-hidden", "true");
      ic.appendChild(createUiIcon("check", 14, 2.4));
      addedBtn.append(ic, mkEl("span", "", isEn ? "In Poses" : "В Позах"));
      addedBtn.addEventListener("click", () => ctx.close(true));
      split.append(addedBtn, shootBtn);
    } else {
      const saveBtn = mkEl("button", "pack-sheet-added-btn pack-sheet-save-btn tabnum");
      saveBtn.append(createUiIcon("plus", 14, 2.2), mkEl("span", "", isEn ? "To Poses" : "В Позы"));
      saveBtn.addEventListener("click", () => {
        errBox.hidden = true;
        const res = deps.onAddIdeaPack(pack);
        if (!res.ok) {
          errBox.textContent =
            res.error || (isEn ? "Could not save this pack." : "Не удалось сохранить подборку.");
          errBox.hidden = false;
          return;
        }
        isAdded = true;
        addedBadge.hidden = false;
        renderFooter();
      });
      split.append(saveBtn, shootBtn);
    }

    actionsWrap.replaceChildren(split);
  };

  renderFooter();
  footer.append(errBox, actionsWrap);
  panel.append(top, scroll, footer);
}
