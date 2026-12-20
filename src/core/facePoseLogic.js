/**
 * DOM-free ядро 3D/2D геометрии головы для портретного режима Face-Only (`[AI-40]`).
 * Извлекает углы Эйлера из 4×4 `facialTransformationMatrixes[0]` с fallback по 478 точкам лица
 * (профили до `±90°`), выполняет зеркалирование и fallback из 33 точек Pose.
 */

import { clamp, isJointActive } from "./poseMath.js";
import { sanitizeFaceGuideStyle, sanitizeFaceReferencePose } from "./waveBSanitizerHelpers.js";

export { sanitizeFaceGuideStyle, sanitizeFaceReferencePose };

/**
 * @typedef {import("./types.js").JointPoint} JointPoint
 * @typedef {import("./faceTypes.js").FaceReferencePose} FaceReferencePose
 */

const RAD2DEG = 180 / Math.PI;
const PROFILE_YAW_DEG = 45;
const round1 = (/** @type {number} */ v) => Math.round(v * 10) / 10;

/** @param {JointPoint | null | undefined} pt @returns {pt is JointPoint} */
const isValidPt = (pt) => Boolean(pt && Number.isFinite(pt.x) && Number.isFinite(pt.y));

/**
 * Распаковывает 16-элементный массив из `Matrix` или `ArrayLike<number>`.
 * @param {ArrayLike<number> | { data?: ArrayLike<number> } | null | undefined} raw
 * @returns {ArrayLike<number> | null}
 */
function unwrapMatrix(raw) {
  if (!raw) return null;
  if (typeof raw === "object" && "data" in raw && raw.data && raw.data.length >= 16) {
    return raw.data;
  }
  const arr = /** @type {ArrayLike<number>} */ (raw);
  return typeof arr.length === "number" && arr.length >= 16 ? arr : null;
}

/**
 * Извлекает углы ориентации головы (`yawDeg`, `pitchDeg`, `rollDeg`) из 4×4 матрицы
 * `facialTransformationMatrixes[0]` (поддерживает column-major MediaPipe и row-major до `±90°`).
 * @param {ArrayLike<number> | { data?: ArrayLike<number> } | null | undefined} rawMatrix
 * @returns {{ yawDeg: number, pitchDeg: number, rollDeg: number } | null}
 */
export function extractEulerFromFaceMatrix(rawMatrix) {
  const m = unwrapMatrix(rawMatrix);
  if (!m) return null;
  for (let i = 0; i < 16; i += 1) {
    if (typeof m[i] !== "number" || !Number.isFinite(m[i])) return null;
  }
  const colTrans = Math.hypot(m[12], m[13], m[14]);
  const rowTrans = Math.hypot(m[3], m[7], m[11]);
  const isRowMajor = rowTrans > 1e-4 && colTrans <= 1e-4;
  /** @param {number} r @param {number} c */
  const c = (r, c) => (isRowMajor ? m[r * 4 + c] : m[c * 4 + r]);
  const [r00, r01, r02, r10, r11, r12, r20, r21, r22] = [
    c(0, 0),
    c(0, 1),
    c(0, 2),
    c(1, 0),
    c(1, 1),
    c(1, 2),
    c(2, 0),
    c(2, 1),
    c(2, 2)
  ];
  const c2Len = Math.hypot(r02, r12, r22);
  if (Math.hypot(r00, r10, r20) < 1e-4 || Math.hypot(r01, r11, r21) < 1e-4 || c2Len < 1e-4) {
    return null;
  }
  return {
    yawDeg: round1(clamp(Math.atan2(r02, r22) * RAD2DEG, -90, 90)),
    pitchDeg: round1(clamp(Math.asin(clamp(r12 / c2Len, -1, 1)) * RAD2DEG, -60, 60)),
    rollDeg: round1(clamp(Math.atan2(-r10, r11) * RAD2DEG, -60, 60))
  };
}

/**
 * Вычисляет нормализованный bounding-box лица `[0..1]` по массиву точек `faceLandmarks`.
 * @param {readonly JointPoint[] | null | undefined} faceLandmarks
 * @returns {{ minX: number, minY: number, maxX: number, maxY: number } | null}
 */
export function computeFaceBoundingBox(faceLandmarks) {
  if (!Array.isArray(faceLandmarks) || faceLandmarks.length === 0) return null;
  let [minX, minY, maxX, maxY, count] = [Infinity, Infinity, -Infinity, -Infinity, 0];
  for (let i = 0; i < faceLandmarks.length; i += 1) {
    const pt = faceLandmarks[i];
    if (!isValidPt(pt)) continue;
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
    count += 1;
  }
  if (count < 4 || maxX <= minX || maxY <= minY) return null;
  return {
    minX: clamp(minX, 0, 1),
    minY: clamp(minY, 0, 1),
    maxX: clamp(maxX, 0, 1),
    maxY: clamp(maxY, 0, 1)
  };
}

