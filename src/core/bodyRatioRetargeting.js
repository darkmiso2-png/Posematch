import { JOINT_VISIBILITY_THRESHOLD } from "./constants.js";
import { clamp, cloneLandmarks, midpoint } from "./poseMath.js";
import { computeVisibilityMask, isLandmarkVisibleInFrame } from "./visibilityMasking.js";

/** @param {unknown} v @param {number} fb @param {number} min @param {number} max */
const finiteClamped = (v, fb, min, max) =>
  typeof v === "number" && Number.isFinite(v) ? clamp(v, min, max) : fb;

/** @returns {import("./engineTypes.js").BodySegmentRatios} */
const neutralRatios = () => ({
  shoulders: 1,
  hips: 1,
  torso: 1,
  headNeck: 1,
  upperArm: 1,
  forearm: 1,
  thigh: 1,
  shin: 1
});

/**
 * Создаёт начальное состояние EMA-буфера пропорций тела.
 * @returns {import("./engineTypes.js").BodyRatioState}
 */
export function createBodyRatioState() {
  return { initialized: false, refId: null, anchor: "none", ratios: neutralRatios() };
}

/**
 * Изотропная длина отрезка с учётом соотношения сторон кадра.
 * @param {{ x: number, y: number } | null | undefined} a
 * @param {{ x: number, y: number } | null | undefined} b
 * @param {number} aspect
 * @returns {number}
 */
function isoDist(a, b, aspect) {
  if (!a || !b || !Number.isFinite(a.x) || !Number.isFinite(a.y)) return 0;
  if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) return 0;
  const len = Math.hypot((b.x - a.x) * aspect, b.y - a.y);
  return Number.isFinite(len) ? len : 0;
}

/**
 * Перестраивает кинематическую цепь эталонного скелета с сохранением углов костей.
 * @param {import("./types.js").JointPoint[]} ref
 * @param {ReadonlySet<number>} active
 * @param {import("./engineTypes.js").RetargetAnchor} anchor
 * @param {import("./engineTypes.js").BodySegmentRatios} r
 * @param {{ x: number, y: number }} refShMid
 * @param {boolean} hasRefHips
 * @returns {import("./types.js").JointPoint[]}
 */
function applyKinematicChain(ref, active, anchor, r, refShMid, hasRefHips) {
  const out = cloneLandmarks(ref);
  /** @param {number} i @param {{ x: number, y: number }} op @param {{ x: number, y: number }} rp @param {number} k */
  const place = (i, op, rp, k) => {
    if (!active.has(i) || !Number.isFinite(ref[i]?.x) || !Number.isFinite(ref[i]?.y)) return;
    out[i].x = op.x + (ref[i].x - rp.x) * k;
    out[i].y = op.y + (ref[i].y - rp.y) * k;
  };
  let outShMid = refShMid;
  if (anchor === "hips") {
    const refHipMid = midpoint(ref[23], ref[24]);
    place(23, refHipMid, refHipMid, r.hips);
    place(24, refHipMid, refHipMid, r.hips);
    outShMid = {
      x: refHipMid.x + (refShMid.x - refHipMid.x) * r.torso,
      y: refHipMid.y + (refShMid.y - refHipMid.y) * r.torso
    };
    place(11, outShMid, refShMid, r.shoulders);
    place(12, outShMid, refShMid, r.shoulders);
  } else {
    place(11, refShMid, refShMid, r.shoulders);
    place(12, refShMid, refShMid, r.shoulders);
    if (hasRefHips) {
      const refHipMid = midpoint(ref[23], ref[24]);
      const outHipMid = {
        x: refShMid.x + (refHipMid.x - refShMid.x) * r.torso,
        y: refShMid.y + (refHipMid.y - refShMid.y) * r.torso
      };
      place(23, outHipMid, refHipMid, r.hips);
      place(24, outHipMid, refHipMid, r.hips);
    }
  }
  place(0, outShMid, refShMid, r.headNeck);
  /** @type {readonly [number, number, number, boolean][]} */
  const chain = [
    [11, 13, r.upperArm, true],
    [13, 15, r.forearm, active.has(13)],
    [12, 14, r.upperArm, true],
    [14, 16, r.forearm, active.has(14)],
    [23, 25, r.thigh, hasRefHips],
    [25, 27, r.shin, hasRefHips && active.has(25)],
    [24, 26, r.thigh, hasRefHips],
    [26, 28, r.shin, hasRefHips && active.has(26)]
  ];
  for (const [p, c, k, ok] of chain) {
    if (ok) place(c, out[p], ref[p], k);
  }
  return out;
}

/**
 * Создаёт DOM-free контроллер кинематического ретаргетинга пропорций тела.
 * Сохраняет углы сегментов эталона и адаптирует их длины под пользователя с EMA-сглаживанием.
 * @param {import("./engineTypes.js").RetargetOptions} [options]
 */
