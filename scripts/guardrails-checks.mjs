/** Pure repository guardrail checks and report formatter (0 extra npm deps). */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  checkCorePurity,
  checkTestOnlySkipAst,
  extractPrecacheUrlsAst,
  toRel,
  walkFiles
} from "./guardrails-ast.mjs";
import { checkNetworkEgress } from "./guardrails-egress.mjs";
import { checkFrozenAcceptance, cleanGitEnv } from "./guardrails-frozen.mjs";

export { checkCorePurity, checkFrozenAcceptance, checkNetworkEgress };

const [CODE_MAX, CODE_WARN, TEST_MAX, TEST_WARN] = [350, 321, 500, 451];
const SCHEMA_EXEMPTIONS = new Set(["SPEC.md"]);
const FORBIDDEN_PRECACHE_RE = /^\.\/(scripts\/|tests\/|e2e\/|\.agents\/|package.*\.json|.*\.md$)/i;
const ENV_FILE_RE = /(?:^|\/)\.env(?:\..+)?$/i;
const AMBIENT_KEY_RE = new RegExp(
  `\\b(${["GEMINI", "GOOGLE", "OPENAI", "ANTHROPIC"].map((p) => `${p}_API_KEY`).join("|")})\\b`,
  "g"
);
const ROOT_BUDGET_FILES =
  "sw.js,index.html,ROADMAP_V13.md,SCOPE_NOTES.md,GEMINI.md,DESIGN_SYSTEM.md,ARCHITECTURE.md,STATE.md,RUNBOOK.md,SPEC.md".split(
    ","
  );
const toDot = (/** @type {string} */ root, /** @type {string} */ f) => `./${toRel(root, f)}`;

/** Lists non-recursive top-level `.md` files in `dir` without descending into subdirs. @param {string} dir @returns {string[]} */
function listTopLevelMd(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".md"))
    .map((e) => path.join(dir, e.name));
}

/** @param {string} text @returns {number} */
function countLines(text) {
  const norm = text.replace(/\r\n/g, "\n");
  if (!norm) return 0;
  const parts = norm.split("\n");
  if (parts[parts.length - 1] === "") parts.pop();
  return parts.length;
}

