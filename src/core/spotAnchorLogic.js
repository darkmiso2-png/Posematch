/** DOM-free геометрия, видимость и трекер дрейфа метки «Стой здесь» (`[AI-24]` Spot Anchor). */
import { JOINT_VISIBILITY_THRESHOLD } from "./constants.js";
import { resolvePoseFraming } from "./poseCatalogLogic.js";
import { resolvePoseTrackingMode } from "./trackingModeLogic.js";
import { PLAYLIST_HINT_DICTIONARY } from "./voiceHintsCatalog.js";

/**
 * @typedef {{ x: number, y: number }} SpotAnchorPos
 * @typedef {{ x: number, y: number, detected: boolean }} AnkleMidpointResult
 * @typedef {{ enterRadius?: number, exitRadius?: number, enterFrames?: number, exitFrames?: number }} SpotAnchorDriftOptions
 * @typedef {{
 *   anchorPos: SpotAnchorPos | null | undefined,
 *   userLandmarks: readonly import("./types.js").JointPoint[] | null | undefined,
 *   mirrorCamera?: boolean,
 *   active?: boolean,
 *   dragging?: boolean
 * }} SpotAnchorDriftInput
 * @typedef {{
 *   drifted: boolean,
 *   distance: number,
 *   anklesVisible: boolean,
 *   tagText: string,
 *   hintId: "spot_return_anchor" | null,
 *   hint: string
 * }} SpotAnchorDriftState
 */

export const SPOT_ANCHOR_MIN_X = 0.08;
export const SPOT_ANCHOR_MAX_X = 0.92;
export const SPOT_ANCHOR_MIN_Y = 0.22;
export const SPOT_ANCHOR_MAX_Y = 0.84;
export const SPOT_DRIFT_ENTER_RADIUS = 0.14;
export const SPOT_DRIFT_EXIT_RADIUS = 0.1;
export const SPOT_DRIFT_ENTER_FRAMES = 3;
export const SPOT_DRIFT_EXIT_FRAMES = 2;
export const SPOT_TAG_DEFAULT = "Стой здесь";
export const SPOT_TAG_DRAGGING = "Перетяни, где стоять";
export const SPOT_TAG_DRIFTED = "Вернись сюда";

/** @type {Readonly<SpotAnchorPos>} */
export const DEFAULT_SPOT_ANCHOR_POS = Object.freeze({ x: 0.5, y: 0.72 });

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Метка «Стой здесь» доступна строго для ростовых не-портретных поз (`framing === "full"`).
 * @param {Pick<import("./types.js").PoseReference, "framing" | "category" | "trackingMode"> | null | undefined} pose
 * @returns {boolean}
 */
export function supportsSpotAnchor(pose) {
  return Boolean(
    pose && resolvePoseFraming(pose) === "full" && resolvePoseTrackingMode(pose) !== "face"
  );
}

/**
 * Зажимает нормализованную позицию метки на полу в безопасной зоне `[0.08..0.92] × [0.22..0.84]`.
 * @param {{ x?: unknown, y?: unknown } | null | undefined} pos
 * @returns {SpotAnchorPos}
 */
export function clampSpotAnchorPos(pos) {
  const x = typeof pos?.x === "number" && Number.isFinite(pos.x) ? pos.x : null;
  const y = typeof pos?.y === "number" && Number.isFinite(pos.y) ? pos.y : null;
  return {
    x: x === null ? DEFAULT_SPOT_ANCHOR_POS.x : clamp(x, SPOT_ANCHOR_MIN_X, SPOT_ANCHOR_MAX_X),
    y: y === null ? DEFAULT_SPOT_ANCHOR_POS.y : clamp(y, SPOT_ANCHOR_MIN_Y, SPOT_ANCHOR_MAX_Y)
  };
}

/** @param {import("./types.js").JointPoint | null | undefined} pt */
function isVisibleAnkle(pt) {
  if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
  const vis =
    typeof pt.visibility === "number" && Number.isFinite(pt.visibility) ? pt.visibility : 1;
  return vis >= JOINT_VISIBILITY_THRESHOLD;
}

