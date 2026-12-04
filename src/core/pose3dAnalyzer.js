import { JOINT_VISIBILITY_THRESHOLD, LR_SWAP_PAIRS, TOTAL_LANDMARKS } from "./constants.js";
import { clamp, cloneLandmarks, isJointActive } from "./poseMath.js";

const YAW_ENTER_DEG = 20;
const YAW_EXIT_DEG = 14;
const DEPTH_ENTER_M = 0.14;
const DEPTH_EXIT_M = 0.09;

/** @typedef {import("./types.js").JointPoint} JointPoint */
/** @typedef {import("./types.js").PoseHintId} PoseHintId */

/** @type {readonly [number, number, PoseHintId, PoseHintId][]} */
const LIMB_DEPTH_CHECKS = [
  [11, 13, "left_elbow_closer", "left_elbow_back"],
  [12, 14, "right_elbow_closer", "right_elbow_back"],
  [23, 25, "left_knee_closer", "left_knee_back"],
  [24, 26, "right_knee_closer", "right_knee_back"]
];

/** @param {number | undefined} v @param {number} fb @param {number} min */
const optInt = (v, fb, min) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.round(v)) : fb;

/** @param {JointPoint[] | null | undefined} w @param {JointPoint[] | null | undefined} u @param {number} i */
function isWorldPtActive(w, u, i) {
  if (!Array.isArray(w) || i < 0 || i >= w.length) return false;
  const pt = w[i];
  if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y) || !Number.isFinite(pt.z))
    return false;
  const vis = pt.visibility ?? 1;
  if (!Number.isFinite(vis) || vis < JOINT_VISIBILITY_THRESHOLD) return false;
  return !(Array.isArray(u) && u[i] && !isJointActive(u[i]));
}

/** @param {JointPoint[]} w @param {JointPoint[] | null} u @param {number} a @param {number} b */
const activePair = (w, u, a, b) => isWorldPtActive(w, u, a) && isWorldPtActive(w, u, b);

/** @param {JointPoint[]} uw @param {JointPoint[]} rw @param {JointPoint[]} u @param {number} a @param {number} b */
const activeBoth = (uw, rw, u, a, b) => activePair(uw, u, a, b) && activePair(rw, null, a, b);

/** @param {JointPoint[] | null | undefined} w @param {JointPoint[] | null} [u] @returns {JointPoint[] | null} */
function usableWorld(w, u = null) {
  if (!Array.isArray(w) || w.length < TOTAL_LANDMARKS) return null;
  let active = 0;
  for (let i = 0; i < TOTAL_LANDMARKS; i += 1) {
    const pt = w[i];
    if (!pt) continue;
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y) || !Number.isFinite(pt.z)) return null;
    if (isWorldPtActive(w, u, i)) active += 1;
  }
  return active >= 2 ? w : null;
}

/**
 * Отзеркаливает 3D worldLandmarks по оси X (`x -> -x`) с обменом левых и правых индексов.
 * @param {JointPoint[] | null | undefined} worldLandmarks
 * @returns {JointPoint[] | null}
 */
export function mirrorWorldLandmarks(worldLandmarks) {
  if (!Array.isArray(worldLandmarks) || worldLandmarks.length < TOTAL_LANDMARKS) return null;
  const copy = cloneLandmarks(worldLandmarks);
  for (const p of copy) p.x = Number.isFinite(p.x) ? -p.x : 0;
  for (const [a, b] of LR_SWAP_PAIRS) {
    const tmp = copy[a];
    copy[a] = copy[b];
    copy[b] = tmp;
  }
  return copy;
}

/** @param {JointPoint} a @param {JointPoint} b */
const dist3d = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, (b.z ?? 0) - (a.z ?? 0));

/** @param {JointPoint[]} w @param {JointPoint[] | null} u @param {boolean} allowNose */
function getHeadAnchor(w, u, allowNose) {
  const eL = isWorldPtActive(w, u, 7) ? w[7] : null;
  const eR = isWorldPtActive(w, u, 8) ? w[8] : null;
  if (eL && eR)
    return { y: (eL.y + eR.y) * 0.5, z: ((eL.z ?? 0) + (eR.z ?? 0)) * 0.5, nose: false };
  const ear = eL || eR;
  if (ear) return { y: ear.y, z: ear.z ?? 0, nose: false };
  if (allowNose && isWorldPtActive(w, u, 0)) return { y: w[0].y, z: w[0].z ?? 0, nose: true };
  return null;
}

