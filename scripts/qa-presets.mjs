/** Stock preset QA gate (`npm run qa:presets`): paginated Contact Sheets + live Heavy+FlipTTA & Face drift check. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEMO_REFERENCE_POSES, IDEA_PACKS } from "../src/core/ideaPacksData.js";
import {
  PRESET_LIVE_DRIFT_THRESHOLD,
  auditStockPoseCatalog,
  compareLivePoseToCatalog
} from "../src/core/presetAuditLogic.js";
import { PRESET_DEFINITIONS } from "../src/core/presetData.js";
import {
  STOCK_PHOTO_CALIBRATIONS,
  decodeStockPhotoLandmarks,
  getStockPhotoFaceData
} from "../src/core/stockPhotoCatalog.js";
import { listAllCalibratedWebpFiles } from "./calibrate-presets.mjs";
import { withPresetsMpBrowser } from "./qa-presets-mp.mjs";
import { writePaginatedContactSheets } from "./qa-presets-sheet.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT_DIR, ".agents", "handoff", "qa-media", "presets");
const FACE_ANGLE_DRIFT_THRESHOLD_DEG = 12;

/**
 * Compares live FaceLandmarker pose angles against calibrated catalog faceData (<= 12 deg each).
 * @param {import("../src/core/faceTypes.js").FaceReferencePose | null} liveFace
 * @param {import("../src/core/faceTypes.js").FaceReferencePose | null} expectedFace
 * @returns {{ ok: boolean, maxDeg: number, yawDrift: number, pitchDrift: number, rollDrift: number, reasons: string[] }}
 */
function compareLiveFaceToCatalog(liveFace, expectedFace) {
  /** @type {string[]} */
  const reasons = [];
  if (!expectedFace || expectedFace.autoDetected === false) {
    return {
      ok: false,
      maxDeg: 180,
      yawDrift: 180,
      pitchDrift: 180,
      rollDrift: 180,
      reasons: ["missing calibrated catalog faceData"]
    };
  }
  if (!liveFace || liveFace.autoDetected === false) {
    return {
      ok: false,
      maxDeg: 180,
      yawDrift: 180,
      pitchDrift: 180,
      rollDrift: 180,
      reasons: ["live FaceLandmarker did not detect face (autoDetected !== true)"]
    };
  }
  const yawDrift = Math.abs(liveFace.yawDeg - expectedFace.yawDeg);
  const pitchDrift = Math.abs(liveFace.pitchDeg - expectedFace.pitchDeg);
  const rollDrift = Math.abs(liveFace.rollDeg - expectedFace.rollDeg);
  if (!Number.isFinite(yawDrift) || !Number.isFinite(pitchDrift) || !Number.isFinite(rollDrift)) {
    return {
      ok: false,
      maxDeg: 180,
      yawDrift: 180,
      pitchDrift: 180,
      rollDrift: 180,
      reasons: ["non-finite face angle drift"]
    };
  }
  const maxDeg = Math.max(yawDrift, pitchDrift, rollDrift);
  if (
    yawDrift > FACE_ANGLE_DRIFT_THRESHOLD_DEG ||
    pitchDrift > FACE_ANGLE_DRIFT_THRESHOLD_DEG ||
    rollDrift > FACE_ANGLE_DRIFT_THRESHOLD_DEG
  ) {
    reasons.push(
      `face angle drift yaw=${yawDrift.toFixed(1)}° pitch=${pitchDrift.toFixed(1)}° roll=${rollDrift.toFixed(1)}° > ${FACE_ANGLE_DRIFT_THRESHOLD_DEG}°`
    );
  }
  return { ok: reasons.length === 0, maxDeg, yawDrift, pitchDrift, rollDrift, reasons };
}

