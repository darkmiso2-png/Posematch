/** Calibrates all 121 stock & pack WebP photos via real MediaPipe Heavy+FlipTTA & FaceLandmarker. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAnatomyValidator } from "../src/core/anatomyValidator.js";
import { EDITABLE_JOINTS } from "../src/core/constants.js";
import { PACK_PHOTO_CALIBRATIONS } from "../src/core/packPhotoCalibrations.js";
import { buildFullPose } from "../src/core/poseMath.js";
import { applyFramingVisibilityMask } from "../src/core/stockPhotoCatalog.js";
import { computeVisibilityMask } from "../src/core/visibilityMasking.js";
import { sanitizeFaceReferencePose } from "../src/core/waveBSanitizerHelpers.js";
import { writeCompactManifest } from "./export-content-packs.mjs";
import { withPresetsMpBrowser } from "./qa-presets-mp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const IMAGES_DIR = path.join(ROOT_DIR, "assets", "images");
const MANIFEST_PATH = path.join(ROOT_DIR, "scripts", "content-packs-manifest.json");
const CATALOG_PATH = path.join(ROOT_DIR, "src", "core", "stockPhotoCatalog.js");
const PACK_CAL_PATH = path.join(ROOT_DIR, "src", "core", "packPhotoCalibrations.js");
const ZERO_ROW = Array.from({ length: EDITABLE_JOINTS.length }, () => "0.5,0.5,0").join(",");
/** @type {Record<string, { framing: "full" | "waist" | "closeup", mode: "skeleton" | "face" }>} */
const PRESET_META = {
  "pose-chair-sit.webp": { framing: "waist", mode: "skeleton" },
  "pose-closeup-portrait.webp": { framing: "closeup", mode: "face" },
  "pose-half-turn.webp": { framing: "full", mode: "skeleton" },
  "pose-in-motion.webp": { framing: "full", mode: "skeleton" },
  "pose-stand-straight.webp": { framing: "full", mode: "skeleton" },
  "pose-wall-lean.webp": { framing: "full", mode: "skeleton" }
};

/** @param {number} n @param {number} [scale] */
const fmtNum = (n, scale = 10000) => {
  if (!Number.isFinite(n)) return "0";
  const r = Math.round(n * scale) / scale;
  return Object.is(r, -0) ? "0" : String(r);
};

/** @param {Array<{ x: number, y: number, visibility?: number }>} lms @returns {number | null} */
function findDarkSeatedKneeIndex(lms) {
  const [lSh, rSh, lHip, rHip] = [lms[11], lms[12], lms[23], lms[24]];
  if (!lSh || !rSh || !lHip || !rHip) return null;
  if ((lHip.visibility ?? 0) < 0.95 || (rHip.visibility ?? 0) < 0.95) return null;
  const [shY, hipY] = [(lSh.y + rSh.y) * 0.5, (lHip.y + rHip.y) * 0.5];
  if (hipY < 0.8 || hipY <= shY) return null;
  if ((lms[25]?.visibility ?? 0) >= 0.5 || (lms[26]?.visibility ?? 0) >= 0.5) return null;
  const maxKneeDelta = Math.max(0.06, hipY - shY) * 0.56;
  let [bestIdx, bestVis] = [/** @type {number | null} */ (null), 0.05];
  for (const idx of [25, 26]) {
    const [pt, v] = [lms[idx], lms[idx]?.visibility ?? 0];
    if (pt && v >= bestVis && pt.x >= 0.05 && pt.x <= 0.95 && pt.y > hipY && pt.y <= 0.96 && pt.y - hipY < maxKneeDelta) {
      [bestVis, bestIdx] = [v, idx];
    }
  }
  return bestIdx;
}

/** @param {Array<{ x: number, y: number, visibility?: number }>} landmarks @returns {string} */
export function encodeStockLandmarksRow(landmarks) {
  const promoted = findDarkSeatedKneeIndex(landmarks);
  /** @type {string[]} */
  const nums = [];
  for (const idx of EDITABLE_JOINTS) {
    const pt = landmarks[idx];
    const x = pt && Number.isFinite(pt.x) ? pt.x : 0.5;
    const y = pt && Number.isFinite(pt.y) ? pt.y : 0.5;
    const rawVis = pt && Number.isFinite(pt.visibility) ? Number(pt.visibility) : 0;
    const vis = Math.max(0, Math.min(1, idx === promoted ? 0.55 : rawVis));
    nums.push(fmtNum(x), fmtNum(y), fmtNum(vis));
  }
  return nums.join(",");
}

/**
 * Validates encoded skeleton row against visibility mask, AI-34 anatomy and L/R rules.
 * @param {string} data @param {number} w @param {number} h @param {"full" | "waist" | "closeup"} framing @param {boolean} isBackView
 */
