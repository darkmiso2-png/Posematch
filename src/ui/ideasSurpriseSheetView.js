import { IDEA_WARMUP_TAG_EN, IDEA_WARMUP_TAG_RU } from "../core/ideasConditions.js";
import { IDEA_PACKS } from "../core/ideaPacksData.js";
import {
  SURPRISE_HISTORY_LIMIT,
  buildSurprisePool,
  pickNextDeckIndex,
  pushSurpriseHistory
} from "../core/ideaSurpriseLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import {
  createPozyMiniChip,
  createSheetEmptyState,
  createSheetInlineError,
  createSheetPoseCover,
  mkEl
} from "./ideasCoachView.js";
import {
  buildSurpriseFilters,
  buildSurpriseHeader,
  buildSurpriseIconBtn,
  buildSurpriseMeta,
  buildSurpriseSwipeStamp
} from "./ideasSurpriseChrome.js";
import { createSurpriseDeckController } from "./ideasSurpriseDeck.js";

const VALID_CTX = new Set(["anywhere", "home", "street", "duo"]);
const VALID_PROPS = new Set(["no_props", "chair", "mirror", "bare_wall"]);

/**
 * Рендерит шторку «Подкинь идею» (`ideaSurprise`) с Tinder-колодой, фильтрами,
 * пилюлей `✓ В сете N` и безопасным Undo (`didAddToSet`).
 * @param {HTMLElement} panel
 * @param {Record<string, unknown>} payload
 * @param {import("./bottomSheetViews.js").SheetRenderContext} ctx
 * @param {import("./ideasSheetViews.js").IdeasSheetDeps} deps
 * @param {(kind: string, nextPayload?: Record<string, unknown>) => boolean} navigateSheet
 */
