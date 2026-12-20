import { LR_SWAP_PAIRS } from "./constants.js";
import { evaluatePose } from "./poseEvaluator.js";
import { clamp, isJointActive, midpoint } from "./poseMath.js";

export const BREAKDOWN_HIDE_SCORE_THRESHOLD = 96;
export const MAX_BREAKDOWN_REASONS = 3;

/** @typedef {import("./runtimeTypes.js").ShotBreakdownReasonId} ReasonId */
/** @typedef {import("./runtimeTypes.js").ShotBreakdownCategory} ReasonCategory */
/** @typedef {readonly [ReasonId, ReasonCategory, number | null, number]} RawCand */

/** @type {readonly (readonly [ReasonId, string, string])[]} */
const REASON_ENTRIES = [
  ["left_shoulder_high", "Опусти левое плечо чуть ниже", "Lower left shoulder a touch"],
  ["left_shoulder_low", "Приподними левое плечо чуть выше", "Lift left shoulder a touch"],
  ["right_shoulder_high", "Опусти правое плечо чуть ниже", "Lower right shoulder a touch"],
  ["right_shoulder_low", "Приподними правое плечо чуть выше", "Lift right shoulder a touch"],
  ["left_arm_higher", "Опусти левую руку чуть ниже", "Lower left arm a little"],
  ["left_arm_lower", "Приподними левую руку чуть выше", "Raise left arm a little"],
  ["right_arm_higher", "Опусти правую руку чуть ниже", "Lower right arm a little"],
  ["right_arm_lower", "Приподними правую руку чуть выше", "Raise right arm a little"],
  ["left_elbow_bent", "Разогни левый локоть свободнее", "Relax left elbow a bit"],
  ["left_elbow_straight", "Согни левый локоть мягче", "Bend left elbow softly"],
  ["right_elbow_bent", "Разогни правый локоть свободнее", "Relax right elbow a bit"],
  ["right_elbow_straight", "Согни правый локоть мягче", "Bend right elbow softly"],
  ["torso_turned", "Разверни корпус ближе к эталону", "Turn torso closer to pose"],
  ["torso_leaning", "Выровняй наклон корпуса по эталону", "Align torso lean to pose"],
  ["posture_slouched", "Расправь плечи и вытяни спину", "Open shoulders and lengthen back"],
  ["head_tilted_left", "Наклони голову чуть правее", "Tilt head slightly right"],
  ["head_tilted_right", "Наклони голову чуть левее", "Tilt head slightly left"],
  ["left_leg_wider", "Поставь левую ногу ближе к центру", "Bring left leg closer"],
  ["right_leg_wider", "Поставь правую ногу ближе к центру", "Bring right leg closer"],
  ["left_knee_angle", "Смягчи угол левого колена", "Adjust left knee angle"],
  ["right_knee_angle", "Смягчи угол правого колена", "Adjust right knee angle"],
  ["legs_narrower", "Поставь ноги чуть шире", "Step feet slightly wider"],
  ["camera_pitch_high", "Опусти телефон чуть ниже по ракурсу", "Tilt camera slightly lower"],
  ["camera_pitch_low", "Приподними телефон чуть выше", "Tilt camera slightly higher"],
  ["face_yaw_left", "Поверни лицо чуть правее", "Turn face slightly right"],
  ["face_yaw_right", "Поверни лицо чуть левее", "Turn face slightly left"],
  ["face_pitch_up", "Опусти подбородок на пару градусов", "Lower chin a couple degrees"],
  ["face_pitch_down", "Приподними подбородок чуть выше", "Lift chin a couple degrees"],
  ["face_roll_left", "Выровняй наклон головы вправо", "Level head slightly right"],
  ["face_roll_right", "Выровняй наклон головы влево", "Level head slightly left"],
  ["face_too_far", "Подойди чуть ближе к камере", "Step slightly closer"],
  ["face_too_close", "Сделай полшага дальше от камеры", "Step slightly back"]
];

