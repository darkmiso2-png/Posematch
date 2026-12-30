/** DOM-free анализатор освещённости кадра (2.1 + AI-08). */
import { JOINT_VISIBILITY_THRESHOLD } from "./constants.js";
import { LIGHT_HINT_DICTIONARY, POSE_HINT_DICTIONARY } from "./voiceHintsCatalog.js";

/** @type {Readonly<Required<import("./engineTypes.js").FrameLightAnalysisOptions>>} */
export const DEFAULT_LIGHT_THRESHOLDS = Object.freeze({
  tooDarkLuma: 46,
  tooBrightLuma: 222,
  backlightBgLuma: 165,
  backlightMaxSubjectLuma: 105,
  backlightDiff: 65,
  faceClipPixelThreshold: 245,
  faceClipRatioThreshold: 0.22,
  lowContrastDiff: 16,
  enterSamples: 2,
  exitSamples: 2,
  maxTemporalGapMs: 3000
});

/** @type {Readonly<import("./engineTypes.js").FrameLightAnalysisResult>} */
export const INVALID_LIGHT_RESULT = Object.freeze({
  status: "ok",
  rawStatus: "ok",
  hintId: null,
  valid: false,
  metrics: Object.freeze({
    globalLuma: 0,
    faceLuma: null,
    torsoLuma: null,
    backgroundLuma: null,
    faceClipRatio: 0,
    figureBgContrast: null,
    hasFace: false,
    hasTorso: false
  })
});

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** @param {import("./engineTypes.js").FrameLightStatus} s */
const toHint = (s) =>
  s === "ok" ? null : /** @type {import("./engineTypes.js").LightHintId} */ (`light_${s}`);
/** @param {number} x @param {number} y @param {{ x0: number, y0: number, x1: number, y1: number } | null} b */
const inBox = (x, y, b) => Boolean(b && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);

/** @param {import("./types.js").JointPoint | null | undefined} p */
function isVis(p) {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
  if (p.x < -0.05 || p.x > 1.05 || p.y < -0.05 || p.y > 1.05) return false;
  return p.visibility === undefined || p.visibility >= JOINT_VISIBILITY_THRESHOLD;
}

/** @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {number} w @param {number} h */
function toBox(x0, y0, x1, y1, w, h) {
  const px0 = clamp(Math.floor(x0 * w), 0, w - 1);
  const py0 = clamp(Math.floor(y0 * h), 0, h - 1);
  const px1 = clamp(Math.ceil(x1 * w) - 1, 0, w - 1);
  const py1 = clamp(Math.ceil(y1 * h) - 1, 0, h - 1);
  return px1 >= px0 && py1 >= py0 ? { x0: px0, y0: py0, x1: px1, y1: py1 } : null;
}

