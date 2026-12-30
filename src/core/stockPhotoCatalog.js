import { EDITABLE_JOINTS } from "./constants.js";
import { PACK_FACE_CALIBRATIONS, PACK_PHOTO_CALIBRATIONS } from "./packPhotoCalibrations.js";
import { buildFullPose, cloneLandmarks } from "./poseMath.js";

const STOCK_VISIBILITY_THRESHOLD = 0.5;
const DEFAULT_STOCK_ASPECT = 538 / 720;
const CLOSEUP_ZERO_JOINTS = [25, 26, 27, 28];
const WAIST_ZERO_JOINTS = [27, 28];

/** 6 core presets calibrated by scripts/calibrate-presets.mjs (Heavy + Flip TTA). */
const RAW_PRESET_ROWS = [
  "./assets/images/pose-chair-sit.webp|538|720|0.4921,0.4181,0.9999,0.6883,0.5333,1,0.3927,0.5311,1,0.835,0.6533,0.971,0.2756,0.6724,0.9601,0.6608,0.5607,0.9944,0.3522,0.7493,0.9627,0.607,0.8396,0.9985,0.4341,0.827,0.9987,0.5529,1,0.0383,0.5755,0.9525,0.55,0.4955,1,0.0109,0.5331,1,0.0084|1",
  "./assets/images/pose-closeup-portrait.webp|538|720|0.4653,0.4366,0.9923,0.8968,0.6672,0.9932,0.2712,0.7036,0.9976,0.9552,1,0.0669,0.2585,1,0.9418,0.9311,1,0.0067,0.4361,0.7578,0.8026,0.8358,1,0.044,0.4804,1,0.0597,0.8243,1,0.0026,0.4908,1,0.0015,0.928,1,0.0016,0.5646,1,0.001|1",
  "./assets/images/pose-half-turn.webp|538|720|0.4927,0.2194,1,0.6051,0.3021,1,0.4391,0.3075,0.9999,0.6411,0.4228,0.9903,0.4371,0.4189,0.2034,0.4829,0.4476,0.9849,0.4119,0.4625,0,0.5516,0.5462,0.9999,0.4594,0.5466,0.9999,0.571,0.7125,0.961,0.4775,0.7118,0.5811,0.592,0.8798,0.966,0.512,0.8619,0.8267|1",
  "./assets/images/pose-in-motion.webp|538|720|0.5254,0.2866,1,0.5643,0.3704,1,0.4282,0.3551,1,0.5974,0.4624,0.723,0.3821,0.4383,0.9707,0.6361,0.5307,0.9566,0.4602,0.4405,0.9917,0.5327,0.5382,1,0.4639,0.5398,1,0.4714,0.6608,0.8497,0.5174,0.6685,0.9429,0.3853,0.7561,0.6782,0.5751,0.8141,0.9717|1",
  "./assets/images/pose-stand-straight.webp|538|720|0.5079,0.2656,0.9999,0.6063,0.3456,1,0.4312,0.346,1,0.6482,0.4522,0.9631,0.4019,0.455,0.9475,0.5796,0.4697,0.9867,0.3863,0.5538,0.9572,0.5575,0.5583,0.9999,0.4503,0.5544,0.9999,0.5521,0.7324,0.8278,0.4159,0.7214,0.8669,0.5256,0.8647,0.8032,0.372,0.875,0.8875|1",
  "./assets/images/pose-wall-lean.webp|538|720|0.5299,0.2271,0.9998,0.6679,0.3206,0.9999,0.4649,0.3263,1,0.6702,0.438,0.9163,0.407,0.4404,0.9343,0.6315,0.5311,0.9264,0.3702,0.5478,0.9683,0.5636,0.5581,1,0.4504,0.5417,1,0.5366,0.7372,0.8745,0.4393,0.7289,0.9108,0.4109,0.8418,0.9029,0.4584,0.8701,0.9396|1"
];

