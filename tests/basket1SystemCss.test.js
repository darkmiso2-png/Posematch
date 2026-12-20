import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(process.cwd());

const OWNED_CSS_FILES = [
  "styles/tokens.css",
  "styles/layout.css",
  "styles/glass.css",
  "styles/squircle.css",
  "styles/tabBar.css",
  "styles/tabBarArmed.css",
  "styles/sheet.css",
  "styles/sheetViews.css",
  "styles/settings.css",
  "styles/settingsCards.css",
  "styles/ideas.css",
  "styles/ideasCards.css",
  "styles/ideasHeroShelves.css",
  "styles/ideasSheets.css",
  "styles/poses.css",
  "styles/posesCards.css",
  "styles/posesMyPacks.css",
  "styles/posesParity.css",
  "styles/posesSheets.css",
  "styles/posesUploadSheet.css"
];

/**
 * @typedef {Object} ParsedRule
 * @property {string} selector
 * @property {string} body
 * @property {string[]} atRules
 * @property {number} depth
 */

/**
 * @param {string} relPath
 * @returns {string}
 */
function readCss(relPath) {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

/**
 * @param {string} text
 * @returns {number}
 */
function countLines(text) {
  return text.split(/\r?\n/).filter((line, idx, arr) => idx < arr.length - 1 || line.length > 0)
    .length;
}

/**
 * Parses CSS blocks tracking brace balance, nested at-rules, and selector bodies.
 * @param {string} css
 * @returns {{ balanced: boolean, minDepth: number, endDepth: number, rules: ParsedRule[], nestedStyleBlocks: string[] }}
 */
function parseCssBlocks(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  /** @type {Array<{ prelude: string, isAtRule: boolean, bodyStart: number, isContainerAt: boolean }>} */
  const stack = [];
  /** @type {ParsedRule[]} */
  const rules = [];
  /** @type {string[]} */
  const nestedStyleBlocks = [];

  let depth = 0;
  let minDepth = 0;
  let buf = "";
  let quote = "";

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (quote) {
      buf += ch;
      if (ch === "\\" && i + 1 < clean.length) {
        i += 1;
        buf += clean[i];
      } else if (ch === quote) {
        quote = "";
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
      continue;
    }
    if (ch === "{") {
      const prelude = buf.trim().replace(/\s+/g, " ");
      const isAtRule = prelude.startsWith("@");
      const isContainerAt = /^@(media|supports|layer|container|document)\b/i.test(prelude);
      const insideStyleRule = stack.some((item) => !item.isAtRule);
      if (insideStyleRule) nestedStyleBlocks.push(prelude);
      stack.push({ prelude, isAtRule, bodyStart: i + 1, isContainerAt });
      depth += 1;
      buf = "";
      continue;
    }
    if (ch === "}") {
      depth -= 1;
      if (depth < minDepth) minDepth = depth;
      const top = stack.pop();
      if (top && !top.isAtRule) {
        const atRules = stack.filter((s) => s.isAtRule).map((s) => s.prelude);
        rules.push({
          selector: top.prelude,
          body: clean.slice(top.bodyStart, i).trim(),
          atRules,
          depth: stack.length
        });
      }
      buf = "";
      continue;
    }
    if (ch === ";" && stack.every((s) => s.isContainerAt)) {
      buf = "";
      continue;
    }
    buf += ch;
  }

  return {
    balanced: depth === 0 && minDepth === 0,
    minDepth,
    endDepth: depth,
    rules,
    nestedStyleBlocks
  };
}

/**
 * @param {ParsedRule[]} rules
 * @param {string} exactSelector
 * @returns {ParsedRule | undefined}
 */
function findExactRule(rules, exactSelector) {
  const normalized = exactSelector.trim().replace(/\s+/g, " ");
  return rules.find((r) => r.selector === normalized);
}

describe("Basket 1 System CSS: scrollbars, hover guards, backdrop leaks, legacy green & filter fade", () => {
  it("enforces color-scheme: dark, Windows scrollbar hiding, and .sheet.opal::before inset: 0", () => {
    const tokens = parseCssBlocks(readCss("styles/tokens.css"));
    const rootRule = findExactRule(tokens.rules, ":root");
    expect(rootRule?.body).toMatch(/color-scheme:\s*dark;/);

    const layout = parseCssBlocks(readCss("styles/layout.css"));
    const screenRule = findExactRule(layout.rules, ".screen");
    expect(screenRule?.body).toMatch(/overflow-x:\s*hidden;/);
    expect(screenRule?.body).toMatch(/scrollbar-width:\s*none;/);
    const screenBarRule = findExactRule(layout.rules, ".screen::-webkit-scrollbar");
    expect(screenBarRule?.body).toMatch(/display:\s*none;/);

    const sheet = parseCssBlocks(readCss("styles/sheet.css"));
    const sheetRule = findExactRule(sheet.rules, ".sheet");
    expect(sheetRule?.body).toMatch(/overflow-x:\s*hidden;/);
    expect(sheetRule?.body).toMatch(/overscroll-behavior:\s*contain;/);
    expect(sheetRule?.body).toMatch(/scrollbar-width:\s*none;/);
    expect(findExactRule(sheet.rules, ".sheet::-webkit-scrollbar")?.body).toMatch(
      /display:\s*none;/
    );
    const opalRule = findExactRule(sheet.rules, ".sheet.opal::before");
    expect(opalRule?.body).toMatch(/inset:\s*0;/);
    expect(opalRule?.body).toMatch(/padding:\s*1px;/);
  });

  it("removes all 4 legacy #00e676 / --accent-green leaks and forbids #34D399 across owned CSS", () => {
    for (const relPath of OWNED_CSS_FILES) {
      const css = readCss(relPath).replace(/\/\*[\s\S]*?\*\//g, "");
      expect(css, `${relPath} still contains #00e676`).not.toMatch(/#00e676/i);
      expect(css, `${relPath} still contains --accent-green`).not.toContain("--accent-green");
      expect(css, `${relPath} still contains rgba(0, 230, 118)`).not.toMatch(/0,\s*230,\s*118/);
      expect(css, `${relPath} leaks sacred #34D399`).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    }

    const layout = parseCssBlocks(readCss("styles/layout.css"));
    const successNotice = findExactRule(layout.rules, ".app-notice--success");
    expect(successNotice?.body).toMatch(/border-color:\s*var\(--coat-rim-4\);/);
    expect(successNotice?.body).toMatch(/background:\s*var\(--coat-ambient-2\);/);
    expect(successNotice?.body).toMatch(/color:\s*var\(--ink\);/);
    expect(findExactRule(layout.rules, ".dot.ready")?.body).toMatch(
      /background:\s*var\(--coat-c4\);/
    );
  });

  it("guards 100% of :hover rules with @media (hover: hover) and keeps mixed non-hover states unconditional", () => {
    for (const relPath of OWNED_CSS_FILES) {
      const parsed = parseCssBlocks(readCss(relPath));
      expect(parsed.balanced, `${relPath} has unbalanced braces`).toBe(true);
      expect(parsed.nestedStyleBlocks, `${relPath} has nested style blocks`).toEqual([]);

      for (const rule of parsed.rules) {
        if (!rule.selector.includes(":hover")) continue;
        const guarded = rule.atRules.some((at) =>
          /@media\b.*\(\s*hover\s*:\s*hover\s*\)/i.test(at)
        );
        expect(guarded, `Unprotected :hover in ${relPath}: ${rule.selector}`).toBe(true);
      }
    }

    const upload = parseCssBlocks(readCss("styles/posesUploadSheet.css"));
    const dragover = findExactRule(upload.rules, ".upload-dropzone.is-dragover");
    expect(dragover).toBeDefined();
    expect(dragover?.atRules).toEqual([]);

    const squircle = parseCssBlocks(readCss("styles/squircle.css"));
    const eyes = findExactRule(squircle.rules, ".pozy-eyes-group");
    expect(eyes?.body).toBe("transition: transform 260ms var(--spring);");
    const activeGlow = squircle.rules.find(
      (r) =>
        r.selector.includes(".pozy-squircle:active .pozy-squircle-body::before") &&
        r.selector.includes(".pozy-squircle-body.is-glowing::before")
    );
    expect(activeGlow).toBeDefined();
    expect(activeGlow?.atRules).toEqual([]);
    expect(activeGlow?.selector).not.toContain(":hover");

    const tabBar = parseCssBlocks(readCss("styles/tabBar.css"));
    const flashBefore = tabBar.rules.find(
      (r) =>
        r.selector.includes(".tab-cam-btn:active .pozy-squircle-body::before") &&
        r.selector.includes(".tab-cam-btn.is-flashing .pozy-squircle-body::before")
    );
    expect(flashBefore?.atRules).toEqual([]);
    expect(flashBefore?.selector).not.toContain(":hover");
    const flashBody = findExactRule(tabBar.rules, ".tab-cam-btn.is-flashing .pozy-squircle-body");
    expect(flashBody?.atRules).toEqual([]);

    const hoverIdx = tabBar.rules.findIndex((r) => r.selector === ".tab-cam-btn:hover");
    const activeIdx = tabBar.rules.findIndex((r) => r.selector === ".tab-cam-btn:active");
    expect(hoverIdx).toBeGreaterThanOrEqual(0);
    expect(activeIdx).toBeGreaterThan(hoverIdx);

    const broken = parseCssBlocks(".a { .b { color: red; }");
    expect(broken.balanced).toBe(false);
    expect(broken.nestedStyleBlocks).toEqual([".b"]);
  });

  it("removes live backdrop-filter leaks on all 6 target selectors while keeping readability", () => {
    const poses = parseCssBlocks(readCss("styles/poses.css"));
    expect(findExactRule(poses.rules, ".pill-chip")?.body).not.toMatch(/backdrop-filter/i);
    expect(findExactRule(poses.rules, ".upload-pill-btn.is-muted-glass")?.body).not.toMatch(
      /backdrop-filter/i
    );

    for (const sel of [".fav-filter-btn", ".empty-reset-btn"]) {
      const rule = findExactRule(poses.rules, sel);
      expect(rule?.body).toMatch(/-webkit-backdrop-filter:\s*none;/);
      expect(rule?.body).toMatch(/(?<!-)backdrop-filter:\s*none;/);
      expect(rule?.body).toMatch(/background:\s*rgba\(\s*20,\s*24,\s*34,\s*0\.8\d\s*\);/);
    }

    const settings = parseCssBlocks(readCss("styles/settings.css"));
    const badge = findExactRule(settings.rules, ".privacy-badge");
    expect(badge?.body).not.toMatch(/backdrop-filter/i);
    expect(badge?.body).toMatch(/background:\s*rgba\(\s*20,\s*24,\s*34,\s*0\.84\s*\);/);

    const ideas = parseCssBlocks(readCss("styles/ideas.css"));
    const backBtn = findExactRule(ideas.rules, ".ideas-back-btn");
    expect(backBtn?.body).not.toMatch(/backdrop-filter/i);
    expect(backBtn?.body).toMatch(/background:\s*rgba\(\s*18,\s*21,\s*28,\s*0\.88\s*\);/);

    const sheet = parseCssBlocks(readCss("styles/sheet.css"));
    const shield = findExactRule(sheet.rules, ".shield-box--glass");
    expect(shield?.body).not.toMatch(/backdrop-filter/i);
    expect(shield?.body).toMatch(/color:\s*#ffffff;/i);
  });

  it("defines high-specificity dynamic Poses filter fade classes and respects CSS line budgets", () => {
    const parity = parseCssBlocks(readCss("styles/posesParity.css"));
    expect(findExactRule(parity.rules, "#screen-hub .filter-row")?.body).toContain(
      "calc(100% - 34px)"
    );
    const fadeNone = findExactRule(parity.rules, "#screen-hub .filter-row.is-fade-none");
    expect(fadeNone?.body).toMatch(/-webkit-mask-image:\s*none;/);
    expect(fadeNone?.body).toMatch(/(?<!-)mask-image:\s*none;/);

    const fadeLeft = findExactRule(parity.rules, "#screen-hub .filter-row.is-fade-left");
    expect(fadeLeft?.body).toMatch(/transparent 0%,\s*#000 22px,\s*#000 100%/);

    const fadeBoth = findExactRule(parity.rules, "#screen-hub .filter-row.is-fade-both");
    expect(fadeBoth?.body).toMatch(
      /transparent 0%,\s*#000 22px,\s*#000 calc\(100% - 34px\),\s*transparent 100%/
    );

    for (const relPath of OWNED_CSS_FILES) {
      const limit = relPath === "styles/settings.css" ? 345 : 350;
      expect(countLines(readCss(relPath)), `${relPath} exceeds ${limit} lines`).toBeLessThanOrEqual(
        limit
      );
    }
  });
});
