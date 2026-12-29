import { buildCutoutCacheKey } from "../src/core/cutoutMaskLogic.js";
import { EDITABLE_JOINTS } from "../src/core/constants.js";
import { getIdeaPackById } from "../src/core/ideaPacksData.js";
import { decodeStockPhotoLandmarks, getStockPhotoAspect } from "../src/core/stockPhotoCatalog.js";
import { COACH_HINT_KEYS, WELCOME_SEEN_KEY } from "../src/core/welcomeLogic.js";

export const QA_CUSTOM_POSE_ID = "qa-custom-pose-1";
export const QA_CUSTOM_POSE_PHOTO = "./assets/images/pack-b02-city-angles.webp";

const EXISTING_SCREEN_WELCOME_SEED = /** @type {const} */ ({
  [WELCOME_SEEN_KEY]: "1",
  [COACH_HINT_KEYS.posePills]: "1",
  [COACH_HINT_KEYS.surpriseSwipe]: "1",
  [COACH_HINT_KEYS.galleryXray]: "1",
  [COACH_HINT_KEYS.cameraSoloTips]: "1"
});

/**
 * Builds the canonical Heavy-calibrated 33-point stand-straight skeleton (`11/23` viewer-right `Л`,
 * `12/24` viewer-left `П`) for localStorage custom-pose seeding.
 * @returns {import("../src/core/types.js").JointPoint[]}
 */
export function buildSeedLandmarks() {
  return decodeStockPhotoLandmarks(QA_CUSTOM_POSE_PHOTO, "full");
}

/**
 * Returns isolated localStorage seed entries without touching app code.
 * @param {import("./visual-qa-checks.mjs").ScreenName} screen
 * @returns {Record<string, string>}
 */
export function buildScreenStorageSeed(screen) {
  if (screen === "welcome") return {};
  /** @type {Record<string, string>} */
  const seed = { ...EXISTING_SCREEN_WELCOME_SEED };
  if (screen !== "poses" && screen !== "calibration") return seed;
  const now = Date.now();
  const lms = buildSeedLandmarks();
  const customPose = {
    id: QA_CUSTOM_POSE_ID,
    name: "Уличная стойка",
    source: "custom",
    category: "saved",
    framing: "full",
    framingLabel: "Полный рост",
    favorite: false,
    isCustom: true,
    imageDataUrl: "",
    photoUrl: QA_CUSTOM_POSE_PHOTO,
    aspect: getStockPhotoAspect(QA_CUSTOM_POSE_PHOTO),
    landmarks: lms,
    autoLandmarks: lms,
    autoDetected: true,
    trackingMode: "skeleton",
    createdAt: now
  };
  seed.posematch_calibrations_v1 = JSON.stringify([customPose]);
  if (screen === "poses") {
    const heroPack = getIdeaPackById("pack-edit-silhouette");
    seed.pozy_my_packs_v1 = JSON.stringify([
      {
        id: "pack-edit-silhouette",
        source: "idea",
        ideaPackId: "pack-edit-silhouette",
        title: heroPack?.title || "Архитектура силуэта",
        coverPhotoUrl: heroPack?.coverPhotoUrl || "./assets/images/pack-b01-silhouette.webp",
        photoPosition: heroPack?.photoPosition || "50% 18%",
        poses: heroPack ? heroPack.poses : [],
        createdAt: now
      }
    ]);
  }
  return seed;
}

/**
 * Seeds a feathered monochrome raster cutout Blob in IndexedDB (`pozy-cutout-cache-v1`)
 * for offline Visual QA runs (when MediaPipe CDN is blocked) so `calibration` renders
 * the real raster cutout branch without modifying any `src/` code.
 * @param {import("@playwright/test").Page} page
 */
