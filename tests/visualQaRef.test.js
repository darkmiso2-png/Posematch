import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseVisualQaArgs } from "../scripts/visual-qa-checks.mjs";
import {
  appendLevel2PacketSections,
  evaluateStepDynamics
} from "../scripts/visual-qa-dynamics.mjs";
import {
  DEFAULT_PREVIEW_REL_PATH,
  PREVIEW_SUBDIR,
  getPreviewRefPath,
  resolvePreviewCaptureTargets,
  resolvePreviewFile,
  resolveStepRefLookup
} from "../scripts/visual-qa-preview-ref.mjs";
import {
  DEFAULT_BASELINE_DIR,
  V13_ONLY_STEPS,
  buildRefCompareDiff,
  parseRefCliArgs,
  resolveRefStepStatus
} from "../scripts/visual-qa-ref.mjs";
import { buildRefStorageSeed } from "../scripts/visual-qa-ref-scenarios.mjs";
import {
  resolveMocSourceFile,
  rewriteEsmSpecifiers,
  stripTailwindImport,
  transpileMocSource
} from "../scripts/visual-qa-ref-server.mjs";

/** @type {string[]} */
const tempDirs = [];

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("visual-qa-ref: CLI parsing, status classification and dynamics diff", () => {
  it("extracts --capture-ref/--ref-url/--baseline-dir while preserving parseVisualQaArgs contract", () => {
    const refParsed = parseRefCliArgs([
      "--capture-ref",
      "--screen=poses",
      "--ref-url=http://127.0.0.1:5173",
      "--baseline-dir",
      "D:\\tmp\\ref",
      "--strict"
    ]);
    expect(refParsed).toEqual({
      captureRef: true,
      capturePreviewRef: false,
      refUrl: "http://127.0.0.1:5173",
      baselineDir: "D:\\tmp\\ref",
      previewFile: null,
      previewSteps: [],
      passthroughArgv: ["--screen=poses", "--strict"]
    });
    expect(parseVisualQaArgs(refParsed.passthroughArgv)).toEqual({
      screen: "poses",
      screens: ["poses"],
      burst: true,
      strict: true
    });

    const previewParsed = parseRefCliArgs([
      "--capture-preview-ref",
      "--screen=calibration",
      "--step=03-lr-swap,04-auto-spread",
      "--preview-file=.agents/handoff/custom-preview.html",
      "--baseline-dir=D:\\tmp\\v13"
    ]);
    expect(previewParsed).toEqual({
      captureRef: false,
      capturePreviewRef: true,
      refUrl: null,
      baselineDir: "D:\\tmp\\v13",
      previewFile: ".agents/handoff/custom-preview.html",
      previewSteps: ["03-lr-swap", "04-auto-spread"],
      passthroughArgv: ["--screen=calibration"]
    });

    const defaults = parseRefCliArgs(["--screen=ideas"]);
    expect(defaults.captureRef).toBe(false);
    expect(defaults.capturePreviewRef).toBe(false);
    expect(defaults.refUrl).toBeNull();
    expect(defaults.previewFile).toBeNull();
    expect(defaults.previewSteps).toEqual([]);
    expect(defaults.baselineDir).toBe(DEFAULT_BASELINE_DIR);
  });

  it("resolves compared, compared-preview, missing and v1.3-only reference statuses cleanly", () => {
    expect(resolveRefStepStatus("poses", "01-initial", true)).toBe("compared");
    expect(resolveRefStepStatus("poses", "01-initial", false)).toBe("missing");
    const firstV13 = [...V13_ONLY_STEPS][0] || "settings:v13-engine-profile";
    const [scr, step] = firstV13.split(":");
    expect(resolveRefStepStatus(scr, step, false)).toBe("v1.3-only");
    expect(
      resolveRefStepStatus("settings", "custom-v13", true, new Set(["settings:custom-v13"]))
    ).toBe("v1.3-only");
    expect(
      resolveRefStepStatus("settings", "custom-v13", true, new Set(["settings:custom-v13"]), true)
    ).toBe("compared-preview");
  });

  it("registers and resolves all 11 [WELCOME-V13-COMPACT] welcome and voluntary tour steps", () => {
    const welcomeSteps = [
      "v13-welcome-step1",
      "v13-welcome-step2-aim",
      "v13-welcome-step2",
      "v13-welcome-step2-silhouette",
      "v13-welcome-step3",
      "v13-welcome-step4",
      "v13-welcome-replay",
      "v13-tour-tips",
      "v13-tour-audio-aim",
      "v13-tour-audio",
      "v13-tour-xray"
    ];
    expect(welcomeSteps).toHaveLength(11);
    expect(V13_ONLY_STEPS.has("camera:v13-camera-solo-tips")).toBe(true);
    for (const stepId of welcomeSteps) {
      expect(V13_ONLY_STEPS.has(`welcome:${stepId}`)).toBe(true);
      expect(resolveRefStepStatus("welcome", stepId, false)).toBe("v1.3-only");
      expect(resolveRefStepStatus("welcome", stepId, true, V13_ONLY_STEPS, false)).toBe(
        "v1.3-only"
      );
      expect(resolveRefStepStatus("welcome", stepId, true, V13_ONLY_STEPS, true)).toBe(
        "compared-preview"
      );
    }
    const targets = resolvePreviewCaptureTargets(["welcome"], V13_ONLY_STEPS);
    expect(targets.map((t) => t.stepId)).toEqual(welcomeSteps);
    expect(targets.every((t) => t.screen === "welcome")).toBe(true);
  });

  it("resolves v1.3 preview targets, isolates _v13-preview paths, and emits compared-preview media", () => {
    const v13 = new Set(["settings:v13-engine-profile", "calibration:v13-lr-swap"]);
    expect(resolvePreviewCaptureTargets(["settings"], v13)).toEqual([
      { screen: "settings", stepId: "v13-engine-profile" }
    ]);
    expect(
      resolvePreviewCaptureTargets(["calibration"], v13, ["step-a", "step-a", "step-b"])
    ).toEqual([
      { screen: "calibration", stepId: "step-a" },
      { screen: "calibration", stepId: "step-b" }
    ]);
    expect(() => resolvePreviewCaptureTargets(["poses", "ideas"], v13, ["step-a"])).toThrow(
      /--step requires a single/
    );
    expect(() => resolvePreviewCaptureTargets(["settings"], v13, ["../evil"])).toThrow(
      /Invalid preview stepId/
    );

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pozy-preview-ref-"));
    tempDirs.push(tmpRoot);
    const previewAbs = path.join(tmpRoot, DEFAULT_PREVIEW_REL_PATH);
    fs.mkdirSync(path.dirname(previewAbs), { recursive: true });
    fs.writeFileSync(previewAbs, "<!doctype html><title>ok</title>", "utf8");
    const resolved = resolvePreviewFile(tmpRoot);
    expect(resolved.exists).toBe(true);
    expect(resolved.urlPath).toBe("/.agents/handoff/ui-preview.html");
    expect(() => resolvePreviewFile(tmpRoot, "../../outside.html")).toThrow(
      /inside workspace root/
    );

    const baselineDir = path.join(tmpRoot, "baseline");
    const previewPng = getPreviewRefPath(baselineDir, "settings", "v13-engine-profile");
    expect(previewPng).toBe(
      path.join(baselineDir, PREVIEW_SUBDIR, "settings", "v13-engine-profile.png")
    );
    fs.mkdirSync(path.join(baselineDir, "settings"), { recursive: true });
    fs.writeFileSync(path.join(baselineDir, "settings", "v13-engine-profile.png"), "moc");
    expect(
      resolveStepRefLookup(baselineDir, "settings", "v13-engine-profile", v13).hasPreviewRef
    ).toBe(false);

    fs.mkdirSync(path.dirname(previewPng), { recursive: true });
    fs.writeFileSync(previewPng, "preview-png");
    const hit = resolveStepRefLookup(baselineDir, "settings", "v13-engine-profile", v13);
    expect(hit).toEqual({ hasPreviewRef: true, hasBaselinePng: true, refPngPath: previewPng });

    const packet = appendLevel2PacketSections("## Чек-лист визуального судьи", [
      {
        screen: "settings",
        steps: [
          {
            id: "v13-engine-profile",
            label: "04 Engine profile",
            filePath: ".agents/handoff/qa-media/settings/v13-engine-profile.png",
            dynamics: null,
            refCompare: {
              status: "compared-preview",
              comparePath: ".agents/handoff/qa-media/settings/v13-engine-profile-compare.png",
              refPath: previewPng,
              diffSummary: "REF · ui-preview (v1.3)"
            }
          }
        ]
      }
    ]);
    expect(packet).toContain("| compared-preview | REF · ui-preview (v1.3) |");
    const mediaBlock = packet.split("**Медиа для стерильного судьи")[1] || "";
    expect(mediaBlock).toContain("v13-engine-profile-compare.png");
    expect(mediaBlock).not.toContain("v13-engine-profile.png");
  });

  it("builds concise dynamics diffs between REF and ACTUAL snapshots", () => {
    const refDyn = evaluateStepDynamics({
      audioEvents: [
        {
          kind: "osc",
          dtMs: 2,
          wave: "sine",
          freqStartHz: 523,
          freqEndHz: 659,
          gainPeak: 0.15,
          durationMs: 70
        }
      ],
      ttsEvents: [],
      motionEvents: [
        {
          kind: "animation",
          name: "cardRimSweep",
          selector: "span.card-rim-sweep",
          durationMs: 360,
          easing: "ease",
          dtMs: 1
        }
      ],
      toastEvents: [],
      tabBarHeightBeforePx: 60.5,
      tabBarHeightAfterPx: 60.5,
      clsScore: 0,
      rawLayoutShift: 0
    });
    const actDyn = evaluateStepDynamics({
      audioEvents: [],
      ttsEvents: [],
      motionEvents: [
        {
          kind: "animation",
          name: "cardRimSweep",
          selector: "span.card-rim-sweep",
          durationMs: 360,
          easing: "ease",
          dtMs: 1
        }
      ],
      toastEvents: [],
      tabBarHeightBeforePx: 60.5,
      tabBarHeightAfterPx: 60.5,
      clsScore: 0,
      rawLayoutShift: 0
    });

    expect(buildRefCompareDiff(refDyn, actDyn)).toBe("audio:1→0; motion=1; tabBar:0→0px");
    expect(buildRefCompareDiff(null, actDyn)).toBe("нет ref-profile");
  });

  it("seeds pozy_my_packs_v1 for poses strictly matching pozy-moc schema", () => {
    const seed = buildRefStorageSeed("poses");
    expect(Object.keys(seed)).toEqual(["pozy_my_packs_v1"]);
    const parsed = JSON.parse(seed.pozy_my_packs_v1);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      id: "pack-cinema-90s",
      source: "idea",
      ideaPackId: "pack-cinema-90s",
      poses: []
    });
    expect(buildRefStorageSeed("settings")).toEqual({});
  });
});

