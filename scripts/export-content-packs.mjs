/** Deterministic exporter: 115 approved photos -> 26 WebP covers + 89 inner WebP + dev manifest. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const SRC_ROOT = "C:\\Antigravity-ref\\pozy-content-packs";
const SRC_MANIFEST = path.join(SRC_ROOT, "manifest-v13.json");
const IMAGES_DIR = path.join(ROOT_DIR, "assets", "images");
const PACKS_DIR = path.join(ROOT_DIR, "assets", "packs");
const OUT_MANIFEST = path.join(ROOT_DIR, "scripts", "content-packs-manifest.json");
const TARGET_W = 600;
const TARGET_H = 800;
const BRAND_RE = /\b(vogue|versace|gq)\b/i;

/** @type {Record<string, string>} */
const FILE_RENAMES = {
  "05-versace-deep-squat.jpg": "05-couture-deep-squat.webp",
  "01-vogue-handstand-zlegs.jpg": "01-handstand-zlegs.webp",
  "04-vogue-popped-collar.jpg": "04-popped-collar.webp",
  "01-vogue-90-frame.jpg": "01-90-hand-frame.webp",
  "02-wall-clasp-gq.jpg": "02-wall-clasp.webp"
};
/** @type {Record<string, string>} */
const ID_RENAMES = {
  "sig-zg-voguehs": "sig-zg-handstand",
  "s06-runway-extras/01-flamingo-hip-fan.jpg": "sig-run-flamingo",
  "s06-runway-extras/02-temples-fan-vstance.jpg": "sig-run-temples"
};
const BACK_VIEW_IDS = new Set([
  "edit-sil-back",
  "sig-run-backview",
  "sig-scu-back",
  "sig-cyb-back",
  "sig-nmb-backsky"
]);
/** @type {readonly [string, string, string][]} */
const SIG_PACK_SLUGS = [
  ["pack-sig-contrapposto", "s01-contrapposto", "s01-high-fashion-contrapposto"],
  ["pack-sig-hands", "s02-hands", "s02-sculptural-hands"],
  ["pack-sig-wideangle", "s03-wideangle", "s03-wide-angle-pressure"],
  ["pack-sig-noir", "s04-noir", "s04-dark-editorial-noir"],
  ["pack-sig-zerog", "s05-zerog", "s05-zero-gravity-handstands"],
  ["pack-sig-streetcinema", "s07-streetcinema", "s07-street-cinema-attitude"],
  ["pack-sig-alterego", "s08-alterego", "s08-alter-ego-duo"],
  ["pack-sig-boldduos", "s09-boldduos", "s09-bold-fashion-duos"],
  ["pack-sig-sculpture", "s10-sculpture", "s10-modern-sculpture"],
  ["pack-sig-ultrawide", "s11-ultrawide", "s11-ultrawide-05x-street"],
  ["pack-sig-chair", "s12-chair", "s12-the-chair"],
  ["pack-sig-victory", "s13-victory", "s13-victory-rockstar"],
  ["pack-sig-cybernoir", "s14-cybernoir", "s14-cyber-noir-rain"],
  ["pack-sig-flash90s", "s15-flash90s", "s15-90s-flash-paparazzi"],
  ["pack-sig-shadow", "s17-shadow", "s17-shadow-play"],
  ["pack-sig-curvy-editorial", "s18-curvy", "s18-curvy-editorial"],
  ["pack-sig-big-guy", "s19-big-guy", "s19-big-guy-power"],
  ["pack-sig-avant-hands", "s20-avant-hands", "s20-avant-garde-hands"],
  ["pack-sig-neo-body", "s21-neo-body", "s21-neo-mannerism-body"],
  ["pack-sig-golden-era", "s22-golden-era", "s22-golden-era-posing"]
];

/** @param {string} srcFile */
const toWebpName = (srcFile) => FILE_RENAMES[srcFile] || srcFile.replace(/\.[^.]+$/, ".webp");

/**
 * @typedef {{ srcPath: string, photoUrl: string, packId: string, slug: string, poseId: string, framing: "full" | "waist" | "closeup", expectedMode: "skeleton" | "silhouette" | "face", resolvedMode: "skeleton" | "silhouette" | "face", isBackView: boolean }} ExportEntry
 */

