import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { EDITABLE_JOINTS } from "../src/core/constants.js";
import { DEMO_REFERENCE_POSES, IDEA_PACKS } from "../src/core/ideaPacksData.js";
import {
  OVERLAY_JOINT_VISIBILITY_THRESHOLD,
  computeObjectContainRect,
  isOverlayJointVisible,
  mapLandmarksToContainRect
} from "../src/core/overlayGeometryLogic.js";
import { createSmoothingState } from "../src/core/poseAlignment.js";
import { cloneLandmarks, createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  PRESET_LIVE_DRIFT_THRESHOLD,
  auditSingleStockPose,
  auditStockPoseCatalog,
  compareLivePoseToCatalog
} from "../src/core/presetAuditLogic.js";
import { PRESET_DEFINITIONS } from "../src/core/presetData.js";
import {
  STOCK_PHOTO_CALIBRATIONS,
  applyFramingVisibilityMask,
  decodeStockPhotoLandmarks,
  getStockPhotoAspect
} from "../src/core/stockPhotoCatalog.js";
import { drawStageOverlay } from "../src/ui/overlayRenderer.js";
import { buildInitialPresets } from "../src/ui/presetRenderer.js";

const ROOT = resolve(process.cwd());
const IMAGES_DIR = resolve(ROOT, "assets", "images");
const PACKS_DIR = resolve(ROOT, "assets", "packs");

/** @param {string} dir @returns {string[]} */
function walkWebp(dir) {
  if (!existsSync(dir)) return [];
  /** @type {string[]} */
  const out = [];
  const visit = (/** @type {string} */ cur) => {
    for (const e of readdirSync(cur, { withFileTypes: true })) {
      const full = join(cur, e.name);
      if (e.isDirectory()) visit(full);
      else if (/\.webp$/i.test(e.name)) out.push(`./${relative(ROOT, full).replace(/\\/g, "/")}`);
    }
  };
  visit(dir);
  return out.sort((a, b) => a.localeCompare(b));
}

/**
 * Parses binary WebP image dimensions from RIFF/WEBP header supporting VP8, VP8L, and VP8X.
 * @param {Buffer} buf
 * @returns {{ format: "VP8 " | "VP8L" | "VP8X", width: number, height: number }}
 */
function parseWebpDimensions(buf) {
  if (buf.length < 30) throw new Error("WebP buffer too short");
  const riff = buf.subarray(0, 4).toString("ascii");
  const webp = buf.subarray(8, 12).toString("ascii");
  if (riff !== "RIFF" || webp !== "WEBP") {
    throw new Error(`Invalid WebP signature: ${riff}/${webp}`);
  }
  const chunk = buf.subarray(12, 16).toString("ascii");
  if (chunk === "VP8X") {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { format: "VP8X", width, height };
  }
  if (chunk === "VP8 ") {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) {
      throw new Error("Invalid VP8 keyframe start code");
    }
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { format: "VP8 ", width, height };
  }
  if (chunk === "VP8L") {
    if (buf[20] !== 0x2f) throw new Error("Invalid VP8L signature byte");
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { format: "VP8L", width, height };
  }
  throw new Error(`Unsupported WebP chunk: ${chunk}`);
}

