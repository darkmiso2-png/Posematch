/** DOM-free анализатор взгляда в объектив задней камеры (`[AI-29]`, Rear-Lens Gaze Lock). */
import { clamp } from "./poseMath.js";
import { GAZE_HINT_DICTIONARY } from "./voiceHintsCatalog.js";

/**
 * @typedef {"ok" | "gaze_away"} GazeLockStatus
 * @typedef {import("./voiceHintsCatalog.js").GazeHintId} GazeHintId
 * @typedef {"none" | "not_rear" | "blink" | "profile" | "no_signal"} GazeRejectReason
 * @typedef {{ cooldownMs?: number, enterSamples?: number, exitSamples?: number, maxTemporalGapMs?: number, awayThreshold?: number, blinkRejectThreshold?: number, maxHeadYawDeg?: number }} GazeLockOptions
 * @typedef {{ horizontalScore: number, verticalScore: number, gazeDeviation: number, blendshapeDeviation: number | null, irisDeviation: number | null, maxBlink: number, usedBlendshapes: boolean, usedIris: boolean, rejectedReason: GazeRejectReason }} GazeLockMetrics
 * @typedef {{ status: GazeLockStatus, rawStatus: GazeLockStatus, hintId: GazeHintId | null, hint: string, valid: boolean, shouldHint: boolean, metrics: GazeLockMetrics }} GazeLockResult
 * @typedef {{ facingMode: "user" | "environment" | "" | null | undefined, blendshapes?: import("./faceTypes.js").FaceBlendshapesInput | null, faceLandmarks?: readonly import("./types.js").JointPoint[] | null, headYawDeg?: number | null, now?: number }} GazeLockAnalyzeInput
 */

export const GAZE_HINT_COOLDOWN_MS = 6500;
export const GAZE_ENTER_SAMPLES = 3;
export const GAZE_EXIT_SAMPLES = 2;

const EYE_LOOK_KEYS = [
  "eyeLookDownLeft",
  "eyeLookDownRight",
  "eyeLookUpLeft",
  "eyeLookUpRight",
  "eyeLookInLeft",
  "eyeLookInRight",
  "eyeLookOutLeft",
  "eyeLookOutRight"
];

/** @type {Readonly<GazeLockMetrics>} */
const EMPTY_METRICS = Object.freeze({
  horizontalScore: 0,
  verticalScore: 0,
  gazeDeviation: 0,
  blendshapeDeviation: null,
  irisDeviation: null,
  maxBlink: 0,
  usedBlendshapes: false,
  usedIris: false,
  rejectedReason: "none"
});

/** @type {Readonly<GazeLockResult>} */
export const INVALID_GAZE_RESULT = Object.freeze({
  status: "ok",
  rawStatus: "ok",
  hintId: null,
  hint: "",
  valid: false,
  shouldHint: false,
  metrics: EMPTY_METRICS
});

/** @param {import("./faceTypes.js").FaceBlendshapesInput | null | undefined} input @returns {Record<string, number> | null} */
function extractBlendshapeMap(input) {
  if (!input || typeof input !== "object") return null;
  /** @type {Record<string, number>} */
  const map = Object.create(null);
  let count = 0;
  const rows = Array.isArray(input)
    ? input.map((it) => [it?.categoryName, it?.score])
    : Object.entries(input);
  for (const [k, v] of rows) {
    if (typeof k === "string" && k && typeof v === "number" && Number.isFinite(v)) {
      map[k] = clamp(v, 0, 1);
      count += 1;
    }
  }
  return count > 0 ? map : null;
}

/** @param {import("./types.js").JointPoint | null | undefined} p @returns {p is import("./types.js").JointPoint} */
const isPt = (p) => Boolean(p && Number.isFinite(p.x) && Number.isFinite(p.y));