/** @returns {ExportEntry[]} */
export function buildProductionExportPlan() {
  const manifest = JSON.parse(fs.readFileSync(SRC_MANIFEST, "utf8"));
  /** @type {Map<string, any>} */
  const bySlug = new Map(manifest.packs.map((/** @type {any} */ p) => [p.slug, p]));
  /** @type {ExportEntry[]} */
  const entries = [];

  /** @param {string} packId @param {string} slug @param {Array<{ srcPath: string, poseId: string, outName: string, framing: "full" | "waist" | "closeup", mode: "skeleton" | "silhouette" | "face" }>} items */
  const addPack = (packId, slug, items) => {
    items.forEach((it, idx) => {
      const photoUrl =
        idx === 0 ? `./assets/images/pack-${slug}.webp` : `./assets/packs/${slug}/${it.outName}`;
      entries.push({
        srcPath: it.srcPath,
        photoUrl,
        packId,
        slug,
        poseId: it.poseId,
        framing: it.framing,
        expectedMode: it.mode,
        resolvedMode: it.mode,
        isBackView: BACK_VIEW_IDS.has(it.poseId)
      });
    });
  };
  /** @param {string} relDir @param {any[]} poses @param {Record<string, string>} [overrideNames] */
  const fromManifest = (relDir, poses, overrideNames = {}) =>
    poses.map((p) => ({
      srcPath: path.join(SRC_ROOT, relDir, p.file),
      poseId: ID_RENAMES[p.id] || p.id,
      outName: overrideNames[p.file] || toWebpName(p.file),
      framing: p.framing,
      mode: p.trackingMode
    }));
  const baseFile = (/** @type {string} */ f) => path.join(SRC_ROOT, "2-strong-base", f);

  addPack("pack-edit-silhouette", "b01-silhouette", [
    { srcPath: baseFile("05-coat-silhouette.jpg"), poseId: "edit-sil-coat", outName: "05-coat-silhouette.webp", framing: "full", mode: "silhouette" },
    { srcPath: baseFile("04-back-silhouette.jpg"), poseId: "edit-sil-back", outName: "04-back-silhouette.webp", framing: "full", mode: "skeleton" },
    { srcPath: baseFile("01-shoulder-architecture.jpg"), poseId: "edit-sil-shoulder", outName: "01-shoulder-architecture.webp", framing: "waist", mode: "skeleton" },
    { srcPath: baseFile("05-look-down-cool.jpg"), poseId: "edit-sil-lookdown", outName: "05-look-down-cool.webp", framing: "closeup", mode: "face" }
  ]);

  const mapByPackId = new Map(SIG_PACK_SLUGS.map(([id, slug, srcSlug]) => [id, [slug, srcSlug]]));
  for (const id of [
    "pack-sig-contrapposto",
    "pack-sig-hands",
    "pack-sig-wideangle",
    "pack-sig-noir",
    "pack-sig-zerog"
  ]) {
    const [slug, srcSlug] = /** @type {[string, string]} */ (mapByPackId.get(id));
    const p = bySlug.get(srcSlug);
    addPack(id, slug, fromManifest(p.relativeDir, p.poses));
  }

  const zgSheet = bySlug.get("s05-zerog-sheet-all");
  const driftNums = new Set(["01", "02", "03", "04", "05", "08"]);
  const flightNums = new Set(["06", "07", "09", "10", "12", "13"]);
  addPack(
    "pack-sig-zerog-drift",
    "s05b-zerog-drift",
    fromManifest(zgSheet.relativeDir, zgSheet.poses.filter((/** @type {any} */ p) => driftNums.has(p.file.slice(0, 2))))
  );
  addPack(
    "pack-sig-zerog-flight",
    "s05c-zerog-flight",
    fromManifest(zgSheet.relativeDir, zgSheet.poses.filter((/** @type {any} */ p) => flightNums.has(p.file.slice(0, 2))))
  );

  const s06 = bySlug.get("s06-runway-icons-90s");
  const s06ex = bySlug.get("s06-runway-extras");
  addPack("pack-sig-runway90s", "s06-runway90s", [
    ...fromManifest(s06.relativeDir, s06.poses),
    ...fromManifest(s06ex.relativeDir, s06ex.poses, {
      "01-flamingo-hip-fan.jpg": "06-flamingo-hip-fan.webp",
      "02-temples-fan-vstance.jpg": "07-temples-fan-vstance.webp"
    })
  ]);

  for (const id of [
    "pack-sig-streetcinema",
    "pack-sig-alterego",
    "pack-sig-boldduos",
    "pack-sig-sculpture",
    "pack-sig-ultrawide",
    "pack-sig-chair",
    "pack-sig-victory",
    "pack-sig-cybernoir",
    "pack-sig-flash90s"
  ]) {
    const [slug, srcSlug] = /** @type {[string, string]} */ (mapByPackId.get(id));
    const p = bySlug.get(srcSlug);
    addPack(id, slug, fromManifest(p.relativeDir, p.poses));
  }

  const s16 = bySlug.get("s16-voguing-dance-freezes");
  addPack("pack-sig-voguing", "s16-voguing", [
    ...fromManifest(s16.relativeDir, s16.poses),
    { srcPath: baseFile("02-breakdance-freeze.jpg"), poseId: "sig-vog-breakdance", outName: "02-breakdance-freeze.webp", framing: "full", mode: "silhouette" }
  ]);

  for (const id of [
    "pack-sig-shadow",
    "pack-sig-curvy-editorial",
    "pack-sig-big-guy",
    "pack-sig-avant-hands",
    "pack-sig-neo-body",
    "pack-sig-golden-era"
  ]) {
    const [slug, srcSlug] = /** @type {[string, string]} */ (mapByPackId.get(id));
    const p = bySlug.get(srcSlug);
    addPack(id, slug, fromManifest(p.relativeDir, p.poses));
  }

  addPack("pack-edit-city-angles", "b02-city-angles", [
    { srcPath: baseFile("01-toe-point-low-angle.jpg"), poseId: "edit-city-toepoint", outName: "01-toe-point-low-angle.webp", framing: "full", mode: "skeleton" },
    { srcPath: baseFile("01-hero-arch.jpg"), poseId: "edit-city-heroarch", outName: "01-hero-arch.webp", framing: "full", mode: "skeleton" },
    { srcPath: baseFile("01-look-up-standing.jpg"), poseId: "edit-city-lookup", outName: "01-look-up-standing.webp", framing: "full", mode: "skeleton" },
    { srcPath: baseFile("04-steps-overhead.jpg"), poseId: "edit-city-steps", outName: "04-steps-overhead.webp", framing: "full", mode: "skeleton" }
  ]);
  return entries;
}