export function renderIdeaSurpriseSheet(panel, payload, ctx, deps, navigateSheet) {
  const isEn = ctx.uiLang === "EN";
  /** @param {string} ru @param {string} en */
  const t = (ru, en) => (isEn ? en : ru);
  const reduced =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** @type {import("../core/ideasTypes.js").SurpriseContext} */
  let context =
    typeof payload?.context === "string" && VALID_CTX.has(payload.context)
      ? /** @type {import("../core/ideasTypes.js").SurpriseContext} */ (payload.context)
      : "anywhere";
  /** @type {import("../core/ideasTypes.js").SurpriseHomeProp | null} */
  let homeProp =
    typeof payload?.homeProp === "string" && VALID_PROPS.has(payload.homeProp)
      ? /** @type {import("../core/ideasTypes.js").SurpriseHomeProp} */ (payload.homeProp)
      : null;
  let index =
    typeof payload?.index === "number" && Number.isFinite(payload.index) && payload.index >= 0
      ? Math.trunc(payload.index)
      : 0;
  /** @type {import("../core/ideasTypes.js").SurpriseHistoryEntry[]} */
  let history = Array.isArray(payload?.history) ? [...payload.history] : [];
  let flickCount = typeof payload?.flickCount === "number" ? Math.trunc(payload.flickCount) : 0;
  /** @type {"from-left" | "from-right" | null} */
  let enterDir = null;
  let setBumped = false;
  let nudgePlayed = Boolean(payload?.nudgePlayed);
  let disposed = false;

  /** @type {ReturnType<typeof createSurpriseDeckController> | null} */
  let deckCtrl = null;
  /** @type {ReturnType<typeof createSheetEmptyState>["mascot"] | null} */
  let emptyMascot = null;
  /** @type {number | null} */
  let winkTimerId = null;
  /** @type {number | null} */
  let nudgeTimerId = null;

  panel.classList.add("sheet--v13");
  const wrap = mkEl("div", "surprise-wrap");
  const { wrap: headSq, mascot: headMascot } = createPozyMiniChip("pozy-squircle--head", "happy");

  const resetTransient = () => {
    if (nudgeTimerId !== null) window.clearTimeout(nudgeTimerId);
    nudgeTimerId = null;
    deckCtrl?.dispose();
    deckCtrl = null;
    emptyMascot?.destroy();
    emptyMascot = null;
  };
  ctx.registerCleanup?.(() => {
    disposed = true;
    if (winkTimerId !== null) window.clearTimeout(winkTimerId);
    winkTimerId = null;
    resetTransient();
    headMascot.destroy();
  });

  const snapshot = () => ({
    context,
    homeProp,
    index,
    history: [...history],
    flickCount,
    nudgePlayed: true
  });

  const winkHead = () => {
    headMascot.update({ fixedExpression: "wink" });
    if (winkTimerId !== null) window.clearTimeout(winkTimerId);
    winkTimerId = window.setTimeout(() => {
      winkTimerId = null;
      if (!disposed) headMascot.update({ fixedExpression: "happy" });
    }, 680);
  };

  const resetDeckFilter = () => {
    index = 0;
    history = [];
    enterDir = null;
    render();
  };

  const render = () => {
    if (disposed) return;
    resetTransient();
    const ideaSetIds = deps.getState().ideaSetIds ?? [];
    const pool = buildSurprisePool(IDEA_PACKS, context, context === "home" ? homeProp : null);
    const errBox = createSheetInlineError();
    const showSetBumped = setBumped;
    setBumped = false;

    const head = buildSurpriseHeader({
      headSq,
      isEn,
      ideaSetIds,
      setBumped: showSetBumped,
      hasHistory: history.length > 0,
      onClose: () => ctx.close(true),
      onShootSet: () => {
        errBox.hidden = true;
        const res = deps.onShootIdeaSet?.(ideaSetIds);
        if (res && !res.ok) {
          errBox.textContent =
            res.error || t("Не удалось запустить твой сет.", "Could not start your set.");
          errBox.hidden = false;
        }
      },
      onUndo: () => {
        const last = history.pop();
        if (!last) return;
        deckCtrl?.cancelPendingThrow();
        AudioFX.softDismiss();
        Haptics.tick();
        if (last.didAddToSet) deps.onRemoveIdeaSetPose?.(last.poseId);
        const foundIdx = pool.findIndex((it) => it.pose.id === last.poseId);
        index = foundIdx >= 0 ? foundIdx : 0;
        enterDir = last.direction === "right" ? "from-right" : "from-left";
        render();
      }
    });

    const filters = buildSurpriseFilters({
      context,
      homeProp,
      isEn,
      onSelectContext: (nextCtx) => {
        context = nextCtx;
        if (nextCtx !== "home") homeProp = null;
        resetDeckFilter();
      },
      onToggleHomeProp: (nextProp) => {
        homeProp = nextProp;
        resetDeckFilter();
      }
    });

    const stageBody = mkEl("div", "surprise-stage-body");
    const actions = mkEl("div", "surprise-actions");

    if (pool.length === 0) {
      const empty = createSheetEmptyState(
        t("Под эти условия поз не нашлось", "No matching poses"),
        t("Попробуй другой фильтр или посмотри все идеи", "Try another context or show every idea")
      );
      emptyMascot = empty.mascot;
      stageBody.appendChild(empty.el);
      const resetBtn = mkEl(
        "button",
        "btn-pearl surprise-shoot-btn",
        t("Показать все идеи", "Show all ideas")
      );
      resetBtn.addEventListener("click", () => {
        AudioFX.playTick(1.0);
        Haptics.tick();
        context = "anywhere";
        homeProp = null;
        resetDeckFilter();
      });
      actions.appendChild(resetBtn);
      wrap.replaceChildren(head, filters, stageBody, errBox, actions);
      return;
    }

    const curIdx = ((index % pool.length) + pool.length) % pool.length;
    const nextIdx = pickNextDeckIndex(pool.length, curIdx);
    const item = pool[curIdx];
    const nextItem = pool[nextIdx >= 0 ? nextIdx : curIdx] || item;
    const inSet = ideaSetIds.includes(item.pose.id);

    const deckStage = mkEl("div", "surprise-deck-stage");
    const ghost = mkEl("span", "surprise-deck-ghost surprise-deck-ghost--2");
    ghost.setAttribute("aria-hidden", "true");
    const nextCard = mkEl("div", "surprise-deck-next");
    nextCard.setAttribute("aria-hidden", "true");
    nextCard.appendChild(createSheetPoseCover(nextItem.pose, ""));

    const cardEl = mkEl("div", "surprise-single-card");
    cardEl.setAttribute("role", "button");
    cardEl.setAttribute("tabindex", "0");
    cardEl.setAttribute("aria-label", item.pose.name);
    if (enterDir && !reduced) cardEl.classList.add(`is-entering-${enterDir}`);
    else if (!nudgePlayed && !reduced) {
      nudgePlayed = true;
      nudgeTimerId = window.setTimeout(() => {
        nudgeTimerId = null;
        if (disposed || !cardEl.isConnected || cardEl.classList.contains("is-dragging")) return;
        cardEl.classList.add("is-nudging");
        cardEl.addEventListener("animationend", () => cardEl.classList.remove("is-nudging"), {
          once: true
        });
      }, 340);
    }
    enterDir = null;

    const skipStamp = buildSurpriseSwipeStamp("skip", "reset", t("Дальше", "Next"));
    const saveStamp = buildSurpriseSwipeStamp(
      "save",
      inSet ? "check" : "plus",
      inSet ? t("Уже в сете", "In set") : t("В мой сет", "Add to set")
    );
    cardEl.append(createSheetPoseCover(item.pose, item.pose.name), skipStamp, saveStamp);

    /** @param {"left" | "right"} dir @param {boolean} didAddToSet */
    const advance = (dir, didAddToSet) => {
      if (didAddToSet) setBumped = true;
      history = pushSurpriseHistory(
        history,
        { poseId: item.pose.id, packId: item.pack.id, direction: dir, didAddToSet },
        SURPRISE_HISTORY_LIMIT
      );
      index = nextIdx >= 0 ? nextIdx : 0;
      render();
    };
    deckCtrl = createSurpriseDeckController({
      stageEl: deckStage,
      cardEl,
      nextCardEl: nextCard,
      skipStampEl: skipStamp,
      saveStampEl: saveStamp,
      getFlickIndex: () => flickCount++,
      onBeforeLeftThrow: winkHead,
      onBeforeRightThrow: () => {
        AudioFX.poseSelect(true);
        Haptics.tap();
        headMascot.update({ fixedExpression: "happy" });
      },
      onSwipeLeft: () => advance("left", false),
      onSwipeRight: () => advance("right", Boolean(deps.onAddIdeaSetPose?.(item.pose.id)?.added)),
      onTap: () => {
        AudioFX.playTick(1.08);
        Haptics.tick();
        navigateSheet("ideaPoseDetail", {
          packId: item.pack.id,
          poseId: item.pose.id,
          returnTo: { kind: "ideaSurprise", surpriseState: snapshot() }
        });
      }
    });

    deckStage.append(ghost, nextCard, cardEl);
    const hasAcro = item.conditions.includes("acrobatics");
    const whisper = mkEl(
      "p",
      `surprise-editorial-whisper${hasAcro ? " surprise-editorial-whisper--warn" : ""}`
    );
    if (hasAcro)
      whisper.appendChild(
        mkEl("span", "surprise-warmup-inline", t(IDEA_WARMUP_TAG_RU, IDEA_WARMUP_TAG_EN))
      );
    whisper.appendChild(mkEl("span", "", isEn ? item.coachTipEn : item.coachTip));
    const meta = buildSurpriseMeta(item, inSet, isEn, () => {
      AudioFX.playTick(1.08);
      Haptics.tick();
      navigateSheet("ideaPack", {
        packId: item.pack.id,
        returnTo: { kind: "ideaSurprise", surpriseState: snapshot() }
      });
    });
    const topGroup = mkEl("div", "surprise-top-group");
    topGroup.append(deckStage, meta, whisper);
    stageBody.appendChild(topGroup);

    const rerollBtn = buildSurpriseIconBtn(
      "surprise-reroll-btn",
      "reset",
      15,
      2,
      t("Ещё вариант", "Next idea")
    );
    rerollBtn.addEventListener("click", () => {
      rerollBtn.classList.add("is-spinning");
      deckCtrl?.triggerSwipeLeft();
    });
    const shootBtn = buildSurpriseIconBtn(
      "btn-pearl surprise-shoot-btn",
      "camera",
      16,
      2,
      t("Снять сейчас", "Shoot now")
    );
    shootBtn.addEventListener("click", () => {
      errBox.hidden = true;
      const res = deps.onShootSinglePose?.(item.pose);
      if (res && !res.ok) {
        errBox.textContent =
          res.error || t("Не удалось открыть камеру.", "Could not open the camera.");
        errBox.hidden = false;
      } else if (!deps.onShootSinglePose) {
        AudioFX.poseSelect(true);
        Haptics.tap();
        ctx.close(false);
        deps.onSetActiveReference?.(item.pose);
      }
    });
    actions.append(rerollBtn, shootBtn);
    wrap.replaceChildren(head, filters, stageBody, errBox, actions);
  };

  render();
  panel.appendChild(wrap);
}