/** @param {ReasonId} id @returns {number | null} */
function defaultAnchorForReason(id) {
  if (id.startsWith("face_") || id.startsWith("camera_")) return null;
  if (id.startsWith("head_") || id === "posture_slouched") return 0;
  if (id.startsWith("left_shoulder_") || id.startsWith("torso_")) return 11;
  if (id.startsWith("right_shoulder_")) return 12;
  if (id.startsWith("left_arm_") || id.startsWith("left_elbow_")) return 13;
  if (id.startsWith("right_arm_") || id.startsWith("right_elbow_")) return 14;
  return id.startsWith("right_") ? 26 : 25;
}

/** @param {1 | 2} col @returns {Readonly<Record<ReasonId, string>>} */
const buildDict = (col) =>
  Object.freeze(
    /** @type {Record<ReasonId, string>} */ (
      Object.fromEntries(REASON_ENTRIES.map((e) => [e[0], e[col]]))
    )
  );

export const SHOT_BREAKDOWN_REASONS_RU = buildDict(1);
export const SHOT_BREAKDOWN_REASONS_EN = buildDict(2);
/** @type {Readonly<Record<ReasonId, number | null>>} */
export const BREAKDOWN_JOINT_ANCHORS = Object.freeze(
  /** @type {Record<ReasonId, number | null>} */ (
    Object.fromEntries(REASON_ENTRIES.map((e) => [e[0], defaultAnchorForReason(e[0])]))
  )
);

/** @type {Map<number, number>} */
const MIRROR_MAP = new Map();
for (const [a, b] of LR_SWAP_PAIRS) {
  MIRROR_MAP.set(a, b);
  MIRROR_MAP.set(b, a);
}
const TORSO_SEGS = new Set(["torso_spine", "left_torso", "right_torso", "hip_line"]);
const LEG_SEGS = new Set(["left_thigh", "right_thigh", "left_shin", "right_shin"]);
/** @type {readonly (readonly [ReasonId, ReasonId, ReasonId, ReasonId])[]} */
const ARM_IDS = [
  ["left_arm_higher", "left_arm_lower", "left_elbow_bent", "left_elbow_straight"],
  ["right_arm_higher", "right_arm_lower", "right_elbow_bent", "right_elbow_straight"]
];
/** @type {readonly (readonly [keyof import("./runtimeTypes.js").ShotBreakdownFaceInput, number, number, ReasonId, ReasonId])[]} */
const FACE_RULES = [
  ["yawDiffDeg", 10, 1.4, "face_yaw_right", "face_yaw_left"],
  ["pitchDiffDeg", 8, 1.6, "face_pitch_up", "face_pitch_down"],
  ["rollDiffDeg", 8, 1.5, "face_roll_right", "face_roll_left"],
  ["scaleDiffRatio", 0.14, 120, "face_too_close", "face_too_far"]
];

/**
 * Локализованный текст причины потерь точности (`RU` / `EN`).
 * @param {ReasonId} reasonId
 * @param {import("./types.js").UiLang} [lang]
 * @returns {string}
 */
export function getBreakdownReasonText(reasonId, lang = "RU") {
  const dict = lang === "EN" ? SHOT_BREAKDOWN_REASONS_EN : SHOT_BREAKDOWN_REASONS_RU;
  return Object.prototype.hasOwnProperty.call(dict, reasonId) ? dict[reasonId] : "";
}

/**
 * Возвращает канонический индекс сустава на X-Ray SVG для ключа причины (или null для face/camera).
 * @param {ReasonId} reasonId
 * @returns {number | null}
 */
export function getBreakdownJointAnchor(reasonId) {
  return Object.prototype.hasOwnProperty.call(BREAKDOWN_JOINT_ANCHORS, reasonId)
    ? BREAKDOWN_JOINT_ANCHORS[reasonId]
    : null;
}

/**
 * Разрешает индекс сустава для причины разбора с сохранением явного `jointIndex` (в т.ч. `null`).
 * @param {import("./runtimeTypes.js").ShotBreakdownReason | null | undefined} reason
 * @returns {number | null}
 */
export function resolveBreakdownJointAnchor(reason) {
  if (!reason) return null;
  if (typeof reason.jointIndex === "number" && Number.isInteger(reason.jointIndex)) {
    return reason.jointIndex;
  }
  if (reason.jointIndex === null) return null;
  return getBreakdownJointAnchor(reason.reasonId);
}

