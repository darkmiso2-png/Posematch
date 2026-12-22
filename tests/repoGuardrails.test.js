import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  checkCorePurity,
  checkLineBudgets,
  checkPrecacheIntegrity,
  checkTestHygieneAndKeys,
  formatGuardrailsReport,
  runAllGuardrails
} from "../scripts/guardrails-checks.mjs";

const ROOT = path.resolve(process.cwd());
/** @type {string[]} */
const tmpDirs = [];

/** Creates an isolated temporary directory populated with `files`. @param {Record<string, string>} files */
function makeFixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pozy-guardrails-"));
  tmpDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

/** Builds a minimal valid PWA fixture with 1-hop re-exported `PRECACHE_URLS`. @param {Record<string, string>} [extra] */
function makeValidPwaFixture(extra = {}) {
  return makeFixture({
    "index.html":
      '<link rel="manifest" href="./manifest.webmanifest"><link rel="stylesheet" href="./styles/app.css"><script type="module" src="./src/main.js"></script>',
    "manifest.webmanifest": JSON.stringify({
      start_url: "./",
      icons: [{ src: "./icons/icon.svg" }]
    }),
    "icons/icon.svg": "<svg/>",
    "styles/app.css": "body{}",
    "assets/images/pose-a.webp": "webp",
    "src/main.js": 'import "./core/pwaLogic.js";\n',
    "src/core/pwaLogic.js": 'export { PRECACHE_URLS } from "./pwaPrecacheList.js";\n',
    "src/core/pwaPrecacheList.js": `export const PRECACHE_URLS = ${JSON.stringify([
      "./",
      "./index.html",
      "./manifest.webmanifest",
      "./icons/icon.svg",
      "./styles/app.css",
      "./assets/images/pose-a.webp",
      "./src/main.js",
      "./src/core/pwaLogic.js",
      "./src/core/pwaPrecacheList.js"
    ])};\n`,
    ...extra
  });
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = /** @type {string} */ (tmpDirs.pop());
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Repository Guardrails: live repository", () => {
  it("passes all 6 deterministic detectors with 0 violations on real repo", () => {
    const res = runAllGuardrails(ROOT);
    expect(res.precache.violations).toEqual([]);
    expect(res.precache.sourceFile).toBe("src/core/pwaPrecacheList.js");
    expect(res.precache.precacheCount).toBe(res.precache.expectedCount);
    expect(res.corePurity.violations).toEqual([]);
    expect(res.corePurity.checkedFiles).toBeGreaterThanOrEqual(58);
    expect(res.lineBudgets.violations).toEqual([]);
    expect(res.lineBudgets.exemptions.some((e) => e.file === "SPEC.md")).toBe(true);
    expect(res.testHygiene.violations).toEqual([]);
    expect(res.egress.violations).toEqual([]);
    expect(res.frozen.violations).toEqual([]);
    expect(res.ok).toBe(true);
    expect(res.totalViolations).toBe(0);

    const report = formatGuardrailsReport(res);
    expect(report).toContain("[guardrails] PASS (0 violations)");
    expect(report).toContain("5. src/ Network Egress: PASS");
    expect(report).toContain("6. Frozen AC: PASS");
    expect(report).toContain("Yellow-zone radar");
  }, 15_000);
});

