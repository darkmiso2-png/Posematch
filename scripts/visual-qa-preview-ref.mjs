/** Captures and resolves approved v1.3 UI preview baselines from `.agents/handoff/ui-preview.html?step=<stepId>`. */
import fs from "node:fs";
import path from "node:path";
import { waitUiSettled } from "./visual-qa-probe.mjs";

export const DEFAULT_BASELINE_DIR = "C:\\Antigravity-ref\\pozy-moc-baseline";
export const PREVIEW_SUBDIR = "_v13-preview";
export const DEFAULT_PREVIEW_REL_PATH = ".agents/handoff/ui-preview.html";

/**
 * Extracts Level-2 reference & v1.3 preview CLI flags while preserving strict `parseVisualQaArgs` compatibility.
 * @param {readonly string[]} argv
 * @returns {{ captureRef: boolean, capturePreviewRef: boolean, refUrl: string | null, baselineDir: string, previewFile: string | null, previewSteps: string[], passthroughArgv: string[] }}
 */
export function parseRefCliArgs(argv) {
  let [captureRef, capturePreviewRef] = [false, false];
  /** @type {[string | null, string | null]} */
  let [refUrl, previewFile] = [null, null];
  let baselineDir = DEFAULT_BASELINE_DIR;
  /** @type {[string[], string[]]} */
  const [previewSteps, passthroughArgv] = [[], []];
  for (let i = 0; i < argv.length; i += 1) {
    const t = argv[i];
    if (t === "--capture-ref") captureRef = true;
    else if (t === "--capture-preview-ref") capturePreviewRef = true;
    else if (t === "--ref-url" || t.startsWith("--ref-url=")) {
      refUrl = (t === "--ref-url" ? argv[++i] || "" : t.slice(10)).trim() || null;
    } else if (t === "--baseline-dir" || t.startsWith("--baseline-dir=")) {
      baselineDir =
        (t === "--baseline-dir" ? argv[++i] || "" : t.slice(15)).trim() || DEFAULT_BASELINE_DIR;
    } else if (t === "--preview-file" || t.startsWith("--preview-file=")) {
      previewFile = (t === "--preview-file" ? argv[++i] || "" : t.slice(15)).trim() || null;
    } else if (t === "--step" || t.startsWith("--step=")) {
      const raw = t === "--step" ? argv[++i] || "" : t.slice(7);
      previewSteps.push(
        ...raw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      );
    } else passthroughArgv.push(t);
  }
  return {
    captureRef,
    capturePreviewRef,
    refUrl,
    baselineDir,
    previewFile,
    previewSteps,
    passthroughArgv
  };
}

const VIEWPORT = { width: 390, height: 844 };
const VALID_STEP_ID_RE = /^[a-z0-9][a-z0-9._-]*$/i;

/** @typedef {{ screen: import("./visual-qa-checks.mjs").ScreenName, stepId: string }} PreviewCaptureTarget */

/**
 * Validates a preview step identifier against path traversal and unsafe characters.
 * @param {string} stepId
 * @returns {string}
 */
function assertSafeStepId(stepId) {
  const clean = stepId.trim();
  if (!clean || clean.includes("..") || !VALID_STEP_ID_RE.test(clean)) {
    throw new Error(`Invalid preview stepId "${stepId}". Allowed: [a-z0-9._-] without ".."`);
  }
  return clean;
}

/**
 * Returns the external PNG path for a v1.3 preview baseline inside `<baselineDir>/_v13-preview/<screen>/`.
 * @param {string} baselineDir
 * @param {string} screen
 * @param {string} stepId
 * @returns {string}
 */
export function getPreviewRefPath(baselineDir, screen, stepId) {
  return path.join(baselineDir, PREVIEW_SUBDIR, screen, `${assertSafeStepId(stepId)}.png`);
}

/**
 * Resolves a preview HTML file path strictly inside `rootDir` and returns its HTTP pathname.
 * @param {string} rootDir
 * @param {string} [previewFile]
 * @returns {{ absPath: string, urlPath: string, exists: boolean }}
 */
export function resolvePreviewFile(rootDir, previewFile = DEFAULT_PREVIEW_REL_PATH) {
  const rootAbs = path.resolve(rootDir);
  const absPath = path.resolve(rootAbs, previewFile || DEFAULT_PREVIEW_REL_PATH);
  if (!absPath.startsWith(rootAbs + path.sep) && absPath !== rootAbs) {
    throw new Error(`Preview file must stay inside workspace root: "${previewFile}"`);
  }
  const relPosix = path.relative(rootAbs, absPath).replace(/\\/g, "/");
  return { absPath, urlPath: `/${relPosix.replace(/^\/+/, "")}`, exists: fs.existsSync(absPath) };
}

/**
 * Resolves `{ screen, stepId }` targets from `V13_ONLY_STEPS` or explicit `--step` overrides.
 * @param {readonly import("./visual-qa-checks.mjs").ScreenName[]} screens
 * @param {ReadonlySet<string>} v13OnlySet
 * @param {readonly string[]} [explicitSteps]
 * @returns {PreviewCaptureTarget[]}
 */
