/**
 * DOM-free чистая логика нативного ядра камеры Android (Шаг 4 v1.5):
 * геометрия превью/снимка (`scaleX`, `isReversedHorizontal`, X-Ray кроп-ремап),
 * решения crash-guard GPU→CPU (Mali/PowerVR), нормализация телеметрии,
 * ошибки камеры RU/EN, границы вьюпорта и адаптивный порог устаревания.
 */
import { classifyCameraError } from "./cameraHudLogic.js";
import { TOTAL_LANDMARKS } from "./constants.js";
import { clamp, cloneLandmarks } from "./poseMath.js";

export const STALE_TELEMETRY_MS = 450;
export const STALE_TELEMETRY_CPU_MS = 1000;
const FACE_TOTAL_LANDMARKS = 478;
const GPU_BLOCKLIST_RE =
  /powervr|mali[- ]?(?:400|450|t6\d\d|t7\d\d|t8\d\d)|adreno\s*(?:\(tm\)\s*)?(?:3\d\d|4\d\d|505|506)|vivante|swiftshader|llvmpipe/i;
const ERROR_NAME_BY_CODE = Object.freeze({
  permission_denied: "NotAllowedError",
  camera_not_found: "NotFoundError",
  camera_busy: "NotReadableError",
  camera_timeout: "CameraStartTimeoutError",
  unsupported: "UnsupportedCameraError",
  hardware_error: "HardwareCameraError"
});

/**
 * @typedef {{ probeInFlight?: boolean, gpuDisabledPermanent?: boolean, storedAppVersion?: string | null, currentAppVersion?: string, glRenderer?: string | null }} NativeMlDelegateInput
 * @typedef {{ delegate: "gpu" | "cpu", setProbeInFlight: boolean, clearProbe: boolean, markPermanentDisabled: boolean, resetStoredVersion: boolean, fallbackReason: string | null }} NativeMlDelegateDecision
 * @typedef {{ sessionId: number, connectGen: number, frameId: number, configRevision: number, activeModel: import("./cameraAdapterTypes.js").CameraActiveVideoModel, frameDims: import("./cameraAdapterTypes.js").CameraFrameDims, candidates: import("./types.js").JointPoint[][], resolveWorldLandmarks: (pose: import("./types.js").JointPoint[] | null) => import("./types.js").JointPoint[] | null, faceDetection: import("./cameraAdapterTypes.js").CameraFaceDetectionSnapshot | null, lightByCandidate: Array<import("./engineTypes.js").FrameLightMetrics | null>, frameLightFallback: import("./engineTypes.js").FrameLightMetrics | null, sharpnessByCandidate: Array<import("./blinkBlurGateLogic.js").LaplacianSharpnessResult | null>, frameSharpnessFallback: import("./blinkBlurGateLogic.js").LaplacianSharpnessResult | null, receivedAtMs: number }} NormalizedNativeTelemetryPacket
 */

/** @param {{ facingMode?: string | null, mirrorFrontCamera?: boolean }} [input] @returns {1 | -1} */
export function computePreviewScaleX(input = {}) {
  return input.facingMode === "user" && input.mirrorFrontCamera === false ? -1 : 1;
}

/** @param {{ facingMode?: string | null, mirrorCamera?: boolean }} [input] @returns {boolean} */
export function computeCaptureReversedHorizontal(input = {}) {
  return input.facingMode === "user" ? Boolean(input.mirrorCamera) : false;
}

/**
 * Пересчитывает нормализованные `[0..1]` координаты скелета из upright ViewPort-кадра
 * в координаты обрезанного `aspectRatio`-снимка (для X-Ray), не мутируя исходный массив.
 * @param {import("./types.js").JointPoint[] | null | undefined} landmarks
 * @param {import("./cameraAdapterTypes.js").NativeFrameCropRect | null | undefined} crop
 * @returns {import("./types.js").JointPoint[] | null}
 */