/**
 * Fallback-расчёт углов Эйлера по 3D/2D точкам лица (поддерживает профили до `±90°`).
 * @param {readonly JointPoint[] | null | undefined} lms
 * @returns {{ yawDeg: number, pitchDeg: number, rollDeg: number } | null}
 */
export function extractEulerFromFaceLandmarks(lms) {
  const box = computeFaceBoundingBox(lms);
  if (!box || !lms) return null;
  const cx = (box.minX + box.maxX) * 0.5;
  const cy = (box.minY + box.maxY) * 0.5;
  const rx = Math.max(0.04, (box.maxX - box.minX) * 0.5);
  const ry = Math.max(0.04, (box.maxY - box.minY) * 0.5);
  /** @param {number} idx */
  const pt = (idx) => (isValidPt(lms[idx]) ? lms[idx] : null);
  const [nose, forehead, chin, eyeR, eyeL, cheekR, cheekL] = [
    pt(1),
    pt(10),
    pt(152),
    pt(33),
    pt(263),
    pt(234),
    pt(454)
  ];

  let rollRad = 0;
  if (eyeR && eyeL && eyeL.x - eyeR.x > 0.025) {
    rollRad = Math.atan2(eyeL.y - eyeR.y, eyeL.x - eyeR.x);
  } else if (forehead && chin && chin.y - forehead.y > 0.03) {
    rollRad = Math.atan2(-(chin.x - forehead.x), chin.y - forehead.y);
  }

  let yawDeg = 0;
  const cheekZ =
    cheekR && cheekL && Number.isFinite(cheekR.z) && Number.isFinite(cheekL.z)
      ? (cheekL.z ?? 0) - (cheekR.z ?? 0)
      : 0;
  if (cheekR && cheekL && Math.abs(cheekZ) > 0.005) {
    yawDeg = clamp(Math.atan2(cheekZ, Math.max(0.001, cheekL.x - cheekR.x)) * RAD2DEG, -90, 90);
  } else if (nose) {
    const relX = (nose.x - cx) * Math.cos(-rollRad) - (nose.y - cy) * Math.sin(-rollRad);
    yawDeg = clamp(Math.asin(clamp(relX / rx, -1, 1)) * RAD2DEG, -90, 90);
  }
  if (Math.abs(yawDeg) >= 50 && forehead && chin && chin.y - forehead.y > 0.03) {
    rollRad = Math.atan2(-(chin.x - forehead.x), chin.y - forehead.y);
  }

  let pitchDeg = 0;
  const headZ =
    forehead && chin && Number.isFinite(forehead.z) && Number.isFinite(chin.z)
      ? (forehead.z ?? 0) - (chin.z ?? 0)
      : 0;
  if (forehead && chin && Math.abs(headZ) > 0.005) {
    pitchDeg = clamp(Math.atan2(headZ, Math.max(0.001, chin.y - forehead.y)) * RAD2DEG, -60, 60);
  } else if (nose) {
    const relY = ((nose.x - cx) * Math.sin(-rollRad) + (nose.y - cy) * Math.cos(-rollRad)) / ry;
    pitchDeg = clamp((0.08 - relY) * 70, -60, 60);
  }
  return {
    yawDeg: round1(yawDeg),
    pitchDeg: round1(pitchDeg),
    rollDeg: round1(clamp(rollRad * RAD2DEG, -60, 60))
  };
}

/**
 * Извлекает санитизированный `FaceReferencePose` из результата детекции `FaceLandmarker`.
 * @param {{
 *   faceLandmarks?: readonly JointPoint[] | readonly (readonly JointPoint[])[] | null,
 *   transformationMatrix?: ArrayLike<number> | { data?: ArrayLike<number> } | null,
 *   facialTransformationMatrixes?: readonly ({ data?: ArrayLike<number> } | ArrayLike<number>)[] | null
 * } | null | undefined} detection
 * @returns {FaceReferencePose | null}
 */