describe("BUG-70: WebP binary headers vs STOCK_PHOTO_CALIBRATIONS", () => {
  it("supports VP8, VP8L and VP8X binary WebP header parsing", () => {
    const vp8 = Buffer.alloc(30);
    vp8.write("RIFF", 0, "ascii");
    vp8.write("WEBP", 8, "ascii");
    vp8.write("VP8 ", 12, "ascii");
    vp8[23] = 0x9d;
    vp8[24] = 0x01;
    vp8[25] = 0x2a;
    vp8.writeUInt16LE(538, 26);
    vp8.writeUInt16LE(720, 28);
    expect(parseWebpDimensions(vp8)).toEqual({ format: "VP8 ", width: 538, height: 720 });

    const vp8l = Buffer.alloc(30);
    vp8l.write("RIFF", 0, "ascii");
    vp8l.write("WEBP", 8, "ascii");
    vp8l.write("VP8L", 12, "ascii");
    vp8l[20] = 0x2f;
    vp8l.writeUInt32LE(((538 - 1) << 14) | (720 - 1), 21);
    expect(parseWebpDimensions(vp8l)).toEqual({ format: "VP8L", width: 720, height: 538 });
  });

  it("matches binary w x h and exact aspect for all 121 assets/images & assets/packs WebP files", () => {
    const imageWebps = readdirSync(IMAGES_DIR)
      .filter((f) => /\.webp$/i.test(f))
      .map((f) => `./assets/images/${f}`);
    const packWebps = walkWebp(PACKS_DIR);
    const webps = [...imageWebps, ...packWebps].sort((a, b) => a.localeCompare(b));
    expect(imageWebps).toHaveLength(32);
    expect(packWebps).toHaveLength(89);
    expect(webps).toHaveLength(121);
    expect(Object.keys(STOCK_PHOTO_CALIBRATIONS).sort((a, b) => a.localeCompare(b))).toEqual(webps);

    for (const photoUrl of webps) {
      const parsed = parseWebpDimensions(readFileSync(resolve(ROOT, photoUrl.slice(2))));
      const entry = STOCK_PHOTO_CALIBRATIONS[photoUrl];
      expect(entry.w, photoUrl).toBe(parsed.width);
      expect(entry.h, photoUrl).toBe(parsed.height);
      expect(getStockPhotoAspect(photoUrl), photoUrl).toBeCloseTo(parsed.width / parsed.height, 6);
      const nums = entry.data.split(",").map(Number);
      expect(nums, photoUrl).toHaveLength(EDITABLE_JOINTS.length * 3);
      expect(
        nums.every((n) => Number.isFinite(n)),
        photoUrl
      ).toBe(true);
    }
  });
});