/** @param {JointPoint[]} w @param {number} a @param {number} b @param {number} minW @param {number} maxW */
function pairYawDeg(w, a, b, minW, maxW) {
  const span = clamp(dist3d(w[a], w[b]), minW, maxW);
  return (Math.asin(clamp(((w[a].z ?? 0) - (w[b].z ?? 0)) / span, -1, 1)) * 180) / Math.PI;
}

/** @param {JointPoint[]} u @param {JointPoint[] | null} uw @param {boolean} mirrored */
function computeBackViewScore(u, uw, mirrored) {
  const xSign = mirrored ? -1 : 1;
  let num = 0;
  let den = 0;

  if (isJointActive(u[11]) && isJointActive(u[12])) {
    const shDx = (u[11].x - u[12].x) * xSign;
    const shSpan = Math.hypot(u[11].x - u[12].x, u[11].y - u[12].y);
    if (Math.abs(shDx) >= 0.035 && shSpan >= 0.04) {
      let s2d = clamp(-shDx / Math.max(0.08, shSpan), -1, 1);
      if (isJointActive(u[23]) && isJointActive(u[24])) {
        const hipDx = (u[23].x - u[24].x) * xSign;
        if (Math.abs(hipDx) >= 0.025) s2d = s2d * 0.7 + clamp(-hipDx / 0.12, -1, 1) * 0.3;
      }
      const shVis = Math.min(u[11].visibility ?? 1, u[12].visibility ?? 1);
      const faceVis = [0, 2, 5, 9, 10].reduce((s, i) => s + (u[i]?.visibility ?? 1), 0) / 5;
      if (shVis >= 0.7 && faceVis < 0.35 && shDx < 0) s2d = clamp(s2d + 0.25, -1, 1);
      num += s2d * 0.4;
      den += 0.4;
    }
  }

  if (uw && activePair(uw, u, 11, 12)) {
    const wShDx = (uw[11].x - uw[12].x) * xSign;
    if (Math.abs(wShDx) >= 0.08) {
      num += clamp(-wShDx / 0.28, -1, 1) * 0.3;
      den += 0.3;
    }
    const nose = uw[0];
    if (nose && Number.isFinite(nose.z)) {
      const ears = getHeadAnchor(uw, u, false);
      const refZ = ears ? ears.z : ((uw[11].z ?? 0) + (uw[12].z ?? 0)) * 0.5;
      const zDiff = (nose.z ?? 0) - refZ;
      if (Math.abs(zDiff) >= 0.015) {
        num += clamp(zDiff / (ears ? 0.08 : 0.12), -1, 1) * 0.3;
        den += 0.3;
      }
    }
  }
  return den > 0 ? clamp(num / den, -1, 1) : null;
}

/** @param {JointPoint[]} uw @param {JointPoint[]} rw @param {JointPoint[]} u @param {boolean} isBack @param {PoseHintId | null} activeHint @returns {{ hintId: PoseHintId | null, yawDiffDeg: number }} */
function analyzeShoulderYaw(uw, rw, u, isBack, activeHint) {
  if (!activeBoth(uw, rw, u, 11, 12)) return { hintId: null, yawDiffDeg: 0 };
  let yawDiff = pairYawDeg(uw, 11, 12, 0.22, 0.55) - pairYawDeg(rw, 11, 12, 0.22, 0.55);
  if (activeBoth(uw, rw, u, 23, 24)) {
    yawDiff =
      yawDiff * 0.75 +
      (pairYawDeg(uw, 23, 24, 0.16, 0.45) - pairYawDeg(rw, 23, 24, 0.16, 0.45)) * 0.25;
  }
  const thr = activeHint?.includes("_shoulder_") ? YAW_EXIT_DEG : YAW_ENTER_DEG;
  if (Math.abs(yawDiff) < thr) return { hintId: null, yawDiffDeg: Math.round(yawDiff) };
  const refZDiff = (rw[11].z ?? 0) - (rw[12].z ?? 0);
  const hintId =
    yawDiff > 0
      ? isBack || refZDiff < -0.05
        ? "left_shoulder_closer"
        : "right_shoulder_back"
      : isBack || refZDiff > 0.05
        ? "right_shoulder_closer"
        : "left_shoulder_back";
  return { hintId, yawDiffDeg: Math.round(yawDiff) };
}