export function extractFacePoseFromDetection(detection) {
  if (!detection) return null;
  const raw = detection.faceLandmarks;
  const lms = Array.isArray(raw) && Array.isArray(raw[0]) ? raw[0] : raw;
  if (!Array.isArray(lms) || lms.length === 0) return null;
  const pts = /** @type {readonly JointPoint[]} */ (lms);
  const box = computeFaceBoundingBox(pts);
  if (!box) return null;

  const matrix = detection.transformationMatrix ?? detection.facialTransformationMatrixes?.[0];
  const euler = extractEulerFromFaceMatrix(matrix) || extractEulerFromFaceLandmarks(pts);
  if (!euler) return null;

  const [cx, cy] = [(box.minX + box.maxX) * 0.5, (box.minY + box.maxY) * 0.5];
  const rx = clamp((box.maxX - box.minX) * 0.5, 0.04, 0.55);
  const ry = clamp((box.maxY - box.minY) * 0.5, 0.04, 0.55);
  const rollRad = (euler.rollDeg * Math.PI) / 180;
  const [cosR, sinR] = [Math.cos(-rollRad), Math.sin(-rollRad)];

  const [eyeR, eyeL, nose] = [
    isValidPt(pts[33]) ? pts[33] : null,
    isValidPt(pts[263]) ? pts[263] : null,
    isValidPt(pts[1]) ? pts[1] : null
  ];
  const eyeLineY =
    eyeR && eyeL
      ? clamp(
          (((eyeR.x + eyeL.x) * 0.5 - cx) * sinR + ((eyeR.y + eyeL.y) * 0.5 - cy) * cosR) / ry,
          -0.5,
          0.5
        )
      : -0.1;
  const noseOffsetX = nose
    ? clamp(((nose.x - cx) * cosR - (nose.y - cy) * sinR) / rx, -1, 1)
    : clamp(Math.sin((euler.yawDeg * Math.PI) / 180), -1, 1);

  return sanitizeFaceReferencePose({
    yawDeg: euler.yawDeg,
    pitchDeg: euler.pitchDeg,
    rollDeg: euler.rollDeg,
    centerX: cx,
    centerY: cy,
    radiusX: rx,
    radiusY: ry,
    eyeLineY,
    noseOffsetX,
    isProfile: Math.abs(euler.yawDeg) >= PROFILE_YAW_DEG,
    autoDetected: true
  });
}

/**
 * Зеркально отражает эталон лица по горизонтали без мутации входа.
 * @param {FaceReferencePose | null | undefined} faceData
 * @returns {FaceReferencePose | null}
 */
export function mirrorFaceReferencePose(faceData) {
  const clean = sanitizeFaceReferencePose(faceData);
  if (!clean) return null;
  return sanitizeFaceReferencePose({
    ...clean,
    centerX: 1 - clean.centerX,
    yawDeg: clean.yawDeg === 0 ? 0 : -clean.yawDeg,
    rollDeg: clean.rollDeg === 0 ? 0 : -clean.rollDeg,
    noseOffsetX: clean.noseOffsetX === 0 ? 0 : -clean.noseOffsetX
  });
}

/**
 * Резервная оценка `FaceReferencePose` по 33 точкам скелета BlazePose (`autoDetected: false`).
 * @param {readonly JointPoint[] | null | undefined} landmarks
 * @returns {FaceReferencePose | null}
 */
export function deriveFallbackFaceDataFromPoseLandmarks(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length < 13) return null;
  const nose = landmarks[0];
  if (!isJointActive(nose) || !isValidPt(nose)) return null;
  /** @param {number} i */
  const act = (i) => (isJointActive(landmarks[i]) ? landmarks[i] : null);
  const [eyeL, eyeR, earL, earR, shL, shR] = [act(2), act(5), act(7), act(8), act(11), act(12)];
  const earSpan = earL && earR ? Math.hypot(earL.x - earR.x, earL.y - earR.y) : 0;
  const eyeSpan = eyeL && eyeR ? Math.hypot(eyeL.x - eyeR.x, eyeL.y - eyeR.y) : 0;
  const shSpan = shL && shR ? Math.hypot(shL.x - shR.x, shL.y - shR.y) : 0;
  const baseR =
    earSpan > 0.03
      ? earSpan * 0.62
      : eyeSpan > 0.02
        ? eyeSpan * 1.35
        : shSpan > 0.05
          ? shSpan * 0.34
          : 0.14;
  const radiusX = clamp(baseR, 0.06, 0.36);
  const radiusY = clamp(baseR * 1.18, 0.07, 0.4);
  const centerX = clamp(eyeL && eyeR ? (eyeL.x + eyeR.x) * 0.5 : nose.x, 0, 1);
  const centerY = clamp(nose.y - radiusY * 0.06, 0, 1);
  const rollDeg =
    eyeL && eyeR && eyeL.x - eyeR.x > 0.015
      ? clamp(Math.atan2(eyeL.y - eyeR.y, eyeL.x - eyeR.x) * RAD2DEG, -60, 60)
      : 0;
  const noseOffsetX = clamp((nose.x - centerX) / radiusX, -1, 1);
  const yawDeg = clamp(Math.asin(noseOffsetX) * RAD2DEG, -90, 90);
  return sanitizeFaceReferencePose({
    yawDeg,
    pitchDeg: 0,
    rollDeg,
    centerX,
    centerY,
    radiusX,
    radiusY,
    eyeLineY: -0.1,
    noseOffsetX,
    isProfile: Math.abs(yawDeg) >= PROFILE_YAW_DEG,
    autoDetected: false
  });
}
