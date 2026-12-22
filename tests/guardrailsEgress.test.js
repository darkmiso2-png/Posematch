import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkNetworkEgress } from "../scripts/guardrails-egress.mjs";

const ROOT = path.resolve(process.cwd());
/** @type {string[]} */
const tmpDirs = [];

/** Creates an isolated temporary directory populated with `files`. @param {Record<string, string>} files */
function makeFixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pozy-egress-"));
  tmpDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = /** @type {string} */ (tmpDirs.pop());
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

describe("Detector 5: src/ Network Egress", () => {
  it("AC-1: flags direct fetch call with relative path and line number", () => {
    const dir = makeFixture({ "src/a.js": 'fetch("./x");\n' });
    const res = checkNetworkEgress(dir);
    expect(res.ok).toBe(false);
    expect(res.violations).toHaveLength(1);
    expect(res.violations[0]).toContain("src/a.js:1");
    expect(res.violations[0]).toContain("fetch");
  });

  it("AC-2: flags navigator.sendBeacon, globalThis.fetch, and computed globalThis['fetch']", () => {
    const dir = makeFixture({
      "src/a.js": [
        'navigator.sendBeacon("/l", b);',
        "globalThis.fetch(u);",
        'globalThis["fetch"](u);'
      ].join("\n")
    });
    const res = checkNetworkEgress(dir);
    expect(res.ok).toBe(false);
    expect(res.violations).toHaveLength(3);
  });

  it("AC-3: flags XMLHttpRequest, window.WebSocket, and EventSource constructors", () => {
    const dir = makeFixture({
      "src/a.js": ["new XMLHttpRequest();", "new window.WebSocket(u);", "new EventSource(u);"].join(
        "\n"
      )
    });
    const res = checkNetworkEgress(dir);
    expect(res.ok).toBe(false);
    expect(res.violations).toHaveLength(3);
  });

  it("AC-4: flags non-allowlisted external URL string literal", () => {
    const dir = makeFixture({
      "src/a.js": 'const U = "https://evil.example/upload";\nexport { U };\n'
    });
    const res = checkNetworkEgress(dir);
    expect(res.ok).toBe(false);
    expect(res.violations).toHaveLength(1);
    expect(res.violations[0]).toContain("evil.example");
  });

  it("AC-5: allows all 6 allowlisted URLs", () => {
    const dir = makeFixture({
      "src/a.js": [
        'const a = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";',
        'const b = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/a.task";',
        'const c = "https://github.com/darkmiso2-png/Posematch/issues/new";',
        'const d = "https://pozy.app/";',
        'const e = "https://pozy.local/";',
        'const f = "http://www.w3.org/2000/svg";',
        "export { a, b, c, d, e, f };"
      ].join("\n")
    });
    const res = checkNetworkEgress(dir);
    expect(res.ok).toBe(true);
    expect(res.violations).toEqual([]);
  });

  it("AC-6: ignores comments, regex literals, and bare scheme literals", () => {
    const dir = makeFixture({
      "src/a.js": [
        "// https://evil.example/comment",
        "const r = /^https?:\\/\\//;",
        'const p1 = "https://";',
        'const p2 = "https:";',
        "export { r, p1, p2 };"
      ].join("\n")
    });
    const res = checkNetworkEgress(dir);
    expect(res.ok).toBe(true);
    expect(res.violations).toEqual([]);
  });

  it("AC-7: passes on live repository src/", () => {
    const res = checkNetworkEgress(ROOT);
    expect(res.ok).toBe(true);
    expect(res.violations).toEqual([]);
    expect(res.checkedFiles).toBeGreaterThan(0);
  });

  it("AC-16: blocks allowlist prefix, userinfo, scheme, TemplateHead, and TemplateMiddle bypasses", () => {
    const dir = makeFixture({
      "src/a.js": [
        'const b1 = "https://pozy.app.evil.example/u";',
        'const b2 = "https://pozy.app@evil.example/u";',
        'const b3 = "http://storage.googleapis.com/mediapipe-models/a";',
        'const b4 = "https://github.com/darkmiso2-png/Posematch/issues-evil";',
        "const b5 = `https://${host}/upload`;",
        'const b6 = `https://pozy.app${".evil.example/u"}`;',
        'const b7 = `${""}https://pozy.app${".evil.example/u"}`;',
        'const b8 = `https://github.com/darkmiso2-png/Posematch/issues/new${"-evil"}`;',
        "export { b1, b2, b3, b4, b5, b6, b7, b8 };"
      ].join("\n")
    });
    const res = checkNetworkEgress(dir);
    expect(res.ok).toBe(false);
    expect(res.violations).toHaveLength(8);
  });
});