describe("visual-qa-ref-server: CSS stripping, TS/TSX transpilation, path safety and ESM rewriting", () => {
  it("strips @import tailwindcss and bundler-only directives without breaking standard CSS", () => {
    const input =
      '@import "tailwindcss";\n@theme { --x: 1; }\n@property --coat-c1 { syntax: "<color>"; }\n.a { color: #fff; }';
    const out = stripTailwindImport(input);
    expect(out).not.toContain('@import "tailwindcss"');
    expect(out).toContain("/* tailwindcss stripped */");
    expect(out).toContain("@property --coat-c1");
    expect(out).toContain(".a { color: #fff; }");
  });

  it("transpiles TSX with ReactJSX runtime and strips type-only imports", () => {
    const tsx = `import type { Foo } from "./types";\nexport const Badge = ({ label }: { label: string }) => <span className="b">{label}</span>;`;
    const js = transpileMocSource(tsx, "Badge.tsx");
    expect(js).not.toContain("import type");
    expect(js).toContain("react/jsx-runtime");
    expect(js).toContain("export const Badge");
  });

  it("resolves extensionless TSX/TS/index files strictly inside srcRoot and blocks path traversal", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pozy-ref-test-"));
    tempDirs.push(tmp);
    fs.mkdirSync(path.join(tmp, "components"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "utils"), { recursive: true });
    const appFile = path.join(tmp, "App.tsx");
    const utilIndex = path.join(tmp, "utils", "index.ts");
    fs.writeFileSync(appFile, "export default 1;", "utf8");
    fs.writeFileSync(utilIndex, "export const x = 2;", "utf8");

    expect(resolveMocSourceFile(tmp, "/src/App")).toBe(appFile);
    expect(resolveMocSourceFile(tmp, "/src/App.tsx")).toBe(appFile);
    expect(resolveMocSourceFile(tmp, "/src/utils")).toBe(utilIndex);
    expect(resolveMocSourceFile(tmp, "/src/../../Windows/win.ini")).toBeNull();
    expect(resolveMocSourceFile(tmp, "/src/App\0.tsx")).toBeNull();
  });

  it("rewrites absolute, minified and relative esm.sh specifiers to /__esm/", () => {
    const code = [
      'export*from"/react@19.1.0/es2022/react.mjs";',
      'import sched from "https://esm.sh/scheduler@0.26.0/es2022/scheduler.mjs";',
      'import helper from "./chunk.mjs";'
    ].join("\n");
    const rewritten = rewriteEsmSpecifiers(
      code,
      "https://esm.sh/react-dom@19.1.0/es2022/client.mjs"
    );
    expect(rewritten).toContain('export*from"/__esm/react@19.1.0/es2022/react.mjs"');
    expect(rewritten).toContain('from "/__esm/scheduler@0.26.0/es2022/scheduler.mjs"');
    expect(rewritten).toContain('from "/__esm/react-dom@19.1.0/es2022/chunk.mjs"');
  });
});
