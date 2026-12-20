/** DOM-free логика Guided Pose Playlists (`[3.1]`): автопереход, финал и снимок UI-капсулы. */
import { findPoseById } from "./poseCatalogLogic.js";
import { supportsSpotAnchor } from "./spotAnchorLogic.js";

/**
 * @typedef {"idle" | "active" | "advancing" | "completed"} PlaylistPhase
 *
 * @typedef {
 *   | { action: "advance", nextIndex: number, nextPoseId: string }
 *   | { action: "complete" }
 *   | { action: "none" }
 * } PlaylistPostShotAction
 *
 * @typedef {Object} PlaylistUiSnapshotInput
 * @property {readonly string[]} poseQueue
 * @property {number} poseQueueIndex
 * @property {readonly import("./types.js").PoseReference[]} [poses]
 * @property {readonly import("./ideasTypes.js").UserPack[]} [myPacks]
 * @property {PlaylistPhase} [phase]
 * @property {import("./types.js").PoseReference | null} [activeRef]
 *
 * @typedef {Object} PlaylistUiSnapshot
 * @property {boolean} active
 * @property {PlaylistPhase} phase
 * @property {number} index
 * @property {number} stepNumber
 * @property {number} total
 * @property {string} countText
 * @property {string} poseName
 * @property {string} labelText
 * @property {string} nextPoseName
 * @property {string} bannerText
 * @property {boolean} canPrev
 * @property {boolean} canNext
 * @property {boolean} supportsSpotAnchor
 */

export const PLAYLIST_AUTO_ADVANCE_MS = 1400;
export const PLAYLIST_COMPLETE_TEXT = "Вся подборка готова";

/**
 * Определяет действие плейлиста после удачного снимка или серии (`[3.1]`).
 * @param {readonly string[] | null | undefined} poseQueue
 * @param {number} poseQueueIndex
 * @returns {PlaylistPostShotAction}
 */
export function resolvePlaylistPostShotAction(poseQueue, poseQueueIndex) {
  if (!Array.isArray(poseQueue) || poseQueue.length < 2) {
    return { action: "none" };
  }
  const safeIdx = Number.isFinite(poseQueueIndex)
    ? Math.max(0, Math.min(poseQueue.length - 1, Math.trunc(poseQueueIndex)))
    : 0;
  const nextIndex = safeIdx + 1;
  if (nextIndex < poseQueue.length) {
    return {
      action: "advance",
      nextIndex,
      nextPoseId: poseQueue[nextIndex]
    };
  }
  return { action: "complete" };
}

/**
 * Формирует детерминированный снимок UI-состояния капсулы плейлиста (`2 из 5 Опора на стену`, без срединной точки).
 * @param {PlaylistUiSnapshotInput} input
 * @returns {PlaylistUiSnapshot}
 */
export function buildPlaylistUiSnapshot(input) {
  const queue = Array.isArray(input?.poseQueue) ? input.poseQueue : [];
  const total = queue.length;
  const active = total >= 2;
  if (!active) {
    return {
      active: false,
      phase: "idle",
      index: 0,
      stepNumber: 0,
      total: 0,
      countText: "",
      poseName: "",
      labelText: "",
      nextPoseName: "",
      bannerText: "",
      canPrev: false,
      canNext: false,
      supportsSpotAnchor: false
    };
  }

  const index = Number.isFinite(input.poseQueueIndex)
    ? Math.max(0, Math.min(total - 1, Math.trunc(input.poseQueueIndex)))
    : 0;
  const stepNumber = index + 1;
  const sources = {
    poses: input.poses,
    myPacks: input.myPacks
  };

  const currentId = queue[index];
  const currentPose =
    (input.activeRef && input.activeRef.id === currentId ? input.activeRef : null) ||
    findPoseById(currentId, sources) ||
    input.activeRef ||
    null;

  const nextId = index + 1 < total ? queue[index + 1] : null;
  const nextPose = nextId ? findPoseById(nextId, sources) : null;

  const poseName = typeof currentPose?.name === "string" ? currentPose.name.trim() : "";
  const nextPoseName = typeof nextPose?.name === "string" ? nextPose.name.trim() : "";
  const countText = `${stepNumber} из ${total}`;
  const labelText = poseName ? `${countText} ${poseName}` : countText;

  /** @type {PlaylistPhase} */
  const phase =
    input.phase === "advancing" || input.phase === "completed" || input.phase === "active"
      ? input.phase
      : "active";

  const bannerText =
    phase === "completed"
      ? PLAYLIST_COMPLETE_TEXT
      : phase === "advancing"
        ? nextPoseName
          ? `Дальше: ${nextPoseName}`
          : "Следующая поза"
        : "";

  return {
    active: true,
    phase,
    index,
    stepNumber,
    total,
    countText,
    poseName,
    labelText,
    nextPoseName,
    bannerText,
    canPrev: index > 0,
    canNext: index < total - 1,
    supportsSpotAnchor: phase !== "completed" && supportsSpotAnchor(currentPose)
  };
}
