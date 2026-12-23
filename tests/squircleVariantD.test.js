/* global document, window */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  VD_CABOCHON_DOME,
  VD_EYE_MINI_L,
  VD_EYE_MINI_R,
  VD_EYE_PATHS,
  VD_SILHOUETTE_PATH,
  VD_TOP_CATCHLIGHT,
  computeVariantDEyeLayout,
  resolveVariantDMetrics
} from "../src/core/squircleMascotLogic.js";
import { createSquircleMascot } from "../src/ui/squircleMascot.js";
import { createSquircleSvg } from "../src/ui/squircleSvg.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** @param {string} relPath */
const readRepo = (relPath) => readFileSync(resolve(ROOT, relPath), "utf8");
/** @param {any[]} nodes @param {string} d */
const hasPathD = (nodes, d) => nodes.some((n) => n.tagName === "PATH" && n.getAttribute("d") === d);

function installMascotTestDom() {
  installPosesMinimalDom();
  const baseCreate = document.createElement;
  document.createElement = (/** @type {string} */ tag) => {
    const el = /** @type {any} */ (baseCreate(tag));
    if (!el.remove) {
      el.remove = () => {
        const list = el.parentElement?.children;
        const idx = Array.isArray(list) ? list.indexOf(el) : -1;
        if (idx >= 0) list.splice(idx, 1);
      };
    }
    return el;
  };
  Object.assign(window, {
    setTimeout: (/** @type {() => void} */ fn, /** @type {number} */ ms) =>
      globalThis.setTimeout(fn, ms),
    clearTimeout: (/** @type {number} */ id) => globalThis.clearTimeout(id)
  });
}

/** @param {any} root @returns {any[]} */
function collectNodes(root) {
  /** @type {any[]} */
  const out = [];
  /** @param {any} n */
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    out.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return out;
}

/** @param {string} css */
function parseCssRules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  /** @type {Array<{ prelude: string, isAt: boolean, start: number }>} */
  const stack = [];
  /** @type {Array<{ selector: string, body: string, atRules: string[] }>} */
  const rules = [];
  let buf = "";
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === "{") {
      const prelude = buf.trim().replace(/\s+/g, " ");
      stack.push({ prelude, isAt: prelude.startsWith("@"), start: i + 1 });
      buf = "";
    } else if (ch === "}") {
      const top = stack.pop();
      if (top && !top.isAt) {
        const atRules = stack.filter((s) => s.isAt).map((s) => s.prelude);
        rules.push({ selector: top.prelude, body: clean.slice(top.start, i).trim(), atRules });
      }
      buf = "";
    } else {
      buf += ch;
    }
  }
  return rules;
}

