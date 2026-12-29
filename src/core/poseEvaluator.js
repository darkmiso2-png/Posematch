import { BONE_CONNECTIONS } from "./constants.js";
import { normalizeUiLang, t } from "./i18n.js";
import {
  isAlmostMatch,
  isHintAllowedForMask,
  POSE_HINT_DICTIONARY,
  selectTopPriorityHint
} from "./poseHints.js";
import { clamp, isJointActive, midpoint, wrapAngle } from "./poseMath.js";
import { computeVisibilityMask } from "./visibilityMasking.js";
import { resolveVoiceHintText } from "./voiceHintsCatalog.js";

/**
 * Подбор ID подсказки для рук (на «ты» из словаря 24 подсказок).
 * @param {"left" | "right"} sideLabel
 * @param {"upper" | "forearm"} segType
 * @param {number} uy
 * @param {number} ry
 * @returns {import("./types.js").PoseHintId}
 */
function resolveArmHintId(sideLabel, segType, uy, ry) {
  if (ry < uy - 0.18) return sideLabel === "left" ? "left_arm_up" : "right_arm_up";
  if (ry > uy + 0.18) return sideLabel === "left" ? "left_arm_down" : "right_arm_down";
  if (segType === "forearm") {
    return sideLabel === "left" ? "bend_left_arm" : "bend_right_arm";
  }
  return sideLabel === "left" ? "straight_left_arm" : "straight_right_arm";
}

/**
 * Подбор ID подсказки для сегмента скелета.
 * @param {string} id
 * @param {number} ux
 * @param {number} uy
 * @param {number} rx
 * @param {number} ry
 * @param {import("./types.js").SegmentGroup} group
 * @returns {import("./types.js").PoseHintId}
 */
function resolveBoneHintId(id, ux, uy, rx, ry, group) {
  if (id === "shoulder_line") return "level_shoulders";
  if (id === "left_upper_arm") return resolveArmHintId("left", "upper", uy, ry);
  if (id === "right_upper_arm") return resolveArmHintId("right", "upper", uy, ry);
  if (id === "left_forearm") return resolveArmHintId("left", "forearm", uy, ry);
  if (id === "right_forearm") return resolveArmHintId("right", "forearm", uy, ry);
  if (group === "torso") {
    if (rx < ux - 0.08) return "turn_left";
    if (rx > ux + 0.08) return "turn_right";
    return "level_shoulders";
  }
  if (id === "left_thigh" || id === "left_shin") return "bend_left_leg";
  if (id === "right_thigh" || id === "right_shin") return "bend_right_leg";
  return Math.abs(ux) < Math.abs(rx) ? "legs_wider" : "legs_narrower";
}

/**
 * Проверка кадрирования (Priority 1) при низком совпадении (< 45%).
 * @param {import("./types.js").JointPoint[]} userLms
 * @returns {import("./types.js").PoseHintId | null}
 */
function resolveFramingHintId(userLms) {
  const shL = userLms[11];
  const shR = userLms[12];
  if (!isJointActive(shL) || !isJointActive(shR)) return "step_back";
  const centerX = (shL.x + shR.x) * 0.5;
  if (centerX < 0.25) return "move_right";
  if (centerX > 0.75) return "move_left";
  const span = Math.hypot(shR.x - shL.x, shR.y - shL.y);
  if (span > 0.55) return "step_back";
  if (span < 0.1) return "step_closer";
  return null;
}

/**
 * Сравнение позы пользователя и эталона по углам сегментов.
 * Возвращает процент совпадения, подсказку из словаря 24 подсказок на «ты» и янтарную зону.
 * @param {import("./types.js").JointPoint[]} userLms
 * @param {import("./types.js").JointPoint[]} refLms
 * @param {number} videoAspect
 * @param {number} refAspect
 * @param {import("./types.js").PoseFraming} [framing]
 * @param {number} [threshold]
 * @param {import("./engineTypes.js").VisibilityMask | null} [visibilityMask] - Маска видимости эталона (по умолчанию вычисляется из refLms)
 * @param {unknown} [lang]
 * @returns {import("./types.js").PoseEvaluation}
 */
