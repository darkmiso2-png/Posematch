/**
 * Stages runtime-only web assets into `www/` (or `--out-dir`) for Capacitor 9 Android sync.
 * Zero external npm dependencies: uses only `node:fs`, `node:path`, and `node:url`.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const ALLOW_FILES = Object.freeze(["index.html", "manifest.webmanifest"]);
const ALLOW_DIRS = Object.freeze([
  "icons",
  "styles",
  "src",
  "assets/images",
  "assets/packs",
  "assets/voice/ru"
]);
const ALLOW_PARENTS = new Set(["assets", "assets/voice"]);
const BANNED_EXACT = new Set([
  "tests",
  "scripts",
  "e2e",
  ".agents",
  "android",
  "node_modules",
  "sw.js"
]);
const BANNED_PATTERNS = [
  /^\.git/i,
  /^\.env/i,
  /^package.*\.json$/i,
  /\.md$/i,
  /\.bak/i,
  /\.old$/i,
  /\.tmp/i,
  /\.wasm$/i,
  /\.(key|pem|jks|keystore)$/i
];
const IMPORTMAP_SCRIPT_RE =
  /\s*<script\b[^>]*\btype=["']importmap["'][^>]*>[\s\S]*?<\/script>\s*/gi;
const FORBIDDEN_INDEX_CHECKS = [
  { re: /<script\b[^>]*\btype=["']importmap["']/i, reason: "importmap script in staged index.html" },
  {
    re: /cdn\.jsdelivr\.net\/npm\/@mediapipe/i,
    reason: "MediaPipe CDN reference in staged index.html"
  }
];

/** @param {string} name @returns {boolean} */
const isExcluded = (name) =>
  BANNED_EXACT.has(name.toLowerCase()) || BANNED_PATTERNS.some((re) => re.test(name));

/** @param {string} rel @returns {boolean} */
const isInAllowedDir = (rel) => ALLOW_DIRS.some((dir) => rel === dir || rel.startsWith(`${dir}/`));

/** @param {string} p @returns {string} */
const normForCompare = (p) => (process.platform === "win32" ? p.toLowerCase() : p);

/** @param {string} root @param {string} out @returns {boolean} */
function isUnsafeOutDir(root, out) {
  const nRoot = normForCompare(root);
  const nOut = normForCompare(out);
  if (nOut === nRoot) return true;
  const relToRoot = relative(nOut, nRoot);
  if (Boolean(relToRoot) && !relToRoot.startsWith("..") && !relToRoot.includes(":")) return true;
  const relFromRoot = relative(nRoot, nOut).replace(/\\/g, "/");
  if (relFromRoot && !relFromRoot.startsWith("..") && !relFromRoot.includes(":")) {
    const top = relFromRoot.split("/")[0];
    if (
      BANNED_EXACT.has(top) ||
      ALLOW_PARENTS.has(top) ||
      ALLOW_DIRS.some((dir) => dir === top || dir.startsWith(`${top}/`))
    ) {
      return true;
    }
  }
  return false;
}

/** @param {string} dir @param {string} prefix @param {string[]} out */
function walkAllowedSource(dir, prefix, out) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (isExcluded(ent.name)) continue;
    const rel = `${prefix}/${ent.name}`;
    if (ent.isDirectory()) walkAllowedSource(join(dir, ent.name), rel, out);
    else if (ent.isFile()) out.push(rel);
  }
}

/** @param {string} rootDir @returns {{ files: string[], missing: string[] }} */
function collectExpectedFiles(rootDir) {
  /** @type {string[]} */
  const files = [];
  /** @type {string[]} */
  const missing = [];
  for (const relFile of ALLOW_FILES) {
    const abs = join(rootDir, relFile);
    if (existsSync(abs) && statSync(abs).isFile()) files.push(relFile);
    else missing.push(`Missing source file: ${relFile}`);
  }
  for (const relDir of ALLOW_DIRS) {
    const abs = join(rootDir, ...relDir.split("/"));
    if (existsSync(abs) && statSync(abs).isDirectory()) walkAllowedSource(abs, relDir, files);
    else missing.push(`Missing source directory: ${relDir}`);
  }
  return { files, missing };
}

