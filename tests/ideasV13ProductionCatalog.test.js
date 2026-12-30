/* global document */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EDITABLE_JOINTS } from "../src/core/constants.js";
import {
  DEMO_REFERENCE_POSES,
  IDEA_FILTERS,
  IDEA_PACKS,
  resolveIdeaAssetCacheBucket
} from "../src/core/ideaPacksData.js";
import { IDEA_CONDITIONS } from "../src/core/ideasConditions.js";
import {
  buildIdeasShelves,
  getFilteredIdeaPacks,
  getHeroPack,
  getShelfMeta
} from "../src/core/ideasScreenLogic.js";
import { buildSurprisePool } from "../src/core/ideaSurpriseLogic.js";
import {
  LEGACY_IDEA_PACK_ID_MAP,
  resolveLegacyIdeaPackId
} from "../src/core/legacyMigrationLogic.js";
import { parseMyPacksJson } from "../src/core/myPacksLogic.js";
import { cloneLandmarks } from "../src/core/poseMath.js";
import {
  auditSingleStockPose,
  auditStockPoseCatalog,
  compareLivePoseToCatalog
} from "../src/core/presetAuditLogic.js";
import { PRESET_DEFINITIONS } from "../src/core/presetData.js";
import { PRECACHE_URLS, SHELL_CACHE_NAME, classifyFetchRequest } from "../src/core/pwaLogic.js";
import {
  STOCK_PHOTO_CALIBRATIONS,
  decodeStockPhotoLandmarks,
  getStockPhotoAspect,
  isStockPhotoCalibratedPose
} from "../src/core/stockPhotoCatalog.js";
import { sanitizeFaceReferencePose } from "../src/core/waveBSanitizerHelpers.js";
import { renderIdeaPackSheet } from "../src/ui/ideasPackSheetView.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = resolve(process.cwd());
const IMAGES_DIR = resolve(ROOT, "assets", "images");
const PACKS_DIR = resolve(ROOT, "assets", "packs");
const COVER_RE = /^\.\/assets\/images\/pack-.*\.webp$/i;
const ARCHIVED_RE = /4-archived|_before-|_picked-rejected|_user-dropped|_tail17/i;
const LEGACY_PACK_IDS = (
  "pack-cinema-90s,pack-cafe-window,pack-business-portrait,pack-street-style," +
  "pack-couple-frames,pack-home-morning,pack-golden-hour,pack-espresso-minimal," +
  "pack-editorial-closeup,pack-home-mirror,pack-couple-cafe,pack-couple-home"
).split(",");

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

/** @param {Buffer} buf */
function parseWebpDims(buf) {
  if (buf.length < 30 || buf.subarray(0, 4).toString("ascii") !== "RIFF") throw new Error("RIFF");
  if (buf.subarray(8, 12).toString("ascii") !== "WEBP") throw new Error("WEBP");
  const chunk = buf.subarray(12, 16).toString("ascii");
  if (chunk === "VP8X") {
    return [
      1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
      1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16))
    ];
  }
  if (chunk === "VP8 ") {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) throw new Error("VP8");
    return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  }
  if (chunk === "VP8L") {
    if (buf[20] !== 0x2f) throw new Error("VP8L");
    const bits = buf.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  throw new Error(`Unsupported WebP chunk: ${chunk}`);
}

