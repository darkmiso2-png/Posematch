/** DOM-free анализатор мимики по 52 blendshapes (AI-11) с гейтом >= 85%, троттлингом и гистерезисом. */
import { FACE_INFERENCE_INTERVAL_MS, FACE_READY_SCORE_THRESHOLD } from "./constants.js";
import { FACE_HINT_DICTIONARY, POSE_HINT_DICTIONARY } from "./voiceHintsCatalog.js";

/** @type {Readonly<Required<import("./engineTypes.js").FaceExpressionOptions>>} */
export const DEFAULT_FACE_OPTIONS = Object.freeze({
  readyScoreThreshold: FACE_READY_SCORE_THRESHOLD,
  inferenceIntervalMs: FACE_INFERENCE_INTERVAL_MS,
  frownThreshold: 0.45,
  tensionThreshold: 0.45,
  blinkThreshold: 0.65,
  refSeriousThreshold: 0.35,
  refSmileThreshold: 0.45,
  userSmileMin: 0.2,
  enterSamples: 2,
  exitSamples: 2,
  maxTemporalGapMs: 2500
});

/** @type {Readonly<import("./engineTypes.js").FaceExpressionResult>} */
export const INVALID_FACE_RESULT = Object.freeze({
  status: "ok",
  rawStatus: "ok",
  hintId: null,
  hint: "",
  valid: false,
  metrics: Object.freeze({
    frown: 0,
    tension: 0,
    smile: 0,
    eyesClosed: 0,
    refIsSerious: false,
    refExpectsSmile: false
  })
});

/** @type {Readonly<Record<import("./engineTypes.js").FaceExpressionStatus, import("./engineTypes.js").FaceHintId | null>>} */
const STATUS_TO_HINT = Object.freeze({
  ok: null,
  tense_brows: "face_relax_brows",
  tense_jaw: "face_relax_jaw",
  closed_eyes: "face_open_eyes",
  missing_smile: "face_soft_smile"
});

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** @param {import("./engineTypes.js").FaceExpressionStatus} status */
const toHint = (status) => {
  const hintId = STATUS_TO_HINT[status];
  return { hintId, hint: hintId ? FACE_HINT_DICTIONARY[hintId] : "" };
};

/** @param {import("./engineTypes.js").FaceBlendshapesInput | null | undefined} input @returns {Record<string, number> | null} */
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
      map[k] = clamp01(v);
      count += 1;
    }
  }
  return count > 0 ? map : null;
}

/** @param {Record<string, number>} m */
function computeMetrics(m) {
  const a = (x, y) => 0.5 * ((m[x] ?? 0) + (m[y] ?? 0));
  const brow = a("browDownLeft", "browDownRight");
  const frown = clamp01(Math.max(brow, brow * 0.75 + a("noseSneerLeft", "noseSneerRight") * 0.25));
  const j1 = Math.max(
    a("mouthPressLeft", "mouthPressRight"),
    a("mouthFrownLeft", "mouthFrownRight")
  );
  const j2 = a("mouthRollLower", "mouthRollUpper") * 0.85;
  const tension = clamp01(Math.max(j1, j2, a("mouthStretchLeft", "mouthStretchRight") * 0.8));
  const smile = clamp01(a("mouthSmileLeft", "mouthSmileRight"));
  const eyesClosed = clamp01(Math.min(m.eyeBlinkLeft ?? 0, m.eyeBlinkRight ?? 0));
  return { frown, tension, smile, eyesClosed };
}

/** @param {ReturnType<typeof computeMetrics>} u @param {ReturnType<typeof computeMetrics> | null} r @param {Required<import("./engineTypes.js").FaceExpressionOptions>} t @param {boolean} serious @param {boolean} smileRef @returns {import("./engineTypes.js").FaceExpressionStatus} */
function classifyExpression(u, r, t, serious, smileRef) {
  const closed = u.eyesClosed >= t.blinkThreshold && !(r && r.eyesClosed >= t.blinkThreshold);
  if (closed) return "closed_eyes";
  if (!serious && u.frown >= t.frownThreshold && (!r || u.frown - r.frown >= 0.2))
    return "tense_brows";
  if (!serious && u.tension >= t.tensionThreshold && (!r || u.tension - r.tension >= 0.2))
    return "tense_jaw";
  return smileRef && u.smile < t.userSmileMin ? "missing_smile" : "ok";
}