/** @param {readonly import("./types.js").JointPoint[]} lms @param {readonly number[]} idx */
function measureEyeIris(lms, idx) {
  const [ir, c1, c2, up, lo] = idx.map((i) => lms[i]);
  if (!isPt(ir) || !isPt(c1) || !isPt(c2) || !isPt(up) || !isPt(lo)) return null;
  const w = Math.hypot(c2.x - c1.x, c2.y - c1.y);
  const h = Math.hypot(lo.x - up.x, lo.y - up.y);
  if (w < 0.015 || h / w < 0.14 || h <= 1e-6) return null;
  const dx =
    ((ir.x - (c1.x + c2.x) * 0.5) * (c2.x - c1.x) + (ir.y - (c1.y + c2.y) * 0.5) * (c2.y - c1.y)) /
    (w * w * 0.5);
  const dy =
    ((ir.x - (up.x + lo.x) * 0.5) * (lo.x - up.x) + (ir.y - (up.y + lo.y) * 0.5) * (lo.y - up.y)) /
    (h * h * 0.5);
  return { horiz: clamp(Math.abs(dx) / 0.55, 0, 1), vert: clamp(Math.abs(dy) / 0.72, 0, 1) };
}

/** @param {readonly import("./types.js").JointPoint[] | null | undefined} lms */
function evaluateIrisSignal(lms) {
  if (!Array.isArray(lms) || lms.length < 478) return null;
  const l = measureEyeIris(lms, [468, 33, 133, 159, 145]);
  const r = measureEyeIris(lms, [473, 362, 263, 386, 374]);
  const s = l && r ? { horiz: (l.horiz + r.horiz) * 0.5, vert: (l.vert + r.vert) * 0.5 } : l || r;
  return s ? { ...s, deviation: clamp(Math.max(s.horiz, s.vert), 0, 1) } : null;
}

/** @param {Record<string, number> | null} m */
function evaluateBlendshapeSignal(m) {
  if (!m || !EYE_LOOK_KEYS.some((k) => Object.prototype.hasOwnProperty.call(m, k))) return null;
  const a = (x, y) => 0.5 * ((m[x] ?? 0) + (m[y] ?? 0));
  const h = clamp(
    Math.max(
      a("eyeLookOutLeft", "eyeLookInRight"),
      a("eyeLookInLeft", "eyeLookOutRight"),
      a("eyeLookInLeft", "eyeLookInRight"),
      a("eyeLookOutLeft", "eyeLookOutRight")
    ),
    0,
    1
  );
  const v = clamp(
    Math.max(a("eyeLookDownLeft", "eyeLookDownRight"), a("eyeLookUpLeft", "eyeLookUpRight")),
    0,
    1
  );
  return { horiz: h, vert: v, deviation: clamp(Math.max(h, v), 0, 1) };
}

/** @param {number} b @param {number} i */
const fuseDual = (b, i) => clamp(Math.max(0.6 * b + 0.4 * i, Math.max(b, i) * 0.72), 0, 1);

/** @param {GazeRejectReason} rejectedReason @param {number} [maxBlink] @returns {GazeLockResult} */
const buildRejected = (rejectedReason, maxBlink = 0) => ({
  status: "ok",
  rawStatus: "ok",
  hintId: null,
  hint: "",
  valid: false,
  shouldHint: false,
  metrics: { ...EMPTY_METRICS, maxBlink, rejectedReason }
});