export function evaluatePose(
  userLms,
  refLms,
  videoAspect,
  refAspect,
  framing = "full",
  threshold = 85,
  visibilityMask = null,
  lang = "RU"
) {
  const uiLang = normalizeUiLang(lang);
  /** @param {import("./types.js").PoseHintId} id */
  const hintText = (id) => resolveVoiceHintText(id, POSE_HINT_DICTIONARY[id].text, uiLang);
  const mask = visibilityMask || computeVisibilityMask(refLms, { framing });
  /** @type {Map<string, import("./types.js").SegmentResult>} */
  const segResults = new Map();
  /** @type {Record<import("./types.js").SegmentGroup, number[]>} */
  const buckets = { shoulders: [], elbows: [], torso: [], head: [], hips: [] };
  /** @type {import("./types.js").PoseHintId[]} */
  const hintCandidates = [];
  let activeSegments = 0;
  let weightedSum = 0;
  let weightSum = 0;

  /**
   * @param {string} id
   * @param {import("./types.js").SegmentGroup} group
   * @param {import("./types.js").JointPoint | null | undefined} rA
   * @param {import("./types.js").JointPoint | null | undefined} rB
   * @param {import("./types.js").JointPoint | null | undefined} uA
   * @param {import("./types.js").JointPoint | null | undefined} uB
   * @param {(ux: number, uy: number, rx: number, ry: number) => import("./types.js").PoseHintId} hintIdFn
   */
  function check(id, group, rA, rB, uA, uB, hintIdFn) {
    const weight = mask.segmentWeights[id] ?? 0;
    if (!mask.activeSegments.has(id) || weight <= 0 || !rA || !rB) return;
    activeSegments += 1;

    if (!isJointActive(uA) || !isJointActive(uB) || !uA || !uB) {
      const missingId = "step_back";
      const e = { id, group, score: 0, match: false, hint: hintText(missingId) };
      segResults.set(id, e);
      buckets[group].push(0);
      weightSum += weight;
      hintCandidates.push(missingId);
      return;
    }

    const rdx = (rB.x - rA.x) * refAspect;
    const rdy = rB.y - rA.y;
    const udx = (uB.x - uA.x) * videoAspect;
    const udy = uB.y - uA.y;
    const rLen = Math.hypot(rdx, rdy);
    const uLen = Math.hypot(udx, udy);
    if (!Number.isFinite(rLen) || !Number.isFinite(uLen) || rLen < 1e-4 || uLen < 1e-4) return;

    const diffDeg =
      (Math.abs(wrapAngle(Math.atan2(udy, udx) - Math.atan2(rdy, rdx))) * 180) / Math.PI;
    const score = clamp(100 * (1 - Math.max(0, diffDeg - 8) / 57), 0, 100);
    const match = score >= 75;
    const candidateId = match ? null : hintIdFn(udx / uLen, udy / uLen, rdx / rLen, rdy / rLen);
    const hint = candidateId ? hintText(candidateId) : "";
    const e = { id, group, score, match, hint };
    segResults.set(id, e);
    buckets[group].push(score);
    weightedSum += score * weight;
    weightSum += weight;
    if (candidateId) hintCandidates.push(candidateId);
  }

  const canEvaluate = mask.isValid && Array.isArray(refLms) && Array.isArray(userLms);
  for (const b of canEvaluate ? BONE_CONNECTIONS : []) {
    check(b.id, b.group, refLms[b.a], refLms[b.b], userLms[b.a], userLms[b.b], (ux, uy, rx, ry) =>
      resolveBoneHintId(b.id, ux, uy, rx, ry, b.group)
    );
  }

  if (
    canEvaluate &&
    mask.activeSegments.has("head_neck") &&
    refLms[11] &&
    refLms[12] &&
    refLms[0]
  ) {
    const rSh = midpoint(refLms[11], refLms[12]);
    const uSh =
      isJointActive(userLms[11]) && isJointActive(userLms[12])
        ? midpoint(userLms[11], userLms[12])
        : null;
    check("head_neck", "head", rSh, refLms[0], uSh, userLms[0], (ux, _uy, rx) =>
      rx < ux - 0.12 ? "tilt_head_right" : "tilt_head_left"
    );
  }

  if (canEvaluate && mask.activeSegments.has("torso_spine") && refLms[23] && refLms[24]) {
    const rSh = midpoint(refLms[11], refLms[12]);
    const rHip = midpoint(refLms[23], refLms[24]);
    const uSh =
      isJointActive(userLms[11]) && isJointActive(userLms[12])
        ? midpoint(userLms[11], userLms[12])
        : null;
    const uHip =
      isJointActive(userLms[23]) && isJointActive(userLms[24])
        ? midpoint(userLms[23], userLms[24])
        : null;
    check("torso_spine", "torso", rSh, rHip, uSh, uHip, (ux, _uy, rx) =>
      rx < ux - 0.08 ? "turn_left" : rx > ux + 0.08 ? "turn_right" : "level_shoulders"
    );
  }

  /** @type {Record<import("./types.js").SegmentGroup, number | null>} */
  const groupScores = { shoulders: null, elbows: null, torso: null, head: null, hips: null };
  for (const grp of /** @type {import("./types.js").SegmentGroup[]} */ (Object.keys(buckets))) {
    const arr = buckets[grp];
    if (arr.length > 0) {
      groupScores[grp] = Math.round(arr.reduce((s, v) => s + v, 0) / arr.length);
    }
  }

  if (activeSegments < 2 || weightSum <= 0 || !Number.isFinite(weightedSum)) {
    return {
      totalScore: 0,
      groupScores,
      segResults,
      worstHint: t("cam.minSegments", uiLang),
      hintId: "enter_frame",
      amberZone: null
    };
  }

  const totalScore = Math.round(clamp(weightedSum / weightSum, 0, 100));
  if (totalScore >= threshold) {
    const hold = POSE_HINT_DICTIONARY.hold;
    return {
      totalScore,
      groupScores,
      segResults,
      worstHint: hintText(hold.id),
      hintId: hold.id,
      amberZone: hold.amberZone
    };
  }

  if (isAlmostMatch(totalScore, threshold)) {
    const almost = POSE_HINT_DICTIONARY.almost;
    return {
      totalScore,
      groupScores,
      segResults,
      worstHint: hintText(almost.id),
      hintId: almost.id,
      amberZone: almost.amberZone
    };
  }

  if (totalScore < 45) {
    const framingId = resolveFramingHintId(userLms);
    if (framingId) hintCandidates.unshift(framingId);
  }

  const selected =
    selectTopPriorityHint(hintCandidates, mask.effectiveFraming, mask) ||
    (isHintAllowedForMask("level_shoulders", mask.effectiveFraming, mask)
      ? POSE_HINT_DICTIONARY.level_shoulders
      : POSE_HINT_DICTIONARY.almost);
  return {
    totalScore,
    groupScores,
    segResults,
    worstHint: hintText(selected.id),
    hintId: selected.id,
    amberZone: selected.amberZone
  };
}