/**
 * Находит индекс причины разбора для тапнутого сустава (циклит, если несколько причин делят сустав).
 * @param {readonly import("./runtimeTypes.js").ShotBreakdownReason[] | null | undefined} reasons
 * @param {number} jointIndex
 * @param {number} [currentIdx]
 * @returns {number}
 */
export function findBreakdownReasonIndexByJoint(reasons, jointIndex, currentIdx = -1) {
  if (!Array.isArray(reasons) || !Number.isInteger(jointIndex)) return -1;
  /** @type {number[]} */
  const matches = [];
  for (let i = 0; i < Math.min(reasons.length, MAX_BREAKDOWN_REASONS); i += 1) {
    if (resolveBreakdownJointAnchor(reasons[i]) === jointIndex) matches.push(i);
  }
  if (matches.length === 0) return -1;
  const pos = matches.indexOf(currentIdx);
  return pos >= 0 && matches.length > 1 ? matches[(pos + 1) % matches.length] : matches[0];
}

/**
 * Безопасно переключает индекс совета в полосе-шёпоте по кругу (`0 -> 1 -> 2 -> 0`).
 * @param {number} currentIdx
 * @param {number} count
 * @returns {number}
 */
export function nextBreakdownReasonIndex(currentIdx, count) {
  const safeCount = Number.isInteger(count) ? Math.min(count, MAX_BREAKDOWN_REASONS) : 0;
  if (safeCount <= 0) return -1;
  if (!Number.isInteger(currentIdx) || currentIdx < 0 || currentIdx >= safeCount) return 0;
  return (currentIdx + 1) % safeCount;
}

/**
 * Проверяет, нужно ли показывать разбор `[2.10]` для снимка.
 * @param {import("./types.js").CapturedShot | null | undefined} shot
 * @returns {boolean}
 */
export function shouldShowShotBreakdown(shot) {
  if (!shot || shot.trackingMode === "silhouette") return false;
  const s = Number.isFinite(shot.score) ? Math.round(shot.score) : 0;
  return s > 0 && s < BREAKDOWN_HIDE_SCORE_THRESHOLD && Boolean(shot.breakdown?.reasons?.length);
}

/** @param {import("./types.js").JointPoint | undefined} a @param {import("./types.js").JointPoint | undefined} b @param {import("./types.js").JointPoint | undefined} c @param {number} asp */
function angleDeg(a, b, c, asp) {
  if (!isJointActive(a) || !isJointActive(b) || !isJointActive(c) || !a || !b || !c) return null;
  const x1 = (a.x - b.x) * asp;
  const y1 = a.y - b.y;
  const x2 = (c.x - b.x) * asp;
  const y2 = c.y - b.y;
  const d = Math.hypot(x1, y1) * Math.hypot(x2, y2);
  return Number.isFinite(d) && d >= 1e-5
    ? (Math.acos(clamp((x1 * x2 + y1 * y2) / d, -1, 1)) * 180) / Math.PI
    : null;
}