describe("Variant D («Кнопка-Чиби») — Frozen Acceptance Cases", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("AC-1: resolveVariantDMetrics returns exact metrics for all 6 sizes and falls back to lg", () => {
    /** @type {readonly [import("../src/core/squircleMascotLogic.js").PozySquircleSize, number, boolean, boolean, boolean, number, number, number][]} */
    const rows = [
      ["lg", 76, true, false, false, 2.05, 2.65, 0.95],
      ["sm", 56, true, false, false, 2.2, 2.65, 0.95],
      ["tab", 52, true, false, false, 2.3, 2.8, 0.95],
      ["mini", 30, false, true, false, 2.85, 3.25, 0.44],
      ["director", 24, false, true, true, 3.2, 3.6, 0.5],
      ["chip", 22, false, true, true, 3.4, 3.8, 0.5]
    ];
    for (const [
      size,
      px,
      isFull,
      isCompact,
      isMicro,
      rimWidth,
      eyeStroke,
      earInnerOpacity
    ] of rows) {
      expect(resolveVariantDMetrics(size)).toMatchObject({
        px,
        isFull,
        isCompact,
        isMicro,
        rimWidth,
        eyeStroke,
        earInnerOpacity
      });
    }
    expect(resolveVariantDMetrics(/** @type {any} */ (""))).toEqual(resolveVariantDMetrics("lg"));
  });

  it("AC-2: computeVariantDEyeLayout clamps eyeTx, pupilPar, noseTx and guards sleep/NaN", () => {
    const idle = (
      /** @type {import("../src/core/squircleMascotLogic.js").PozySquircleSize} */ size,
      /** @type {number} */ eyeShiftX
    ) =>
      computeVariantDEyeLayout({ size, expr: "idle", isSleep: false, blinking: false, eyeShiftX });

    const tabOver = idle("tab", 4.5);
    expect([tabOver.eyeTx, tabOver.pupilPar, tabOver.noseTx]).toEqual([2.8, 0.784, 1.12]);

    const miniScan = idle("mini", -1.35);
    expect(miniScan.eyeTx).toBeCloseTo(-1.1475, 4);
    expect([miniScan.pupilPar, miniScan.noseTx]).toEqual([0, 0]);

    const miniClamp = idle("mini", 2.8);
    expect([miniClamp.eyeTx, miniClamp.pupilPar, miniClamp.noseTx]).toEqual([1.8, 0, 0]);

    const asleep = computeVariantDEyeLayout({
      size: "lg",
      expr: "squint",
      isSleep: true,
      blinking: false,
      eyeShiftX: 2.0
    });
    expect(asleep).toMatchObject({
      eyeMode: "sleeping",
      eyeTx: 0,
      pupilPar: 0,
      noseTx: 0,
      cheekOpacity: 0.1
    });

    const bad = idle("tab", Number.NaN);
    expect([bad.eyeTx, bad.pupilPar, bad.noseTx]).toEqual([0, 0, 0]);
  });

  it("AC-3: computeVariantDEyeLayout separates all 7 eye modes and gives happy sleep-wake priority", () => {
    /** @type {readonly [import("../src/core/squircleMascotLogic.js").PozyExpression, boolean, boolean, string, number][]} */
    const rows = [
      ["squint", true, false, "sleeping", 0.1],
      ["squint", false, false, "squint", 0.16],
      ["idle", false, true, "blinking", 0.16],
      ["happy", true, true, "happy", 0.28],
      ["wink", false, true, "wink", 0.28],
      ["puzzled", false, false, "puzzled", 0.16],
      ["idle", false, false, "idle", 0.16]
    ];
    for (const [expr, isSleep, blinking, eyeMode, cheekOpacity] of rows) {
      const res = computeVariantDEyeLayout({ size: "sm", expr, isSleep, blinking });
      expect([res.eyeMode, res.cheekOpacity]).toEqual([eyeMode, cheekOpacity]);
    }
  });

  it("AC-4: computeVariantDEyeLayout enforces sparkle rules and micro-LOD (0 wink sparkle <= 30px)", () => {
    const check = (
      /** @type {import("../src/core/squircleMascotLogic.js").PozySquircleSize} */ size,
      /** @type {import("../src/core/squircleMascotLogic.js").PozyExpression} */ expr
    ) => computeVariantDEyeLayout({ size, expr, isSleep: false, blinking: false });

    expect(check("tab", "happy")).toMatchObject({
      showPrimarySparkle: true,
      showSecondarySparkle: true,
      isWinkSparkle: false,
      primarySparkleR: 5.4
    });
    expect(check("tab", "wink")).toMatchObject({
      showPrimarySparkle: true,
      showSecondarySparkle: false,
      isWinkSparkle: true,
      primarySparkleR: 5.9
    });
    expect(check("tab", "idle")).toMatchObject({
      showPrimarySparkle: false,
      showSecondarySparkle: false,
      isWinkSparkle: false
    });
    for (const s of /** @type {const} */ (["mini", "director", "chip"])) {
      expect(check(s, "happy")).toMatchObject({
        showPrimarySparkle: true,
        showSecondarySparkle: false,
        isWinkSparkle: false,
        primarySparkleR: 6.4
      });
      expect(check(s, "wink")).toMatchObject({
        showPrimarySparkle: false,
        showSecondarySparkle: false,
        isWinkSparkle: false
      });
    }
  });

  it("AC-5: createSquircleSvg builds Variant D 64x64 DOM with full vs micro LOD, unique vd- IDs and 0 #34D399", () => {
    installMascotTestDom();
    const tabScene = createSquircleSvg("tab");
    const miniScene = createSquircleSvg("mini");
    const tabNodes = collectNodes(tabScene.svg);
    const miniNodes = collectNodes(miniScene.svg);

    expect([tabScene.svg.getAttribute("viewBox"), miniScene.svg.getAttribute("viewBox")]).toEqual([
      "0 0 64 64",
      "0 0 64 64"
    ]);
    for (const nodes of [tabNodes, miniNodes]) {
      expect(nodes.some((n) => n.tagName === "RECT" && n.getAttribute("rx") === "11.5")).toBe(
        false
      );
      expect(hasPathD(nodes, VD_SILHOUETTE_PATH)).toBe(true);
      const colors = JSON.stringify(
        nodes.map((n) => [n.style?.stopColor, n.getAttribute?.("fill"), n.getAttribute?.("stroke")])
      );
      expect(colors).not.toMatch(/#34d399|#00e676/i);
    }

    const tabIds = tabNodes.map((n) => n.id).filter(Boolean);
    const miniIds = miniNodes.map((n) => n.id).filter(Boolean);
    expect(tabIds.length).toBeGreaterThan(0);
    expect([...tabIds, ...miniIds].every((id) => id.startsWith("vd-"))).toBe(true);
    expect(tabIds.some((id) => miniIds.includes(id))).toBe(false);

    expect(tabScene.svg.querySelector(".pozy-plinth")?.getAttribute("transform")).toBe(
      "translate(0 2.6)"
    );
    expect(tabNodes.some((n) => n.tagName === "CIRCLE" && n.getAttribute("r") === "19.6")).toBe(
      true
    );
    expect(hasPathD(tabNodes, VD_TOP_CATCHLIGHT)).toBe(true);
    expect(tabScene.svg.querySelector(".pozy-nose")).not.toBeNull();
    expect(tabNodes.filter((n) => n.tagName === "ELLIPSE")).toHaveLength(2);
    expect(tabNodes.filter((n) => n.classList?.contains("pozy-sparkle-stage"))).toHaveLength(2);

    expect(miniScene.svg.querySelector(".pozy-plinth")).toBeNull();
    expect(miniNodes.some((n) => n.tagName === "CIRCLE" && n.getAttribute("r") === "19.6")).toBe(
      false
    );
    expect(hasPathD(miniNodes, VD_TOP_CATCHLIGHT)).toBe(false);
    expect(miniScene.svg.querySelector(".pozy-nose")).toBeNull();
    expect(miniNodes.filter((n) => n.classList?.contains("pozy-sparkle-stage"))).toHaveLength(1);
    const miniDome = miniNodes.find(
      (n) => n.tagName === "PATH" && n.getAttribute("d") === VD_CABOCHON_DOME
    );
    expect(miniDome?.getAttribute("opacity")).toBe("0.36");
  });

  it("AC-6: createSquircleMascot separates sleeping vs squint arcs, full vs mini puzzled, and cleans all timers", () => {
    vi.useFakeTimers();
    installMascotTestDom();
    const tabM = createSquircleMascot({ size: "tab", enableMicroEmotions: true });
    const miniM = createSquircleMascot({ size: "mini", interactive: false, active: false });
    const eyeDs = (/** @type {any} */ m) =>
      collectNodes(m.el.querySelector(".pozy-eyes-group"))
        .filter((n) => n.tagName === "PATH")
        .map((n) => n.getAttribute("d"));

    tabM.update({ sleeping: true });
    expect([tabM.el.dataset.sleeping, tabM.el.dataset.emotion]).toEqual(["true", "squint"]);
    const sleepPaths = eyeDs(tabM);
    expect(sleepPaths).toEqual([VD_EYE_PATHS.sleepL, VD_EYE_PATHS.sleepR]);

    tabM.update({ sleeping: false, fixedExpression: "squint" });
    expect(eyeDs(tabM)).toEqual([VD_EYE_PATHS.squintL, VD_EYE_PATHS.squintR]);
    expect(eyeDs(tabM)).not.toEqual(sleepPaths);

    tabM.update({ fixedExpression: "puzzled" });
    const tabPuzzled = collectNodes(tabM.el.querySelector(".pozy-eyes-group"));
    expect(hasPathD(tabPuzzled, VD_EYE_PATHS.puzzledBrowR)).toBe(true);
    expect(tabPuzzled.some((n) => n.classList?.contains("pozy-pupil"))).toBe(true);

    miniM.update({ fixedExpression: "idle" });
    expect(eyeDs(miniM)).toEqual([VD_EYE_MINI_L, VD_EYE_MINI_R]);
    miniM.update({ fixedExpression: "puzzled" });
    const miniPuzzled = collectNodes(miniM.el.querySelector(".pozy-eyes-group"));
    expect(hasPathD(miniPuzzled, VD_EYE_PATHS.puzzledBrowR)).toBe(false);
    expect(miniPuzzled.some((n) => n.classList?.contains("pozy-pupil"))).toBe(false);
    expect(hasPathD(miniPuzzled, VD_EYE_MINI_R)).toBe(true);

    tabM.update({ fixedExpression: null, active: true });
    tabM.triggerWakeBlink();
    tabM.pulse();
    expect(tabM.el.querySelector(".pozy-squircle-wave")).not.toBeNull();
    tabM.destroy();
    miniM.destroy();
    expect(tabM.el.querySelector(".pozy-squircle-wave")).toBeNull();
    const snap = [tabM.el.dataset.emotion, tabM.el.dataset.blinking];
    vi.advanceTimersByTime(30000);
    expect([tabM.el.dataset.emotion, tabM.el.dataset.blinking]).toEqual(snap);
  });

  it("AC-7: CSS enforces Variant D cabochon, round tab-bar shutter well, hover guards, reduced-motion and clean wrappers", () => {
    const cssFiles = [
      "styles/squircle.css",
      "styles/tabBar.css",
      "styles/tabBarArmed.css",
      "styles/glass.css",
      "styles/cameraNoPose.css",
      "styles/mistLoader.css",
      "styles/ideasCoach.css",
      "styles/ideasSurprise.css"
    ];
    for (const f of cssFiles) {
      const raw = readRepo(f).replace(/\/\*[\s\S]*?\*\//g, "");
      expect(raw, `${f} leaks green`).not.toMatch(/#34d399|#00e676/i);
      expect(raw, `${f} uses transition: all`).not.toMatch(/transition:\s*all/i);
      for (const rule of parseCssRules(raw)) {
        if (!rule.selector.includes(":hover")) continue;
        expect(rule.atRules.some((a) => /@media\b.*\(\s*hover\s*:\s*hover\s*\)/i.test(a))).toBe(
          true
        );
      }
    }

    const sqCss = readRepo("styles/squircle.css");
    expect(sqCss).not.toContain(".pozy-squircle-body::before");
    expect(sqCss).toContain("translateY(2px) scale(0.94)");
    expect(sqCss).toContain("@keyframes pozySleepBreath");
    expect(sqCss).not.toMatch(/@keyframes\s+pozySleep[A-Za-z]*\s*\{[\s\S]*?filter:/);
    expect(sqCss).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);

    const tabRules = parseCssRules(readRepo("styles/tabBar.css"));
    expect(tabRules.find((r) => r.selector === ".tab-cam-btn")?.body).toMatch(
      /background:\s*transparent;/
    );
    const well = tabRules.find((r) => r.selector === ".tab-cam-btn::before")?.body || "";
    expect(well).toMatch(/border-radius:\s*50%;/);
    expect(well).toMatch(/radial-gradient\(/);
    const hoverIdx = tabRules.findIndex((r) => r.selector === ".tab-cam-btn:hover");
    const activeIdx = tabRules.findIndex((r) => r.selector === ".tab-cam-btn:active");
    expect(hoverIdx).toBeGreaterThanOrEqual(0);
    expect(activeIdx).toBeGreaterThan(hoverIdx);
    expect(tabRules[activeIdx]?.body).toContain("translateY(2px) scale(0.94)");

    const armedCss = readRepo("styles/tabBarArmed.css");
    expect(armedCss).toMatch(/\.tab-cam-btn\.is-armed\s*\{[^}]*translateY\(-7px\)/s);
    expect(armedCss).toMatch(/\.tab-cam-btn\.is-armed::after\s*\{[^}]*border-radius:\s*50%;/s);
    expect(armedCss).toMatch(/\.tab-cam-label\s*\{[^}]*position:\s*absolute;[^}]*bottom:\s*5px;/s);

    expect(readRepo("styles/cameraNoPose.css")).not.toContain(".pozy-squircle-body::before");
    expect(readRepo("styles/cameraNoPose.css")).not.toMatch(
      /\.cam-nopose-squircle-wrap\s+svg\s*\{[^}]*width:\s*34px/s
    );
    expect(readRepo("styles/mistLoader.css")).not.toContain(".pozy-squircle-body::before");
    expect(readRepo("styles/ideasCoach.css")).toMatch(
      /\.pozy-squircle--director\s+\.pozy-squircle-svg\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;/s
    );
    expect(readRepo("styles/ideasSurprise.css")).toMatch(
      /\.pozy-squircle--head\s+\.pozy-squircle-svg\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;/s
    );
  });

  it("AC-8: icons/icon.svg uses standalone Variant D silhouette with #fbcfe8 and all 4 PNG icons have valid IHDR", () => {
    const svg = readRepo("icons/icon.svg");
    expect(svg).toContain(VD_SILHOUETTE_PATH);
    expect(svg).not.toContain('x="104" y="104" width="304" height="304" rx="96"');
    expect(svg.toLowerCase()).toContain("#fbcfe8");
    expect(svg).not.toContain("var(--coat-");
    expect(svg.toLowerCase()).not.toMatch(/#34d399|#00e676/);

    for (const [rel, w, h] of /** @type {const} */ ([
      ["icons/icon-192.png", 192, 192],
      ["icons/icon-512.png", 512, 512],
      ["icons/icon-maskable-512.png", 512, 512],
      ["icons/apple-touch-icon.png", 180, 180]
    ])) {
      expect(existsSync(resolve(ROOT, rel))).toBe(true);
      const buf = readFileSync(resolve(ROOT, rel));
      expect(Array.from(buf.subarray(0, 8))).toEqual(PNG_SIG);
      expect(buf.subarray(12, 16).toString("ascii")).toBe("IHDR");
      expect([buf.readUInt32BE(16), buf.readUInt32BE(20)]).toEqual([w, h]);
    }
  });
});