function validateEncodedSkeleton(data, w, h, framing, isBackView) {
  const nums = data.split(",").map(Number);
  /** @type {Record<number, [number, number, number]>} */
  const pts = {};
  for (let i = 0; i < EDITABLE_JOINTS.length; i += 1) {
    pts[EDITABLE_JOINTS[i]] = [nums[i * 3] ?? 0.5, nums[i * 3 + 1] ?? 0.5, nums[i * 3 + 2] ?? 0];
  }
  const masked = applyFramingVisibilityMask(buildFullPose(pts), framing);
  const mask = computeVisibilityMask(masked, { framing, visibilityThreshold: 0.5 });
  if (!mask.isValid) return { valid: false, reason: `mask(${mask.activeSegmentCount})` };
  const anatomy = createAnatomyValidator({ minJointAngleDeg: 1 }).validate(masked, 0, w > 0 && h > 0 ? w / h : 0.75);
  if (!anatomy.valid) return { valid: false, reason: `ai34(${anatomy.reasons.join(",")})` };
  const [nose, lSh, rSh, lHip, rHip] = [masked[0], masked[11], masked[12], masked[23], masked[24]];
  const vis = (/** @type {{ visibility?: number } | undefined} */ p) => p?.visibility ?? 0;
  const hasSh = vis(lSh) >= 0.5 && vis(rSh) >= 0.5;
  if (!isBackView && hasSh && vis(nose) >= 0.5 && lSh.x - rSh.x <= -0.04) {
    return { valid: false, reason: `lr_inv(${lSh.x.toFixed(2)}<${rSh.x.toFixed(2)})` };
  }
  if (hasSh && vis(lHip) >= 0.5 && vis(rHip) >= 0.5) {
    const [shDx, hipDx] = [lSh.x - rSh.x, lHip.x - rHip.x];
    if (Math.abs(shDx) >= 0.05 && Math.abs(hipDx) >= 0.05 && shDx * hipDx < 0) return { valid: false, reason: "lr_twist" };
  }
  return { valid: true, reason: "ok" };
}

/** @param {string} url @param {import("../src/core/faceTypes.js").FaceReferencePose} f */
const encodeFaceRow = (url, f) =>
  [url, fmtNum(f.yawDeg, 10), fmtNum(f.pitchDeg, 10), fmtNum(f.rollDeg, 10), fmtNum(f.centerX), fmtNum(f.centerY), fmtNum(f.radiusX), fmtNum(f.radiusY), fmtNum(f.eyeLineY), fmtNum(f.noseOffsetX), f.isProfile ? "1" : "0"].join("|");

/** @param {ReadonlyArray<{ photoUrl: string, w: number, h: number, data: string, detected: boolean, curated?: boolean }>} packRows @param {readonly string[]} faceRows */
export function generatePackCalibrationsSource(packRows, faceRows) {
  const pLines = packRows
    .map((r) => `  "${r.photoUrl}|${r.w}|${r.h}|${r.data}|${r.curated ? "c" : r.detected ? 1 : 0}"`)
    .join(",\n");
  const fLines = faceRows.map((r) => `  "${r}"`).join(",\n");
  return `/** Auto-generated by scripts/calibrate-presets.mjs (115 pack photos + real FaceLandmarker). */
const RAW_PACK_ROWS = [\n${pLines}\n];
const RAW_FACE_ROWS = [\n${fLines}\n];
/** @param {string} row @returns {[string, import("./stockPhotoCatalog.js").StockPhotoCalibration]} */
function parsePoseRow(row) {
  const [url, w, h, data, det] = row.split("|");
  return [
    url,
    Object.freeze({ w: Number(w), h: Number(h), data, detected: det !== "0", ...(det === "c" ? { curated: true } : {}) })
  ];
}
/** @param {string} row @returns {[string, import("./faceTypes.js").FaceReferencePose]} */
function parseFaceRow(row) {
  const [url, yaw, pitch, roll, cx, cy, rx, ry, eyeY, noseX, prof] = row.split("|");
  return [url, Object.freeze({ yawDeg: Number(yaw), pitchDeg: Number(pitch), rollDeg: Number(roll), centerX: Number(cx), centerY: Number(cy), radiusX: Number(rx), radiusY: Number(ry), eyeLineY: Number(eyeY), noseOffsetX: Number(noseX), isProfile: prof === "1", autoDetected: true })];
}
/** @type {Readonly<Record<string, import("./stockPhotoCatalog.js").StockPhotoCalibration>>} */
export const PACK_PHOTO_CALIBRATIONS = Object.freeze(Object.fromEntries(RAW_PACK_ROWS.map(parsePoseRow)));
/** @type {Readonly<Record<string, import("./faceTypes.js").FaceReferencePose>>} */
export const PACK_FACE_CALIBRATIONS = Object.freeze(Object.fromEntries(RAW_FACE_ROWS.map(parseFaceRow)));
`;
}