/** @param {import("./engineTypes.js").FaceExpressionAnalyzeInput} input @param {import("./engineTypes.js").FaceExpressionOptions} [options] @returns {import("./engineTypes.js").FaceExpressionResult} */
export function analyzeFaceExpression(input, options = {}) {
  const map = extractBlendshapeMap(input?.blendshapes);
  if (!map) return INVALID_FACE_RESULT;
  const t = { ...DEFAULT_FACE_OPTIONS, ...options };
  const u = computeMetrics(map);
  const refMap = extractBlendshapeMap(input?.refBlendshapes);
  const r = refMap ? computeMetrics(refMap) : null;
  const mood = input?.refMood || null;
  const refIsSerious =
    mood === "serious" ||
    mood === "dramatic" ||
    Boolean(r && Math.max(r.frown, r.tension) >= t.refSeriousThreshold);
  const refExpectsSmile =
    mood === "smile" || (!refIsSerious && Boolean(r && r.smile >= t.refSmileThreshold));
  const rawStatus = classifyExpression(u, r, t, refIsSerious, refExpectsSmile);
  return {
    status: rawStatus,
    rawStatus,
    ...toHint(rawStatus),
    valid: true,
    metrics: { ...u, refIsSerious, refExpectsSmile }
  };
}

/** @param {import("./engineTypes.js").FaceExpressionOptions} [options] */
export function createFaceExpressionAnalyzer(options = {}) {
  const t = { ...DEFAULT_FACE_OPTIONS, ...options };
  const intervalMs = Math.max(50, t.inferenceIntervalMs);
  /** @type {{ s: import("./engineTypes.js").FaceExpressionStatus, p: import("./engineTypes.js").FaceExpressionStatus | null, c: number, ts: number | null, r: import("./engineTypes.js").FaceExpressionResult, lastAt: number }} */
  const st = { s: "ok", p: null, c: 0, ts: null, r: INVALID_FACE_RESULT, lastAt: -Infinity };
  const resetHysteresis = () =>
    Object.assign(st, { s: "ok", p: null, c: 0, ts: null, r: INVALID_FACE_RESULT });
  /** @param {import("./engineTypes.js").FaceExpressionGateInput} gate */
  const shouldRunInference = (gate) =>
    Boolean(
      gate && !gate.isBlocked && Number.isFinite(gate.score) && gate.score >= t.readyScoreThreshold
    ) &&
    (!Number.isFinite(gate.now)
      ? st.lastAt === -Infinity
      : gate.now < st.lastAt || gate.now - st.lastAt >= intervalMs);
  /** @param {import("./engineTypes.js").FaceExpressionAnalyzeInput} input */
  function analyze(input) {
    const now = input?.now;
    if (typeof now === "number" && Number.isFinite(now)) {
      if (st.ts !== null && (now < st.ts || now - st.ts > t.maxTemporalGapMs)) resetHysteresis();
      st.ts = now;
    }
    const res = analyzeFaceExpression(input, t);
    if (!res.valid) return res;
    if (res.rawStatus === st.s) Object.assign(st, { p: null, c: 0 });
    else {
      const need = Math.max(1, Math.round(res.rawStatus === "ok" ? t.exitSamples : t.enterSamples));
      st.c = st.p === res.rawStatus ? st.c + 1 : 1;
      st.p = res.rawStatus;
      if (st.c >= need) Object.assign(st, { s: res.rawStatus, p: null, c: 0 });
    }
    st.r = { ...res, status: st.s, ...toHint(st.s) };
    return st.r;
  }
  const reset = () => {
    resetHysteresis();
    st.lastAt = -Infinity;
  };
  const getLastResult = () => st.r;
  const getReadyScoreThreshold = () => t.readyScoreThreshold;
  const markInferenceRun = (/** @type {number} */ now) => Number.isFinite(now) && (st.lastAt = now);
  return {
    shouldRunInference,
    markInferenceRun,
    analyze,
    resetHysteresis,
    reset,
    getLastResult,
    getReadyScoreThreshold
  };
}

/** @param {import("./engineTypes.js").EffectiveFrameHintResult} baseHint @param {import("./engineTypes.js").FaceExpressionResult | null | undefined} faceResult @param {number} score @param {import("./types.js").CameraTrackingState} trackingState @param {number} cooldownMs @returns {import("./engineTypes.js").EffectiveFrameHintWithFaceResult} */
export function resolveFaceFrameHint(baseHint, faceResult, score, trackingState, cooldownMs) {
  const base = { ...baseHint, isFaceHint: false };
  if (!faceResult?.valid || !faceResult.hintId || baseHint.isLightHint || cooldownMs > 0)
    return base;
  if (trackingState === "free" || trackingState === "waiting") return base;
  if (!Number.isFinite(score) || score < FACE_READY_SCORE_THRESHOLD) return base;
  const id = /** @type {import("./types.js").PoseHintId} */ (baseHint.hintId);
  const pose =
    baseHint.hintId && Object.hasOwn(POSE_HINT_DICTIONARY, id) ? POSE_HINT_DICTIONARY[id] : null;
  if (baseHint.hintId === "photobomber_wait" || (pose && pose.priority <= 5)) return base;
  return { hint: faceResult.hint, hintId: faceResult.hintId, isLightHint: false, isFaceHint: true };
}