async function main() {
  const items = listAllCalibratedWebpFiles(ROOT_DIR);
  const allPoses = [
    ...PRESET_DEFINITIONS,
    ...IDEA_PACKS.flatMap((pack) => pack.poses),
    ...DEMO_REFERENCE_POSES
  ];
  const catalogAudit = auditStockPoseCatalog(allPoses, STOCK_PHOTO_CALIBRATIONS);
  console.log(
    `[qa:presets] Статический аудит ${catalogAudit.checkedCount} поз: ${catalogAudit.ok ? "PASS" : `FAIL (${catalogAudit.violations.length})`}`
  );
  for (const v of catalogAudit.violations) console.error(`  - [audit] ${v}`);

  /** @type {import("./qa-presets-sheet.mjs").PresetContactTile[]} */
  const tiles = [];
  /** @type {string[]} */
  const liveFailures = [];
  const catalogKeys = Object.keys(STOCK_PHOTO_CALIBRATIONS);
  if (items.length !== catalogKeys.length) {
    liveFailures.push(
      `calibrated WebP count mismatch: listAllCalibratedWebpFiles=${items.length} vs STOCK_PHOTO_CALIBRATIONS=${catalogKeys.length}`
    );
  }

  let [maxOverallDrift, maxOverallFaceDrift, faceChecked, comparedCount, curatedCount, undetectedCount] = [0, 0, 0, 0, 0, 0];

  await withPresetsMpBrowser(ROOT_DIR, async (session) => {
    for (const item of items) {
      const entry = STOCK_PHOTO_CALIBRATIONS[item.photoUrl];
      const live = await session.detectStockPhoto(item.photoUrl, {
        forceHeavy: true,
        enableFlipTta: true
      });
      const cmp = compareLivePoseToCatalog(item.photoUrl, live.landmarks, entry, {
        maxDriftThreshold: PRESET_LIVE_DRIFT_THRESHOLD,
        liveW: live.w,
        liveH: live.h
      });
      if (cmp.driftStatus === "curated") curatedCount += 1;
      else if (cmp.driftStatus === "undetected") undetectedCount += 1;
      else {
        comparedCount += 1;
        if (cmp.maxDrift > maxOverallDrift) maxOverallDrift = cmp.maxDrift;
      }
      if (!cmp.ok) liveFailures.push(`${item.label}: ${cmp.reasons.join("; ")}`);

      let faceOk = true;
      /** @type {number | null} */
      let faceDriftDeg = null;
      /** @type {import("../src/core/faceTypes.js").FaceReferencePose | null} */
      let expectedFace = null;

      if (item.resolvedMode === "face") {
        faceChecked += 1;
        expectedFace = getStockPhotoFaceData(item.photoUrl);
        const faceRes = await session.detectStockFace(item.photoUrl);
        const fCmp = compareLiveFaceToCatalog(faceRes.faceData, expectedFace);
        faceOk = fCmp.ok;
        faceDriftDeg = fCmp.maxDeg;
        if (fCmp.maxDeg > maxOverallFaceDrift) maxOverallFaceDrift = fCmp.maxDeg;
        if (!fCmp.ok) liveFailures.push(`${item.label} [face]: ${fCmp.reasons.join("; ")}`);
      }

      const detected = Boolean(entry && entry.detected !== false);
      const decoded = entry && detected ? decodeStockPhotoLandmarks(item.photoUrl, "full") : [];
      const tileOk = cmp.ok && faceOk;
      tiles.push({
        label: item.label,
        photoUrl: item.photoUrl,
        w: entry?.w || live.w,
        h: entry?.h || live.h,
        resolvedMode: item.resolvedMode,
        detected,
        ok: tileOk,
        maxDrift: cmp.maxDrift,
        driftStatus: cmp.driftStatus,
        faceDriftDeg,
        landmarks: decoded.map((p) => ({ x: p.x, y: p.y, visibility: p.visibility ?? 0 })),
        faceData: expectedFace
      });
      const faceLog = faceDriftDeg !== null ? `  faceΔ=${faceDriftDeg.toFixed(1)}°` : "";
      const driftLog =
        cmp.driftStatus === "curated"
          ? "curated[skip]"
          : cmp.driftStatus === "undetected"
            ? "undetected[skip]"
            : `maxΔ=${cmp.maxDrift.toFixed(4)}`;
      console.log(
        `  ${tileOk ? "OK  " : "FAIL"} ${item.label.padEnd(48)} ${live.w}x${live.h}  ${item.resolvedMode.padEnd(10)}  ${driftLog}${faceLog}${cmp.lrInverted ? "  [LR-INV]" : ""}`
      );
    }

    if (session.blockedExternalUrls.length > 0) {
      liveFailures.push(`external network requested: ${session.blockedExternalUrls.join(", ")}`);
    }

    const { sheetPaths, summaryPath } = await writePaginatedContactSheets(
      session.page,
      tiles,
      OUT_DIR
    );
    console.log(
      `[qa:presets] Contact Sheets сохранены (${sheetPaths.length} стр. + ${path.relative(ROOT_DIR, summaryPath)}): ${sheetPaths.map((p) => path.basename(p)).join(", ")}`
    );
  });

  if (liveFailures.length > 0) {
    console.error(`[qa:presets] Ошибки живой сверки MediaPipe (${liveFailures.length}):`);
    for (const f of liveFailures) console.error(`  - [live] ${f}`);
  }
  const ok = catalogAudit.ok && liveFailures.length === 0;
  console.log(
    `[qa:presets] ИТОГ: ${ok ? "PASS" : "FAIL"} (${items.length} фото: ${comparedCount} авто + ${curatedCount} curated + ${undetectedCount} без скелета, ${allPoses.length} поз, ${faceChecked} face, maxAutoDrift=${maxOverallDrift.toFixed(4)} <= ${PRESET_LIVE_DRIFT_THRESHOLD}, maxFaceΔ=${maxOverallFaceDrift.toFixed(1)}° <= ${FACE_ANGLE_DRIFT_THRESHOLD_DEG}°)`
  );
  if (!ok) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