export function remapLandmarksToAspectCrop(landmarks, crop) {
  if (!Array.isArray(landmarks)) return null;
  const cloned = cloneLandmarks(landmarks);
  if (!crop || typeof crop !== "object") return cloned;
  const { sx, sy, sw, sh, srcWidth, srcHeight } = crop;
  const valid =
    [sx, sy, sw, sh, srcWidth, srcHeight].every(Number.isFinite) &&
    srcWidth > 0 &&
    srcHeight > 0 &&
    sw > 0 &&
    sh > 0;
  if (!valid) return cloned;
  const [nx, ny, nw, nh] = [sx / srcWidth, sy / srcHeight, sw / srcWidth, sh / srcHeight];
  if (
    Math.abs(nx) < 1e-6 &&
    Math.abs(ny) < 1e-6 &&
    Math.abs(nw - 1) < 1e-6 &&
    Math.abs(nh - 1) < 1e-6
  ) {
    return cloned;
  }
  return cloned.map((pt) => {
    const rx = Number.isFinite(pt.x) ? (pt.x - nx) / nw : 0.5;
    const ry = Number.isFinite(pt.y) ? (pt.y - ny) / nh : 0.5;
    return {
      x: Number.isFinite(rx) ? clamp(rx, -0.5, 1.5) : 0.5,
      y: Number.isFinite(ry) ? clamp(ry, -0.5, 1.5) : 0.5,
      z: Number.isFinite(pt.z ?? 0) ? (pt.z ?? 0) : 0,
      visibility: Number.isFinite(pt.visibility ?? 1) ? (pt.visibility ?? 1) : 0
    };
  });
}

/** @param {NativeMlDelegateInput} [input] @returns {NativeMlDelegateDecision} */
export function resolveNativeMlDelegateDecision(input = {}) {
  const renderer = typeof input.glRenderer === "string" ? input.glRenderer.trim() : "";
  const make = (delegate, overrides) => ({
    delegate,
    setProbeInFlight: false,
    clearProbe: false,
    markPermanentDisabled: false,
    resetStoredVersion: false,
    fallbackReason: null,
    ...overrides
  });
  if (renderer && GPU_BLOCKLIST_RE.test(renderer)) {
    return make("cpu", {
      clearProbe: Boolean(input.probeInFlight),
      fallbackReason: "gpu_blocklist"
    });
  }
  const stored = typeof input.storedAppVersion === "string" ? input.storedAppVersion.trim() : "";
  const cur = typeof input.currentAppVersion === "string" ? input.currentAppVersion.trim() : "";
  if (stored && cur && stored !== cur) {
    return make("gpu", { setProbeInFlight: true, resetStoredVersion: true });
  }
  if (input.probeInFlight) {
    return make("cpu", {
      clearProbe: true,
      markPermanentDisabled: true,
      fallbackReason: "crash_guard"
    });
  }
  if (input.gpuDisabledPermanent) return make("cpu", { fallbackReason: "cached_disabled" });
  return make("gpu", { setProbeInFlight: true });
}

/** @param {unknown} flat @param {number} count @returns {import("./types.js").JointPoint[] | null} */
function decodeFlatLandmarks(flat, count) {
  if (!Array.isArray(flat) || flat.length < count * 4) return null;
  /** @type {import("./types.js").JointPoint[]} */
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const [x, y, z, v] = [
      Number(flat[i * 4]),
      Number(flat[i * 4 + 1]),
      Number(flat[i * 4 + 2]),
      Number(flat[i * 4 + 3])
    ];
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    out.push({
      x,
      y,
      z: Number.isFinite(z) ? z : 0,
      visibility: Number.isFinite(v) ? clamp(v, 0, 1) : 1
    });
  }
  return out;
}

/** @param {unknown} raw @returns {import("./engineTypes.js").FrameLightMetrics | null} */
function normalizeLightMetrics(raw) {
  if (!raw || typeof raw !== "object") return null;
  const r = /** @type {Record<string, unknown>} */ (raw);
  const g = Number(r.globalLuma);
  if (!Number.isFinite(g)) return null;
  const opt = (/** @type {unknown} */ v) =>
    typeof v === "number" && Number.isFinite(v) ? v : null;
  const clip = Number(r.faceClipRatio);
  return {
    globalLuma: clamp(g, 0, 255),
    faceLuma: opt(r.faceLuma),
    torsoLuma: opt(r.torsoLuma),
    backgroundLuma: opt(r.backgroundLuma),
    faceClipRatio: Number.isFinite(clip) ? clamp(clip, 0, 1) : 0,
    figureBgContrast: opt(r.figureBgContrast),
    hasFace: Boolean(r.hasFace),
    hasTorso: Boolean(r.hasTorso)
  };
}