/** @param {string} css */
function stripHoverMedia(css) {
  let [out, i] = ["", 0];
  while (i < css.length) {
    const m = /^@media\s*\(\s*hover\s*:\s*hover\s*\)\s*\{/.exec(css.slice(i));
    if (m) {
      i += m[0].length;
      for (let d = 1; i < css.length && d > 0; i += 1)
        d += css[i] === "{" ? 1 : css[i] === "}" ? -1 : 0;
      continue;
    }
    out += css[i++];
  }
  return out;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("IDEAS-V13 — Frozen Acceptance Cases (115-photo production catalog)", () => {
  it("AC-1: 26 packs, 115 unique WebP poses, exact pack counts, 0 archived files", () => {
    expect(IDEA_PACKS).toHaveLength(26);
    const poses = IDEA_PACKS.flatMap((p) => p.poses);
    expect(poses).toHaveLength(115);
    for (const pack of IDEA_PACKS) expect(pack.poseCount, pack.id).toBe(pack.poses.length);

    const byId = new Map(IDEA_PACKS.map((p) => [p.id, p.poses.length]));
    const counts = [
      "pack-sig-runway90s",
      "pack-sig-voguing",
      "pack-sig-zerog-drift",
      "pack-sig-zerog-flight",
      "pack-edit-silhouette",
      "pack-edit-city-angles"
    ].map((id) => byId.get(id));
    expect(counts).toEqual([7, 3, 6, 6, 4, 4]);

    const urls = poses.map((p) => p.photoUrl || "");
    expect(urls.every((u) => /\.webp$/i.test(u)) && new Set(urls).size === 115).toBe(true);
    const covers = walkWebp(IMAGES_DIR).filter((u) => COVER_RE.test(u));
    const inner = walkWebp(PACKS_DIR);
    expect([covers.length, inner.length]).toEqual([26, 89]);
    const disk = [...covers, ...inner].sort((a, b) => a.localeCompare(b));
    expect([...urls].sort((a, b) => a.localeCompare(b))).toEqual(disk);
    expect(disk.some((u) => ARCHIVED_RE.test(u))).toBe(false);
  });

  it("AC-2: zero brand names, zero middots, zero #34D399, zero forbidden camera words", () => {
    /** @param {string} val @param {string} label */
    const check = (val, label) => {
      expect(val, label).not.toMatch(/\b(vogue|versace|gq)\b/i);
      expect(val, label).not.toContain("\u00b7");
      expect(val.toUpperCase(), label).not.toContain("#34D399");
      expect(val, label).not.toMatch(/52,\s*211,\s*153/);
      expect(val, label).not.toMatch(/(?:фронт|тыл)/i);
    };
    for (const [, label] of IDEA_FILTERS) check(label, `filter:${label}`);
    for (const s of /** @type {const} */ (["signature", "home", "duo"])) {
      const m = getShelfMeta(s, 3);
      check(`${m.title} ${m.subtitle}`, `shelf:${s}`);
    }
    for (const [id, c] of Object.entries(IDEA_CONDITIONS)) {
      check([c.ru, c.en, c.shortRu, c.shortEn, c.coachRu, c.coachEn].join(" "), `cond:${id}`);
    }
    for (const p of IDEA_PACKS) {
      const txt = [
        p.id,
        p.title,
        p.framingSummary,
        p.description,
        p.author,
        p.teaser || "",
        p.teaserEn || "",
        p.coachTip || "",
        p.coachTipEn || "",
        p.heroBadge || "",
        p.accentBg,
        p.coverPhotoUrl || ""
      ].join(" ");
      check(txt, `pack:${p.id}`);
      for (const z of p.poses) {
        check(`${z.id} ${z.name} ${z.photoUrl || ""} ${z.framingLabel || ""} ${z.bg || ""}`, z.id);
      }
    }
    for (const u of [...walkWebp(IMAGES_DIR), ...walkWebp(PACKS_DIR)]) check(u, `disk:${u}`);
  });

  it("AC-3: 26 covers in shell precache, 89 inner photos in lazy packs cache, 0 legacy pose-idea webps", () => {
    expect(SHELL_CACHE_NAME).toBe("posematch-shell-v6");
    const precache = new Set(PRECACHE_URLS);
    const covers = walkWebp(IMAGES_DIR).filter((u) => COVER_RE.test(u));
    const inner = walkWebp(PACKS_DIR);
    expect([covers.length, inner.length]).toEqual([26, 89]);
    for (const c of covers) {
      expect(precache.has(c), c).toBe(true);
      expect(resolveIdeaAssetCacheBucket(c), c).toBe("shell");
    }
    const appOrigin = "https://user.github.io";
    for (const u of inner) {
      expect(precache.has(u), u).toBe(false);
      expect(resolveIdeaAssetCacheBucket(u), u).toBe("packs");
      const req = { method: "GET", url: `${appOrigin}/${u.slice(2)}`, appOrigin };
      expect(classifyFetchRequest(req), u).toEqual({
        strategy: "cache-first",
        cacheName: "posematch-packs-v1"
      });
    }
    expect(walkWebp(IMAGES_DIR).filter((u) => /pose-idea-/i.test(u))).toEqual([]);
    expect(PRECACHE_URLS.some((u) => /pose-idea-/i.test(u))).toBe(false);
  });

  it("AC-4: Hero pack-edit-silhouette, 3 non-empty shelves, all 6 filters return >= 2 packs", () => {
    expect(getHeroPack()).toMatchObject({
      id: "pack-edit-silhouette",
      tier: "signature",
      isHero: true,
      heroBadge: "Выбор Pozy",
      coverPhotoUrl: "./assets/images/pack-b01-silhouette.webp",
      photoPosition: "50% 18%"
    });
    const shelves = buildIdeasShelves();
    expect(shelves.map((s) => s.id)).toEqual(["signature", "home", "duo"]);
    expect(shelves.every((s) => s.packs.length > 0)).toBe(true);
    for (const [f] of IDEA_FILTERS)
      expect(getFilteredIdeaPacks(f).length, f).toBeGreaterThanOrEqual(2);
  });

  it("AC-5: honest trackingMode (all 3), targetPitchDeg [-45..45], faceData & autoDetected parity", () => {
    const poses = IDEA_PACKS.flatMap((p) => p.poses);
    expect(poses).toHaveLength(115);
    const modes = new Set(poses.map((p) => p.trackingMode));
    expect(modes.has("skeleton") && modes.has("silhouette") && modes.has("face")).toBe(true);
    for (const p of poses) {
      expect(["skeleton", "silhouette", "face"]).toContain(p.trackingMode);
      const deg = p.targetPitchDeg;
      if (deg !== undefined && deg !== null) {
        expect(Number.isFinite(deg) && deg >= -45 && deg <= 45, p.id).toBe(true);
      }
      if (p.trackingMode === "face") {
        expect(p.recommendedTrackingMode, p.id).toBe("face");
        expect(Boolean(p.faceData) && p.faceData?.autoDetected !== false, p.id).toBe(true);
        expect(sanitizeFaceReferencePose(p.faceData), p.id).not.toBeNull();
      }
      expect(p.autoDetected, p.id).toBe(isStockPhotoCalibratedPose(p.photoUrl));
    }
  });

  it("AC-6: binary RIFF/WEBP headers for all 121 photos match STOCK_PHOTO_CALIBRATIONS & safe decode", () => {
    const disk = [...walkWebp(IMAGES_DIR), ...walkWebp(PACKS_DIR)].sort((a, b) =>
      a.localeCompare(b)
    );
    expect(disk).toHaveLength(121);
    expect(Object.keys(STOCK_PHOTO_CALIBRATIONS).sort((a, b) => a.localeCompare(b))).toEqual(disk);
    let packs = 0;
    for (const u of disk) {
      const [w, h] = parseWebpDims(readFileSync(resolve(ROOT, u.slice(2))));
      const e = STOCK_PHOTO_CALIBRATIONS[u];
      expect([e.w, e.h], u).toEqual([w, h]);
      expect(getStockPhotoAspect(u), u).toBeCloseTo(w / h, 6);
      if (!/\/pose-/.test(u)) {
        packs += 1;
        expect([e.w, e.h], u).toEqual([600, 800]);
        expect(getStockPhotoAspect(u), u).toBeCloseTo(0.75, 6);
      }
      const nums = e.data.split(",").map(Number);
      expect(nums.length === EDITABLE_JOINTS.length * 3 && nums.every(Number.isFinite)).toBe(true);
    }
    expect(packs).toBe(115);
    expect(() => decodeStockPhotoLandmarks("./assets/packs/missing/none.webp", "full")).toThrow();

    const url = "./assets/images/pose-stand-straight.webp";
    const full0 = decodeStockPhotoLandmarks(url, "full");
    expect(full0).toHaveLength(33);
    expect(full0.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    const waist = decodeStockPhotoLandmarks(url, "waist");
    expect([waist[27].visibility, waist[28].visibility]).toEqual([0, 0]);
    const close = decodeStockPhotoLandmarks(url, "closeup");
    expect([25, 26, 27, 28].map((j) => close[j].visibility)).toEqual([0, 0, 0, 0]);
    const full1 = decodeStockPhotoLandmarks(url, "full");
    expect([full1[25].visibility, full1[27].visibility]).toEqual([
      full0[25].visibility,
      full0[27].visibility
    ]);
  });

  it("AC-7: auditStockPoseCatalog on 124 poses + strict mode/backView/face/dimension negative cases", () => {
    const all124 = [
      ...PRESET_DEFINITIONS,
      ...IDEA_PACKS.flatMap((p) => p.poses),
      ...DEMO_REFERENCE_POSES
    ];
    expect(all124).toHaveLength(124);
    expect(auditStockPoseCatalog(all124)).toEqual({ ok: true, checkedCount: 124, violations: [] });

    const base = PRESET_DEFINITIONS[0];
    const calFalse = {
      [base.photoUrl]: { ...STOCK_PHOTO_CALIBRATIONS[base.photoUrl], detected: false }
    };
    expect(auditSingleStockPose({ ...base, trackingMode: "skeleton" }, calFalse).ok).toBe(false);
    const zeroed = cloneLandmarks(base.landmarks).map((pt) => ({ ...pt, visibility: 0 }));
    expect(auditSingleStockPose({ ...base, trackingMode: "skeleton", landmarks: zeroed }).ok).toBe(
      false
    );

    const back = cloneLandmarks(base.landmarks).map((pt) => ({ ...pt, x: 1 - pt.x }));
    expect(auditSingleStockPose({ ...base, trackingMode: "skeleton", landmarks: back }).ok).toBe(
      false
    );
    const backOk = {
      ...base,
      trackingMode: /** @type {const} */ ("skeleton"),
      isBackView: true,
      landmarks: back
    };
    expect(auditSingleStockPose(backOk).ok).toBe(true);

    const zeroLms = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }));
    const silUrl = "./assets/packs/test/sil.webp";
    const row0 = Array.from({ length: 13 }, () => "0.5,0.5,0").join(",");
    const silCal = { [silUrl]: { w: 600, h: 800, data: row0, detected: false } };
    const silPose = {
      id: "t-sil",
      framing: /** @type {const} */ ("full"),
      photoUrl: silUrl,
      aspect: 0.75,
      trackingMode: /** @type {const} */ ("silhouette"),
      landmarks: zeroLms
    };
    expect(auditSingleStockPose(silPose, silCal).ok).toBe(true);

    const faceOk = {
      yawDeg: 0,
      pitchDeg: 0,
      rollDeg: 0,
      centerX: 0.5,
      centerY: 0.45,
      radiusX: 0.2,
      radiusY: 0.24,
      eyeLineY: -0.08,
      noseOffsetX: 0,
      isProfile: false,
      autoDetected: true
    };
    const fBase = {
      ...silPose,
      id: "t-f",
      framing: /** @type {const} */ ("closeup"),
      trackingMode: /** @type {const} */ ("face")
    };
    expect(auditSingleStockPose({ ...fBase, faceData: null }, silCal).ok).toBe(false);
    expect(
      auditSingleStockPose({ ...fBase, faceData: { ...faceOk, autoDetected: false } }, silCal).ok
    ).toBe(false);
    expect(
      compareLivePoseToCatalog(silUrl, null, silCal[silUrl], { liveW: 600, liveH: 800 }).ok
    ).toBe(true);
    expect(
      compareLivePoseToCatalog(silUrl, null, silCal[silUrl], { liveW: 500, liveH: 800 }).ok
    ).toBe(false);
  });

  it("AC-8: lossless legacy pack ID migration (12 old IDs) and parseMyPacksJson edge safety", () => {
    const validIds = new Set(IDEA_PACKS.map((p) => p.id));
    expect(Object.keys(LEGACY_IDEA_PACK_ID_MAP)).toHaveLength(12);
    for (const oldId of LEGACY_PACK_IDS) {
      const mapped = resolveLegacyIdeaPackId(oldId);
      expect(mapped !== oldId && validIds.has(mapped), `${oldId}->${mapped}`).toBe(true);
    }
    const target = resolveLegacyIdeaPackId("pack-cinema-90s");
    const raw = JSON.stringify([
      { id: "pack-cinema-90s", source: "idea", title: "Old", poses: [], createdAt: 1700000000000 },
      { id: target, source: "idea", ideaPackId: target, poses: [], createdAt: 1700000005000 }
    ]);
    const hydrated = parseMyPacksJson(raw, IDEA_PACKS, PRESET_DEFINITIONS);
    expect(hydrated).toHaveLength(1);
    expect(hydrated[0]).toMatchObject({ id: target, createdAt: 1700000000000 });
    expect(hydrated[0].poses.length).toBeGreaterThan(0);

    expect(["", null, "unknown-id"].map(resolveLegacyIdeaPackId)).toEqual(["", "", "unknown-id"]);
    expect(parseMyPacksJson("", IDEA_PACKS, PRESET_DEFINITIONS)).toEqual([]);
    expect(parseMyPacksJson(null, IDEA_PACKS, PRESET_DEFINITIONS)).toEqual([]);
    const unk = JSON.stringify([{ id: "unknown-id", source: "idea", poses: [] }]);
    expect(parseMyPacksJson(unk, IDEA_PACKS, PRESET_DEFINITIONS)).toEqual([]);
  });

  it("AC-9: buildSurprisePool coverage across anywhere (115), home (all 4 props), duo (>=9) & street", () => {
    const anywhere = buildSurprisePool(IDEA_PACKS, "anywhere", null);
    expect(anywhere).toHaveLength(115);
    let seenBase = false;
    for (const it of anywhere) {
      if (it.pack.tier !== "signature") seenBase = true;
      else expect(seenBase, it.pose.id).toBe(false);
    }
    expect(new Set(anywhere.slice(0, 20).map((it) => it.pack.id)).size).toBeGreaterThanOrEqual(18);
    for (const prop of /** @type {const} */ (["no_props", "chair", "mirror", "bare_wall"])) {
      expect(buildSurprisePool(IDEA_PACKS, "home", prop).length, prop).toBeGreaterThanOrEqual(1);
    }
    expect(buildSurprisePool(IDEA_PACKS, "duo", null).length).toBeGreaterThanOrEqual(9);
    expect(buildSurprisePool(IDEA_PACKS, "street", "chair").map((i) => i.pose.id)).toEqual(
      buildSurprisePool(IDEA_PACKS, "street", null).map((i) => i.pose.id)
    );
  });

  it("AC-10: balanced 2+2+3 CSS for [data-count='7'] and renderIdeaPackSheet for pack-sig-runway90s", () => {
    const css = `${readFileSync(resolve(ROOT, "styles/ideasPoseDetail.css"), "utf8")}\n${readFileSync(resolve(ROOT, "styles/ideasPackGrid.css"), "utf8")}`;
    expect(css).toMatch(/\.pack-pose-tile\s*\{[^}]*grid-column:\s*span\s+2/s);
    expect(css).toMatch(
      /\[data-count="7"\]\s+\.pack-pose-tile:nth-child\(\s*-n\s*\+\s*4\s*\)[^{]*\{[^}]*grid-column:\s*span\s+3/s
    );
    expect(css).toMatch(
      /\[data-count="7"\]\s+\.pack-pose-tile:nth-child\(\s*-n\s*\+\s*4\s*\)\s+\.pack-pose-name[^{]*\{[^}]*font-size:\s*12px/s
    );
    expect(css.toUpperCase()).not.toContain("#34D399");
    expect(css).not.toMatch(/52,\s*211,\s*153/);
    expect(stripHoverMedia(css)).not.toMatch(/:hover\b/i);

    installPosesMinimalDom();
    const panel = document.createElement("div");
    /** @type {Array<() => void>} */
    const cleanups = [];
    const ctx = {
      uiLang: /** @type {const} */ ("RU"),
      close: vi.fn(),
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true,
      registerCleanup: (/** @type {() => void} */ fn) => cleanups.push(fn)
    };
    const deps = {
      getState: () => /** @type {any} */ ({ myPacks: [], ideaSetIds: [] }),
      onAddIdeaPack: () => ({ ok: true, added: true }),
      onShootIdeaPack: vi.fn(),
      onShootUserPack: vi.fn(),
      onRemoveUserPack: vi.fn()
    };
    try {
      renderIdeaPackSheet(panel, { packId: "pack-sig-runway90s" }, ctx, deps, () => true);
      expect(panel.querySelectorAll(".pack-pose-tile")).toHaveLength(7);
      expect(panel.querySelector(".pack-sheet-save-btn")?.textContent).toContain("В Позы");
      expect(panel.querySelector(".pack-sheet-shoot-btn")?.textContent).toContain(
        "Снимать подборку"
      );
      const pills = panel.querySelectorAll(".idea-cond-chip");
      expect(pills.length).toBeGreaterThanOrEqual(1);
      const first = /** @type {HTMLButtonElement} */ (pills[0]);
      expect([first.tagName, first.getAttribute("aria-pressed")]).toEqual(["BUTTON", "false"]);
      first.click();
      expect(first.getAttribute("aria-pressed")).toBe("true");
    } finally {
      for (const fn of cleanups) fn();
    }
  });
});
