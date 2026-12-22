/** Detector 6: Verifies `AC-n` acceptance tests frozen in `test(ac):` commits remain unchanged. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const [SK, ES2022, JS] = [ts.SyntaxKind, ts.ScriptTarget.ES2022, ts.ScriptKind.JS];
const TEST_FILE_RE = /^tests\/.*\.test\.js$/;
const AC_CALL_RE = /^(AC-\d+)\b/;
const AC_EXACT_RE = /^AC-\d+$/;
const AC_COMMIT_RE = /^test\(ac\):/;
const STRIPPED_GIT_VARS = new Set([
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_COMMON_DIR",
  "GIT_PREFIX"
]);

/** Returns a copy of `process.env` without git hook repository override variables. @returns {NodeJS.ProcessEnv} */
export function cleanGitEnv() {
  /** @type {NodeJS.ProcessEnv} */
  const out = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!STRIPPED_GIT_VARS.has(k.toUpperCase())) out[k] = v;
  }
  return out;
}

/** @param {ts.Node} node @param {ts.SourceFile} sf @param {string[]} out */
function collectLeafTokens(node, sf, out) {
  if (node.kind >= SK.FirstJSDocNode && node.kind <= SK.LastJSDocNode) return;
  const children = node.getChildren(sf);
  if (children.length === 0) {
    const text = node.getText(sf);
    if (text.length > 0) out.push(text);
    return;
  }
  for (const ch of children) collectLeafTokens(ch, sf, out);
}

/**
 * Extracts normalized `it("AC-n: ...")` / `test("AC-n: ...")` calls from JS test source.
 * @param {string} sourceText
 * @param {string} [fileName]
 */
export function extractAcBlocks(sourceText, fileName = "test.js") {
  const norm = sourceText.replace(/\r\n/g, "\n");
  const sf = ts.createSourceFile(fileName, norm, ES2022, true, JS);
  /** @type {Map<string, string>} */
  const blocks = new Map();
  /** @type {Set<string>} */
  const dupSet = new Set();
  /** @type {string[]} */
  const duplicates = [];

  /** @param {ts.Node} node */
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      (node.expression.text === "it" || node.expression.text === "test")
    ) {
      const first = node.arguments[0];
      const label =
        first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))
          ? first.text
          : null;
      const m = label ? AC_CALL_RE.exec(label) : null;
      if (m) {
        const id = m[1];
        if (blocks.has(id)) {
          if (!dupSet.has(id)) {
            dupSet.add(id);
            duplicates.push(id);
          }
        } else {
          /** @type {string[]} */
          const tokens = [];
          collectLeafTokens(node, sf, tokens);
          blocks.set(id, tokens.join("\u001f"));
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { blocks, duplicates };
}

/** Parses `AC-n` IDs from the `Acceptance Cases (frozen)` table in markdown. @param {string} markdown @returns {string[]} */
export function parseTaskPlanAcIds(markdown) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((l) => /^#{1,6}\s+.*Acceptance Cases\s*\(frozen\)/i.test(l));
  if (start < 0) return [];
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const ids = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^#{1,6}\s/.test(line)) break;
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;
    const cells = trimmed.split("|");
    if (cells.length < 2) continue;
    const first = cells[1]
      .trim()
      .replace(/^`+|`+$/g, "")
      .trim();
    if (!first || /^:?-+:?$/.test(first)) continue;
    if (AC_EXACT_RE.test(first) && !seen.has(first)) {
      seen.add(first);
      ids.push(first);
    }
  }
  return ids;
}

/** @param {string} root @param {string[]} args @returns {string | null} */
function tryGit(root, args) {
  try {
    return execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      env: cleanGitEnv(),
      stdio: ["ignore", "pipe", "ignore"]
    });
  } catch {
    return null;
  }
}

/** @param {string} root @param {string | undefined} ref */
function isValidCommitRef(root, ref) {
  return Boolean(
    ref &&
    !ref.startsWith("-") &&
    tryGit(root, ["rev-parse", "--verify", `${ref}^{commit}`]) !== null
  );
}

/** @param {string} root @param {string | undefined} explicitBase */
function resolveBaseRef(root, explicitBase) {
  if (explicitBase !== undefined) return isValidCommitRef(root, explicitBase) ? explicitBase : null;
  for (const ref of [process.env.GUARDRAILS_BASE_REF, "master", "origin/master"]) {
    if (isValidCommitRef(root, ref)) return /** @type {string} */ (ref);
  }
  return null;
}

/** @returns {{ ok: boolean, skipped: boolean, checkedFiles: number, frozenCount: number, frozenIds: string[], violations: string[] }} */
const makeSkippedResult = () => ({
  ok: true,
  skipped: true,
  checkedFiles: 0,
  frozenCount: 0,
  frozenIds: [],
  violations: []
});

/**
 * Verifies frozen `AC-n` tests introduced by `test(ac):` commits in `merge-base..HEAD`.
 * @param {string} rootDir
 * @param {{ baseRef?: string }} [options]
 */