/** @param {import("./types.js").JointPoint[] | null | undefined} lms @param {number} w @param {number} h */
function extractRegions(lms, w, h) {
  if (!Array.isArray(lms) || lms.length === 0) {
    return { faceBox: null, torsoBox: null, subjectBox: null };
  }
  // [fx0, fy0, fx1, fy1, fn, tx0, ty0, tx1, ty1, tn, bx0, by0, bx1, by1, bn]
  const r = [1, 1, 0, 0, 0, 1, 1, 0, 0, 0, 1, 1, 0, 0, 0];
  const grow = (o, p) => {
    r[o] = Math.min(r[o], p.x);
    r[o + 1] = Math.min(r[o + 1], p.y);
    r[o + 2] = Math.max(r[o + 2], p.x);
    r[o + 3] = Math.max(r[o + 3], p.y);
    r[o + 4] += 1;
  };
  for (let id = 0; id < lms.length && id <= 28; id += 1) {
    if ((id >= 17 && id <= 22) || !isVis(lms[id])) continue;
    if (id <= 10) grow(0, lms[id]);
    if (id === 11 || id === 12 || id === 23 || id === 24) grow(5, lms[id]);
    grow(10, lms[id]);
  }
  const [sL, sR] = [lms[11], lms[12]];
  const hasS = isVis(sL) && isVis(sR);
  const pad = hasS ? clamp(Math.hypot(sL.x - sR.x, sL.y - sR.y) * 0.32, 0.04, 0.16) : 0.06;
  const fCx = (r[0] + r[2]) * 0.5;
  const fCy = (r[1] + r[3]) * 0.5;
  const fHw = Math.max((r[2] - r[0]) * 0.5 + 0.015, pad);
  const fHh = Math.max((r[3] - r[1]) * 0.5 + 0.02, pad * 1.15);
  const faceBox = r[4] > 0 ? toBox(fCx - fHw, fCy - fHh, fCx + fHw, fCy + fHh, w, h) : null;
  if (r[4] > 0) {
    grow(10, { x: fCx - fHw, y: fCy - fHh });
    grow(10, { x: fCx + fHw, y: fCy + fHh });
  }
  const hasTorso = r[9] >= 3 || hasS;
  const tx0 = r[9] >= 3 ? r[5] : hasS ? Math.min(sL.x, sR.x) : 0;
  const tx1 = r[9] >= 3 ? r[7] : hasS ? Math.max(sL.x, sR.x) : 0;
  const ty0 = r[9] >= 3 ? r[6] : hasS ? (sL.y + sR.y) * 0.5 : 0;
  const ty1 = r[9] >= 3 ? r[8] : hasS ? Math.min(1, ty0 + Math.max(0.12, (tx1 - tx0) * 0.9)) : 0;
  const ins = (tx1 - tx0) * 0.1;
  const torsoBox = hasTorso ? toBox(tx0 + ins, ty0, tx1 - ins, ty1, w, h) : null;
  const sBox =
    r[14] > 0 ? toBox(r[10] - 0.06, r[11] - 0.04, r[12] + 0.06, r[13] + 0.04, w, h) : null;
  return { faceBox, torsoBox, subjectBox: sBox };
}

/** @param {import("./engineTypes.js").FrameLightMetrics} m @param {Required<import("./engineTypes.js").FrameLightAnalysisOptions>} t @returns {import("./engineTypes.js").FrameLightStatus} */
function classifyMetrics(m, t) {
  if (m.globalLuma < t.tooDarkLuma) return "too_dark";
  const subj = m.faceLuma ?? m.torsoLuma;
  const bg = m.backgroundLuma;
  const back = bg !== null && subj !== null && bg >= t.backlightBgLuma;
  if (back && subj <= t.backlightMaxSubjectLuma && bg - subj >= t.backlightDiff) return "backlight";
  const brightScene = !m.hasFace || bg === null || bg >= t.tooBrightLuma;
  if (m.globalLuma >= t.tooBrightLuma && brightScene) return "too_bright";
  if (m.hasFace && m.faceClipRatio >= t.faceClipRatioThreshold) return "face_clipping";
  if (m.globalLuma >= t.tooBrightLuma) return "too_bright";
  if (m.figureBgContrast !== null && m.figureBgContrast <= t.lowContrastDiff) return "low_contrast";
  return "ok";
}

/** @param {import("./engineTypes.js").FrameLightAnalyzeInput} input @param {import("./engineTypes.js").FrameLightAnalysisOptions} [options] @returns {import("./engineTypes.js").FrameLightAnalysisResult} */
export function analyzeFrameLight(input, options = {}) {
  const { rgba, width, height, userLandmarks = null } = input || {};
  const w = Number.isInteger(width) ? width : 0;
  const h = Number.isInteger(height) ? height : 0;
  const buf = /** @type {Uint8ClampedArray | null | undefined} */ (rgba);
  if (!buf || typeof buf.length !== "number" || w <= 0 || h <= 0 || buf.length < w * h * 4)
    return INVALID_LIGHT_RESULT;
  const t = { ...DEFAULT_LIGHT_THRESHOLDS, ...options };
  const { faceBox, torsoBox, subjectBox } = extractRegions(userLandmarks, w, h);
  const ringX = Math.max(1, Math.floor(w * 0.12));
  const ringY = Math.max(1, Math.floor(h * 0.12));
  const s = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const luma = 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2];
      const onFace = inBox(x, y, faceBox);
      const onTorso = inBox(x, y, torsoBox);
      const bgOk = subjectBox && !inBox(x, y, subjectBox);
      const inRing = x < ringX || x >= w - ringX || y < ringY;
      const ringOk = subjectBox && !onFace && !onTorso && inRing;
      s[0] += luma;
      s[1] += onFace ? luma : 0;
      s[2] += onFace ? 1 : 0;
      s[3] += onFace && luma >= t.faceClipPixelThreshold ? 1 : 0;
      s[4] += onTorso ? luma : 0;
      s[5] += onTorso ? 1 : 0;
      s[6] += bgOk ? luma : 0;
      s[7] += bgOk ? 1 : 0;
      s[8] += ringOk ? luma : 0;
      s[9] += ringOk ? 1 : 0;
    }
  }
  const fl = s[2] > 0 ? s[1] / s[2] : null;
  const tl = s[5] > 0 ? s[4] / s[5] : null;
  const bg = s[7] >= 32 ? s[6] / s[7] : s[9] >= 16 ? s[8] / s[9] : null;
  const metrics = {
    globalLuma: s[0] / (w * h),
    faceLuma: fl,
    torsoLuma: tl,
    backgroundLuma: bg,
    faceClipRatio: s[2] > 0 ? s[3] / s[2] : 0,
    figureBgContrast: tl !== null && bg !== null ? Math.abs(tl - bg) : null,
    hasFace: s[2] > 0,
    hasTorso: s[5] > 0
  };
  const rawStatus = classifyMetrics(metrics, t);
  return { status: rawStatus, rawStatus, hintId: toHint(rawStatus), valid: true, metrics };
}