export function createBodyRatioRetargeter(options = {}) {
  const emaAlpha = finiteClamped(options.emaAlpha, 0.2, 0.01, 1);
  const minRatio = finiteClamped(options.minRatio, 0.65, 0.25, 1);
  const maxRatio = finiteClamped(options.maxRatio, 1.55, minRatio, 3);
  const minBone = finiteClamped(options.minBoneLength, 1e-4, 1e-6, 0.1);
  const visThr = finiteClamped(options.visibilityThreshold, JOINT_VISIBILITY_THRESHOLD, 0, 1);
  const margin = finiteClamped(options.boundsMargin, 0.05, 0, 0.25);
  const state = createBodyRatioState();

  function reset() {
    state.initialized = false;
    state.refId = null;
    state.anchor = "none";
    state.ratios = neutralRatios();
  }

  /** @param {import("./types.js").JointPoint[] | null | undefined} refLms @returns {import("./engineTypes.js").RetargetResult} */
  const fallback = (refLms) => ({
    landmarks: Array.isArray(refLms) ? refLms : [],
    applied: false,
    anchor: "none",
    ratios: Object.freeze({ ...state.ratios })
  });

  /**
   * Адаптирует длины костей `refLandmarks` к пропорциям `userLandmarks` от корневого якоря.
   * @param {import("./engineTypes.js").RetargetInput} input
   * @returns {import("./engineTypes.js").RetargetResult}
   */
  function retarget(input) {
    const { refLandmarks: ref, userLandmarks: user, refAspect: ra, videoAspect: va } = input;
    const nextRefId = typeof input.refId === "string" && input.refId ? input.refId : null;
    if (!user) {
      reset();
      return fallback(ref);
    }
    const badIn =
      !Array.isArray(ref) || ref.length < 29 || !Array.isArray(user) || user.length < 29;
    if (badIn || !Number.isFinite(ra) || ra <= 0 || !Number.isFinite(va) || va <= 0) {
      return fallback(ref);
    }
    if (state.initialized && nextRefId && state.refId && nextRefId !== state.refId) reset();

    const mask =
      input.visibilityMask || computeVisibilityMask(ref, { framing: input.framing ?? null });
    const uVis = (/** @type {number} */ i) => isLandmarkVisibleInFrame(user[i], visThr, margin);
    const hasSh = mask.activeJoints.has(11) && mask.activeJoints.has(12) && uVis(11) && uVis(12);
    if (!mask.isValid || !hasSh) return fallback(ref);

    const hasRefHips = mask.activeJoints.has(23) && mask.activeJoints.has(24);
    const refShMid = midpoint(ref[11], ref[12]);
    const userShMid = midpoint(user[11], user[12]);
    const rTorso = hasRefHips ? isoDist(refShMid, midpoint(ref[23], ref[24]), ra) : 0;
    const uTorso = uVis(23) && uVis(24) ? isoDist(userShMid, midpoint(user[23], user[24]), va) : 0;
    const rSw = isoDist(ref[11], ref[12], ra);
    const uSw = isoDist(user[11], user[12], va);

    /** @type {import("./engineTypes.js").RetargetAnchor} */
    let anchor = "none";
    let rBase = 0;
    let uBase = 0;
    if (hasRefHips && uVis(23) && uVis(24) && rTorso >= minBone && uTorso >= minBone) {
      anchor = "hips";
      rBase = rTorso;
      uBase = uTorso;
    } else if (rSw >= minBone && uSw >= minBone) {
      anchor = "shoulders";
      rBase = rSw;
      uBase = uSw;
    } else {
      return fallback(ref);
    }
    if (state.initialized && state.anchor !== "none" && state.anchor !== anchor) {
      state.ratios = neutralRatios();
    }

    /** @param {{x:number,y:number}} a @param {{x:number,y:number}} b @param {{x:number,y:number}} ua @param {{x:number,y:number}} ub */
    const segRatio = (a, b, ua, ub) => {
      const rl = isoDist(a, b, ra);
      const ul = isoDist(ua, ub, va);
      if (rl < minBone || ul < minBone) return null;
      const raw = ul / uBase / (rl / rBase);
      return Number.isFinite(raw) ? clamp(raw, minRatio, maxRatio) : null;
    };
    const bone = (/** @type {number} */ a, /** @type {number} */ b) =>
      mask.activeJoints.has(a) && mask.activeJoints.has(b) && uVis(a) && uVis(b)
        ? segRatio(ref[a], ref[b], user[a], user[b])
        : null;
    const pair = (/** @type {number[]} */ ids) => {
      const l = bone(ids[0], ids[1]);
      const r2 = bone(ids[2], ids[3]);
      return l !== null && r2 !== null ? (l + r2) * 0.5 : (l ?? r2);
    };

    const measured = {
      shoulders: anchor === "shoulders" ? 1 : bone(11, 12),
      hips: bone(23, 24),
      torso: anchor === "hips" ? 1 : null,
      headNeck:
        mask.activeJoints.has(0) && uVis(0) ? segRatio(refShMid, ref[0], userShMid, user[0]) : null,
      upperArm: pair([11, 13, 12, 14]),
      forearm: pair([13, 15, 14, 16]),
      thigh: pair([23, 25, 24, 26]),
      shin: pair([25, 27, 26, 28])
    };
    for (const k of /** @type {(keyof import("./engineTypes.js").BodySegmentRatios)[]} */ (
      Object.keys(state.ratios)
    )) {
      const m = measured[k];
      if (m !== null && Number.isFinite(m)) state.ratios[k] += emaAlpha * (m - state.ratios[k]);
    }
    state.initialized = true;
    state.refId = nextRefId;
    state.anchor = anchor;

    const out = applyKinematicChain(
      ref,
      mask.activeJoints,
      anchor,
      state.ratios,
      refShMid,
      hasRefHips
    );
    return { landmarks: out, applied: true, anchor, ratios: Object.freeze({ ...state.ratios }) };
  }

  return {
    retarget,
    reset,
    getState: () => ({
      initialized: state.initialized,
      refId: state.refId,
      anchor: state.anchor,
      ratios: { ...state.ratios }
    })
  };
}