/** @param {ReadonlyArray<{ photoUrl: string, w: number, h: number, data: string, detected?: boolean }>} presetRows */
export function generateStockPhotoCatalogSource(presetRows) {
  const rows = presetRows.map((r) => `  "${r.photoUrl}|${r.w}|${r.h}|${r.data}|${r.detected === false ? 0 : 1}"`).join(",\n");
  return `import { EDITABLE_JOINTS } from "./constants.js";
import { PACK_FACE_CALIBRATIONS, PACK_PHOTO_CALIBRATIONS } from "./packPhotoCalibrations.js";
import { buildFullPose, cloneLandmarks } from "./poseMath.js";

const STOCK_VISIBILITY_THRESHOLD = 0.5;
const DEFAULT_STOCK_ASPECT = 538 / 720;
const CLOSEUP_ZERO_JOINTS = [25, 26, 27, 28];
const WAIST_ZERO_JOINTS = [27, 28];

/** 6 core presets calibrated by scripts/calibrate-presets.mjs (Heavy + Flip TTA). */
const RAW_PRESET_ROWS = [\n${rows}\n];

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
  const zeroList = framing === "closeup" ? CLOSEUP_ZERO_JOINTS : framing === "waist" ? WAIST_ZERO_JOINTS : [];
  for (const idx of zeroList) if (masked[idx]) masked[idx] = { ...masked[idx], visibility: 0 };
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
  if (!entry) throw new Error(\`Unknown stock photo in STOCK_PHOTO_CALIBRATIONS: \${photoUrl}\`);
  const nums = entry.data.split(",").map(Number);
  /** @type {Record<number, [number, number, number]>} */
  const pts = {};
  for (let i = 0; i < EDITABLE_JOINTS.length; i += 1) {
    pts[EDITABLE_JOINTS[i]] = [nums[i * 3] ?? 0.5, nums[i * 3 + 1] ?? 0.5, nums[i * 3 + 2] ?? 0];
  }
  return applyFramingVisibilityMask(buildFullPose(pts), framing);
}
`;
}

/** @param {string} [imagesDir] @returns {string[]} */
export function listStockWebpFiles(imagesDir = IMAGES_DIR) {
  return fs.readdirSync(imagesDir).filter((f) => /^pose-.*\.webp$/i.test(f)).sort((a, b) => a.localeCompare(b));
}

/**
 * Lists all 121 production calibrated WebP files (6 presets + 115 content-pack photos).
 * @param {string} [rootDir]
 * @returns {Array<{ photoUrl: string, label: string, expectedMode: "skeleton" | "silhouette" | "face", resolvedMode: "skeleton" | "silhouette" | "face", framing: "full" | "waist" | "closeup", isBackView: boolean }>}
 */
export function listAllCalibratedWebpFiles(rootDir = ROOT_DIR) {
  const presets = listStockWebpFiles(path.join(rootDir, "assets", "images")).map((file) => {
    const meta = PRESET_META[file] || { framing: /** @type {const} */ ("full"), mode: /** @type {const} */ ("skeleton") };
    return { photoUrl: `./assets/images/${file}`, label: file, expectedMode: meta.mode, resolvedMode: meta.mode, framing: meta.framing, isBackView: false };
  });
  const mfPath = path.join(rootDir, "scripts", "content-packs-manifest.json");
  const packItems = fs.existsSync(mfPath)
    ? JSON.parse(fs.readFileSync(mfPath, "utf8")).map((/** @type {any} */ e) => ({
        photoUrl: e.photoUrl,
        label: `${e.slug}/${path.basename(e.photoUrl)}`,
        expectedMode: e.expectedMode,
        resolvedMode: e.resolvedMode || e.expectedMode,
        framing: e.framing,
        isBackView: Boolean(e.isBackView)
      }))
    : [];
  return [...presets, ...packItems].sort((a, b) => a.photoUrl.localeCompare(b.photoUrl));
}

/** @param {import("../src/core/stockPhotoCatalog.js").StockPhotoCalibration | null | undefined} prev @param {number} liveW @param {number} liveH @param {readonly string[]} [argv] */
export function shouldKeepCuratedRow(prev, liveW, liveH, argv = process.argv) {
  if (!prev || !prev.curated || argv.includes("--overwrite-curated")) {
    return { keep: false, dimsMismatch: false };
  }
  if (prev.w !== liveW || prev.h !== liveH) {
    return { keep: false, dimsMismatch: true };
  }
  return { keep: true, dimsMismatch: false };
}