/** @param {import("./engineTypes.js").FrameLightAnalysisOptions} [options] */
export function createFrameLightAnalyzer(options = {}) {
  const t = { ...DEFAULT_LIGHT_THRESHOLDS, ...options };
  const enterN = Math.max(1, Math.round(t.enterSamples));
  const exitN = Math.max(1, Math.round(t.exitSamples));
  /** @type {{ stable: import("./engineTypes.js").FrameLightStatus, pending: import("./engineTypes.js").FrameLightStatus | null, cnt: number, ts: number | null }} */
  const st = { stable: "ok", pending: null, cnt: 0, ts: null };
  const reset = () => Object.assign(st, { stable: "ok", pending: null, cnt: 0, ts: null });
  /** @param {import("./engineTypes.js").FrameLightAnalysisResult} res @param {number | undefined} now */
  function stepHysteresis(res, now) {
    if (typeof now === "number" && Number.isFinite(now)) {
      if (st.ts !== null && (now < st.ts || now - st.ts > t.maxTemporalGapMs)) reset();
      st.ts = now;
    }
    if (!res.valid) return res;
    if (res.rawStatus === st.stable) Object.assign(st, { pending: null, cnt: 0 });
    else {
      st.cnt = st.pending === res.rawStatus ? st.cnt + 1 : 1;
      st.pending = res.rawStatus;
      if (st.cnt >= (res.rawStatus === "ok" ? exitN : enterN))
        Object.assign(st, { stable: res.rawStatus, pending: null, cnt: 0 });
    }
    return { ...res, status: st.stable, hintId: toHint(st.stable) };
  }
  /** @param {import("./engineTypes.js").FrameLightAnalyzeInput} input */
  function analyze(input) {
    return stepHysteresis(analyzeFrameLight(input, t), input?.now);
  }
  /** @param {import("./engineTypes.js").FrameLightMetrics | null | undefined} metrics @param {number} [now] */
  function analyzeMetrics(metrics, now) {
    if (!metrics || !Number.isFinite(metrics.globalLuma)) return INVALID_LIGHT_RESULT;
    const rawStatus = classifyMetrics(metrics, t);
    return stepHysteresis(
      { status: rawStatus, rawStatus, hintId: toHint(rawStatus), valid: true, metrics },
      now
    );
  }
  return { analyze, analyzeMetrics, reset, getStatus: () => st.stable };
}

/** @param {import("./engineTypes.js").EffectiveFrameHintInput} p @param {import("./engineTypes.js").FrameLightAnalysisResult | null | undefined} l @returns {import("./engineTypes.js").EffectiveFrameHintResult} */
export function resolveEffectiveFrameHint(p, l) {
  const base = { hint: p.hint, hintId: p.hintId, isLightHint: false };
  if (!l?.valid || !l.hintId || p.trackingState === "free" || p.cooldownMs > 0) return base;
  const entry = p.hintId ? POSE_HINT_DICTIONARY[p.hintId] : null;
  if (entry && entry.priority <= 5) return base;
  return { hint: LIGHT_HINT_DICTIONARY[l.hintId], hintId: l.hintId, isLightHint: true };
}
