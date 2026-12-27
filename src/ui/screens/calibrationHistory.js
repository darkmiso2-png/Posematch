import {
  createCalibrationSnapshot,
  popCalibrationHistory,
  pushCalibrationHistory
} from "../../core/calibrationLoupeLogic.js";
import { isDraftNoHumanBlocked } from "../../core/trackingModeLogic.js";

/**
 * Контроллер стека истории и сброса сессии редактирования Калибровки (`pre-extract` Wave 2).
 * @param {{
 *   undoBtn: HTMLButtonElement,
 *   getDraft: () => import("../../core/types.js").PoseReference | null,
 *   state: {
 *     isMirrored: boolean,
 *     isSwappedLr: boolean,
 *     showSwapHint: boolean,
 *     currentFraming: import("../../core/calibrationLoupeLogic.js").CalibrationFramingSelection,
 *     targetPitchDeg: number | null,
 *     historyStack: import("../../core/calibrationLoupeLogic.js").CalibrationHistoryEntry[],
 *     unclumpedJointIndices: number[],
 *     unclumpPillVisible: boolean
 *   }
 * }} deps
 */
export function createCalibrationHistory(deps) {
  const { undoBtn, getDraft, state: s } = deps;

  function syncUndoButton() {
    const blocked = isDraftNoHumanBlocked(getDraft());
    undoBtn.disabled = blocked || s.historyStack.length === 0;
  }

  function dismissUnclump() {
    s.unclumpPillVisible = false;
    s.unclumpedJointIndices = [];
  }

  /** @param {import("../../core/types.js").PoseReference} draft */
  function makeSnapshot(draft) {
    return createCalibrationSnapshot(
      draft.landmarks,
      s.isMirrored,
      s.isSwappedLr,
      s.targetPitchDeg,
      s.currentFraming
    );
  }

  /** @param {import("../../core/types.js").PoseReference} draft */
  function pushHistory(draft) {
    s.historyStack = pushCalibrationHistory(s.historyStack, makeSnapshot(draft));
    syncUndoButton();
  }

  /** @param {import("../../core/calibrationLoupeLogic.js").CalibrationHistoryEntry} entry */
  function commitHistorySnapshot(entry) {
    s.historyStack = pushCalibrationHistory(s.historyStack, entry);
    syncUndoButton();
  }

  function popHistory() {
    const popped = popCalibrationHistory(s.historyStack);
    s.historyStack = popped.stack;
    return popped.entry;
  }

  function resetEditorSession() {
    s.isMirrored = false;
    s.isSwappedLr = false;
    s.showSwapHint = false;
    dismissUnclump();
    s.historyStack = [];
    syncUndoButton();
  }

  return {
    syncUndoButton,
    dismissUnclump,
    makeSnapshot,
    pushHistory,
    commitHistorySnapshot,
    popHistory,
    resetEditorSession
  };
}