/** @param {string} segId @param {number} loss @param {import("./types.js").JointPoint[]} u @param {import("./types.js").JointPoint[]} r @param {number} vAsp @param {number} rAsp @returns {RawCand | null} */
function mapSeg(segId, loss, u, r, vAsp, rAsp) {
  if (segId === "shoulder_line" && u[11] && u[12] && r[11] && r[12]) {
    const w = loss * 1.15;
    if (u[11].y - u[12].y < r[11].y - r[12].y) {
      const up = r[11].y - u[11].y >= u[12].y - r[12].y;
      return [up ? "left_shoulder_high" : "right_shoulder_low", "shoulders", up ? 11 : 12, w];
    }
    const up = r[12].y - u[12].y >= u[11].y - r[11].y;
    return [up ? "right_shoulder_high" : "left_shoulder_low", "shoulders", up ? 12 : 11, w];
  }
  if (segId.endsWith("_upper_arm") || segId.endsWith("_forearm")) {
    const ids = ARM_IDS[segId.startsWith("left_") ? 0 : 1];
    const [s, e, w] = segId.startsWith("left_") ? [11, 13, 15] : [12, 14, 16];
    const isFore = segId.endsWith("_forearm");
    if (isFore) {
      const uA = angleDeg(u[s], u[e], u[w], vAsp);
      const rA = angleDeg(r[s], r[e], r[w], rAsp);
      if (uA !== null && rA !== null && Math.abs(uA - rA) >= 8) {
        return [uA < rA ? ids[2] : ids[3], "arms", e, loss * 1.05];
      }
    }
    const [a, b] = isFore ? [e, w] : [s, e];
    const hi = (u[b]?.y ?? 0) - (u[a]?.y ?? 0) < (r[b]?.y ?? 0) - (r[a]?.y ?? 0);
    return [hi ? ids[0] : ids[1], "arms", e, loss];
  }
  if (segId === "head_neck" && u[0] && u[11] && u[12] && r[0] && r[11] && r[12]) {
    const uDx = (u[0].x - midpoint(u[11], u[12]).x) * vAsp;
    const rDx = (r[0].x - midpoint(r[11], r[12]).x) * rAsp;
    return [uDx > rDx ? "head_tilted_left" : "head_tilted_right", "head", 0, loss];
  }
  if (TORSO_SEGS.has(segId)) {
    const uSpan = u[11] && u[12] ? Math.abs(u[11].x - u[12].x) : 1;
    const rSpan = r[11] && r[12] ? Math.abs(r[11].x - r[12].x) : 1;
    const id = segId === "hip_line" || uSpan < rSpan * 0.8 ? "torso_turned" : "torso_leaning";
    return [id, "torso", segId === "right_torso" ? 12 : 11, loss * 0.95];
  }
  if (LEG_SEGS.has(segId)) {
    const isL = segId.startsWith("left_");
    const [hip, knee, ankle] = isL ? [23, 25, 27] : [24, 26, 28];
    const probe = segId.endsWith("shin") ? ankle : knee;
    const w = loss * 0.95;
    const uK = angleDeg(u[hip], u[knee], u[ankle], vAsp);
    const rK = angleDeg(r[hip], r[knee], r[ankle], rAsp);
    if (uK !== null && rK !== null && Math.abs(uK - rK) >= 12) {
      return [isL ? "left_knee_angle" : "right_knee_angle", "legs", knee, w];
    }
    const uSp = u[probe] && u[23] && u[24] ? Math.abs(u[probe].x - (u[23].x + u[24].x) * 0.5) : 0;
    const rSp = r[probe] && r[23] && r[24] ? Math.abs(r[probe].x - (r[23].x + r[24].x) * 0.5) : 0;
    if (uSp > rSp + 0.035) return [isL ? "left_leg_wider" : "right_leg_wider", "legs", probe, w];
    if (uSp < rSp - 0.035) return ["legs_narrower", "legs", probe, w];
    return [isL ? "left_knee_angle" : "right_knee_angle", "legs", knee, w];
  }
  return null;
}

/**
 * @param {RawCand[]} out
 * @param {readonly import("./faceTypes.js").FaceBreakdownFactor[] | null | undefined} factors
 * @param {import("./runtimeTypes.js").ShotBreakdownFaceInput | null | undefined} metrics
 */
function collectFace(out, factors, metrics) {
  if (Array.isArray(factors) && factors.length > 0) {
    for (const f of factors) {
      const ok = f && Object.prototype.hasOwnProperty.call(SHOT_BREAKDOWN_REASONS_RU, f.reasonId);
      if (ok && Number.isFinite(f.lossWeight) && f.lossWeight > 0) {
        out.push([f.reasonId, "face", null, clamp(f.lossWeight, 1, 100)]);
      }
    }
    return;
  }
  if (!metrics) return;
  for (const [prop, minAbs, mult, posId, negId] of FACE_RULES) {
    const v = metrics[prop];
    if (typeof v === "number" && Number.isFinite(v) && Math.abs(v) >= minAbs) {
      out.push([v > 0 ? posId : negId, "face", null, clamp(Math.abs(v) * mult, 8, 70)]);
    }
  }
}