async function main() {
  const manifestEntries = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const mfByUrl = new Map(manifestEntries.map((/** @type {any} */ e) => [e.photoUrl, e]));
  const allItems = listAllCalibratedWebpFiles(ROOT_DIR);
  console.log(`[calibrate-presets] Калибровка ${allItems.length} WebP (Heavy+FlipTTA + Face)...`);
  /** @type {Array<{ photoUrl: string, w: number, h: number, data: string, detected: boolean }>} */
  const [presetRows, packRows] = [[], []];
  /** @type {string[]} */
  const [faceRows, failures, downgrades] = [[], [], []];

  await withPresetsMpBrowser(ROOT_DIR, async (session) => {
    for (const item of allItems) {
      const isPreset = !mfByUrl.has(item.photoUrl);
      const res = await session.detectStockPhoto(item.photoUrl, { forceHeavy: true, enableFlipTta: true });
      if (res.w <= 0 || res.h <= 0) {
        failures.push(`${item.label}: invalid dims ${res.w}x${res.h}`);
        continue;
      }
      const prev = !isPreset ? PACK_PHOTO_CALIBRATIONS[item.photoUrl] : null;
      const curatedDecision = shouldKeepCuratedRow(prev, res.w, res.h);
      if (curatedDecision.dimsMismatch) {
        failures.push(`${item.label}: curated dims ${prev?.w}x${prev?.h} != ${res.w}x${res.h} (pass --overwrite-curated to replace)`);
        continue;
      }
      const keepCurated = curatedDecision.keep;
      const hasRaw = Array.isArray(res.landmarks) && res.landmarks.length >= 33;
      const rawData = hasRaw ? encodeStockLandmarksRow(/** @type {any} */ (res.landmarks)) : ZERO_ROW;
      const check = hasRaw ? validateEncodedSkeleton(rawData, res.w, res.h, item.framing, item.isBackView) : { valid: false, reason: "no_landmarks" };
      const detected = keepCurated ? true : check.valid;
      let resolvedMode = item.expectedMode;
      if (item.expectedMode === "face") {
        const fRes = await session.detectStockFace(item.photoUrl);
        const cleanFace = fRes.faceData && fRes.faceData.autoDetected !== false ? sanitizeFaceReferencePose(fRes.faceData) : null;
        if (cleanFace) {
          faceRows.push(encodeFaceRow(item.photoUrl, cleanFace));
          resolvedMode = "face";
        } else if (isPreset) failures.push(`${item.label}: FaceLandmarker missed preset face`);
        else {
          resolvedMode = detected ? "skeleton" : "silhouette";
          downgrades.push(`${item.label}: face -> ${resolvedMode}`);
        }
      } else if (item.expectedMode === "skeleton" && !detected) {
        if (isPreset) failures.push(`${item.label}: preset skeleton failed (${check.reason})`);
        else {
          resolvedMode = "silhouette";
          downgrades.push(`${item.label}: skeleton -> silhouette (${check.reason})`);
        }
      }
      if (isPreset && !detected) failures.push(`${item.label}: preset pose invalid (${check.reason})`);
      const row = keepCurated
        ? { photoUrl: item.photoUrl, w: prev.w, h: prev.h, data: prev.data, detected: true, curated: true }
        : { photoUrl: item.photoUrl, w: res.w, h: res.h, data: rawData, detected };
      if (isPreset) presetRows.push(row);
      else {
        packRows.push(row);
        mfByUrl.get(item.photoUrl).resolvedMode = resolvedMode;
      }
      console.log(`  ${detected ? "OK " : "SIL"} ${item.label.padEnd(46)} mode=${resolvedMode.padEnd(10)} det=${detected} (${check.reason})`);
    }
    if (session.blockedExternalUrls.length > 0) failures.push(`blocked external URLs: ${session.blockedExternalUrls.join(", ")}`);
  });

  if (failures.length > 0) throw new Error(`[calibrate-presets] Ошибки:\n  - ${failures.join("\n  - ")}`);
  packRows.sort((a, b) => a.photoUrl.localeCompare(b.photoUrl));
  presetRows.sort((a, b) => a.photoUrl.localeCompare(b.photoUrl));
  faceRows.sort((a, b) => a.localeCompare(b));
  writeCompactManifest(manifestEntries);
  fs.writeFileSync(PACK_CAL_PATH, generatePackCalibrationsSource(packRows, faceRows), "utf8");
  fs.writeFileSync(CATALOG_PATH, generateStockPhotoCatalogSource(presetRows), "utf8");
  console.log(`[calibrate-presets] DONE: ${presetRows.length} presets + ${packRows.length} pack photos, ${faceRows.length} faces, ${downgrades.length} downgrades.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
