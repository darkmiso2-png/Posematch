import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";

const ROOT = resolve(process.cwd());

/** @param {string} relPath */
function readRepoFile(relPath) {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

/** @param {string} text */
function countLines(text) {
  return text.split(/\r?\n/).filter((line, idx, arr) => idx < arr.length - 1 || line.length > 0)
    .length;
}

describe("Ideas, Settings & Calibration Visual Parity", () => {
  it("IDEA_PACKS: 0 framingSummary with «Крупный план», portrait packs use «Портрет»", () => {
    const legacy = IDEA_PACKS.filter((p) => /Крупный план/i.test(p.framingSummary));
    expect(legacy).toHaveLength(0);

    const portraitPacks = IDEA_PACKS.filter((p) => p.tags.includes("portrait"));
    expect(portraitPacks.length).toBeGreaterThanOrEqual(9);
    for (const pack of portraitPacks) {
      expect(pack.framingSummary.trim().length, pack.id).toBeGreaterThan(0);
      expect(pack.framingSummary, pack.id).not.toMatch(/Крупный план/i);
    }
    expect(portraitPacks.some((p) => /Портрет/i.test(p.framingSummary))).toBe(true);
  });

  it("styles/ideasParity.css: compact card meta & subtitle without truncation or #34D399", () => {
    const css = readRepoFile("styles/ideasParity.css");
    expect(css.toUpperCase()).not.toContain("#34D399");
    expect(css).toMatch(/\.idea-pack-meta\s*\{[^}]*padding:\s*10px 9px 11px;/s);
    expect(css).toMatch(
      /\.idea-pack-sub\s*\{[^}]*font-size:\s*10px;[^}]*letter-spacing:\s*-0\.02em;[^}]*text-overflow:\s*ellipsis;/s
    );
    expect(css.match(/\.idea-pack-sub\s*\{/g) ?? []).toHaveLength(1);
    expect(countLines(css)).toBeLessThanOrEqual(350);
  });

  it("styles/settings.css: single readable disabled voice subrow rule within 345-line budget", () => {
    const css = readRepoFile("styles/settings.css");
    expect(css.toUpperCase()).not.toContain("#34D399");
    expect(css.match(/\.set-voice-subrow\.is-disabled\s*\{/g) ?? []).toHaveLength(1);
    expect(css).not.toMatch(/\.set-voice-subrow\.is-disabled\s*\{[^}]*opacity:\s*0\.34/s);
    expect(css).toMatch(/\.set-voice-subrow\.is-disabled\s*\{[^}]*opacity:\s*0\.78;/s);
    expect(css).toMatch(
      /\.set-voice-subrow\.is-disabled\s+\.set-subrow-meta,\s*\.set-voice-subrow\.is-disabled\s+\.seg-item:not\(\.is-active\)\s*\{[^}]*color:\s*rgba\(248,\s*250,\s*252,\s*0\.84\);/s
    );
    expect(css).toMatch(
      /\.set-voice-subrow\.is-disabled\s+\.seg-sliding-thumb\s*\{[^}]*opacity:\s*0\.68;/s
    );
    expect(countLines(css)).toBeLessThanOrEqual(345);
  });

  it("styles/calibrationTools.css: readable disabled tool button without #34D399", () => {
    const css = readRepoFile("styles/calibrationTools.css");
    expect(css.toUpperCase()).not.toContain("#34D399");
    expect(css).not.toMatch(/\.calib-tool-btn:disabled\s*\{[^}]*opacity:\s*0\.38/s);
    expect(css).toMatch(
      /\.calib-tool-btn:disabled\s*\{[^}]*opacity:\s*0\.62;[^}]*color:\s*rgba\(203,\s*213,\s*225,\s*0\.86\);/s
    );
    expect(countLines(css)).toBeLessThanOrEqual(350);
  });

  it("red-zone stylesheets stay within 350-line budget", () => {
    expect(countLines(readRepoFile("styles/ideasHeroShelves.css"))).toBeLessThanOrEqual(350);
    expect(countLines(readRepoFile("styles/sheet.css"))).toBeLessThanOrEqual(350);
  });
});