/** @param {JointPoint[]} uw @param {JointPoint[] | null} rw @param {JointPoint[]} u @param {boolean} isBack @param {boolean} prevSlouch */
function detectSlouch(uw, rw, u, isBack, prevSlouch) {
  if (!activePair(uw, u, 11, 12)) return false;
  const head = getHeadAnchor(uw, u, !isBack);
  if (!head) return false;
  const shY = (uw[11].y + uw[12].y) * 0.5;
  const shZ = ((uw[11].z ?? 0) + (uw[12].z ?? 0)) * 0.5;
  const shW = clamp(dist3d(uw[11], uw[12]), 0.22, 0.55);
  const facingSign = isBack ? 1 : -1;
  const uFwd = (head.z - shZ) * facingSign - (head.nose ? 0.08 : 0);
  const neckRatio = (shY - head.y) / shW;

  if (rw && activePair(rw, null, 11, 12)) {
    const rHead = getHeadAnchor(rw, null, false);
    if (rHead) {
      const rFwd = (rHead.z - ((rw[11].z ?? 0) + (rw[12].z ?? 0)) * 0.5) * facingSign;
      return prevSlouch ? uFwd > rFwd + 0.05 && uFwd > 0.07 : uFwd > rFwd + 0.08 && uFwd > 0.1;
    }
  }
  return prevSlouch
    ? uFwd >= 0.07 || (uFwd >= 0.05 && neckRatio < 0.21)
    : uFwd >= 0.11 || (uFwd >= 0.075 && neckRatio < 0.24);
}

/** @param {JointPoint[]} uw @param {JointPoint[]} rw @param {JointPoint[]} u @param {import("./types.js").PoseFraming} framing @param {PoseHintId | null} activeHint @returns {{ hintId: PoseHintId | null, maxErrM: number }} */
function analyzeLimbDepth(uw, rw, u, framing, activeHint) {
  const limit = framing === "closeup" ? 0 : framing === "full" ? 4 : 2;
  let bestErr = 0;
  /** @type {PoseHintId | null} */
  let bestHint = null;
  for (let i = 0; i < limit; i += 1) {
    const [b, l, closerId, backId] = LIMB_DEPTH_CHECKS[i];
    if (!activeBoth(uw, rw, u, b, l)) continue;
    const err = (uw[l].z ?? 0) - (uw[b].z ?? 0) - ((rw[l].z ?? 0) - (rw[b].z ?? 0));
    const thr = activeHint === closerId || activeHint === backId ? DEPTH_EXIT_M : DEPTH_ENTER_M;
    if (Math.abs(err) >= thr && Math.abs(err) > Math.abs(bestErr)) {
      bestErr = err;
      bestHint = err > 0 ? closerId : backId;
    }
  }
  return { hintId: bestHint, maxErrM: Math.abs(bestErr) };
}

/** @param {boolean} isBackView @param {boolean} hasWorldData @param {boolean} hasRefWorldData @param {PoseHintId | null} hintId @param {number} shoulderYawDiffDeg @param {boolean} slouchDetected @param {number} scorePenalty @returns {import("./types.js").Pose3dAnalysisResult} */
const mkRes = (
  isBackView,
  hasWorldData,
  hasRefWorldData,
  hintId,
  shoulderYawDiffDeg,
  slouchDetected,
  scorePenalty
) => ({
  isBackView,
  hasWorldData,
  hasRefWorldData,
  hintId,
  shoulderYawDiffDeg,
  slouchDetected,
  scorePenalty
});

/** @param {JointPoint | null | undefined} p */
const valid2dPt = (p) => !p || (Number.isFinite(p.x) && Number.isFinite(p.y));

const initHysteresisState = () => ({
  isBackView: false,
  bvStreak: 0,
  /** @type {PoseHintId | null} */
  activeHint: null,
  /** @type {PoseHintId | null} */
  pendingHint: null,
  pendingStreak: 0,
  clearStreak: 0,
  slouchDetected: false,
  slouchStreak: 0,
  lastAt: 0
});

/**
 * Создаёт чистый DOM-free анализатор 3D-позы (`poseWorldLandmarks`) и `Back-View` с гистерезисом.
 * @param {import("./types.js").Pose3dAnalyzerOptions} [options]
 */