export function checkFrozenAcceptance(rootDir, options = {}) {
  if (!fs.existsSync(path.join(rootDir, ".git"))) return makeSkippedResult();
  const baseRef = resolveBaseRef(rootDir, options.baseRef);
  if (!baseRef) return makeSkippedResult();

  const mergeBase = tryGit(rootDir, ["merge-base", baseRef, "HEAD"])?.trim() || "";
  const headSha = tryGit(rootDir, ["rev-parse", "HEAD"])?.trim() || "";
  if (!mergeBase || mergeBase === headSha) return makeSkippedResult();

  const rawLog = tryGit(rootDir, [
    "log",
    "--reverse",
    "--format=%H%x00%s%x1e",
    `${mergeBase}..HEAD`
  ]);
  if (rawLog === null) return makeSkippedResult();

  /** @type {string[]} */
  const acCommitShas = [];
  for (const chunk of rawLog.split("\x1e")) {
    const rec = chunk.trim();
    const sep = rec.indexOf("\x00");
    if (sep > 0 && AC_COMMIT_RE.test(rec.slice(sep + 1))) acCommitShas.push(rec.slice(0, sep));
  }

  /** @type {Map<string, { originalFile: string, normalizedText: string, commitSha: string }>} */
  const frozen = new Map();
  /** @type {Set<string>} */
  const suppressWorkCheck = new Set();
  /** @type {string[]} */
  const violations = [];

  for (const sha of acCommitShas) {
    const filesRaw = tryGit(rootDir, [
      "diff-tree",
      "--no-commit-id",
      "--name-only",
      "-r",
      "-z",
      "--diff-filter=ACMR",
      sha
    ]);
    if (!filesRaw) continue;
    for (const rel of filesRaw.split("\0").filter((p) => TEST_FILE_RE.test(p))) {
      const src = tryGit(rootDir, ["show", `${sha}:${rel}`]);
      if (src === null) continue;
      const { blocks, duplicates } = extractAcBlocks(src, rel);
      for (const dupId of duplicates) {
        if (!suppressWorkCheck.has(dupId)) {
          violations.push(`${rel} (${sha.slice(0, 7)}): duplicate frozen ${dupId}`);
          suppressWorkCheck.add(dupId);
        }
      }
      for (const [acId, normalizedText] of blocks) {
        const prev = frozen.get(acId);
        if (!prev) {
          frozen.set(acId, { originalFile: rel, normalizedText, commitSha: sha });
        } else if (
          (prev.originalFile !== rel || prev.normalizedText !== normalizedText) &&
          !suppressWorkCheck.has(acId)
        ) {
          violations.push(
            `${rel} (${sha.slice(0, 7)}): refreeze of ${acId} (originally ${prev.originalFile} @ ${prev.commitSha.slice(0, 7)})`
          );
          suppressWorkCheck.add(acId);
        }
      }
    }
  }

  if (frozen.size === 0) {
    return {
      ok: violations.length === 0,
      skipped: false,
      checkedFiles: 0,
      frozenCount: 0,
      frozenIds: [],
      violations
    };
  }

  /** @type {Set<string>} */
  const candidates = new Set([...frozen.values()].map((e) => e.originalFile));
  for (const raw of [
    tryGit(rootDir, ["diff", "--name-only", "-z", "--diff-filter=ACMR", mergeBase]),
    tryGit(rootDir, ["ls-files", "--others", "--exclude-standard", "-z", "--", "tests/"])
  ]) {
    if (raw) for (const p of raw.split("\0")) if (TEST_FILE_RE.test(p)) candidates.add(p);
  }

  /** @type {Map<string, ReturnType<typeof extractAcBlocks>>} */
  const parsedWork = new Map();
  for (const rel of [...candidates].sort()) {
    const full = path.join(rootDir, rel);
    if (fs.existsSync(full))
      parsedWork.set(rel, extractAcBlocks(fs.readFileSync(full, "utf8"), rel));
  }

  for (const [acId, entry] of frozen) {
    if (suppressWorkCheck.has(acId)) continue;
    /** @type {string | null} */
    let dupFile = null;
    /** @type {Array<[string, string]>} */
    const matches = [];
    for (const [rel, parsed] of parsedWork) {
      if (parsed.duplicates.includes(acId)) dupFile = rel;
      const body = parsed.blocks.get(acId);
      if (body !== undefined) matches.push([rel, body]);
    }
    if (dupFile) violations.push(`${dupFile}: duplicate frozen ${acId} in working tree`);
    else if (matches.length === 0) violations.push(`${entry.originalFile}: missing frozen ${acId}`);
    else if (matches.length > 1)
      violations.push(
        `ambiguous frozen ${acId} found in multiple test files: ${matches.map(([r]) => r).join(", ")}`
      );
    else if (matches[0][1] !== entry.normalizedText)
      violations.push(
        `${matches[0][0]}: modified frozen ${acId} (frozen at ${entry.commitSha.slice(0, 7)})`
      );
  }

  return {
    ok: violations.length === 0,
    skipped: false,
    checkedFiles: parsedWork.size,
    frozenCount: frozen.size,
    frozenIds: [...frozen.keys()],
    violations
  };
}