describe("Detector 1: PRECACHE_URLS bidirectional integrity", () => {
  it("passes on valid 1-hop re-export fixture with './' mapping to index.html", () => {
    const dir = makeValidPwaFixture();
    const res = checkPrecacheIntegrity(dir);
    expect(res.ok).toBe(true);
    expect(res.sourceFile).toBe("src/core/pwaPrecacheList.js");
    expect(res.precacheCount).toBe(9);
  });

  it("detects missing runtime modules, missing disk files, duplicates, bad paths, and dev files", () => {
    const dir = makeValidPwaFixture({
      "src/core/unlisted.js": "export const x = 1;\n",
      "assets/images/pose-new.webp": "webp",
      "tests/demo.test.js": "export {};\n",
      "README.md": "# doc\n",
      "src/core/pwaPrecacheList.js": `export const PRECACHE_URLS = ${JSON.stringify([
        "./",
        "./",
        "index.html",
        "./manifest.webmanifest",
        "./icons/icon.svg",
        "./styles/app.css",
        "./assets/images/pose-a.webp",
        "./src/main.js",
        "./src/core/pwaLogic.js",
        "./src/core/pwaPrecacheList.js",
        "./src/core/ghost.js",
        "./tests/demo.test.js",
        "./README.md"
      ])};\n`
    });
    const res = checkPrecacheIntegrity(dir);
    expect(res.ok).toBe(false);
    expect(res.violations.some((v) => v.includes('Duplicate PRECACHE_URLS entry: "./"'))).toBe(
      true
    );
    expect(
      res.violations.some((v) => v.includes('Unnormalized PRECACHE_URLS entry: "index.html"'))
    ).toBe(true);
    expect(res.violations.some((v) => v.includes('Missing on disk: "./src/core/ghost.js"'))).toBe(
      true
    );
    expect(
      res.violations.some((v) =>
        v.includes('Dev/test/doc in PRECACHE_URLS: "./tests/demo.test.js"')
      )
    ).toBe(true);
    expect(
      res.violations.some((v) => v.includes('Dev/test/doc in PRECACHE_URLS: "./README.md"'))
    ).toBe(true);
    expect(
      res.violations.some((v) => v.includes('Missing from PRECACHE_URLS: "./src/core/unlisted.js"'))
    ).toBe(true);
    expect(
      res.violations.some((v) =>
        v.includes('Missing from PRECACHE_URLS: "./assets/images/pose-new.webp"')
      )
    ).toBe(true);
  });

  it("resolves 1-hop static spreads of imported string-literal arrays preserving sourceFile", () => {
    const dir = makeValidPwaFixture({
      "src/core/pwaPrecacheAssets.js": `export const PRECACHE_ASSETS_URLS = ${JSON.stringify([
        "./",
        "./index.html",
        "./manifest.webmanifest",
        "./icons/icon.svg",
        "./styles/app.css",
        "./assets/images/pose-a.webp"
      ])};\n`,
      "src/core/pwaPrecacheCore.js": `export const PRECACHE_CORE_URLS = ${JSON.stringify([
        "./src/main.js",
        "./src/core/pwaLogic.js",
        "./src/core/pwaPrecacheList.js",
        "./src/core/pwaPrecacheAssets.js",
        "./src/core/pwaPrecacheCore.js"
      ])};\n`,
      "src/core/pwaPrecacheList.js": [
        'import { PRECACHE_ASSETS_URLS } from "./pwaPrecacheAssets.js";',
        'import { PRECACHE_CORE_URLS } from "./pwaPrecacheCore.js";',
        "export const PRECACHE_URLS = [...PRECACHE_ASSETS_URLS, ...PRECACHE_CORE_URLS];"
      ].join("\n")
    });
    const res = checkPrecacheIntegrity(dir);
    expect(res.ok).toBe(true);
    expect(res.sourceFile).toBe("src/core/pwaPrecacheList.js");
    expect(res.precacheCount).toBe(11);
    expect(res.expectedCount).toBe(11);
  });

  it("rejects dynamic, non-imported, nested 2-hop, and non-literal spread elements", () => {
    const dir = makeValidPwaFixture({
      "src/core/pwaPrecacheBadDyn.js": [
        "const dyn = './styles/app.css';",
        "export const BAD_LIT = [dyn];"
      ].join("\n"),
      "src/core/pwaPrecacheNested.js": [
        'import { BAD_LIT } from "./pwaPrecacheBadDyn.js";',
        "export const NESTED = [...BAD_LIT];"
      ].join("\n"),
      "src/core/pwaPrecacheList.js": [
        'import { BAD_LIT } from "./pwaPrecacheBadDyn.js";',
        'import { NESTED } from "./pwaPrecacheNested.js";',
        "const LOCAL = ['./'];",
        "const getDyn = () => ['./index.html'];",
        "export const PRECACHE_URLS = [...BAD_LIT, ...NESTED, ...LOCAL, ...getDyn()];"
      ].join("\n")
    });
    const res = checkPrecacheIntegrity(dir);
    expect(res.ok).toBe(false);
    expect(res.sourceFile).toBe("src/core/pwaPrecacheList.js");
    expect(res.violations.some((v) => v.includes("Non-literal in BAD_LIT"))).toBe(true);
    expect(res.violations.some((v) => v.includes("Non-literal spread in NESTED"))).toBe(true);
    expect(res.violations.some((v) => v.includes("Unresolved spread LOCAL in PRECACHE_URLS"))).toBe(
      true
    );
    expect(res.violations.some((v) => v.includes("Non-literal spread in PRECACHE_URLS"))).toBe(
      true
    );
  });
});