export async function seedCalibrationCutoutInPage(page) {
  const key = buildCutoutCacheKey(QA_CUSTOM_POSE_ID, QA_CUSTOM_POSE_PHOTO);
  const lms = buildSeedLandmarks();
  /** @type {Record<number, [number, number]>} */
  const seedJoints = Object.fromEntries(EDITABLE_JOINTS.map((i) => [i, [lms[i].x, lms[i].y]]));
  await page.evaluate(
    async ({ recordKey, poseId, joints }) => {
      const w = 360;
      const h = 480;
      const maskCanvas = document.createElement("canvas");
      maskCanvas.width = w;
      maskCanvas.height = h;
      const softCanvas = document.createElement("canvas");
      softCanvas.width = w;
      softCanvas.height = h;
      const outCanvas = document.createElement("canvas");
      outCanvas.width = w;
      outCanvas.height = h;
      try {
        const mctx = maskCanvas.getContext("2d");
        const sctx = softCanvas.getContext("2d");
        const octx = outCanvas.getContext("2d");
        if (!mctx || !sctx || !octx) return;

        const pt = (/** @type {number} */ idx) => ({
          x: joints[idx][0] * w,
          y: joints[idx][1] * h
        });
        const sh11 = pt(11);
        const sh12 = pt(12);
        const hip23 = pt(23);
        const hip24 = pt(24);
        const [shL, shR] = sh11.x <= sh12.x ? [sh11, sh12] : [sh12, sh11];
        const [hipL, hipR] = hip23.x <= hip24.x ? [hip23, hip24] : [hip24, hip23];
        const head = pt(0);
        const shSpan = Math.hypot(shR.x - shL.x, shR.y - shL.y);
        const u = Math.max(8, shSpan * 0.24);
        const shMid = { x: (shL.x + shR.x) * 0.5, y: (shL.y + shR.y) * 0.5 };

        mctx.fillStyle = "#ffffff";
        mctx.strokeStyle = "#ffffff";
        mctx.lineCap = "round";
        mctx.lineJoin = "round";

        mctx.beginPath();
        mctx.ellipse(head.x, head.y - u * 0.2, u * 1.18, u * 1.52, 0, 0, Math.PI * 2);
        mctx.fill();

        mctx.lineWidth = u * 1.05;
        mctx.beginPath();
        mctx.moveTo(head.x, head.y + u * 0.7);
        mctx.lineTo(shMid.x, shMid.y + u * 0.2);
        mctx.stroke();

        const outL = { x: shL.x - u * 0.72, y: shL.y + u * 0.15 };
        const outR = { x: shR.x + u * 0.72, y: shR.y + u * 0.15 };
        const waistL = { x: (shL.x + hipL.x) * 0.5 - u * 0.55, y: (shL.y + hipL.y) * 0.5 };
        const waistR = { x: (shR.x + hipR.x) * 0.5 + u * 0.55, y: (shR.y + hipR.y) * 0.5 };
        const flareL = { x: hipL.x - u * 0.92, y: hipL.y + u * 0.75 };
        const flareR = { x: hipR.x + u * 0.92, y: hipR.y + u * 0.75 };

        mctx.beginPath();
        mctx.moveTo(outL.x, outL.y);
        mctx.quadraticCurveTo(shMid.x, shMid.y - u * 0.65, outR.x, outR.y);
        mctx.bezierCurveTo(
          outR.x + u * 0.12,
          waistR.y - u * 0.4,
          waistR.x,
          waistR.y,
          flareR.x,
          flareR.y
        );
        mctx.quadraticCurveTo((hipL.x + hipR.x) * 0.5, hipL.y + u * 1.35, flareL.x, flareL.y);
        mctx.bezierCurveTo(
          waistL.x,
          waistL.y,
          outL.x - u * 0.12,
          waistL.y - u * 0.4,
          outL.x,
          outL.y
        );
        mctx.closePath();
        mctx.fill();

        /** @type {readonly [number, number, number][]} */
        const limbs = [
          [11, 13, u * 1.05],
          [13, 15, u * 0.76],
          [12, 14, u * 1.05],
          [14, 16, u * 0.76],
          [23, 25, u * 1.48],
          [25, 27, u * 1.02],
          [24, 26, u * 1.48],
          [26, 28, u * 1.02]
        ];
        for (const [a, b, lw] of limbs) {
          const pa = pt(a);
          const pb = pt(b);
          mctx.lineWidth = lw;
          mctx.beginPath();
          mctx.moveTo(pa.x, pa.y);
          mctx.lineTo(pb.x, pb.y);
          mctx.stroke();
        }

        // 1) Delicate hollow coating outer halo (no interior washout)
        sctx.save();
        sctx.filter = "blur(5px)";
        sctx.drawImage(maskCanvas, 0, 0);
        sctx.filter = "none";
        sctx.globalCompositeOperation = "destination-out";
        sctx.drawImage(maskCanvas, 0, 0);
        sctx.globalCompositeOperation = "source-in";
        const rimGrad = sctx.createLinearGradient(0, 0, w, h);
        rimGrad.addColorStop(0, "#c7d2fe");
        rimGrad.addColorStop(0.55, "#f8fafc");
        rimGrad.addColorStop(1, "#f9a8d4");
        sctx.fillStyle = rimGrad;
        sctx.fillRect(0, 0, w, h);
        sctx.restore();

        octx.save();
        octx.globalAlpha = 0.78;
        octx.drawImage(softCanvas, 0, 0);
        octx.restore();

        // 2) Translucent monochrome pearl inner veil (preserves photo face & coat contrast)
        sctx.clearRect(0, 0, w, h);
        sctx.save();
        sctx.filter = "blur(2.2px)";
        sctx.drawImage(maskCanvas, 0, 0);
        sctx.filter = "none";
        sctx.globalCompositeOperation = "source-in";
        const fillGrad = sctx.createLinearGradient(0, h * 0.14, 0, h * 0.92);
        fillGrad.addColorStop(0, "rgba(248, 250, 252, 0.82)");
        fillGrad.addColorStop(0.5, "rgba(226, 232, 240, 0.68)");
        fillGrad.addColorStop(1, "rgba(203, 213, 225, 0.58)");
        sctx.fillStyle = fillGrad;
        sctx.fillRect(0, 0, w, h);
        sctx.restore();

        octx.save();
        octx.globalAlpha = 0.54;
        octx.drawImage(softCanvas, 0, 0);
        octx.restore();

        /** @type {Blob | null} */
        const blob = await new Promise((resolve) => outCanvas.toBlob(resolve, "image/png"));
        if (!blob) return;

        await new Promise((resolve) => {
          const req = indexedDB.open("pozy-cutout-cache-v1", 1);
          req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains("cutouts")) {
              req.result.createObjectStore("cutouts", { keyPath: "key" });
            }
          };
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction("cutouts", "readwrite");
            tx.objectStore("cutouts").put({
              key: recordKey,
              poseId,
              blob,
              updatedAt: Date.now()
            });
            tx.oncomplete = () => {
              db.close();
              resolve(undefined);
            };
            tx.onerror = tx.onabort = () => {
              db.close();
              resolve(undefined);
            };
          };
          req.onerror = () => resolve(undefined);
        });
      } finally {
        maskCanvas.width = maskCanvas.height = 0;
        softCanvas.width = softCanvas.height = 0;
        outCanvas.width = outCanvas.height = 0;
      }
    },
    { recordKey: key, poseId: QA_CUSTOM_POSE_ID, joints: seedJoints }
  );
}