describe("BUG-70: All 124 stock poses pass presetAuditLogic invariants", () => {
  const ideaPoses = IDEA_PACKS.flatMap((pack) => pack.poses);
  const all124 = [...PRESET_DEFINITIONS, ...ideaPoses, ...DEMO_REFERENCE_POSES];

  it("audits all 124 stock poses (6 presets + 115 idea poses + 3 demo poses) with 0 violations", () => {
    expect(PRESET_DEFINITIONS).toHaveLength(6);
    expect(ideaPoses).toHaveLength(115);
    expect(DEMO_REFERENCE_POSES).toHaveLength(3);
    expect(all124).toHaveLength(124);

    const res = auditStockPoseCatalog(all124);
    expect(res.violations).toEqual([]);
    expect(res.ok).toBe(true);
    expect(res.checkedCount).toBe(124);

    const initialPresets = buildInitialPresets();
    const initialAudit = auditStockPoseCatalog(initialPresets);
    expect(initialAudit.violations).toEqual([]);
    expect(initialAudit.ok).toBe(true);
  });

  it("marks closeup-portrait with recommendedTrackingMode='face' and activates trackingMode='face' with faceData", () => {
    const def = PRESET_DEFINITIONS.find((p) => p.id === "closeup-portrait");
    expect(def?.recommendedTrackingMode).toBe("face");
    expect(def?.faceData).toBeTruthy();
    const built = buildInitialPresets().find((p) => p.id === "closeup-portrait");
    expect(built?.recommendedTrackingMode).toBe("face");
    expect(built?.trackingMode).toBe("face");
    expect(built?.faceData).toBeTruthy();
    expect(built?.faceGuideStyle).toBe("oval");
    expect(built?.aspect).toBeCloseTo(538 / 720, 6);
  });

  it("removes hardcoded aspect: 0.75 and manual coords arrays from stock catalog modules", () => {
    for (const rel of [
      "src/core/presetData.js",
      "src/core/ideaCatalogHelpers.js",
      "src/core/ideaPacksCatalogA.js",
      "src/core/ideaPacksCatalogB.js",
      "src/core/ideaPacksCatalogC.js",
      "src/core/ideaPacksCatalogD.js",
      "src/core/ideaPacksData.js"
    ]) {
      const code = readFileSync(resolve(ROOT, rel), "utf8");
      expect(code).not.toMatch(/aspect:\s*0\.75\b/);
      expect(code).not.toMatch(/\bcoords:\s*"/);
      expect(code).not.toMatch(/buildFullPose\(/);
    }
  });

  it("keeps stockPhotoCatalog.js (<=180) and presetAuditLogic.js (<=250) DOM-free and within budget", () => {
    const catSrc = readFileSync(resolve(ROOT, "src/core/stockPhotoCatalog.js"), "utf8");
    const audSrc = readFileSync(resolve(ROOT, "src/core/presetAuditLogic.js"), "utf8");
    expect(catSrc.replace(/\r\n/g, "\n").trimEnd().split("\n").length).toBeLessThanOrEqual(180);
    expect(audSrc.replace(/\r\n/g, "\n").trimEnd().split("\n").length).toBeLessThanOrEqual(250);
    for (const src of [catSrc, audSrc]) {
      expect(src).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
      expect(src).not.toMatch(/\.\.\/(ui|services|state)\//);
    }
  });
});

describe("BUG-70: applyFramingVisibilityMask & presetAuditLogic negative detection", () => {
  it("zeroes <0.5, out-of-frame, knees/ankles in closeup and ankles in waist without mutating input", () => {
    const raw = createDefaultSkeleton();
    raw[13].visibility = 0.49;
    raw[14].visibility = 0.5;
    raw[15].x = 1.05;
    const snap = cloneLandmarks(raw);

    const full = applyFramingVisibilityMask(raw, "full");
    expect(raw).toEqual(snap);
    expect(full[13].visibility).toBe(0);
    expect(full[14].visibility).toBe(0.5);
    expect(full[15].visibility).toBe(0);
    expect(full[25].visibility).toBe(1);
    expect(full[27].visibility).toBe(1);

    const waist = applyFramingVisibilityMask(raw, "waist");
    expect(waist[25].visibility).toBe(1);
    expect(waist[26].visibility).toBe(1);
    expect(waist[27].visibility).toBe(0);
    expect(waist[28].visibility).toBe(0);

    const closeup = applyFramingVisibilityMask(raw, "closeup");
    for (const j of [25, 26, 27, 28]) expect(closeup[j].visibility).toBe(0);
  });

  it("rejects sub-threshold vis, forbidden framing joints, L/R inversion, wrong aspect & drift", () => {
    const base = PRESET_DEFINITIONS[0];

    const lowVis = { ...base, landmarks: cloneLandmarks(base.landmarks) };
    lowVis.landmarks[13].visibility = 0.42;
    expect(auditSingleStockPose(lowVis).ok).toBe(false);

    const badWaist = { ...base, framing: /** @type {const} */ ("waist") };
    expect(
      auditSingleStockPose(badWaist).violations.some((v) => v.includes("forbids visible"))
    ).toBe(true);

    const inverted = { ...base, landmarks: cloneLandmarks(base.landmarks) };
    const tmp = inverted.landmarks[11].x;
    inverted.landmarks[11].x = inverted.landmarks[12].x;
    inverted.landmarks[12].x = tmp;
    expect(auditSingleStockPose(inverted).violations.some((v) => v.includes("L/R"))).toBe(true);

    const badAspect = { ...base, aspect: 0.75 };
    expect(auditSingleStockPose(badAspect).violations.some((v) => v.includes("aspect"))).toBe(true);

    const driftedLive = decodeStockPhotoLandmarks(base.photoUrl, "full");
    driftedLive[11] = {
      ...driftedLive[11],
      x: driftedLive[11].x + PRESET_LIVE_DRIFT_THRESHOLD + 0.05
    };
    expect(compareLivePoseToCatalog(base.photoUrl, driftedLive).ok).toBe(false);

    const flippedLive = decodeStockPhotoLandmarks(base.photoUrl, "full");
    [flippedLive[11].x, flippedLive[12].x] = [flippedLive[12].x, flippedLive[11].x];
    const flipCmp = compareLivePoseToCatalog(base.photoUrl, flippedLive);
    expect(flipCmp.ok).toBe(false);
    expect(flipCmp.lrInverted).toBe(true);
  });
});

describe("BUG-70: Camera contain-box, OVERLAY_JOINT_VISIBILITY_THRESHOLD=0.5 & presetRenderer cleanup", () => {
  it("cuts off joints with visibility < 0.5 in mapLandmarksToContainRect and drawStageOverlay", () => {
    expect(OVERLAY_JOINT_VISIBILITY_THRESHOLD).toBe(0.5);
    expect(isOverlayJointVisible({ x: 0.5, y: 0.5, visibility: 0.49 })).toBe(false);
    expect(isOverlayJointVisible({ x: 0.5, y: 0.5, visibility: 0.5 })).toBe(true);

    const ref = createDefaultSkeleton();
    ref[25].visibility = 0.45;
    ref[26].visibility = 0.49;
    ref[27].visibility = 0.4;
    ref[28].visibility = 0.0;
    const contain = computeObjectContainRect({ x: 0, y: 0, width: 400, height: 800 }, 720 / 538);
    const mapped = mapLandmarksToContainRect(ref, contain);
    expect(mapped[0].active).toBe(true);
    expect(mapped[0].x).toBeCloseTo(contain.x + ref[0].x * contain.width, 4);
    expect(mapped[0].y).toBeCloseTo(contain.y + ref[0].y * contain.height, 4);
    for (const hidden of [25, 26, 27, 28]) expect(mapped[hidden].active).toBe(false);

    /** @type {Array<{ x: number, y: number }>} */
    const drawnDots = [];
    const noop = vi.fn();
    const ctx = /** @type {any} */ ({
      clearRect: noop,
      save: noop,
      restore: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      stroke: noop,
      fill: noop,
      rect: noop,
      clip: noop,
      arc: vi.fn((x, y) => drawnDots.push({ x, y })),
      ellipse: vi.fn((x, y) => drawnDots.push({ x, y }))
    });
    drawStageOverlay(ctx, 400, 800, null, ref, 720 / 538, false, createSmoothingState(), null, 80, {
      overlayStyle: "skeleton",
      overlayOpacity: 80,
      stageWidth: 400,
      stageHeight: 800,
      aspectRatio: "full"
    });
    // Only 9 joints have vis >= 0.5 (13 editable minus 4 low-vis legs)
    expect(drawnDots).toHaveLength(9);
  });

  it("releases temporary canvas (0x0) and skips hidden joints in buildInitialPresets", () => {
    /** @type {Array<{ width: number, height: number }>} */
    const canvases = [];
    const noop = vi.fn();
    const mockCtx = {
      createLinearGradient: () => ({ addColorStop: noop }),
      fillRect: noop,
      beginPath: noop,
      moveTo: noop,
      lineTo: noop,
      closePath: noop,
      stroke: noop,
      fill: noop,
      arc: noop,
      save: noop,
      restore: noop,
      fillText: noop
    };
    vi.stubGlobal("document", {
      createElement: () => {
        const c = {
          width: 0,
          height: 0,
          getContext: () => mockCtx,
          toDataURL: () => "data:image/png;base64,OK"
        };
        canvases.push(c);
        return c;
      }
    });
    try {
      const presets = buildInitialPresets();
      expect(presets).toHaveLength(6);
      expect(canvases).toHaveLength(6);
      expect(canvases.every((c) => c.width === 0 && c.height === 0)).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("allows only the 8 human-curated overrides in compareLivePoseToCatalog while enforcing dimensions, drift, and generator round-trip", async () => {
    const expectedCuratedUrls = [
      "./assets/images/pack-s06-runway90s.webp",
      "./assets/images/pack-s07-streetcinema.webp",
      "./assets/images/pack-s18-curvy.webp",
      "./assets/packs/b01-silhouette/04-back-silhouette.webp",
      "./assets/packs/s01-contrapposto/05-low-angle-sky-lean.webp",
      "./assets/packs/s07-streetcinema/02-neon-rain-back-arch.webp",
      "./assets/packs/s07-streetcinema/03-high-bar-grip-biker.webp",
      "./assets/packs/s18-curvy/05-runway-double-triangle.webp"
    ];
    const actualCuratedUrls = Object.entries(STOCK_PHOTO_CALIBRATIONS)
      .filter(([, entry]) => entry.curated === true)
      .map(([url]) => url)
      .sort((a, b) => a.localeCompare(b));
    expect(actualCuratedUrls).toEqual(expectedCuratedUrls);

    const curatedUrl = expectedCuratedUrls[expectedCuratedUrls.length - 1];
    const curatedEntry = STOCK_PHOTO_CALIBRATIONS[curatedUrl];
    expect(curatedEntry?.curated).toBe(true);
    expect(curatedEntry?.detected).toBe(true);

    const okCurated = compareLivePoseToCatalog(curatedUrl, null, curatedEntry, {
      liveW: curatedEntry.w,
      liveH: curatedEntry.h
    });
    expect(okCurated.ok).toBe(true);
    expect(okCurated.curatedSkipped).toBe(true);
    expect(okCurated.driftStatus).toBe("curated");

    const badDimCurated = compareLivePoseToCatalog(curatedUrl, null, curatedEntry, {
      liveW: 123,
      liveH: 456
    });
    expect(badDimCurated.ok).toBe(false);
    expect(badDimCurated.curatedSkipped).toBe(false);
    expect(badDimCurated.driftStatus).toBe("curated");

    const undetUrl = "./assets/packs/s16-voguing/02-breakdance-freeze.webp";
    const undetEntry = STOCK_PHOTO_CALIBRATIONS[undetUrl];
    const okUndet = compareLivePoseToCatalog(undetUrl, null, undetEntry, {
      liveW: undetEntry.w,
      liveH: undetEntry.h
    });
    expect(okUndet.ok).toBe(true);
    expect(okUndet.curatedSkipped).toBe(false);
    expect(okUndet.driftStatus).toBe("undetected");

    const autoUrl = "./assets/images/pose-stand-straight.webp";
    const autoEntry = STOCK_PHOTO_CALIBRATIONS[autoUrl];
    expect(autoEntry?.curated).toBeUndefined();
    const okAuto = compareLivePoseToCatalog(
      autoUrl,
      decodeStockPhotoLandmarks(autoUrl, "full"),
      autoEntry,
      { liveW: autoEntry.w, liveH: autoEntry.h }
    );
    expect(okAuto.ok).toBe(true);
    expect(okAuto.curatedSkipped).toBe(false);
    expect(okAuto.driftStatus).toBe("compared");

    const drifted = decodeStockPhotoLandmarks(autoUrl, "full");
    drifted[0] = { ...drifted[0], x: drifted[0].x + PRESET_LIVE_DRIFT_THRESHOLD * 3 };
    const badAuto = compareLivePoseToCatalog(autoUrl, drifted, autoEntry, {
      liveW: autoEntry.w,
      liveH: autoEntry.h
    });
    expect(badAuto.ok).toBe(false);
    expect(badAuto.curatedSkipped).toBe(false);
    expect(badAuto.driftStatus).toBe("compared");

    const calibrateScriptPath = "../scripts/calibrate-presets.mjs";
    const { generatePackCalibrationsSource, shouldKeepCuratedRow } = await import(
      calibrateScriptPath
    );
    expect(shouldKeepCuratedRow(curatedEntry, curatedEntry.w, curatedEntry.h, [])).toEqual({
      keep: true,
      dimsMismatch: false
    });
    expect(shouldKeepCuratedRow(curatedEntry, 100, 100, [])).toEqual({
      keep: false,
      dimsMismatch: true
    });
    expect(
      shouldKeepCuratedRow(curatedEntry, curatedEntry.w, curatedEntry.h, ["--overwrite-curated"])
    ).toEqual({ keep: false, dimsMismatch: false });
    const generated = generatePackCalibrationsSource(
      [
        {
          photoUrl: curatedUrl,
          w: curatedEntry.w,
          h: curatedEntry.h,
          data: curatedEntry.data,
          detected: true,
          curated: true
        }
      ],
      []
    );
    expect(generated).toContain(`|c"`);
    expect(generated).toContain(`det === "c" ? { curated: true } : {}`);
  });
});
