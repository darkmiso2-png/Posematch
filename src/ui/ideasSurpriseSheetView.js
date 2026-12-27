import { IDEA_PACKS } from "../core/ideaPacksData.js";
import {
  SURPRISE_HISTORY_LIMIT,
  buildSurprisePool,
  pickNextDeckIndex,
  pushSurpriseHistory
} from "../core/ideaSurpriseLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { createPozyMiniChip, createSheetInlineError, mkEl } from "./ideasCoachView.js";
import {
  buildSurpriseDeckStage,
  buildSurpriseSaveBar,
  buildSurpriseWhisper
} from "./ideasSurpriseActions.js";
import {
  buildSurpriseActions,
  buildSurpriseEmptyView,
  buildSurpriseFilters,
  buildSurpriseHeader,
  buildSurpriseMeta
} from "./ideasSurpriseChrome.js";
import { createSurpriseDeckController } from "./ideasSurpriseDeck.js";
import { mountSurpriseSwipeCoachHint } from "./welcomeCoachHints.js";

const VALID_CTX = new Set(["anywhere", "home", "street", "duo"]);
const VALID_PROPS = new Set(["no_props", "chair", "mirror", "bare_wall"]);

/**
 * Рендерит шторку «Подкинь идею» (`ideaSurprise`) с Tinder-колодой, фильтрами и безопасным Undo.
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
  const reduced = Boolean(window?.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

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
  const hasExplicitIndex =
    typeof payload?.index === "number" && Number.isFinite(payload.index) && payload.index >= 0;
  let index = hasExplicitIndex ? Math.trunc(/** @type {number} */ (payload.index)) : 0;
  if (!hasExplicitIndex) {
    const existingSet = new Set(deps.getState().ideaSetIds ?? []);
    if (existingSet.size > 0) {
      const initialPool = buildSurprisePool(
        IDEA_PACKS,
        context,
        context === "home" ? homeProp : null
      );
      const firstFresh = initialPool.findIndex((item) => !existingSet.has(item.pose.id));
      if (firstFresh >= 0) index = firstFresh;
    }
  }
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
  /** @type {ReturnType<typeof buildSurpriseEmptyView>["mascot"] | null} */
  let emptyMascot = null;
  /** @type {ReturnType<typeof mountSurpriseSwipeCoachHint>} */
  let swipeHint = null;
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
    emptyMascot?.destroy();
    swipeHint?.destroy();
    deckCtrl = emptyMascot = swipeHint = null;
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

    const curIdx = pool.length > 0 ? ((index % pool.length) + pool.length) % pool.length : 0;
    const head = buildSurpriseHeader({
      headSq,
      isEn,
      deckIndex: curIdx,
      deckTotal: pool.length,
      hasHistory: history.length > 0,
      onClose: () => ctx.close(true),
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

    const saveBar = buildSurpriseSaveBar({
      count: ideaSetIds.length,
      isEn,
      setBumped: showSetBumped,
      onShootSet: () => {
        errBox.hidden = true;
        deckCtrl?.flushPendingThrow?.();
        const freshIds = deps.getState().ideaSetIds ?? [];
        const res = deps.onShootIdeaSet?.(freshIds);
        if (res && !res.ok) {
          errBox.textContent =
            res.error || t("Не удалось запустить твою подборку.", "Could not start your set.");
          errBox.hidden = false;
        }
      },
      onSaveSet: () => {
        errBox.hidden = true;
        deckCtrl?.flushPendingThrow?.();
        const freshIds = deps.getState().ideaSetIds ?? [];
        const res = deps.onSaveIdeaSet?.(freshIds);
        if (res && !res.ok) {
          errBox.textContent =
            res.error || t("Не удалось сохранить подборку.", "Could not save your set.");
          errBox.hidden = false;
          return;
        }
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
      const emptyView = buildSurpriseEmptyView(isEn, () => {
        context = "anywhere";
        homeProp = null;
        resetDeckFilter();
      });
      emptyMascot = emptyView.mascot;
      stageBody.appendChild(emptyView.emptyEl);
      actions.appendChild(emptyView.resetBtn);
      wrap.replaceChildren(
        ...[head, filters, ...(saveBar ? [saveBar] : []), stageBody, errBox, actions]
      );
      return;
    }

    const nextIdx = pickNextDeckIndex(pool.length, curIdx);
    const backIdx = nextIdx >= 0 ? pickNextDeckIndex(pool.length, nextIdx) : curIdx;
    const item = pool[curIdx];
    const nextItem = pool[nextIdx >= 0 ? nextIdx : curIdx] || item;
    const backItem = pool[backIdx >= 0 ? backIdx : nextIdx >= 0 ? nextIdx : curIdx] || nextItem;
    const inSet = ideaSetIds.includes(item.pose.id);

    const { deckStage, nextCard, cardEl, skipStamp, saveStamp } = buildSurpriseDeckStage({
      item,
      nextItem,
      backItem,
      inSet,
      isEn,
      enterDir,
      reduced
    });
    if (!enterDir && !nudgePlayed && !reduced) {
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

    /** @param {"left" | "right"} dir @param {boolean} didAddToSet */
    const advance = (dir, didAddToSet) => {
      swipeHint?.dismiss();
      swipeHint = null;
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

    const whisper = buildSurpriseWhisper(item, isEn);
    const meta = buildSurpriseMeta(item, inSet, isEn, () => {
      AudioFX.playTick(1.08);
      Haptics.tick();
      navigateSheet("ideaPack", {
        packId: item.pack.id,
        returnTo: { kind: "ideaSurprise", surpriseState: snapshot() }
      });
    });
    const topGroup = mkEl("div", "surprise-top-group");
    topGroup.appendChild(deckStage);
    swipeHint = mountSurpriseSwipeCoachHint(topGroup, isEn ? "EN" : "RU");
    topGroup.append(meta, whisper);
    stageBody.appendChild(topGroup);
    const { rerollBtn, addBtn, shootBtn } = buildSurpriseActions({
      isEn,
      inSet,
      onReroll: () => deckCtrl?.triggerSwipeLeft(),
      onAdd: () => deckCtrl?.triggerSwipeRight(),
      onShoot: () => {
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
      }
    });
    actions.append(rerollBtn, addBtn, shootBtn);
    wrap.replaceChildren(
      ...[head, filters, ...(saveBar ? [saveBar] : []), stageBody, errBox, actions]
    );
  };

  render();
  panel.appendChild(wrap);
}