export function createPose3dAnalyzer(options = {}) {
  const bvEnter = optInt(options.backViewEnterFrames, 4, 1);
  const bvExit = optInt(options.backViewExitFrames, 4, 1);
  const hintEnter = optInt(options.hintEnterFrames, 3, 1);
  const hintExit = optInt(options.hintExitFrames, 3, 1);
  const maxGapMs =
    typeof options.maxTemporalGapMs === "number" && Number.isFinite(options.maxTemporalGapMs)
      ? Math.max(0, options.maxTemporalGapMs)
      : 600;

  let st = initHysteresisState();
  let lastRefId = "";
  const reset = () => {
    st = initHysteresisState();
  };

  /** @param {PoseHintId | null} rawHint */
  function stepHint(rawHint) {
    if (rawHint === st.activeHint) {
      st.pendingHint = null;
      st.pendingStreak = 0;
      st.clearStreak = 0;
      return st.activeHint;
    }
    if (rawHint === null) {
      st.pendingHint = null;
      st.pendingStreak = 0;
      if (++st.clearStreak >= hintExit) {
        st.activeHint = null;
        st.clearStreak = 0;
      }
      return st.activeHint;
    }
    st.clearStreak = 0;
    st.pendingStreak = rawHint === st.pendingHint ? st.pendingStreak + 1 : 1;
    st.pendingHint = rawHint;
    if (st.pendingStreak >= hintEnter) {
      st.activeHint = rawHint;
      st.pendingHint = null;
      st.pendingStreak = 0;
    }
    return st.activeHint;
  }

  /** @param {import("./types.js").Pose3dAnalyzeInput} input @returns {import("./types.js").Pose3dAnalysisResult} */
  function analyze(input) {
    const refId = input?.refId ?? "";
    if (input?.refId !== undefined && refId !== lastRefId) {
      reset();
      lastRefId = refId;
    }
    const now = input?.now;
    if (typeof now === "number" && Number.isFinite(now)) {
      if (st.lastAt > 0 && (now < st.lastAt || now - st.lastAt > maxGapMs)) reset();
      st.lastAt = now;
    }
    const u = input?.userLandmarks;
    if (!Array.isArray(u) || u.length < TOTAL_LANDMARKS || !valid2dPt(u[11]) || !valid2dPt(u[12])) {
      return mkRes(st.isBackView, false, false, null, 0, false, 0);
    }

    const uw = usableWorld(input?.userWorldLandmarks, u);
    const rawRw = usableWorld(input?.refWorldLandmarks, null);
    const rw = rawRw ? (input?.effectiveMirrorRef ? mirrorWorldLandmarks(rawRw) : rawRw) : null;
    const bvScore = computeBackViewScore(u, uw, Boolean(input?.landmarksMirrored));
    const bvWant = bvScore !== null && (st.isBackView ? bvScore <= -0.25 : bvScore >= 0.45);
    if (!bvWant) st.bvStreak = 0;
    else if (++st.bvStreak >= (st.isBackView ? bvExit : bvEnter)) {
      st.isBackView = !st.isBackView;
      st.bvStreak = 0;
    }
    if (!uw) {
      stepHint(null);
      st.slouchDetected = false;
      st.slouchStreak = 0;
      return mkRes(st.isBackView, false, Boolean(rw), null, 0, false, 0);
    }
    const framing = input?.framing || "full";
    const yaw = rw
      ? analyzeShoulderYaw(uw, rw, u, st.isBackView, st.activeHint)
      : { hintId: null, yawDiffDeg: 0 };
    const rawSlouch = detectSlouch(uw, rw, u, st.isBackView, st.slouchDetected);
    if (rawSlouch === st.slouchDetected) st.slouchStreak = 0;
    else if (++st.slouchStreak >= (rawSlouch ? hintEnter : hintExit)) {
      st.slouchDetected = rawSlouch;
      st.slouchStreak = 0;
    }
    const limb = rw
      ? analyzeLimbDepth(uw, rw, u, framing, st.activeHint)
      : { hintId: null, maxErrM: 0 };
    const hint = stepHint(yaw.hintId || (rawSlouch ? "straighten_posture" : null) || limb.hintId);
    const pen =
      rw && hint
        ? Math.abs(yaw.yawDiffDeg) >= 22
          ? clamp(Math.round((Math.abs(yaw.yawDiffDeg) - 18) * 0.4), 6, 10)
          : limb.maxErrM >= 0.16
            ? 6
            : 0
        : 0;
    return mkRes(st.isBackView, true, Boolean(rw), hint, yaw.yawDiffDeg, st.slouchDetected, pen);
  }

  return { analyze, reset };
}