/** @param {string} outDir @param {readonly string[]} expectedFiles @returns {string[]} */
function auditStagedDir(outDir, expectedFiles) {
  if (!existsSync(outDir) || !statSync(outDir).isDirectory()) {
    return [`Missing staged output directory: ${outDir}`];
  }
  /** @type {string[]} */
  const violations = [];
  /** @type {Set<string>} */
  const present = new Set();

  /** @param {string} dir @param {string} prefix */
  const scan = (dir, prefix) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
      if (isExcluded(ent.name)) {
        violations.push(`Forbidden entry in staged www: ${rel}`);
        continue;
      }
      if (ent.isDirectory()) {
        if (isInAllowedDir(rel) || ALLOW_PARENTS.has(rel)) scan(join(dir, ent.name), rel);
        else violations.push(`Unexpected directory in staged www: ${rel}`);
      } else if (ent.isFile()) {
        if (ALLOW_FILES.includes(rel) || isInAllowedDir(rel)) present.add(rel);
        else violations.push(`Unexpected file in staged www: ${rel}`);
      } else {
        violations.push(`Unsupported entry in staged www: ${rel}`);
      }
    }
  };
  scan(outDir, "");

  for (const relFile of expectedFiles) {
    if (!present.has(relFile)) violations.push(`Missing staged runtime file: ${relFile}`);
  }
  for (const relDir of ALLOW_DIRS) {
    const abs = join(outDir, ...relDir.split("/"));
    if (!existsSync(abs) || !statSync(abs).isDirectory()) {
      violations.push(`Missing staged runtime directory: ${relDir}`);
    }
  }
  const stagedIndex = join(outDir, "index.html");
  if (existsSync(stagedIndex) && statSync(stagedIndex).isFile()) {
    const html = readFileSync(stagedIndex, "utf8");
    for (const check of FORBIDDEN_INDEX_CHECKS) {
      if (check.re.test(html)) violations.push(`Forbidden ${check.reason}`);
    }
  }
  return violations;
}

/**
 * Stages strictly runtime web assets into `outDir`, or audits `outDir` when `checkOnly` is true.
 * @param {{ rootDir?: string, outDir?: string, checkOnly?: boolean }} [options]
 * @returns {{ ok: boolean, copiedCount: number, violations: string[] }}
 */
export function stageCapacitorWww(options = {}) {
  const rootDir = resolve(options.rootDir || DEFAULT_ROOT);
  const outDir = resolve(options.outDir || join(rootDir, "www"));
  const checkOnly = Boolean(options.checkOnly);

  if (isUnsafeOutDir(rootDir, outDir)) {
    return { ok: false, copiedCount: 0, violations: [`Unsafe output directory: ${outDir}`] };
  }

  const { files, missing } = collectExpectedFiles(rootDir);
  if (checkOnly) {
    const violations = [...missing, ...auditStagedDir(outDir, files)];
    return { ok: violations.length === 0, copiedCount: 0, violations };
  }
  if (missing.length > 0) {
    return { ok: false, copiedCount: 0, violations: missing };
  }

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  let copiedCount = 0;
  for (const relFile of files) {
    const src = join(rootDir, ...relFile.split("/"));
    const dst = join(outDir, ...relFile.split("/"));
    mkdirSync(dirname(dst), { recursive: true });
    if (relFile === "index.html") {
      const rawHtml = readFileSync(src, "utf8");
      const stripped = rawHtml.replace(IMPORTMAP_SCRIPT_RE, "\n  ");
      writeFileSync(dst, stripped, "utf8");
    } else {
      copyFileSync(src, dst);
    }
    copiedCount += 1;
  }

  const violations = auditStagedDir(outDir, files);
  return { ok: violations.length === 0, copiedCount, violations };
}

/** @param {readonly string[]} argv */
function parseCliArgs(argv) {
  let rootDir = DEFAULT_ROOT;
  let outDir = "";
  let checkOnly = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") checkOnly = true;
    else if (arg.startsWith("--out-dir=")) outDir = arg.slice("--out-dir=".length).trim();
    else if (arg === "--out-dir") {
      if (!argv[i + 1] || argv[i + 1].startsWith("--")) {
        throw new Error("Missing value for --out-dir");
      }
      outDir = argv[++i].trim();
    }
    else if (arg.startsWith("--root-dir=")) rootDir = arg.slice("--root-dir=".length).trim();
  }
  const resolvedRoot = resolve(rootDir);
  return {
    rootDir: resolvedRoot,
    outDir: outDir ? resolve(outDir) : join(resolvedRoot, "www"),
    checkOnly
  };
}

function isDirectCliRun() {
  if (!process.argv[1]) return false;
  const selfPath = resolve(fileURLToPath(import.meta.url));
  const invoked = resolve(process.argv[1]);
  return process.platform === "win32"
    ? selfPath.toLowerCase() === invoked.toLowerCase()
    : selfPath === invoked;
}

if (isDirectCliRun()) {
  const opts = parseCliArgs(process.argv.slice(2));
  const res = stageCapacitorWww(opts);
  if (res.ok) {
    console.log(
      `[cap:stage] ${opts.checkOnly ? "CHECK PASS" : `STAGED ${res.copiedCount} files`} -> ${opts.outDir}`
    );
  } else {
    console.error(`[cap:stage] FAIL (${res.violations.length} violations):`);
    for (const v of res.violations) console.error(`  - ${v}`);
    process.exitCode = 1;
  }
}