/** Создаёт анализатор взгляда в объектив задней камеры (`[AI-29]`, гистерезис 3/2, кулдаун 6500 мс). @param {GazeLockOptions} [opts] */
export function createGazeLockAnalyzer(opts = {}) {
  const cooldownMs =
    typeof opts.cooldownMs === "number" && Number.isFinite(opts.cooldownMs) && opts.cooldownMs >= 0
      ? opts.cooldownMs
      : GAZE_HINT_COOLDOWN_MS;
  const enterN = Math.max(1, Math.round(opts.enterSamples ?? GAZE_ENTER_SAMPLES));
  const exitN = Math.max(1, Math.round(opts.exitSamples ?? GAZE_EXIT_SAMPLES));
  const maxGap = Math.max(200, opts.maxTemporalGapMs ?? 2500);
  const awayTh = clamp(opts.awayThreshold ?? 0.45, 0.15, 0.95);
  const blinkTh = clamp(opts.blinkRejectThreshold ?? 0.55, 0.2, 0.98);
  const maxYaw = Math.max(5, opts.maxHeadYawDeg ?? 25);

  /** @type {{ s: GazeLockStatus, p: GazeLockStatus | null, c: number, ts: number | null, spoken: number, r: GazeLockResult }} */
  const st = { s: "ok", p: null, c: 0, ts: null, spoken: -Infinity, r: INVALID_GAZE_RESULT };
  const resetHysteresis = () =>
    Object.assign(st, { s: "ok", p: null, c: 0, ts: null, r: INVALID_GAZE_RESULT });
  const reset = () => {
    resetHysteresis();
    st.spoken = -Infinity;
  };
  /** @param {number} now */
  const markSpoken = (now) => {
    if (typeof now === "number" && Number.isFinite(now)) st.spoken = now;
  };
  /** @param {GazeLockStatus} status @param {number | undefined} now */
  const canHint = (status, now) =>
    status === "gaze_away" &&
    (typeof now === "number" && Number.isFinite(now)
      ? now - st.spoken >= cooldownMs
      : st.spoken === -Infinity);

  /** @param {GazeLockAnalyzeInput} input @returns {GazeLockResult} */
  function analyze(input) {
    if (input?.facingMode !== "environment") {
      resetHysteresis();
      return INVALID_GAZE_RESULT;
    }
    const now = input.now;
    if (typeof now === "number" && Number.isFinite(now)) {
      if (st.ts !== null && (now < st.ts || now - st.ts > maxGap)) resetHysteresis();
      st.ts = now;
    }
    const yaw = input.headYawDeg;
    if (typeof yaw === "number" && Number.isFinite(yaw) && Math.abs(yaw) > maxYaw) {
      resetHysteresis();
      return buildRejected("profile");
    }
    const map = extractBlendshapeMap(input.blendshapes);
    const maxBlink = map ? Math.max(map.eyeBlinkLeft ?? 0, map.eyeBlinkRight ?? 0) : 0;
    if (maxBlink >= blinkTh) return buildRejected("blink", maxBlink);

    const bSig = evaluateBlendshapeSignal(map);
    const iSig = evaluateIrisSignal(input.faceLandmarks);
    const solo = bSig || iSig;
    if (!solo) return buildRejected("no_signal", maxBlink);

    const horizontalScore = bSig && iSig ? fuseDual(bSig.horiz, iSig.horiz) : solo.horiz;
    const verticalScore = bSig && iSig ? fuseDual(bSig.vert, iSig.vert) : solo.vert;
    const gazeDeviation = bSig && iSig ? fuseDual(bSig.deviation, iSig.deviation) : solo.deviation;

    /** @type {GazeLockStatus} */
    const rawStatus = gazeDeviation >= awayTh ? "gaze_away" : "ok";
    if (rawStatus === st.s) Object.assign(st, { p: null, c: 0 });
    else {
      st.c = st.p === rawStatus ? st.c + 1 : 1;
      st.p = rawStatus;
      if (st.c >= (rawStatus === "ok" ? exitN : enterN))
        Object.assign(st, { s: rawStatus, p: null, c: 0 });
    }
    const hintId = st.s === "gaze_away" ? /** @type {GazeHintId} */ ("gaze_look_lens") : null;
    st.r = {
      status: st.s,
      rawStatus,
      hintId,
      hint: hintId ? GAZE_HINT_DICTIONARY[hintId] : "",
      valid: true,
      shouldHint: canHint(st.s, now),
      metrics: {
        horizontalScore,
        verticalScore,
        gazeDeviation,
        blendshapeDeviation: bSig ? bSig.deviation : null,
        irisDeviation: iSig ? iSig.deviation : null,
        maxBlink,
        usedBlendshapes: Boolean(bSig),
        usedIris: Boolean(iSig),
        rejectedReason: "none"
      }
    };
    return st.r;
  }

  /** @param {number} [now] @returns {GazeLockResult} */
  const getLastResult = (now) =>
    st.r.valid ? { ...st.r, shouldHint: canHint(st.r.status, now) } : INVALID_GAZE_RESULT;

  return { analyze, markSpoken, resetHysteresis, reset, getLastResult };
}
