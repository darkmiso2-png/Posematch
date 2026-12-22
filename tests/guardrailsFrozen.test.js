import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runAcCheck } from "../scripts/ac-check.mjs";
import {
  checkFrozenAcceptance,
  cleanGitEnv,
  extractAcBlocks,
  parseTaskPlanAcIds
} from "../scripts/guardrails-frozen.mjs";

/** @type {string[]} */
const tmpDirs = [];

/** Runs git inside a temp fixture with isolated identity and clean hook env. @param {string} dir @param {string[]} args */
function runGit(dir, args) {
  return execFileSync(
    "git",
    [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "init.defaultBranch=master",
      ...args
    ],
    {
      cwd: dir,
      encoding: "utf8",
      env: cleanGitEnv(),
      stdio: ["ignore", "pipe", "pipe"]
    }
  ).trim();
}

/** Writes relative files into `dir`. @param {string} dir @param {Record<string, string>} files */
function writeFiles(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
}

/** Creates an isolated git repo with base `master` commit and checked-out `feat/test` branch. @param {Record<string, string>} [baseFiles] */
function initRepo(baseFiles = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pozy-frozen-"));
  tmpDirs.push(dir);
  runGit(dir, ["init"]);
  writeFiles(dir, { "README.md": "# base\n", ...baseFiles });
  runGit(dir, ["add", "."]);
  runGit(dir, ["commit", "-m", "chore: base"]);
  runGit(dir, ["checkout", "-b", "feat/test"]);
  return dir;
}