export function resolvePreviewCaptureTargets(screens, v13OnlySet, explicitSteps = []) {
  if (explicitSteps.length > 0) {
    if (screens.length !== 1) {
      throw new Error("--step requires a single --screen=<name> (not --screen=all)");
    }
    const seen = new Set();
    /** @type {PreviewCaptureTarget[]} */
    const out = [];
    for (const raw of explicitSteps) {
      const stepId = assertSafeStepId(raw);
      if (seen.has(stepId)) continue;
      seen.add(stepId);
      out.push({ screen: screens[0], stepId });
    }
    return out;
  }

  const allowed = new Set(screens);
  /** @type {PreviewCaptureTarget[]} */
  const targets = [];
  for (const key of v13OnlySet) {
    const idx = key.indexOf(":");
    if (idx <= 0 || idx === key.length - 1) continue;
    const screen = /** @type {import("./visual-qa-checks.mjs").ScreenName} */ (key.slice(0, idx));
    const stepId = assertSafeStepId(key.slice(idx + 1));
    if (allowed.has(screen)) targets.push({ screen, stepId });
  }
  return targets;
}

/**
 * Resolves whether a step uses a persistent `_v13-preview` PNG or a `pozy-moc` baseline PNG.
 * @param {string} baselineDir
 * @param {string} screen
 * @param {string} stepId
 * @param {ReadonlySet<string>} v13OnlySet
 * @returns {{ hasPreviewRef: boolean, hasBaselinePng: boolean, refPngPath: string }}
 */
export function resolveStepRefLookup(baselineDir, screen, stepId, v13OnlySet) {
  if (v13OnlySet.has(`${screen}:${stepId}`)) {
    const previewPngPath = getPreviewRefPath(baselineDir, screen, stepId);
    const hasPreviewRef = fs.existsSync(previewPngPath);
    return { hasPreviewRef, hasBaselinePng: hasPreviewRef, refPngPath: previewPngPath };
  }
  const mocPngPath = path.join(baselineDir, screen, `${stepId}.png`);
  return {
    hasPreviewRef: false,
    hasBaselinePng: fs.existsSync(mocPngPath),
    refPngPath: mocPngPath
  };
}

/**
 * Captures `390x844 (2x)` PNG baselines for `ui-preview.html?step=<stepId>` into `<baselineDir>/_v13-preview/`.
 * @param {{
 *   browser: import("@playwright/test").Browser,
 *   baseUrl: string,
 *   previewUrlPath: string,
 *   targets: readonly PreviewCaptureTarget[],
 *   baselineDir: string
 * }} opts
 * @returns {Promise<Array<{ screen: string, stepId: string, outPath: string }>>}
 */
export async function capturePreviewRefBaselines({
  browser,
  baseUrl,
  previewUrlPath,
  targets,
  baselineDir
}) {
  if (!targets.length) return [];
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block"
  });
  /** @type {Array<{ screen: string, stepId: string, outPath: string }>} */
  const saved = [];
  try {
    const page = await context.newPage();
    /** @type {string[]} */
    let runtimeErrors = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") runtimeErrors.push(`console.error: ${msg.text()}`);
    });
    page.on("pageerror", (err) => {
      runtimeErrors.push(`pageerror: ${err.message}`);
    });
    await page.route("**/*", async (route) => {
      const url = route.request().url();
      if (url.startsWith(baseUrl) || url.startsWith("data:") || url.startsWith("blob:")) {
        await route.continue();
        return;
      }
      await route.abort("blockedbyclient");
    });

    for (const { screen, stepId } of targets) {
      runtimeErrors = [];
      const targetUrl = `${baseUrl}${previewUrlPath}?step=${encodeURIComponent(stepId)}`;
      const res = await page.goto(targetUrl, { waitUntil: "load" });
      if (!res || !res.ok()) {
        throw new Error(`Preview HTTP ${res?.status() ?? "ERR"} at ${targetUrl}`);
      }
      await page.evaluate(async () => {
        if (document.fonts?.ready) await document.fonts.ready;
      });
      await waitUiSettled(page);
      const stepMatched = await page.evaluate(
        () => document.documentElement.dataset.previewStepMatched ?? ""
      );
      if (stepMatched === "0") {
        throw new Error(
          `Preview step "${stepId}" is missing in STEP_PRESETS (${previewUrlPath}?step=${stepId})`
        );
      }
      if (runtimeErrors.length > 0) {
        throw new Error(
          `Preview runtime error on ${screen}:${stepId}: ${runtimeErrors.join("; ")}`
        );
      }
      const outPath = getPreviewRefPath(baselineDir, screen, stepId);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      await page.screenshot({ path: outPath, animations: "allow" });
      saved.push({ screen, stepId, outPath });
    }
    return saved;
  } finally {
    await context.close();
  }
}