/** @param {unknown} raw @returns {import("./blinkBlurGateLogic.js").LaplacianSharpnessResult | null} */
function normalizeSharpness(raw) {
  if (!raw || typeof raw !== "object") return null;
  const r = /** @type {Record<string, unknown>} */ (raw);
  const [v, c] = [Number(r.variance), Number(r.sampleCount)];
  if (!r.valid || !Number.isFinite(v) || !Number.isFinite(c) || c <= 0) return null;
  return {
    valid: true,
    variance: Math.max(0, v),
    sampleCount: Math.trunc(c),
    usedRoi: Boolean(r.usedRoi)
  };
}

/** @param {unknown} rawFace @param {number} receivedAtMs @returns {import("./cameraAdapterTypes.js").CameraFaceDetectionSnapshot | null} */
function normalizeFacePayload(rawFace, receivedAtMs) {
  if (!rawFace || typeof rawFace !== "object") return null;
  const rf = /** @type {Record<string, unknown>} */ (rawFace);
  let faceLandmarks =
    Array.isArray(rf.landmarksFlat) && rf.landmarksFlat.length >= 12
      ? decodeFlatLandmarks(rf.landmarksFlat, Math.floor(rf.landmarksFlat.length / 4))
      : null;
  if (!faceLandmarks && Array.isArray(rf.eyeLandmarks) && rf.eyeLandmarks.length > 0) {
    const sparse = Array.from({ length: FACE_TOTAL_LANDMARKS }, () => ({
      x: Number.NaN,
      y: Number.NaN,
      z: 0,
      visibility: 0
    }));
    let hits = 0;
    for (const item of rf.eyeLandmarks) {
      if (!item || typeof item !== "object") continue;
      const e = /** @type {Record<string, unknown>} */ (item);
      const [idx, x, y, z] = [Number(e.index), Number(e.x), Number(e.y), Number(e.z ?? 0)];
      if (
        Number.isInteger(idx) &&
        idx >= 0 &&
        idx < FACE_TOTAL_LANDMARKS &&
        Number.isFinite(x) &&
        Number.isFinite(y)
      ) {
        sparse[idx] = { x, y, z: Number.isFinite(z) ? z : 0, visibility: 1 };
        hits += 1;
      }
    }
    if (hits > 0) faceLandmarks = sparse;
  }
  const cleanBs = Array.isArray(rf.blendshapes)
    ? rf.blendshapes
        .filter(
          (b) =>
            b &&
            typeof b === "object" &&
            typeof b.categoryName === "string" &&
            b.categoryName &&
            Number.isFinite(Number(b.score))
        )
        .map((b) => ({ categoryName: String(b.categoryName), score: clamp(Number(b.score), 0, 1) }))
    : [];
  const blendshapes = cleanBs.length > 0 ? cleanBs : null;
  const rawMat =
    Array.isArray(rf.transformationMatrix) && rf.transformationMatrix.length === 16
      ? rf.transformationMatrix.map(Number)
      : null;
  const transformationMatrix = rawMat && rawMat.every(Number.isFinite) ? rawMat : null;
  if (!faceLandmarks && !blendshapes && !transformationMatrix) return null;
  return {
    result: { faceLandmarks, blendshapes, transformationMatrix, attempted: true, status: "gpu" },
    timestampMs: receivedAtMs
  };
}