describe("Detector 2: src/core/ AST purity", () => {
  it("allows clean core code, JSDoc types, property names, local shadows, and standard URL/TextEncoder", () => {
    const dir = makeFixture({
      "src/core/clean.js": [
        "/** @param {HTMLElement} window @param {{ document: number }} obj */",
        "export function pure(window, obj) {",
        "  // document.body & localStorage.getItem in comment",
        "  const map = { document: 1, navigator: obj.window };",
        "  const url = new URL('https://pozy.app/?a=1');",
        "  const params = new URLSearchParams(url.search);",
        "  const bytes = new TextEncoder().encode(params.toString());",
        "  const t = setTimeout(() => clearTimeout(t), 1);",
        "  return { window, map, bytes };",
        "}"
      ].join("\n")
    });
    const res = checkCorePurity(dir);
    expect(res.ok).toBe(true);
    expect(res.violations).toEqual([]);
  });

  it("blocks forbidden static/dynamic imports, free globals, URL object URLs, and globalThis escapes", () => {
    const dir = makeFixture({
      "src/core/bad.js": [
        'import { x } from "../services/storageService.js";',
        'export { y } from "../ui/router.js";',
        "export async function leak(modPath, blob) {",
        '  await import("../services/cameraService.js");',
        "  await import(modPath);",
        "  const a = window.innerWidth + document.body.clientWidth;",
        "  const b = localStorage.getItem('k');",
        "  const c = URL.createObjectURL(blob);",
        "  const d = globalThis.navigator;",
        '  const e = globalThis["document"];',
        "  const f = globalThis.URL.revokeObjectURL(c);",
        "  const { fetch: g } = globalThis;",
        "  return { x, a, b, c, d, e, f, g };",
        "}"
      ].join("\n")
    });
    const res = checkCorePurity(dir);
    expect(res.ok).toBe(false);
    const joined = res.violations.join("\n");
    expect(joined).toContain('forbidden import "../services/storageService.js"');
    expect(joined).toContain('forbidden import "../ui/router.js"');
    expect(joined).toContain('forbidden dynamic import "../services/cameraService.js"');
    expect(joined).toContain('forbidden dynamic import "<dynamic>"');
    expect(joined).toContain('forbidden global "window"');
    expect(joined).toContain('forbidden global "document"');
    expect(joined).toContain('forbidden global "localStorage"');
    expect(joined).toContain('forbidden global "URL.createObjectURL"');
    expect(joined).toContain('forbidden global "globalThis.navigator"');
    expect(joined).toContain('forbidden global "globalThis.document"');
    expect(joined).toContain('forbidden global "globalThis.URL.revokeObjectURL"');
    expect(joined).toContain('forbidden global "globalThis.fetch"');
  });
});

describe("Detector 3: Two-tier line budgets with CRLF normalization", () => {
  it("enforces <=350 code/docs (+SPEC.md exemption) and <=500 tests with yellow radar", () => {
    const makeLines = (/** @type {number} */ n, eol = "\n") =>
      Array.from({ length: n }, (_, i) => `// line ${i + 1}`).join(eol) + eol;
    const dir = makeFixture({
      "src/core/red.js": makeLines(351, "\r\n"),
      "src/core/yellow.js": makeLines(330, "\r\n"),
      "SPEC.md": makeLines(460),
      "RUNBOOK.md": makeLines(351),
      "tests/yellow.test.js": makeLines(480),
      "tests/red.test.js": makeLines(501)
    });
    const res = checkLineBudgets(dir);
    expect(res.ok).toBe(false);
    expect(res.redZone.map((r) => `${r.file}:${r.lines}/${r.limit}`)).toEqual([
      "tests/red.test.js:501/500",
      "RUNBOOK.md:351/350",
      "src/core/red.js:351/350"
    ]);
    expect(res.yellowZone.map((y) => `${y.file}:${y.lines}/${y.limit}`)).toEqual([
      "tests/yellow.test.js:480/500",
      "src/core/yellow.js:330/350"
    ]);
    expect(res.exemptions).toEqual([{ file: "SPEC.md", lines: 460 }]);
  });

  it("checks SCOPE_NOTES.md, top-level .agents/*.md, and skills without scanning .agents/handoff or duplicating files", () => {
    const makeLines = (/** @type {number} */ n) =>
      Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n") + "\n";
    const dir = makeFixture({
      "SCOPE_NOTES.md": makeLines(353),
      ".agents/invariants.md": makeLines(352),
      ".agents/skills/architect/SKILL.md": makeLines(351),
      ".agents/qa-auditor-prompt.md": makeLines(330),
      ".agents/handoff/VISUAL_QA_PACKET.md": makeLines(420)
    });
    const res = checkLineBudgets(dir);
    expect(res.ok).toBe(false);
    expect(res.checkedFiles).toBe(4);
    expect(res.redZone.map((r) => `${r.file}:${r.lines}/${r.limit}`)).toEqual([
      "SCOPE_NOTES.md:353/350",
      ".agents/invariants.md:352/350",
      ".agents/skills/architect/SKILL.md:351/350"
    ]);
    expect(res.yellowZone.map((y) => `${y.file}:${y.lines}/${y.limit}`)).toEqual([
      ".agents/qa-auditor-prompt.md:330/350"
    ]);
  });

  it("enforces <=350 line budget on all .md handbooks under .agents/skills/ (not only SKILL.md)", () => {
    const makeLines = (/** @type {number} */ n) =>
      Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n") + "\n";
    const dir = makeFixture({
      ".agents/skills/design/SKILL.md": makeLines(80),
      ".agents/skills/design/v13-patterns.md": makeLines(351),
      ".agents/skills/design/audio-spec.md": makeLines(45),
      ".agents/skills/design/nested/guide.md": makeLines(330),
      ".agents/handoff/UI_SPEC.md": makeLines(420)
    });
    const res = checkLineBudgets(dir);
    expect(res.ok).toBe(false);
    expect(res.checkedFiles).toBe(4);
    expect(res.redZone.map((r) => `${r.file}:${r.lines}/${r.limit}`)).toEqual([
      ".agents/skills/design/v13-patterns.md:351/350"
    ]);
    expect(res.yellowZone.map((y) => `${y.file}:${y.lines}/${y.limit}`)).toEqual([
      ".agents/skills/design/nested/guide.md:330/350"
    ]);
  });

  it("enforces <=350 line budget on ROADMAP_V13.md", () => {
    const makeLines = (/** @type {number} */ n) =>
      Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n") + "\n";
    const redDir = makeFixture({ "ROADMAP_V13.md": makeLines(351) });
    const redRes = checkLineBudgets(redDir);
    expect(redRes.ok).toBe(false);
    expect(redRes.checkedFiles).toBe(1);
    expect(redRes.redZone.map((r) => `${r.file}:${r.lines}/${r.limit}`)).toEqual([
      "ROADMAP_V13.md:351/350"
    ]);

    const okDir = makeFixture({ "ROADMAP_V13.md": makeLines(120) });
    const okRes = checkLineBudgets(okDir);
    expect(okRes.ok).toBe(true);
    expect(okRes.checkedFiles).toBe(1);
  });

  it("handles minimal fixtures without .agents or SCOPE_NOTES.md without ENOENT", () => {
    const dir = makeFixture({ "src/core/tiny.js": "export const ok = true;\n" });
    const res = checkLineBudgets(dir);
    expect(res.ok).toBe(true);
    expect(res.checkedFiles).toBe(1);
  });
});