/**
 * Детерминированно вычисляет топ 1–3 причины потерь точности (`[2.10]`).
 * При `cameraMirrored === true` однократно перебрасывает `jointIndex` через `LR_SWAP_PAIRS`.
 * @param {import("./runtimeTypes.js").ShotBreakdownContext & { score: number, trackingMode?: import("./types.js").TrackingMode, framing?: import("./types.js").PoseFraming, userLandmarks?: import("./types.js").JointPoint[] | null, refLandmarks?: import("./types.js").JointPoint[] | null, refAspect?: number, cameraMirrored?: boolean }} input
 * @returns {import("./runtimeTypes.js").ShotBreakdown | null}
 */
export function computeShotBreakdown(input) {
  const mode = input.trackingMode || "skeleton";
  const s = Number.isFinite(input.score) ? Math.round(input.score) : 0;
  if (s <= 0 || s >= BREAKDOWN_HIDE_SCORE_THRESHOLD || mode === "silhouette") return null;

  const vAsp = input.videoAspect ?? 0.75;
  const rAsp = input.refAspect ?? 0.75;
  const u = input.userLandmarks || null;
  const r = input.refLandmarks || null;
  /** @type {RawCand[]} */
  const raw = [];
  const p = input.cameraPitchDiffDeg;
  if (typeof p === "number" && Number.isFinite(p) && Math.abs(p) >= 5) {
    const w = clamp(Math.abs(p) * 2.4, 12, 68);
    raw.push([p >= 5 ? "camera_pitch_high" : "camera_pitch_low", "camera", null, w]);
  }
  if (mode === "face") {
    collectFace(raw, input.faceBreakdownFactors, input.faceMetrics);
  } else if (Array.isArray(u) && Array.isArray(r) && u.length >= 29 && r.length >= 29) {
    const ev = input.evaluation?.segResults?.size
      ? input.evaluation
      : evaluatePose(u, r, vAsp, rAsp, input.framing || "full");
    for (const seg of ev.segResults.values()) {
      if (!Number.isFinite(seg?.score)) continue;
      const loss = clamp(100 - seg.score, 0, 100);
      if (loss < 6) continue;
      const cand = mapSeg(seg.id, loss, u, r, vAsp, rAsp);
      if (cand) raw.push(cand);
    }
    if (input.analysis3d?.hasWorldData) {
      const y = input.analysis3d.shoulderYawDiffDeg;
      if (Number.isFinite(y) && Math.abs(y) >= 18) {
        raw.push(["torso_turned", "torso", 11, clamp(Math.abs(y) * 1.1, 14, 55)]);
      }
      if (input.analysis3d.slouchDetected) raw.push(["posture_slouched", "torso", 0, 24]);
    }
  }

  const mir = Boolean(input.cameraMirrored);
  /** @type {Map<string, import("./runtimeTypes.js").ShotBreakdownReason>} */
  const deduped = new Map();
  for (const [reasonId, category, rawIdx, rawW] of raw) {
    const isInt = typeof rawIdx === "number" && Number.isInteger(rawIdx);
    const jointIndex = !isInt ? null : mir ? (MIRROR_MAP.get(rawIdx) ?? rawIdx) : rawIdx;
    const lossWeight = Math.round(rawW * 10) / 10;
    const fKey = `face:${reasonId.split("_")[1] || "scale"}`;
    const key =
      jointIndex !== null
        ? `${category}:${jointIndex}`
        : category === "face"
          ? fKey
          : `${category}:null`;
    const prev = deduped.get(key);
    if (
      !prev ||
      lossWeight > prev.lossWeight ||
      (lossWeight === prev.lossWeight && reasonId < prev.reasonId)
    ) {
      deduped.set(key, { reasonId, category, jointIndex, lossWeight });
    }
  }
  const reasons = [...deduped.values()]
    .sort((a, b) => b.lossWeight - a.lossWeight || a.reasonId.localeCompare(b.reasonId))
    .slice(0, MAX_BREAKDOWN_REASONS);
  return reasons.length > 0 ? { version: 1, reasons } : null;
}
