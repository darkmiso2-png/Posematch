import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { buildSurpriseSaveBar } from "./ideasSurpriseActions.js";
import {
  buildSurpriseActions,
  buildSurpriseFilters,
  buildSurpriseHeader
} from "./ideasSurpriseChrome.js";

/**
 * Собирает верхние контролы шторки «Подкинь идею»: шапку с Undo, панель сохранения набора и фильтры.
 * @param {{
 *   headSq: HTMLElement,
 *   isEn: boolean,
 *   t: (ru: string, en: string) => string,
 *   curIdx: number,
 *   pool: ReturnType<typeof import("../core/ideaSurpriseLogic.js").buildSurprisePool>,
 *   history: import("../core/ideasTypes.js").SurpriseHistoryEntry[],
 *   ideaSetIds: readonly string[],
 *   showSetBumped: boolean,
 *   statusNotice: string,
 *   context: import("../core/ideasTypes.js").SurpriseContext,
 *   homeProp: import("../core/ideasTypes.js").SurpriseHomeProp | null,
 *   ctx: import("./bottomSheetViews.js").SheetRenderContext,
 *   deps: import("./ideasSheetViews.js").IdeasSheetDeps,
 *   getDeckCtrl: () => ReturnType<typeof import("./ideasSurpriseDeck.js").createSurpriseDeckController> | null,
 *   onApplyUndo: (nextIndex: number, nextDir: "from-left" | "from-right") => void,
 *   onStatusChange: (err: string, notice: string) => void,
 *   onSelectContext: (nextCtx: import("../core/ideasTypes.js").SurpriseContext) => void,
 *   onToggleHomeProp: (nextProp: import("../core/ideasTypes.js").SurpriseHomeProp | null) => void
 * }} opts
 */
export function buildSurpriseSheetTopControls(opts) {
  const {
    headSq,
    isEn,
    t,
    curIdx,
    pool,
    history,
    ideaSetIds,
    showSetBumped,
    statusNotice,
    context,
    homeProp,
    ctx,
    deps,
    getDeckCtrl,
    onApplyUndo,
    onStatusChange,
    onSelectContext,
    onToggleHomeProp
  } = opts;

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
      getDeckCtrl()?.cancelPendingThrow();
      AudioFX.softDismiss();
      Haptics.tick();
      if (last.didAddToSet) deps.onRemoveIdeaSetPose?.(last.poseId);
      const foundIdx = pool.findIndex((it) => it.pose.id === last.poseId);
      onApplyUndo(
        foundIdx >= 0 ? foundIdx : 0,
        last.direction === "right" ? "from-right" : "from-left"
      );
    }
  });

  const saveBar = buildSurpriseSaveBar({
    count: ideaSetIds.length,
    isEn,
    setBumped: showSetBumped,
    noticeText: statusNotice,
    onShootSet: () => {
      onStatusChange("", "");
      getDeckCtrl()?.flushPendingThrow?.();
      const freshIds = deps.getState().ideaSetIds ?? [];
      const res = deps.onShootIdeaSet?.(freshIds);
      if (res && !res.ok) {
        onStatusChange(
          res.error || t("Не удалось запустить твою подборку.", "Could not start your set."),
          ""
        );
      }
    },
    onSaveSet: () => {
      onStatusChange("", "");
      getDeckCtrl()?.flushPendingThrow?.();
      const freshIds = deps.getState().ideaSetIds ?? [];
      const res = deps.onSaveIdeaSet?.(freshIds);
      if (res && !res.ok) {
        onStatusChange(
          res.error || t("Не удалось сохранить подборку.", "Could not save your set."),
          ""
        );
        return;
      }
      onStatusChange("", t("Сохранено в «Мои подборки»", "Saved to My Packs"));
    }
  });

  const filters = buildSurpriseFilters({
    context,
    homeProp,
    isEn,
    onSelectContext,
    onToggleHomeProp
  });

  return { head, saveBar, filters };
}

/**
 * Собирает нижние кнопки действий карточки «Подкинь идею» (пропуск, в набор, снять сейчас).
 * @param {{
 *   isEn: boolean,
 *   t: (ru: string, en: string) => string,
 *   inSet: boolean,
 *   pose: import("../core/types.js").PoseReference,
 *   errBox: HTMLElement,
 *   ctx: import("./bottomSheetViews.js").SheetRenderContext,
 *   deps: import("./ideasSheetViews.js").IdeasSheetDeps,
 *   getDeckCtrl: () => ReturnType<typeof import("./ideasSurpriseDeck.js").createSurpriseDeckController> | null
 * }} opts
 */
export function buildSurpriseSheetActions(opts) {
  const { isEn, t, inSet, pose, errBox, ctx, deps, getDeckCtrl } = opts;
  return buildSurpriseActions({
    isEn,
    inSet,
    onReroll: () => getDeckCtrl()?.triggerSwipeLeft(),
    onAdd: () => getDeckCtrl()?.triggerSwipeRight(),
    onShoot: () => {
      errBox.hidden = true;
      const res = deps.onShootSinglePose?.(pose);
      if (res && !res.ok) {
        errBox.textContent =
          res.error || t("Не удалось открыть камеру.", "Could not open the camera.");
        errBox.hidden = false;
      } else if (!deps.onShootSinglePose) {
        AudioFX.poseSelect(true);
        Haptics.tap();
        ctx.close(false);
        deps.onSetActiveReference?.(pose);
      }
    }
  });
}