describe("Detector 4: Test hygiene (.only/.skip chains), tracked .env, and Zero Ambient Keys", () => {
  it("catches direct and chained .only/.skip modifiers while ignoring strings/comments", () => {
    const [o, s] = ["only", "skip"];
    const dir = makeFixture({
      "tests/clean.test.js": `// describe.${o}\nconst note = "test.${s}";\nexport { note };\n`,
      "tests/bad.test.js": [
        `describe.${o}("a", () => {});`,
        `it.${s}("b", () => {});`,
        `test.concurrent.${o}("c", () => {});`,
        `describe.each([1]).${s}("d", () => {});`
      ].join("\n"),
      "e2e/bad.spec.js": `test.describe.serial.${o}("e", () => {});\n`
    });
    const res = checkTestHygieneAndKeys(dir);
    expect(res.ok).toBe(false);
    expect(res.violations).toHaveLength(5);
    expect(res.violations.every((v) => !v.includes("clean.test.js"))).toBe(true);
  });

  it("blocks tracked .env* files and ambient LLM API key references and formats FAIL report", () => {
    const fakeKey = `${"GEM"}${"INI"}_API_KEY`;
    const otherKey = `${"OPEN"}${"AI"}_API_KEY`;
    const dir = makeValidPwaFixture({
      "src/core/leak.js": `export const k = process.env.${fakeKey};\n`,
      "scripts/tool.mjs": `console.log("${otherKey}");\n`
    });
    const hygiene = checkTestHygieneAndKeys(dir, {
      trackedFiles: ["index.html", ".env", "config/.env.production"]
    });
    expect(hygiene.ok).toBe(false);
    expect(hygiene.violations.some((v) => v.includes('Tracked .env file forbidden: ".env"'))).toBe(
      true
    );
    expect(
      hygiene.violations.some((v) =>
        v.includes('Tracked .env file forbidden: "config/.env.production"')
      )
    ).toBe(true);
    expect(hygiene.violations.some((v) => v.includes("src/core/leak.js:1"))).toBe(true);
    expect(hygiene.violations.some((v) => v.includes("scripts/tool.mjs:1"))).toBe(true);

    const failReport = formatGuardrailsReport(runAllGuardrails(dir, { trackedFiles: [".env"] }));
    expect(failReport).toContain("[guardrails] FAIL");
    expect(failReport).toContain("Violations:");
  });
});