/** @typedef {{ readonly w: number, readonly h: number, readonly data: string, readonly detected?: boolean, readonly curated?: boolean }} StockPhotoCalibration */

/** @type {Readonly<Record<string, StockPhotoCalibration>>} */
export const STOCK_PHOTO_CALIBRATIONS = Object.freeze({
  ...Object.fromEntries(
    RAW_PRESET_ROWS.map((row) => {
      const [url, w, h, data, det] = row.split("|");
      return [url, Object.freeze({ w: Number(w), h: Number(h), data, detected: det !== "0" })];
    })
  ),
  ...PACK_PHOTO_CALIBRATIONS
});

/** @param {string | null | undefined} photoUrl @returns {number} */
export function getStockPhotoAspect(photoUrl) {
  const entry = photoUrl ? STOCK_PHOTO_CALIBRATIONS[photoUrl] : null;
  return entry && entry.w > 0 && entry.h > 0 ? entry.w / entry.h : DEFAULT_STOCK_ASPECT;
}

/** @param {string | null | undefined} photoUrl @returns {boolean} */
export function isStockPhotoCalibratedPose(photoUrl) {
  const entry = photoUrl ? STOCK_PHOTO_CALIBRATIONS[photoUrl] : null;
  return Boolean(entry && entry.detected !== false);
}

/** @param {string | null | undefined} photoUrl @returns {import("./faceTypes.js").FaceReferencePose | null} */
export function getStockPhotoFaceData(photoUrl) {
  const face = photoUrl ? PACK_FACE_CALIBRATIONS[photoUrl] : null;
  return face ? { ...face } : null;
}

/**
 * Applies honest visibility cutoff (< 0.5 -> 0, out-of-frame -> 0) and framing mask.
 * @param {import("./types.js").JointPoint[]} landmarks
 * @param {import("./types.js").PoseFraming | string | null | undefined} [framing]
 * @returns {import("./types.js").JointPoint[]}
 */
export function applyFramingVisibilityMask(landmarks, framing = "full") {
  const masked = cloneLandmarks(landmarks);
  for (let i = 0; i < masked.length; i += 1) {
    const pt = masked[i];
    const vis = pt.visibility ?? 0;
    const inFrame = pt.x >= 0 && pt.x <= 1 && pt.y >= 0 && pt.y <= 1;
    if (!Number.isFinite(vis) || vis < STOCK_VISIBILITY_THRESHOLD || !inFrame) {
      masked[i] = { ...pt, visibility: 0 };
    }
  }
  const zeroList =
    framing === "closeup" ? CLOSEUP_ZERO_JOINTS : framing === "waist" ? WAIST_ZERO_JOINTS : [];
  for (const idx of zeroList) {
    if (masked[idx]) masked[idx] = { ...masked[idx], visibility: 0 };
  }
  return masked;
}

/**
 * Decodes 33-point MediaPipe landmarks for a stock photo and applies framing visibility mask.
 * @param {string} photoUrl
 * @param {import("./types.js").PoseFraming | string | null | undefined} [framing]
 * @returns {import("./types.js").JointPoint[]}
 */
export function decodeStockPhotoLandmarks(photoUrl, framing = "full") {
  const entry = STOCK_PHOTO_CALIBRATIONS[photoUrl];
  if (!entry) throw new Error(`Unknown stock photo in STOCK_PHOTO_CALIBRATIONS: ${photoUrl}`);
  const nums = entry.data.split(",").map(Number);
  /** @type {Record<number, [number, number, number]>} */
  const pts = {};
  for (let i = 0; i < EDITABLE_JOINTS.length; i += 1) {
    const idx = EDITABLE_JOINTS[i];
    pts[idx] = [nums[i * 3] ?? 0.5, nums[i * 3 + 1] ?? 0.5, nums[i * 3 + 2] ?? 0];
  }
  return applyFramingVisibilityMask(buildFullPose(pts), framing);
}