/**
 * Середина между щиколотками `27` и `28` (single-ankle fallback и дефолт `{0.5, 0.72}`), с учётом зеркала X.
 * @param {readonly import("./types.js").JointPoint[] | null | undefined} userLandmarks
 * @param {boolean} [mirrorCamera]
 * @returns {AnkleMidpointResult}
 */
export function computeAnkleMidpoint(userLandmarks, mirrorCamera = false) {
  if (!Array.isArray(userLandmarks) || userLandmarks.length <= 27) {
    return { ...DEFAULT_SPOT_ANCHOR_POS, detected: false };
  }
  const left = userLandmarks[27];
  const right = userLandmarks[28];
  const hasLeft = isVisibleAnkle(left);
  const hasRight = isVisibleAnkle(right);
  if (!hasLeft && !hasRight) return { ...DEFAULT_SPOT_ANCHOR_POS, detected: false };
  const rawX = hasLeft && hasRight ? (left.x + right.x) * 0.5 : hasLeft ? left.x : right.x;
  const rawY = hasLeft && hasRight ? (left.y + right.y) * 0.5 : hasLeft ? left.y : right.y;
  const clamped = clampSpotAnchorPos({ x: mirrorCamera ? 1 - rawX : rawX, y: rawY });
  return { x: clamped.x, y: clamped.y, detected: true };
}

/**
 * Трекер смещения модели от закреплённой отметки с гистерезисом (`enter: 0.14` × 3, `exit: 0.10` × 2).
 * @param {SpotAnchorDriftOptions} [options]
 */
export function createSpotAnchorDriftTracker(options = {}) {
  const enterRadius = Number.isFinite(options.enterRadius)
    ? Math.max(0.02, Number(options.enterRadius))
    : SPOT_DRIFT_ENTER_RADIUS;
  const exitRadius = Number.isFinite(options.exitRadius)
    ? Math.max(0.01, Math.min(enterRadius, Number(options.exitRadius)))
    : SPOT_DRIFT_EXIT_RADIUS;
  const enterFrames = Math.max(1, Math.trunc(options.enterFrames ?? SPOT_DRIFT_ENTER_FRAMES));
  const exitFrames = Math.max(1, Math.trunc(options.exitFrames ?? SPOT_DRIFT_EXIT_FRAMES));

  let [drifted, enterStreak, exitStreak] = [false, 0, 0];
  const reset = () => {
    [drifted, enterStreak, exitStreak] = [false, 0, 0];
  };

  /** @param {SpotAnchorDriftInput} input @returns {SpotAnchorDriftState} */
  function update(input) {
    const dragging = Boolean(input?.dragging);
    const suppressed = (tagText) => ({
      drifted: false,
      distance: 0,
      anklesVisible: false,
      tagText,
      hintId: /** @type {null} */ (null),
      hint: ""
    });
    if (!input?.active || !input?.anchorPos || dragging) {
      reset();
      return suppressed(dragging ? SPOT_TAG_DRAGGING : SPOT_TAG_DEFAULT);
    }
    const ankles = computeAnkleMidpoint(input.userLandmarks, Boolean(input.mirrorCamera));
    if (!ankles.detected) {
      reset();
      return suppressed(SPOT_TAG_DEFAULT);
    }
    const anchor = clampSpotAnchorPos(input.anchorPos);
    const distance = Math.hypot(ankles.x - anchor.x, ankles.y - anchor.y);
    if (!drifted) {
      enterStreak = distance >= enterRadius ? enterStreak + 1 : 0;
      if (enterStreak >= enterFrames) [drifted, enterStreak, exitStreak] = [true, 0, 0];
    } else {
      exitStreak = distance <= exitRadius ? exitStreak + 1 : 0;
      if (exitStreak >= exitFrames) [drifted, enterStreak, exitStreak] = [false, 0, 0];
    }
    return {
      drifted,
      distance,
      anklesVisible: true,
      tagText: drifted ? SPOT_TAG_DRIFTED : SPOT_TAG_DEFAULT,
      hintId: drifted ? "spot_return_anchor" : null,
      hint: drifted ? PLAYLIST_HINT_DICTIONARY.spot_return_anchor : ""
    };
  }

  return { update, reset, isDrifted: () => drifted };
}