/** Stages all changes and creates a commit. @param {string} dir @param {string} message */
function commitAll(dir, message) {
  runGit(dir, ["add", "-A"]);
  runGit(dir, ["commit", "-m", message]);
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = /** @type {string} */ (tmpDirs.pop());
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

const SAMPLE_AC1 = 'it("AC-1: keeps value", () => {\n  expect("a b").toBe("a b");\n});\n';

describe("Detector 6: Frozen Acceptance & ac:check", () => {
  it("AC-8: extractAcBlocks extracts AC-n calls with optional fileName and ignores other tests", () => {
    const res = extractAcBlocks(
      'it("AC-1: x", () => { expect(1).toBe(1); }); it("other", () => {});'
    );
    expect(res.blocks.has("AC-1")).toBe(true);
    expect(res.blocks.size).toBe(1);
    expect(res.duplicates).toEqual([]);
  });

  it("AC-9: passes when frozen AC-1 in test(ac): commit is unchanged in working tree", () => {
    const dir = initRepo();
    writeFiles(dir, { "tests/sample.test.js": SAMPLE_AC1 });
    commitAll(dir, "test(ac): freeze AC-1");

    const res = checkFrozenAcceptance(dir, { baseRef: "master" });
    expect(res.ok).toBe(true);
    expect(res.skipped).toBe(false);
    expect(res.frozenCount).toBe(1);
    expect(res.frozenIds).toEqual(["AC-1"]);
    expect(res.violations).toEqual([]);
  });

  it("AC-10: detects whitespace change inside string literal in frozen AC-1", () => {
    const dir = initRepo();
    writeFiles(dir, { "tests/sample.test.js": SAMPLE_AC1 });
    commitAll(dir, "test(ac): freeze AC-1");
    writeFiles(dir, {
      "tests/sample.test.js": 'it("AC-1: keeps value", () => {\n  expect("a b").toBe("ab");\n});\n'
    });

    const res = checkFrozenAcceptance(dir, { baseRef: "master" });
    expect(res.ok).toBe(false);
    expect(res.violations).toHaveLength(1);
    expect(res.violations[0]).toContain("AC-1");
  });

  it("AC-11: detects missing AC-1 deleted from working tree", () => {
    const dir = initRepo();
    writeFiles(dir, { "tests/sample.test.js": SAMPLE_AC1 });
    commitAll(dir, "test(ac): freeze AC-1");
    writeFiles(dir, { "tests/sample.test.js": 'it("other", () => {});\n' });

    const res = checkFrozenAcceptance(dir, { baseRef: "master" });
    expect(res.ok).toBe(false);
    expect(res.violations).toHaveLength(1);
    expect(res.violations[0]).toMatch(/missing/i);
    expect(res.violations[0]).toContain("AC-1");
  });

  it("AC-12: reports single refreeze violation when second test(ac): commit alters AC-1", () => {
    const dir = initRepo();
    writeFiles(dir, { "tests/sample.test.js": SAMPLE_AC1 });
    commitAll(dir, "test(ac): freeze AC-1");
    writeFiles(dir, {
      "tests/sample.test.js":
        'it("AC-1: keeps value", () => {\n  expect("a b").toBe("changed");\n});\n'
    });
    commitAll(dir, "test(ac): refreeze AC-1");

    const res = checkFrozenAcceptance(dir, { baseRef: "master" });
    expect(res.ok).toBe(false);
    expect(res.violations).toHaveLength(1);
    expect(res.violations[0]).toMatch(/refreeze/i);
    expect(res.violations[0]).toContain("AC-1");
  });

  it("AC-13: ignores formatting, CRLF, indentation, line comments, and JSDoc outside strings", () => {
    const dir = initRepo();
    writeFiles(dir, { "tests/sample.test.js": SAMPLE_AC1 });
    commitAll(dir, "test(ac): freeze AC-1");
    writeFiles(dir, {
      "tests/sample.test.js":
        'it(\r\n  "AC-1: keeps value",\r\n  () => {\r\n    // formatting note\r\n    /** @type {number} */\r\n    expect("a b").toBe("a b");\r\n  }\r\n);\r\n'
    });

    const res = checkFrozenAcceptance(dir, { baseRef: "master" });
    expect(res.ok).toBe(true);
    expect(res.violations).toEqual([]);
  });

  it("AC-14: skips cleanly outside git and when merge-base equals HEAD", () => {
    const expected = {
      ok: true,
      skipped: true,
      checkedFiles: 0,
      frozenCount: 0,
      frozenIds: [],
      violations: []
    };
    const noGit = fs.mkdtempSync(path.join(os.tmpdir(), "pozy-nogit-"));
    tmpDirs.push(noGit);
    expect(checkFrozenAcceptance(noGit)).toEqual(expected);

    const sameHead = initRepo();
    expect(checkFrozenAcceptance(sameHead, { baseRef: "master" })).toEqual(expected);
  });

  it("AC-15: parseTaskPlanAcIds extracts AC-n from frozen table and stops at next heading", () => {
    const md = [
      "# Plan",
      "## 5. Acceptance Cases (frozen)",
      "| # | Input | Output | Source |",
      "|---|---|---|---|",
      "| `AC-1` | in1 | out1 | src |",
      "| AC-12 | in2 | out2 | src |",
      "## 6. Verification",
      "| AC-99 | ignored | ignored | ignored |"
    ].join("\r\n");
    expect(parseTaskPlanAcIds(md)).toEqual(["AC-1", "AC-12"]);
  });

  it("AC-17: isolates branch AC-1 from untouched master AC-1 and supports file rename", () => {
    const dir = initRepo({
      "tests/old.test.js": 'it("AC-1: old task", () => { expect(1).toBe(1); });\n'
    });
    const newAc = 'it("AC-1: new task", () => { expect(2).toBe(2); });\n';
    writeFiles(dir, { "tests/new.test.js": newAc });
    commitAll(dir, "test(ac): freeze new AC-1");
    fs.unlinkSync(path.join(dir, "tests/new.test.js"));
    writeFiles(dir, { "tests/newRenamed.test.js": newAc });

    const res = checkFrozenAcceptance(dir, { baseRef: "master" });
    expect(res.ok).toBe(true);
    expect(res.frozenCount).toBe(1);
    expect(res.violations).toEqual([]);
  });

  it("AC-18: flags duplicate AC-1 in one file and ambiguous AC-1 across two changed files", () => {
    const dupSrc = [
      'it("AC-1: first", () => { expect(1).toBe(1); });',
      'it("AC-1: second", () => { expect(2).toBe(2); });'
    ].join("\n");
    expect(extractAcBlocks(dupSrc).duplicates).toEqual(["AC-1"]);

    const dirDup = initRepo();
    writeFiles(dirDup, { "tests/dup.test.js": dupSrc });
    commitAll(dirDup, "test(ac): freeze duplicate AC-1");
    const resDup = checkFrozenAcceptance(dirDup, { baseRef: "master" });
    expect(resDup.ok).toBe(false);
    expect(resDup.violations.some((v) => /duplicate/i.test(v) && v.includes("AC-1"))).toBe(true);

    const dirAmb = initRepo();
    writeFiles(dirAmb, { "tests/a.test.js": SAMPLE_AC1 });
    commitAll(dirAmb, "test(ac): freeze AC-1");
    writeFiles(dirAmb, { "tests/b.test.js": SAMPLE_AC1 });
    const resAmb = checkFrozenAcceptance(dirAmb, { baseRef: "master" });
    expect(resAmb.ok).toBe(false);
    expect(resAmb.violations.some((v) => /ambiguous/i.test(v) && v.includes("AC-1"))).toBe(true);
  });

  it("AC-19: runAcCheck enforces plan coverage, frozen failure without plan, and passing match", () => {
    const planTwo =
      "## 5. Acceptance Cases (frozen)\n| # | a | b | c |\n|---|---|---|---|\n| AC-1 | x | y | z |\n| AC-2 | x | y | z |\n";
    const planOne =
      "## 5. Acceptance Cases (frozen)\n| # | a | b | c |\n|---|---|---|---|\n| AC-1 | x | y | z |\n";

    // (a) plan has AC-1 & AC-2, only AC-1 frozen -> ok: false with AC-2
    const dirA = initRepo();
    writeFiles(dirA, { "tests/sample.test.js": SAMPLE_AC1 });
    commitAll(dirA, "test(ac): freeze AC-1");
    writeFiles(dirA, { ".agents/handoff/TASK_PLAN.md": planTwo });
    const resA = runAcCheck(dirA, { baseRef: "master" });
    expect(resA.ok).toBe(false);
    expect(resA.missingFromFrozen).toEqual(["AC-2"]);

    // (b) frozen failure even when TASK_PLAN.md is absent -> ok: false
    const dirB = initRepo();
    writeFiles(dirB, { "tests/sample.test.js": SAMPLE_AC1 });
    commitAll(dirB, "test(ac): freeze AC-1");
    writeFiles(dirB, {
      "tests/sample.test.js": 'it("AC-1: keeps value", () => {\n  expect("a b").toBe("ab");\n});\n'
    });
    const resB = runAcCheck(dirB, { baseRef: "master" });
    expect(resB.ok).toBe(false);
    expect(resB.violations.length).toBeGreaterThanOrEqual(1);

    // (c) plan matches frozen unchanged AC-1 -> ok: true
    const dirC = initRepo();
    writeFiles(dirC, { "tests/sample.test.js": SAMPLE_AC1 });
    commitAll(dirC, "test(ac): freeze AC-1");
    writeFiles(dirC, { ".agents/handoff/TASK_PLAN.md": planOne });
    const resC = runAcCheck(dirC, { baseRef: "master" });
    expect(resC.ok).toBe(true);
    expect(resC.missingFromFrozen).toEqual([]);
    expect(resC.violations).toEqual([]);
  });
});