/** Detector 1: Bidirectional integrity of `PRECACHE_URLS` vs disk runtime assets. @param {string} rootDir */
export function checkPrecacheIntegrity(rootDir) {
  const parsed = extractPrecacheUrlsAst(rootDir);
  /** @type {string[]} */
  const violations = [...parsed.errors];
  /** @type {Set<string>} */
  const seen = new Set();

  for (const url of parsed.urls) {
    if (seen.has(url)) violations.push(`Duplicate PRECACHE_URLS entry: "${url}"`);
    seen.add(url);
    if (url !== "./" && (!url.startsWith("./") || /[\\]|\.\./.test(url) || url !== url.trim())) {
      violations.push(`Unnormalized PRECACHE_URLS entry: "${url}"`);
    }
    if (FORBIDDEN_PRECACHE_RE.test(url)) violations.push(`Dev/test/doc in PRECACHE_URLS: "${url}"`);
    const disk = path.join(rootDir, url === "./" ? "index.html" : url.replace(/^\.\//, ""));
    if (!fs.existsSync(disk)) violations.push(`Missing on disk: "${url}"`);
  }

  /** @type {Set<string>} */
  const expected = new Set();
  const indexPath = path.join(rootDir, "index.html");
  if (fs.existsSync(indexPath)) {
    expected.add("./").add("./index.html");
    for (const m of fs.readFileSync(indexPath, "utf8").matchAll(/(?:href|src)="([^"]+)"/g)) {
      const ref = m[1].trim();
      if (ref && !/^(https?:|data:|blob:|mailto:|#)/i.test(ref)) expected.add(ref);
    }
  }
  for (const name of ["manifest.webmanifest", "manifest.json"]) {
    const mp = path.join(rootDir, name);
    if (!fs.existsSync(mp)) continue;
    expected.add(`./${name}`);
    try {
      const mf = JSON.parse(fs.readFileSync(mp, "utf8"));
      if (typeof mf.start_url === "string" && mf.start_url.trim())
        expected.add(mf.start_url.trim());
      for (const ic of Array.isArray(mf.icons) ? mf.icons : []) {
        if (typeof ic?.src === "string" && ic.src.trim()) expected.add(ic.src.trim());
      }
    } catch {
      violations.push(`Invalid JSON in ${name}`);
    }
  }
  const diskAssets = [
    ...walkFiles(path.join(rootDir, "src"), ".js"),
    ...walkFiles(path.join(rootDir, "styles"), ".css"),
    ...walkFiles(path.join(rootDir, "assets", "images"), ".webp")
  ];
  for (const f of diskAssets) expected.add(toDot(rootDir, f));
  for (const req of [...expected].sort()) {
    if (!seen.has(req)) violations.push(`Missing from PRECACHE_URLS: "${req}"`);
  }
  return {
    ok: violations.length === 0,
    precacheCount: parsed.urls.length,
    expectedCount: expected.size,
    sourceFile: parsed.sourceFile,
    violations
  };
}

/** @typedef {{ file: string, lines: number, limit: number }} BudgetEntry */
/** Detector 3: Two-tier line budget (`<=350` code/docs + `SPEC.md` exemption, `<=500` tests). @param {string} rootDir */
export function checkLineBudgets(rootDir) {
  const codeFiles = [
    ...walkFiles(path.join(rootDir, "src")),
    ...walkFiles(path.join(rootDir, "styles")),
    ...walkFiles(path.join(rootDir, "scripts")),
    ...listTopLevelMd(path.join(rootDir, ".agents")),
    ...walkFiles(path.join(rootDir, ".agents", "skills"), ".md"),
    ...ROOT_BUDGET_FILES.map((r) => path.join(rootDir, r))
  ].filter((f) => fs.existsSync(f));
  const testFiles = [
    ...walkFiles(path.join(rootDir, "tests"), ".js"),
    ...walkFiles(path.join(rootDir, "e2e"), ".js")
  ];
  /** @type {[BudgetEntry[], BudgetEntry[]]} */
  const [redZone, yellowZone] = [[], []];
  /** @type {Array<{ file: string, lines: number }>} */
  const exemptions = [];
  /** @type {Set<string>} */
  const visited = new Set();

  /** @param {string[]} list @param {number} max @param {number} warn */
  const scan = (list, max, warn) => {
    for (const full of list) {
      const rel = toRel(rootDir, full);
      if (visited.has(rel)) continue;
      visited.add(rel);
      const lines = countLines(fs.readFileSync(full, "utf8"));
      if (SCHEMA_EXEMPTIONS.has(rel)) exemptions.push({ file: rel, lines });
      else if (lines > max) redZone.push({ file: rel, lines, limit: max });
      else if (lines >= warn) yellowZone.push({ file: rel, lines, limit: max });
    }
  };
  scan(codeFiles, CODE_MAX, CODE_WARN);
  scan(testFiles, TEST_MAX, TEST_WARN);
  /** @param {{ lines: number, file: string }} a @param {{ lines: number, file: string }} b */
  const byDesc = (a, b) => b.lines - a.lines || a.file.localeCompare(b.file);
  redZone.sort(byDesc);
  yellowZone.sort(byDesc);
  const violations = redZone.map((r) => `${r.file}: ${r.lines} lines (max ${r.limit})`);
  return {
    ok: violations.length === 0,
    checkedFiles: visited.size,
    redZone,
    yellowZone,
    exemptions,
    violations
  };
}

/** Detector 4: Test `.only`/`.skip` hygiene, tracked `.env*` guard, Zero Ambient Keys. @param {string} rootDir @param {{ trackedFiles?: readonly string[] }} [options] */
export function checkTestHygieneAndKeys(rootDir, options = {}) {
  const onlySkip = checkTestOnlySkipAst(rootDir);
  /** @type {string[]} */
  const violations = [...onlySkip.violations];
  const tracked = Array.isArray(options.trackedFiles)
    ? options.trackedFiles
    : fs.existsSync(path.join(rootDir, ".git"))
      ? execFileSync("git", ["ls-files"], { cwd: rootDir, encoding: "utf8", env: cleanGitEnv() })
          .replace(/\r\n/g, "\n")
          .split("\n")
          .filter(Boolean)
      : [];
  for (const rel of tracked) {
    if (ENV_FILE_RE.test(rel)) violations.push(`Tracked .env file forbidden: "${rel}"`);
  }
  for (const dir of ["src", "scripts", "tests", "e2e"]) {
    for (const full of walkFiles(path.join(rootDir, dir))) {
      const rel = toRel(rootDir, full);
      const text = fs.readFileSync(full, "utf8").replace(/\r\n/g, "\n");
      AMBIENT_KEY_RE.lastIndex = 0;
      for (const m of text.matchAll(AMBIENT_KEY_RE)) {
        const line = text.slice(0, m.index ?? 0).split("\n").length;
        violations.push(`${rel}:${line} ambient API key reference "${m[1]}"`);
      }
    }
  }
  return { ok: violations.length === 0, checkedTestFiles: onlySkip.checkedFiles, violations };
}

/** Runs all 6 deterministic repository guardrail detectors. @param {string} rootDir @param {{ trackedFiles?: readonly string[], baseRef?: string }} [options] */
export function runAllGuardrails(rootDir, options = {}) {
  const precache = checkPrecacheIntegrity(rootDir);
  const corePurity = checkCorePurity(rootDir);
  const lineBudgets = checkLineBudgets(rootDir);
  const testHygiene = checkTestHygieneAndKeys(rootDir, options);
  const egress = checkNetworkEgress(rootDir);
  const frozen = checkFrozenAcceptance(rootDir, options);
  const totalViolations =
    precache.violations.length +
    corePurity.violations.length +
    lineBudgets.violations.length +
    testHygiene.violations.length +
    egress.violations.length +
    frozen.violations.length;
  return {
    ok: totalViolations === 0,
    totalViolations,
    precache,
    corePurity,
    lineBudgets,
    testHygiene,
    egress,
    frozen
  };
}

/** Formats concise CLI output for guardrails result. @param {ReturnType<typeof runAllGuardrails>} res */
export function formatGuardrailsReport(res) {
  const { precache: p, corePurity: c, lineBudgets: b, testHygiene: t, egress: e, frozen: f } = res;
  const tag = (/** @type {boolean} */ ok) => (ok ? "PASS" : "FAIL");
  const frozenDetail = f.skipped ? "skipped" : `${f.frozenCount} frozen`;
  const lines = [
    `[guardrails] ${res.ok ? "PASS (0 violations)" : `FAIL (${res.totalViolations} violations)`}`,
    `  1. PRECACHE_URLS (${p.sourceFile}): ${tag(p.ok)} (${p.precacheCount}/${p.expectedCount})`,
    `  2. src/core/ AST purity: ${tag(c.ok)} (${c.checkedFiles} files)`,
    `  3. Line budgets (<=350 code/docs, <=500 tests): ${tag(b.ok)} (${b.checkedFiles} files, yellow=${b.yellowZone.length})`,
    `  4. Test hygiene & Zero Ambient Keys: ${tag(t.ok)} (${t.checkedTestFiles} test files)`,
    `  5. src/ Network Egress: ${tag(e.ok)} (${e.checkedFiles} files)`,
    `  6. Frozen AC: ${tag(f.ok)} (${frozenDetail})`
  ];
  if (!res.ok) {
    lines.push("", "Violations:");
    const groups = /** @type {const} */ ([
      ["PRECACHE_URLS", p.violations],
      ["src/core/ purity", c.violations],
      ["Line budgets", b.violations],
      ["Test hygiene & keys", t.violations],
      ["Network egress", e.violations],
      ["Frozen AC", f.violations]
    ]);
    for (const [label, list] of groups) for (const v of list) lines.push(`  - [${label}] ${v}`);
  } else if (b.yellowZone.length > 0) {
    lines.push("", `Yellow-zone radar (${b.yellowZone.length} files):`);
    for (const it of b.yellowZone)
      lines.push(`  - ${String(it.lines).padStart(3)}/${it.limit}  ${it.file}`);
  }
  return lines.join("\n");
}