/** @param {unknown} raw @param {number} [receivedAtMs] @returns {NormalizedNativeTelemetryPacket} */
export function normalizeNativeTelemetryPacket(raw, receivedAtMs = Date.now()) {
  const safeNow = Number.isFinite(receivedAtMs) ? receivedAtMs : 0;
  if (!raw || typeof raw !== "object") {
    return {
      sessionId: 0,
      connectGen: 0,
      frameId: 0,
      configRevision: 0,
      activeModel: "none",
      frameDims: { width: 0, height: 0, aspect: 1 },
      candidates: [],
      resolveWorldLandmarks: () => null,
      faceDetection: null,
      lightByCandidate: [],
      frameLightFallback: null,
      sharpnessByCandidate: [],
      frameSharpnessFallback: null,
      receivedAtMs: safeNow
    };
  }
  const r = /** @type {Record<string, unknown>} */ (raw);
  const activeModel =
    r.activeModel === "pose" || r.activeModel === "face" || r.activeModel === "none"
      ? r.activeModel
      : "none";
  const d = /** @type {{ width?: unknown, height?: unknown } | null} */ (
    r.frameDims && typeof r.frameDims === "object" ? r.frameDims : null
  );
  const [w, h] = [Number(d?.width), Number(d?.height)];
  const frameDims =
    Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0
      ? { width: Math.round(w), height: Math.round(h), aspect: w / h }
      : { width: 0, height: 0, aspect: 1 };
  /** @type {import("./types.js").JointPoint[][]} */
  const candidates = [];
  /** @type {WeakMap<import("./types.js").JointPoint[], import("./types.js").JointPoint[]>} */
  const worldMap = new WeakMap();
  const rawCands = Array.isArray(r.candidatesFlat) ? r.candidatesFlat : [];
  const rawWorlds = Array.isArray(r.worldCandidatesFlat) ? r.worldCandidatesFlat : [];
  const rawLight = Array.isArray(r.lightByCandidate) ? r.lightByCandidate : [];
  const rawSharp = Array.isArray(r.sharpnessByCandidate) ? r.sharpnessByCandidate : [];
  /** @type {(import("./engineTypes.js").FrameLightMetrics | null)[]} */
  const lightByCandidate = [];
  /** @type {(import("./blinkBlurGateLogic.js").LaplacianSharpnessResult | null)[]} */
  const sharpnessByCandidate = [];
  for (let i = 0; i < rawCands.length; i += 1) {
    const pose = decodeFlatLandmarks(rawCands[i], TOTAL_LANDMARKS);
    if (!pose) continue;
    candidates.push(pose);
    const world = decodeFlatLandmarks(rawWorlds[i], TOTAL_LANDMARKS);
    if (world) worldMap.set(pose, world);
    if (i < rawLight.length) lightByCandidate.push(normalizeLightMetrics(rawLight[i]));
    if (i < rawSharp.length) sharpnessByCandidate.push(normalizeSharpness(rawSharp[i]));
  }
  const num = (/** @type {unknown} */ v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    sessionId: num(r.sessionId),
    connectGen: num(r.connectGen),
    frameId: num(r.frameId),
    configRevision: num(r.configRevision),
    activeModel,
    frameDims,
    candidates,
    resolveWorldLandmarks: (pose) => (pose ? (worldMap.get(pose) ?? null) : null),
    faceDetection: normalizeFacePayload(r.face, safeNow),
    lightByCandidate,
    frameLightFallback: normalizeLightMetrics(r.frameLightFallback),
    sharpnessByCandidate,
    frameSharpnessFallback: normalizeSharpness(r.frameSharpnessFallback),
    receivedAtMs: safeNow
  };
}

/** @param {string | null | undefined} errorCode @param {string | null | undefined} [errorMessage] @param {unknown} [lang] */
export function mapNativeCameraError(errorCode, errorMessage = "", lang = "RU") {
  const code = typeof errorCode === "string" ? errorCode.trim().toLowerCase() : "";
  const rawMsg = typeof errorMessage === "string" ? errorMessage.trim() : "";
  const msg = lang === "EN" && /[А-Яа-яЁё]/.test(rawMsg) ? "" : rawMsg;
  const rawError = new Error(msg || (lang === "EN" ? "" : code || "Native camera error"));
  rawError.name =
    ERROR_NAME_BY_CODE[/** @type {keyof typeof ERROR_NAME_BY_CODE} */ (code)] ||
    "NativeCameraError";
  const errorInfo = classifyCameraError(rawError, code !== "unsupported", true, lang);
  return { rawError, errorInfo, error: errorInfo.message, timedOut: code === "camera_timeout" };
}

/** @param {{ x?: number, y?: number, left?: number, top?: number, width?: number, height?: number } | null | undefined} rect @param {number} [dpr] @returns {import("./cameraAdapterTypes.js").NativeViewportBounds | null} */
export function normalizeNativeViewportBounds(rect, dpr = 1) {
  if (!rect || typeof rect !== "object") return null;
  const [x, y, width, height] = [
    Number(rect.x ?? rect.left ?? 0),
    Number(rect.y ?? rect.top ?? 0),
    Number(rect.width),
    Number(rect.height)
  ];
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null;
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? clamp(dpr, 0.5, 6) : 1;
  const r2 = (/** @type {number} */ v) => Math.round(v * 100) / 100;
  return {
    x: r2(x),
    y: r2(y),
    width: r2(width),
    height: r2(height),
    dpr: Math.round(safeDpr * 1000) / 1000
  };
}

/** @param {string | null | undefined} mlDelegate @returns {number} */
export function resolveStaleTelemetryThresholdMs(mlDelegate) {
  return mlDelegate === "cpu" ? STALE_TELEMETRY_CPU_MS : STALE_TELEMETRY_MS;
}