/** @param {readonly ExportEntry[]} entries */
function validatePlan(entries) {
  if (entries.length !== 115) throw new Error(`Expected 115 entries, got ${entries.length}`);
  const packs = new Set(entries.map((e) => e.packId));
  if (packs.size !== 26) throw new Error(`Expected 26 packs, got ${packs.size}`);
  const urls = new Set();
  const ids = new Set();
  for (const e of entries) {
    if (/4-archived/i.test(e.srcPath)) throw new Error(`Forbidden archive source: ${e.srcPath}`);
    if (!fs.existsSync(e.srcPath)) throw new Error(`Missing source photo: ${e.srcPath}`);
    if (BRAND_RE.test(e.photoUrl) || BRAND_RE.test(e.poseId)) {
      throw new Error(`Brand token leaked: ${e.poseId} -> ${e.photoUrl}`);
    }
    if (urls.has(e.photoUrl)) throw new Error(`Duplicate photoUrl: ${e.photoUrl}`);
    if (ids.has(e.poseId)) throw new Error(`Duplicate poseId: ${e.poseId}`);
    urls.add(e.photoUrl);
    ids.add(e.poseId);
  }
}

/** @param {readonly { src: string, dst: string }[]} jobs */
function runPillowConvert(jobs) {
  const py = [
    "import json, os, sys",
    "from PIL import Image, ImageOps",
    `W, H = ${TARGET_W}, ${TARGET_H}`,
    "for j in json.loads(sys.stdin.read()):",
    "  os.makedirs(os.path.dirname(j['dst']), exist_ok=True)",
    "  with Image.open(j['src']) as im:",
    "    im = ImageOps.exif_transpose(im).convert('RGB')",
    "    im = im.resize((W, H), Image.Resampling.LANCZOS)",
    "    im.save(j['dst'], 'WEBP', quality=84, method=6)"
  ].join("\n");
  const res = spawnSync("python", ["-c", py], { input: JSON.stringify(jobs), encoding: "utf8" });
  if (res.status !== 0) throw new Error(`Pillow conversion failed: ${res.stderr || res.stdout}`);
}

/** @param {readonly ExportEntry[]} entries */
function cleanLegacyAndStale(entries) {
  let removedLegacy = 0;
  for (const f of fs.readdirSync(IMAGES_DIR)) {
    if (/^pose-idea-.*\.webp$/i.test(f)) {
      fs.unlinkSync(path.join(IMAGES_DIR, f));
      removedLegacy += 1;
    }
  }
  const keep = new Set(entries.map((e) => path.resolve(ROOT_DIR, e.photoUrl.slice(2))));
  if (fs.existsSync(PACKS_DIR)) {
    for (const slug of fs.readdirSync(PACKS_DIR)) {
      const dir = path.join(PACKS_DIR, slug);
      if (!fs.statSync(dir).isDirectory()) continue;
      for (const f of fs.readdirSync(dir)) {
        const full = path.resolve(dir, f);
        if (!keep.has(full)) fs.unlinkSync(full);
      }
      if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
    }
  }
  return removedLegacy;
}

/** @param {readonly ExportEntry[]} entries */
export function writeCompactManifest(entries) {
  const rows = entries.map((e) =>
    JSON.stringify({
      photoUrl: e.photoUrl,
      packId: e.packId,
      slug: e.slug,
      poseId: e.poseId,
      framing: e.framing,
      expectedMode: e.expectedMode,
      resolvedMode: e.resolvedMode,
      isBackView: e.isBackView
    })
  );
  fs.writeFileSync(OUT_MANIFEST, `[\n${rows.map((r) => `  ${r}`).join(",\n")}\n]\n`, "utf8");
}

function main() {
  const entries = buildProductionExportPlan();
  validatePlan(entries);
  const removed = cleanLegacyAndStale(entries);
  const jobs = entries.map((e) => ({ src: e.srcPath, dst: path.resolve(ROOT_DIR, e.photoUrl.slice(2)) }));
  runPillowConvert(jobs);
  writeCompactManifest(entries);
  const covers = entries.filter((e) => e.photoUrl.startsWith("./assets/images/")).length;
  const inner = entries.length - covers;
  console.log(
    `[export-content-packs] OK: ${entries.length} WebP (${covers} covers + ${inner} inner), removed ${removed} legacy pose-idea-*.webp, manifest=${entries.length + 2} lines.`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
